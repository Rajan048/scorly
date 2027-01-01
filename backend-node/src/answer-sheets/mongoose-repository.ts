import mongoose, { Types, type HydratedDocument } from 'mongoose';
import { AppError } from '../middleware/app-error.js';
import { AnswerSheetModel, type AnswerSheetFields } from '../models/answer-sheet.js';
import { EvaluationJobModel } from '../models/evaluation-job.js';
import { EvaluationResultModel } from '../models/evaluation-result.js';
import { ExamModel } from '../models/exam.js';
import { QuestionPaperModel } from '../models/question-paper.js';
import type {
  AnswerSheetCreateInput,
  AnswerSheetListFilter,
  AnswerSheetRecord,
  AnswerSheetRepository,
  AnswerSheetScope,
  AnswerSheetUpdateInput,
  UploadTarget,
} from './types.js';

const oid = (value: string): Types.ObjectId => new Types.ObjectId(value);
const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);

export function normalizeRoll(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function ownerFilter(scope: AnswerSheetScope): Record<string, unknown> {
  return scope.role === 'teacher' ? { teacherId: oid(scope.actorId) } : {};
}

function toAnswerSheet(doc: HydratedDocument<AnswerSheetFields>): AnswerSheetRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    examId: doc.examId.toString(),
    questionPaperId: doc.questionPaperId.toString(),
    subjectId: doc.subjectId.toString(),
    teacherId: doc.teacherId.toString(),
    studentName: doc.studentName,
    studentRoll: doc.studentRoll ?? null,
    submissionStatus: doc.submissionStatus,
    processingError: doc.processingError ?? null,
    storage: {
      provider: doc.storage.provider,
      publicId: doc.storage.publicId,
      assetId: doc.storage.assetId ?? null,
      resourceType: doc.storage.resourceType,
      format: doc.storage.format,
      bytes: doc.storage.bytes,
      deliveryType: doc.storage.deliveryType,
      originalFilename: doc.storage.originalFilename,
      safeFilename: doc.storage.safeFilename,
      mimeType: doc.storage.mimeType,
      sha256: doc.storage.sha256,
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

export class MongooseAnswerSheetRepository implements AnswerSheetRepository {
  async verifyUploadTarget(
    scope: AnswerSheetScope,
    examId: string,
    questionPaperId: string,
  ): Promise<UploadTarget | null> {
    if (!isValidId(scope.institutionId) || !isValidId(examId) || !isValidId(questionPaperId)) {
      return null;
    }

    const examFilter: Record<string, unknown> = {
      _id: oid(examId),
      institutionId: oid(scope.institutionId),
      status: { $ne: 'cancelled' },
    };
    if (scope.role === 'teacher') {
      examFilter.$or = [
        { status: { $in: ['scheduled', 'published', 'completed'] } },
        { createdBy: oid(scope.actorId), status: 'draft' },
      ];
    }

    const paperFilter: Record<string, unknown> = {
      _id: oid(questionPaperId),
      institutionId: oid(scope.institutionId),
      examId: oid(examId),
    };
    if (scope.role === 'teacher') {
      paperFilter.$or = [
        { status: 'published' },
        { createdBy: oid(scope.actorId), status: 'draft' },
      ];
    }

    const [exam, paper] = await Promise.all([
      ExamModel.findOne(examFilter).select('_id subjectId').exec(),
      QuestionPaperModel.findOne(paperFilter).select('_id examId subjectId').exec(),
    ]);

    if (!exam || !paper || !paper.examId.equals(exam._id)) {
      return null;
    }

    return {
      examId: exam._id.toString(),
      questionPaperId: paper._id.toString(),
      subjectId: paper.subjectId.toString(),
    };
  }

  async hasDuplicateRoll(
    institutionId: string,
    questionPaperId: string,
    normalizedRoll: string,
  ): Promise<boolean> {
    if (!isValidId(institutionId) || !isValidId(questionPaperId)) return false;
    const existing = await AnswerSheetModel.findOne({
      institutionId: oid(institutionId),
      questionPaperId: oid(questionPaperId),
      normalizedStudentRoll: normalizedRoll,
    }).select('_id').exec();
    return Boolean(existing);
  }

  async create(scope: AnswerSheetScope, input: AnswerSheetCreateInput): Promise<AnswerSheetRecord> {
    const normalizedRoll = normalizeRoll(input.studentRoll);
    try {
      const created = await AnswerSheetModel.create({
        institutionId: oid(scope.institutionId),
        examId: oid(input.examId),
        questionPaperId: oid(input.questionPaperId),
        subjectId: oid(input.subjectId),
        teacherId: oid(scope.actorId),
        studentName: input.studentName.trim(),
        studentRoll: input.studentRoll?.trim() || null,
        normalizedStudentRoll: normalizedRoll,
        submissionStatus: 'uploaded',
        processingError: null,
        storage: input.storage,
      });
      return toAnswerSheet(created);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(409, 'DUPLICATE_SUBMISSION', 'An answer sheet for this student roll already exists for this paper');
      }
      throw error;
    }
  }

  async list(scope: AnswerSheetScope, filter: AnswerSheetListFilter = {}): Promise<AnswerSheetRecord[]> {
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
    if (filter.submissionStatus) {
      query.submissionStatus = filter.submissionStatus;
    }

    const docs = await AnswerSheetModel.find(query).sort({ createdAt: -1 }).exec();
    return docs.map(toAnswerSheet);
  }

  async getById(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await AnswerSheetModel.findOne({
      _id: oid(id),
      institutionId: oid(scope.institutionId),
      ...ownerFilter(scope),
    }).exec();
    return doc ? toAnswerSheet(doc) : null;
  }

  async update(
    id: string,
    scope: AnswerSheetScope,
    input: AnswerSheetUpdateInput,
  ): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    const values: Record<string, unknown> = {};
    if (input.studentName !== undefined) values.studentName = input.studentName.trim();
    if (input.studentRoll !== undefined) {
      values.studentRoll = input.studentRoll?.trim() || null;
      values.normalizedStudentRoll = normalizeRoll(input.studentRoll);
    }
    try {
      const doc = await AnswerSheetModel.findOneAndUpdate(
        {
          _id: oid(id),
          institutionId: oid(scope.institutionId),
          ...ownerFilter(scope),
        },
        { $set: values },
        { returnDocument: 'after', runValidators: true },
      ).exec();
      return doc ? toAnswerSheet(doc) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(409, 'DUPLICATE_SUBMISSION', 'An answer sheet for this student roll already exists for this paper');
      }
      throw error;
    }
  }

  async delete(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    return mongoose.connection.transaction(async (session) => {
      const doc = await AnswerSheetModel.findOne({
        _id: oid(id),
        institutionId: oid(scope.institutionId),
        ...ownerFilter(scope),
      }).session(session).exec();
      if (!doc) return null;

      const activeJob = await EvaluationJobModel.findOne({
        institutionId: doc.institutionId,
        answerSheetId: doc._id,
        status: { $in: ['pending', 'processing'] },
      }).select('_id').session(session).exec();
      if (activeJob) {
        throw new AppError(
          409,
          'ANSWER_SHEET_PROCESSING',
          'Cannot delete an answer sheet while an evaluation is pending or in progress',
        );
      }

      await EvaluationResultModel.deleteMany({
        institutionId: doc.institutionId,
        answerSheetId: doc._id,
      }).session(session).exec();
      await EvaluationJobModel.deleteMany({
        institutionId: doc.institutionId,
        answerSheetId: doc._id,
      }).session(session).exec();

      const deleted = await AnswerSheetModel.findOneAndDelete(
        {
          _id: doc._id,
          institutionId: doc.institutionId,
          ...ownerFilter(scope),
        },
        { session },
      ).exec();
      return deleted ? toAnswerSheet(deleted) : null;
    });
  }
}
