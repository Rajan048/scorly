import mongoose, { Types, type HydratedDocument } from 'mongoose';
import { AppError } from '../middleware/app-error.js';
import { AnswerSheetModel } from '../models/answer-sheet.js';
import { EvaluationJobModel, type EvaluationJobFields } from '../models/evaluation-job.js';
import { EvaluationResultModel, type EvaluationResultFields } from '../models/evaluation-result.js';
import { QuestionModel } from '../models/question.js';
import { QuestionPaperModel } from '../models/question-paper.js';
import type {
  EvaluationContext,
  EvaluationJobListFilter,
  EvaluationJobRecord,
  EvaluationRepository,
  EvaluationResultListFilter,
  EvaluationResultRecord,
  EvaluationScope,
  QuestionResultRecord,
} from './types.js';

const oid = (value: string): Types.ObjectId => new Types.ObjectId(value);
const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);

function ownerFilter(scope: EvaluationScope): Record<string, unknown> {
  return scope.role === 'teacher' ? { teacherId: oid(scope.actorId) } : {};
}

function toJob(doc: HydratedDocument<EvaluationJobFields>): EvaluationJobRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    answerSheetId: doc.answerSheetId.toString(),
    examId: doc.examId.toString(),
    questionPaperId: doc.questionPaperId.toString(),
    teacherId: doc.teacherId.toString(),
    status: doc.status,
    idempotencyKey: doc.idempotencyKey ?? null,
    attemptCount: doc.attemptCount,
    maxAttempts: doc.maxAttempts,
    lastErrorCode: doc.lastErrorCode ?? null,
    lastErrorMessage: doc.lastErrorMessage ?? null,
    startedAt: doc.startedAt ?? null,
    completedAt: doc.completedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toResult(doc: HydratedDocument<EvaluationResultFields>): EvaluationResultRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    jobId: doc.jobId.toString(),
    answerSheetId: doc.answerSheetId.toString(),
    examId: doc.examId.toString(),
    questionPaperId: doc.questionPaperId.toString(),
    teacherId: doc.teacherId.toString(),
    studentName: doc.studentName,
    studentRoll: doc.studentRoll ?? null,
    questionResults: doc.questionResults.map((item) => ({
      questionId: item.questionId.toString(),
      order: item.order,
      maxMarks: item.maxMarks,
      marksObtained: item.marksObtained,
      similarityScore: item.similarityScore,
      extractedAnswer: item.extractedAnswer,
    })),
    totalMarksObtained: doc.totalMarksObtained,
    maxTotalMarks: doc.maxTotalMarks,
    processingMetadata: {
      attemptCount: doc.processingMetadata.attemptCount,
      durationMs: doc.processingMetadata.durationMs,
      evaluatedAt: doc.processingMetadata.evaluatedAt,
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === 11000;
}

export class MongooseEvaluationRepository implements EvaluationRepository {
  async loadEvaluationContext(scope: EvaluationScope, answerSheetId: string): Promise<EvaluationContext | null> {
    if (!isValidId(scope.institutionId) || !isValidId(answerSheetId)) return null;

    const sheet = await AnswerSheetModel.findOne({
      _id: oid(answerSheetId),
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    }).exec();
    if (!sheet) return null;

    const [paper, questions] = await Promise.all([
      QuestionPaperModel.findOne({
        _id: sheet.questionPaperId,
        institutionId: oid(scope.institutionId),
      }).select('_id').exec(),
      QuestionModel.find({
        questionPaperId: sheet.questionPaperId,
        institutionId: oid(scope.institutionId),
      }).sort({ order: 1 }).exec(),
    ]);
    if (!paper) return null;

    return {
      institutionId: sheet.institutionId.toString(),
      answerSheetId: sheet._id.toString(),
      examId: sheet.examId.toString(),
      questionPaperId: sheet.questionPaperId.toString(),
      teacherId: sheet.teacherId.toString(),
      studentName: sheet.studentName,
      studentRoll: sheet.studentRoll ?? null,
      storage: {
        publicId: sheet.storage.publicId,
        resourceType: sheet.storage.resourceType,
        deliveryType: sheet.storage.deliveryType,
        format: sheet.storage.format,
      },
      questions: questions.map((q) => ({
        id: q._id.toString(),
        order: q.order,
        text: q.text,
        marks: q.marks,
        expectedAnswer: q.expectedAnswer ?? null,
      })),
    };
  }

  async loadContextByJob(jobId: string, institutionId: string): Promise<EvaluationContext | null> {
    if (!isValidId(jobId) || !isValidId(institutionId)) return null;
    const job = await EvaluationJobModel.findOne({
      _id: oid(jobId),
      institutionId: oid(institutionId),
    }).exec();
    if (!job) return null;
    return this.loadEvaluationContext(
      { institutionId, actorId: job.teacherId.toString(), role: 'institution_admin' },
      job.answerSheetId.toString(),
    );
  }

  async createOrReuseJob(
    scope: EvaluationScope,
    context: EvaluationContext,
    input: { idempotencyKey: string | null; maxAttempts: number },
  ): Promise<{ job: EvaluationJobRecord; created: boolean }> {
    if (input.idempotencyKey) {
      const existingByKey = await EvaluationJobModel.findOne({
        institutionId: oid(scope.institutionId),
        idempotencyKey: input.idempotencyKey,
      }).exec();
      if (existingByKey) {
        if (!existingByKey.answerSheetId.equals(oid(context.answerSheetId))) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key already used for a different answer sheet');
        }
        return { job: toJob(existingByKey), created: false };
      }
    }

    const existingForSheet = await EvaluationJobModel.findOne({
      institutionId: oid(scope.institutionId),
      answerSheetId: oid(context.answerSheetId),
      status: { $in: ['pending', 'processing', 'completed'] },
    }).exec();
    if (existingForSheet) {
      throw new AppError(409, 'DUPLICATE_EVALUATION', 'An evaluation job already exists for this answer sheet');
    }

    try {
      const created = await EvaluationJobModel.create({
        institutionId: oid(scope.institutionId),
        answerSheetId: oid(context.answerSheetId),
        examId: oid(context.examId),
        questionPaperId: oid(context.questionPaperId),
        teacherId: oid(context.teacherId),
        status: 'pending',
        idempotencyKey: input.idempotencyKey,
        attemptCount: 0,
        maxAttempts: input.maxAttempts,
      });
      return { job: toJob(created), created: true };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(409, 'DUPLICATE_EVALUATION', 'An evaluation job already exists for this answer sheet');
      }
      throw error;
    }
  }

  async claimJobForProcessing(jobId: string, allowProcessingRecovery = false): Promise<EvaluationJobRecord | null> {
    if (!isValidId(jobId)) return null;
    const allowedStatuses = allowProcessingRecovery ? ['pending', 'processing'] : ['pending'];
    const filter: Record<string, unknown> = {
      _id: oid(jobId),
      status: { $in: allowedStatuses },
      $expr: { $lt: ['$attemptCount', '$maxAttempts'] },
    };
    const claimed = await EvaluationJobModel.findOneAndUpdate(
      filter,
      {
        $set: { status: 'processing', startedAt: new Date() },
        $inc: { attemptCount: 1 },
      },
      { returnDocument: 'after' },
    ).exec();
    if (!claimed) return null;

    await AnswerSheetModel.updateOne(
      { _id: claimed.answerSheetId, institutionId: claimed.institutionId },
      { $set: { submissionStatus: 'processing', processingError: null } },
    ).exec();

    return toJob(claimed);
  }

  async completeJobAndPersistResult(input: {
    jobId: string;
    context: EvaluationContext;
    questionResults: QuestionResultRecord[];
    totalMarksObtained: number;
    maxTotalMarks: number;
    attemptCount: number;
    durationMs: number;
  }): Promise<EvaluationResultRecord> {
    return mongoose.connection.transaction(async (session) => {
      const existing = await EvaluationResultModel.findOne({
        institutionId: oid(input.context.institutionId),
        answerSheetId: oid(input.context.answerSheetId),
      }).session(session).exec();

      let resultDoc = existing;
      if (!resultDoc) {
        const [created] = await EvaluationResultModel.create([{
          institutionId: oid(input.context.institutionId),
          jobId: oid(input.jobId),
          answerSheetId: oid(input.context.answerSheetId),
          examId: oid(input.context.examId),
          questionPaperId: oid(input.context.questionPaperId),
          teacherId: oid(input.context.teacherId),
          studentName: input.context.studentName,
          studentRoll: input.context.studentRoll,
          questionResults: input.questionResults.map((q) => ({
            questionId: oid(q.questionId),
            order: q.order,
            maxMarks: q.maxMarks,
            marksObtained: q.marksObtained,
            similarityScore: q.similarityScore,
            extractedAnswer: q.extractedAnswer,
          })),
          totalMarksObtained: input.totalMarksObtained,
          maxTotalMarks: input.maxTotalMarks,
          processingMetadata: {
            attemptCount: input.attemptCount,
            durationMs: input.durationMs,
            evaluatedAt: new Date(),
          },
        }], { session });
        if (!created) throw new Error('Evaluation result creation returned no document');
        resultDoc = created;
      }

      await EvaluationJobModel.updateOne(
        { _id: oid(input.jobId), institutionId: oid(input.context.institutionId) },
        {
          $set: {
            status: 'completed',
            completedAt: new Date(),
            lastErrorCode: null,
            lastErrorMessage: null,
          },
        },
        { session },
      ).exec();

      await AnswerSheetModel.updateOne(
        { _id: oid(input.context.answerSheetId), institutionId: oid(input.context.institutionId) },
        { $set: { submissionStatus: 'processed', processingError: null } },
        { session },
      ).exec();

      return toResult(resultDoc);
    });
  }

  async recordJobAttemptFailure(input: {
    jobId: string;
    institutionId: string;
    answerSheetId: string;
    errorCode: string;
    errorMessage: string;
    retryable: boolean;
  }): Promise<EvaluationJobRecord | null> {
    return mongoose.connection.transaction(async (session) => {
      const current = await EvaluationJobModel.findOne({
        _id: oid(input.jobId),
        institutionId: oid(input.institutionId),
      }).session(session).exec();
      if (!current) return null;

      const canRetry = input.retryable && current.attemptCount < current.maxAttempts;
      const nextStatus = canRetry ? 'pending' : 'failed';

      const updated = await EvaluationJobModel.findOneAndUpdate(
        { _id: current._id, institutionId: current.institutionId },
        {
          $set: {
            status: nextStatus,
            lastErrorCode: input.errorCode,
            lastErrorMessage: input.errorMessage,
            ...(canRetry ? {} : { completedAt: new Date() }),
          },
        },
        { new: true, session },
      ).exec();

      if (!canRetry) {
        await AnswerSheetModel.updateOne(
          { _id: oid(input.answerSheetId), institutionId: oid(input.institutionId) },
          { $set: { submissionStatus: 'failed', processingError: input.errorMessage } },
          { session },
        ).exec();
      }

      return updated ? toJob(updated) : null;
    });
  }

  async listRecoverableJobs(): Promise<EvaluationJobRecord[]> {
    const docs = await EvaluationJobModel.find({
      status: { $in: ['pending', 'processing'] },
    }).sort({ createdAt: 1 }).exec();
    return docs.map(toJob);
  }

  async listJobs(scope: EvaluationScope, filter: EvaluationJobListFilter = {}): Promise<EvaluationJobRecord[]> {
    const query: Record<string, unknown> = {
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    };
    if (filter.answerSheetId) {
      if (!isValidId(filter.answerSheetId)) return [];
      query.answerSheetId = oid(filter.answerSheetId);
    }
    if (filter.questionPaperId) {
      if (!isValidId(filter.questionPaperId)) return [];
      query.questionPaperId = oid(filter.questionPaperId);
    }
    if (filter.status) query.status = filter.status;
    const docs = await EvaluationJobModel.find(query).sort({ createdAt: -1 }).exec();
    return docs.map(toJob);
  }

  async getJob(id: string, scope: EvaluationScope): Promise<EvaluationJobRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await EvaluationJobModel.findOne({
      _id: oid(id),
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    }).exec();
    return doc ? toJob(doc) : null;
  }

  async listResults(scope: EvaluationScope, filter: EvaluationResultListFilter = {}): Promise<EvaluationResultRecord[]> {
    const query: Record<string, unknown> = {
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    };
    if (filter.examId) {
      if (!isValidId(filter.examId)) return [];
      query.examId = oid(filter.examId);
    }
    if (filter.questionPaperId) {
      if (!isValidId(filter.questionPaperId)) return [];
      query.questionPaperId = oid(filter.questionPaperId);
    }
    const docs = await EvaluationResultModel.find(query).sort({ createdAt: -1 }).exec();
    return docs.map(toResult);
  }

  async getResult(id: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await EvaluationResultModel.findOne({
      _id: oid(id),
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    }).exec();
    return doc ? toResult(doc) : null;
  }

  async getResultByAnswerSheet(answerSheetId: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null> {
    if (!isValidId(answerSheetId)) return null;
    const doc = await EvaluationResultModel.findOne({
      answerSheetId: oid(answerSheetId),
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    }).exec();
    return doc ? toResult(doc) : null;
  }
}
