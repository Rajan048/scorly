import mongoose, { Types, type ClientSession, type HydratedDocument } from 'mongoose';
import { AppError } from '../middleware/app-error.js';
import { ExamModel, type ExamFields } from '../models/exam.js';
import { InstitutionModel, type InstitutionFields } from '../models/institution.js';
import { QuestionModel, type QuestionFields } from '../models/question.js';
import { QuestionPaperModel, type QuestionPaperFields } from '../models/question-paper.js';
import { SubjectModel, type SubjectFields } from '../models/subject.js';
import type {
  AcademicRepository,
  AcademicScope,
  ExamCreate,
  ExamRecord,
  ExamUpdate,
  InstitutionProfile,
  InstitutionProfileUpdate,
  QuestionCreate,
  QuestionImportInput,
  QuestionPaperCreate,
  QuestionPaperRecord,
  QuestionPaperUpdate,
  QuestionRecord,
  QuestionUpdate,
  SubjectCreate,
  SubjectRecord,
  SubjectUpdate,
} from './types.js';

const oid = (value: string): Types.ObjectId => new Types.ObjectId(value);
const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);

function baseTenant(scope: AcademicScope) {
  return { institutionId: oid(scope.institutionId) };
}

function examVisibility(scope: AcademicScope, forWrite = false): Record<string, unknown> {
  if (scope.role !== 'teacher') return {};
  if (forWrite) return { createdBy: oid(scope.actorId), status: 'draft' };
  return {
    $or: [
      { status: { $in: ['scheduled', 'published', 'completed'] } },
      { createdBy: oid(scope.actorId), status: 'draft' },
    ],
  };
}

function paperVisibility(scope: AcademicScope, forWrite = false): Record<string, unknown> {
  if (scope.role !== 'teacher') return {};
  if (forWrite) return { createdBy: oid(scope.actorId), status: 'draft' };
  return {
    $or: [
      { status: 'published' },
      { createdBy: oid(scope.actorId), status: 'draft' },
    ],
  };
}

function questionOwner(scope: AcademicScope): Record<string, unknown> {
  return scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {};
}

function toInstitution(doc: HydratedDocument<InstitutionFields>): InstitutionProfile {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? null,
    contactEmail: doc.contactEmail ?? null,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toSubject(doc: HydratedDocument<SubjectFields>): SubjectRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    name: doc.name,
    normalizedName: doc.normalizedName,
    code: doc.code ?? null,
    description: doc.description ?? null,
    active: doc.active,
    examCount: doc.examCount,
    createdBy: doc.createdBy.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toExam(doc: HydratedDocument<ExamFields>): ExamRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    subjectId: doc.subjectId.toString(),
    name: doc.name,
    description: doc.description ?? null,
    examDate: doc.examDate ?? null,
    durationMinutes: doc.durationMinutes ?? null,
    status: doc.status,
    paperCount: doc.paperCount,
    createdBy: doc.createdBy.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toQuestionPaper(doc: HydratedDocument<QuestionPaperFields>): QuestionPaperRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    examId: doc.examId.toString(),
    subjectId: doc.subjectId.toString(),
    title: doc.title,
    maxMarks: doc.maxMarks,
    totalQuestionMarks: doc.totalQuestionMarks,
    questionCount: doc.questionCount,
    status: doc.status,
    publishedAt: doc.publishedAt ?? null,
    createdBy: doc.createdBy.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toQuestion(doc: HydratedDocument<QuestionFields>): QuestionRecord {
  return {
    id: doc._id.toString(),
    institutionId: doc.institutionId.toString(),
    questionPaperId: doc.questionPaperId.toString(),
    text: doc.text,
    type: doc.type,
    marks: doc.marks,
    expectedAnswer: doc.expectedAnswer ?? null,
    options: doc.options ?? [],
    order: doc.order,
    createdBy: doc.createdBy.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function duplicateWriteFailure(): AppError {
  return new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
}

function invalidRelationship(): AppError {
  return new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
}

function transactionConflict(): AppError {
  return new AppError(409, 'ACADEMIC_RESOURCE_CONFLICT', 'The academic resource changed; reload and retry');
}

function marksLimitFailure(): AppError {
  return new AppError(409, 'QUESTION_MARKS_EXCEED_MAX', 'Question marks cannot exceed the paper maximum');
}

function paperQuery(id: string, scope: AcademicScope, forWrite = false) {
  return { _id: oid(id), ...baseTenant(scope), ...paperVisibility(scope, forWrite) };
}

function examQuery(id: string, scope: AcademicScope, forWrite = false) {
  return { _id: oid(id), ...baseTenant(scope), ...examVisibility(scope, forWrite) };
}

function roundMarks(value: number): number {
  return Math.round(value * 100) / 100;
}

export class MongooseAcademicRepository implements AcademicRepository {
  async getInstitution(institutionId: string): Promise<InstitutionProfile | null> {
    if (!isValidId(institutionId)) return null;
    const doc = await InstitutionModel.findById(oid(institutionId)).exec();
    return doc ? toInstitution(doc) : null;
  }

  async updateInstitution(institutionId: string, update: InstitutionProfileUpdate): Promise<InstitutionProfile | null> {
    if (!isValidId(institutionId)) return null;
    const values: Record<string, unknown> = { ...update };
    if (update.slug !== undefined) values.slug = update.slug.trim().toLowerCase();
    try {
      const doc = await InstitutionModel.findOneAndUpdate(
        { _id: oid(institutionId) },
        { $set: values },
        { returnDocument: 'after', runValidators: true },
      ).exec();
      return doc ? toInstitution(doc) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async listSubjects(scope: AcademicScope): Promise<SubjectRecord[]> {
    const docs = await SubjectModel.find({ ...baseTenant(scope), active: true }).sort({ name: 1 }).exec();
    return docs.map(toSubject);
  }

  async getSubject(id: string, scope: AcademicScope): Promise<SubjectRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await SubjectModel.findOne({ _id: oid(id), ...baseTenant(scope), active: true }).exec();
    return doc ? toSubject(doc) : null;
  }

  async createSubject(scope: AcademicScope, input: SubjectCreate): Promise<SubjectRecord> {
    try {
      const created = await SubjectModel.create({
        institutionId: oid(scope.institutionId),
        name: input.name.trim(),
        normalizedName: normalizeName(input.name),
        code: input.code?.trim() || undefined,
        description: input.description?.trim() || undefined,
        createdBy: oid(scope.actorId),
      });
      return toSubject(created);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async updateSubject(id: string, scope: AcademicScope, input: SubjectUpdate): Promise<SubjectRecord | null> {
    if (!isValidId(id)) return null;
    const values: Record<string, unknown> = { ...input };
    if (input.name !== undefined) {
      values.name = input.name.trim();
      values.normalizedName = normalizeName(input.name);
    }
    if (input.code !== undefined) values.code = input.code?.trim() || undefined;
    if (input.description !== undefined) values.description = input.description?.trim() || undefined;
    try {
      const doc = await SubjectModel.findOneAndUpdate(
        { _id: oid(id), ...baseTenant(scope), active: true },
        { $set: values },
        { returnDocument: 'after', runValidators: true },
      ).exec();
      return doc ? toSubject(doc) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async deleteSubject(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'> {
    if (!isValidId(id)) return 'missing';
    return mongoose.connection.transaction(async (session) => {
      const subject = await SubjectModel.findOne({ _id: oid(id), ...baseTenant(scope), active: true }).session(session).exec();
      if (!subject) return 'missing';
      if (subject.examCount > 0) return 'referenced';
      const result = await SubjectModel.deleteOne({
        _id: subject._id,
        ...baseTenant(scope),
        examCount: 0,
      }, { session }).exec();
      return result.deletedCount === 1 ? 'deleted' : 'referenced';
    });
  }

  async listExams(scope: AcademicScope): Promise<ExamRecord[]> {
    const filter = { ...baseTenant(scope), ...examVisibility(scope) };
    const docs = await ExamModel.find(filter).sort({ examDate: 1, name: 1 }).exec();
    return docs.map(toExam);
  }

  async getExam(id: string, scope: AcademicScope, forWrite = false): Promise<ExamRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await ExamModel.findOne(examQuery(id, scope, forWrite)).exec();
    return doc ? toExam(doc) : null;
  }

  async createExam(scope: AcademicScope, input: ExamCreate): Promise<ExamRecord> {
    if (!isValidId(input.subjectId)) throw invalidRelationship();
    try {
      return await mongoose.connection.transaction(async (session) => {
        const subject = await SubjectModel.findOne({
          _id: oid(input.subjectId),
          ...baseTenant(scope),
          active: true,
        }).session(session).exec();
        if (!subject) throw invalidRelationship();

        const updatedSubject = await SubjectModel.updateOne({
          _id: subject._id,
          ...baseTenant(scope),
          active: true,
        }, { $inc: { examCount: 1 } }, { session }).exec();
        if (updatedSubject.modifiedCount !== 1) throw transactionConflict();

        const [created] = await ExamModel.create([{
          institutionId: oid(scope.institutionId),
          subjectId: subject._id,
          name: input.name.trim(),
          normalizedName: normalizeName(input.name),
          description: input.description?.trim() || undefined,
          examDate: input.examDate ?? null,
          durationMinutes: input.durationMinutes ?? null,
          status: 'draft',
          createdBy: oid(scope.actorId),
        }], { session });
        if (!created) throw new Error('Exam creation returned no document');
        return toExam(created);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async updateExam(id: string, scope: AcademicScope, input: ExamUpdate): Promise<ExamRecord | null> {
    if (!isValidId(id)) return null;
    const values: Record<string, unknown> = { ...input };
    if (input.name !== undefined) {
      values.name = input.name.trim();
      values.normalizedName = normalizeName(input.name);
    }
    if (input.description !== undefined) values.description = input.description?.trim() || undefined;
    const doc = await ExamModel.findOneAndUpdate(examQuery(id, scope, true), {
      $set: values,
      $inc: { __v: 1 },
    }, { returnDocument: 'after', runValidators: true }).exec();
    return doc ? toExam(doc) : null;
  }

  async deleteExam(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'> {
    if (!isValidId(id)) return 'missing';
    return mongoose.connection.transaction(async (session) => {
      const exam = await ExamModel.findOne(examQuery(id, scope, true)).session(session).exec();
      if (!exam) return 'missing';
      if (exam.paperCount > 0) return 'referenced';

      const removed = await ExamModel.deleteOne({
        _id: exam._id,
        ...baseTenant(scope),
        ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
        paperCount: 0,
      }, { session }).exec();
      if (removed.deletedCount !== 1) return 'referenced';

      const subjectUpdate = await SubjectModel.updateOne({
        _id: exam.subjectId,
        ...baseTenant(scope),
        examCount: { $gt: 0 },
      }, { $inc: { examCount: -1 } }, { session }).exec();
      if (subjectUpdate.modifiedCount !== 1) throw transactionConflict();
      return 'deleted';
    });
  }

  async listQuestionPapers(scope: AcademicScope): Promise<QuestionPaperRecord[]> {
    const docs = await QuestionPaperModel.find({ ...baseTenant(scope), ...paperVisibility(scope) })
      .sort({ title: 1 }).exec();
    return docs.map(toQuestionPaper);
  }

  async hasImportedPaper(scope: AcademicScope, examId: string, importSha256: string): Promise<boolean> {
    if (!isValidId(examId)) return false;
    const doc = await QuestionPaperModel.findOne({
      ...baseTenant(scope),
      examId: oid(examId),
      importSha256,
    }).select('_id').lean().exec();
    return Boolean(doc);
  }

  async getQuestionPaper(id: string, scope: AcademicScope, forWrite = false): Promise<QuestionPaperRecord | null> {
    if (!isValidId(id)) return null;
    const doc = await QuestionPaperModel.findOne(paperQuery(id, scope, forWrite)).exec();
    return doc ? toQuestionPaper(doc) : null;
  }

  async createQuestionPaper(scope: AcademicScope, input: QuestionPaperCreate): Promise<QuestionPaperRecord> {
    if (!isValidId(input.examId) || !isValidId(input.subjectId)) throw invalidRelationship();
    try {
      return await mongoose.connection.transaction(async (session) => {
        const exam = await ExamModel.findOne({
          ...examQuery(input.examId, scope),
          status: { $ne: 'cancelled' },
        }).session(session).exec();
        const subject = await SubjectModel.findOne({
          _id: oid(input.subjectId),
          ...baseTenant(scope),
          active: true,
        }).session(session).exec();
        if (!exam || !subject || !exam.subjectId.equals(subject._id)) throw invalidRelationship();

        const examUpdate = await ExamModel.updateOne({
          _id: exam._id,
          ...baseTenant(scope),
          status: { $ne: 'cancelled' },
        }, { $inc: { paperCount: 1, __v: 1 } }, { session }).exec();
        if (examUpdate.modifiedCount !== 1) throw transactionConflict();

        const [created] = await QuestionPaperModel.create([{
          institutionId: oid(scope.institutionId),
          examId: exam._id,
          subjectId: subject._id,
          title: input.title.trim(),
          normalizedTitle: normalizeName(input.title),
          maxMarks: input.maxMarks,
          totalQuestionMarks: 0,
          questionCount: 0,
          status: 'draft',
          createdBy: oid(scope.actorId),
        }], { session });
        if (!created) throw new Error('Question paper creation returned no document');
        return toQuestionPaper(created);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async importQuestionPaper(
    scope: AcademicScope,
    input: QuestionPaperCreate & { importSha256: string; questions: QuestionImportInput[] },
  ): Promise<QuestionPaperRecord> {
    if (!isValidId(input.examId) || !isValidId(input.subjectId)) throw invalidRelationship();
    if (input.questions.length === 0 || input.questions.length > 200) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Imported question count must be between 1 and 200');
    }
    const totalQuestionMarks = roundMarks(input.questions.reduce((sum, q) => sum + q.marks, 0));
    if (totalQuestionMarks !== roundMarks(input.maxMarks)) {
      throw new AppError(422, 'MARKS_MISMATCH', 'Question marks must equal the paper maximum', {
        expected: roundMarks(input.maxMarks),
        extracted: totalQuestionMarks,
      });
    }

    try {
      return await mongoose.connection.transaction(async (session) => {
        const exam = await ExamModel.findOne({
          ...examQuery(input.examId, scope),
          status: { $ne: 'cancelled' },
        }).session(session).exec();
        const subject = await SubjectModel.findOne({
          _id: oid(input.subjectId),
          ...baseTenant(scope),
          active: true,
        }).session(session).exec();
        if (!exam || !subject || !exam.subjectId.equals(subject._id)) throw invalidRelationship();

        const duplicateHash = await QuestionPaperModel.findOne({
          ...baseTenant(scope),
          examId: exam._id,
          importSha256: input.importSha256,
        }).session(session).select('_id').exec();
        if (duplicateHash) {
          throw new AppError(409, 'DUPLICATE_IMPORT', 'This question-paper PDF has already been imported');
        }

        const examUpdate = await ExamModel.updateOne({
          _id: exam._id,
          ...baseTenant(scope),
          status: { $ne: 'cancelled' },
        }, { $inc: { paperCount: 1, __v: 1 } }, { session }).exec();
        if (examUpdate.modifiedCount !== 1) throw transactionConflict();

        const [created] = await QuestionPaperModel.create([{
          institutionId: oid(scope.institutionId),
          examId: exam._id,
          subjectId: subject._id,
          title: input.title.trim(),
          normalizedTitle: normalizeName(input.title),
          maxMarks: roundMarks(input.maxMarks),
          totalQuestionMarks,
          questionCount: input.questions.length,
          importSha256: input.importSha256,
          status: 'draft',
          createdBy: oid(scope.actorId),
        }], { session });
        if (!created) throw new Error('Question paper import returned no document');

        await QuestionModel.create(input.questions.map((question, index) => ({
          institutionId: oid(scope.institutionId),
          questionPaperId: created._id,
          text: question.text.trim(),
          type: question.type ?? 'short_answer',
          marks: roundMarks(question.marks),
          expectedAnswer: question.expectedAnswer?.trim() || null,
          options: [],
          order: index + 1,
          createdBy: oid(scope.actorId),
        })), { session, ordered: true });

        return toQuestionPaper(created);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(409, 'DUPLICATE_IMPORT', 'This question paper has already been imported');
      }
      throw error;
    }
  }

  async updateQuestionPaper(
    id: string,
    scope: AcademicScope,
    input: QuestionPaperUpdate,
  ): Promise<QuestionPaperRecord | null> {
    if (!isValidId(id)) return null;
    try {
      return await mongoose.connection.transaction(async (session) => {
        const current = await QuestionPaperModel.findOne(paperQuery(id, scope, true)).session(session).exec();
        if (!current) return null;
        if ((input.title !== undefined || input.maxMarks !== undefined) && current.status !== 'draft') {
          throw new AppError(409, 'PAPER_PUBLISHED', 'Unpublish the question paper before editing it');
        }
        const nextMax = input.maxMarks ?? current.maxMarks;
        if (roundMarks(current.totalQuestionMarks) > roundMarks(nextMax)) throw marksLimitFailure();
        const nextStatus = input.status ?? current.status;
        if (nextStatus === 'published' && roundMarks(current.totalQuestionMarks) !== roundMarks(nextMax)) {
          throw new AppError(409, 'PAPER_MARKS_INCOMPLETE', 'Question marks must equal maxMarks before publishing');
        }

        const setValues: Record<string, unknown> = { ...input };
        if (input.title !== undefined) {
          setValues.title = input.title.trim();
          setValues.normalizedTitle = normalizeName(input.title);
        }
        if (nextStatus === 'published' && current.status !== 'published') setValues.publishedAt = new Date();
        if (nextStatus === 'draft') setValues.publishedAt = null;

        const doc = await QuestionPaperModel.findOneAndUpdate({
          _id: current._id,
          ...baseTenant(scope),
          status: current.status,
          totalQuestionMarks: current.totalQuestionMarks,
          __v: current.__v,
          ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
        }, { $set: setValues, $inc: { __v: 1 } }, { returnDocument: 'after', runValidators: true, session }).exec();
        return doc ? toQuestionPaper(doc) : null;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async deleteQuestionPaper(id: string, scope: AcademicScope): Promise<'deleted' | 'missing' | 'conflict'> {
    if (!isValidId(id)) return 'missing';
    return mongoose.connection.transaction(async (session) => {
      const paper = await QuestionPaperModel.findOne(paperQuery(id, scope, true)).session(session).exec();
      if (!paper) return 'missing';

      await QuestionModel.deleteMany({
        questionPaperId: paper._id,
        ...baseTenant(scope),
      }, { session }).exec();
      const examUpdate = await ExamModel.updateOne({
        _id: paper.examId,
        ...baseTenant(scope),
        paperCount: { $gt: 0 },
      }, { $inc: { paperCount: -1, __v: 1 } }, { session }).exec();
      if (examUpdate.modifiedCount !== 1) throw transactionConflict();

      const removed = await QuestionPaperModel.deleteOne({
        _id: paper._id,
        ...baseTenant(scope),
        status: paper.status,
        __v: paper.__v,
        ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
      }, { session }).exec();
      return removed.deletedCount === 1 ? 'deleted' : 'conflict';
    });
  }

  async listQuestions(questionPaperId: string, scope: AcademicScope): Promise<QuestionRecord[]> {
    if (!isValidId(questionPaperId)) return [];
    const paper = await QuestionPaperModel.findOne(paperQuery(questionPaperId, scope, false)).select('_id').exec();
    if (!paper) return [];
    const docs = await QuestionModel.find({
      questionPaperId: paper._id,
      ...baseTenant(scope),
    }).sort({ order: 1 }).exec();
    return docs.map(toQuestion);
  }

  async getQuestion(
    questionPaperId: string,
    questionId: string,
    scope: AcademicScope,
    forWrite = false,
  ): Promise<QuestionRecord | null> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return null;
    const paper = await QuestionPaperModel.findOne(paperQuery(questionPaperId, scope, forWrite)).select('_id').exec();
    if (!paper) return null;
    const filter = {
      _id: oid(questionId),
      questionPaperId: paper._id,
      ...baseTenant(scope),
      ...(forWrite ? questionOwner(scope) : {}),
    };
    const question = await QuestionModel.findOne(filter).exec();
    return question ? toQuestion(question) : null;
  }

  async createQuestion(
    questionPaperId: string,
    scope: AcademicScope,
    input: QuestionCreate,
  ): Promise<QuestionRecord> {
    if (!isValidId(questionPaperId)) throw invalidRelationship();
    try {
      return await mongoose.connection.transaction(async (session) => {
        const paper = await QuestionPaperModel.findOne(paperQuery(questionPaperId, scope, true)).session(session).exec();
        if (!paper) throw invalidRelationship();
        const nextTotalMarks = roundMarks(paper.totalQuestionMarks + input.marks);
        if (nextTotalMarks > roundMarks(paper.maxMarks)) throw marksLimitFailure();
        const paperUpdate = await QuestionPaperModel.updateOne({
          _id: paper._id,
          ...baseTenant(scope),
          status: 'draft',
          totalQuestionMarks: paper.totalQuestionMarks,
          questionCount: paper.questionCount,
          __v: paper.__v,
          ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
        }, {
          $set: { totalQuestionMarks: nextTotalMarks },
          $inc: { questionCount: 1, __v: 1 },
        }, { session }).exec();
        if (paperUpdate.modifiedCount !== 1) throw transactionConflict();

        const [created] = await QuestionModel.create([{
          institutionId: oid(scope.institutionId),
          questionPaperId: paper._id,
          text: input.text.trim(),
          type: input.type,
          marks: input.marks,
          expectedAnswer: input.expectedAnswer?.trim() || null,
          options: input.options ?? [],
          order: input.order,
          createdBy: oid(scope.actorId),
        }], { session });
        if (!created) throw new Error('Question creation returned no document');
        return toQuestion(created);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async updateQuestion(
    questionPaperId: string,
    questionId: string,
    scope: AcademicScope,
    input: QuestionUpdate,
  ): Promise<QuestionRecord | null> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return null;
    try {
      return await mongoose.connection.transaction(async (session) => {
        const paper = await QuestionPaperModel.findOne(paperQuery(questionPaperId, scope, true)).session(session).exec();
        if (!paper) return null;
        const questionFilter = {
          _id: oid(questionId),
          questionPaperId: paper._id,
          ...baseTenant(scope),
          ...questionOwner(scope),
        };
        const current = await QuestionModel.findOne(questionFilter).session(session).exec();
        if (!current) return null;

        const nextType = input.type ?? current.type;
        const nextOptions = input.options ?? current.options;
        if (nextType === 'multiple_choice' && nextOptions.length < 2) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Multiple-choice questions require at least two options');
        }

        const nextMarks = input.marks ?? current.marks;
        const nextTotalMarks = roundMarks(paper.totalQuestionMarks - current.marks + nextMarks);
        if (nextTotalMarks > roundMarks(paper.maxMarks)) throw marksLimitFailure();
        const paperUpdate = await QuestionPaperModel.updateOne({
          _id: paper._id,
          ...baseTenant(scope),
          status: 'draft',
          totalQuestionMarks: paper.totalQuestionMarks,
          __v: paper.__v,
          ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
        }, {
          $set: { totalQuestionMarks: nextTotalMarks },
          $inc: { __v: 1 },
        }, { session }).exec();
        if (paperUpdate.modifiedCount !== 1) throw transactionConflict();

        const values: Record<string, unknown> = { ...input };
        if (input.text !== undefined) values.text = input.text.trim();
        if (input.expectedAnswer !== undefined) values.expectedAnswer = input.expectedAnswer?.trim() || null;
        const updated = await QuestionModel.findOneAndUpdate(questionFilter, { $set: values }, {
          returnDocument: 'after',
          runValidators: true,
          session,
        }).exec();
        if (!updated) throw transactionConflict();
        return toQuestion(updated);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateWriteFailure();
      throw error;
    }
  }

  async deleteQuestion(
    questionPaperId: string,
    questionId: string,
    scope: AcademicScope,
  ): Promise<'deleted' | 'missing' | 'conflict'> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return 'missing';
    return mongoose.connection.transaction(async (session) => {
      const paper = await QuestionPaperModel.findOne(paperQuery(questionPaperId, scope, true)).session(session).exec();
      if (!paper) return 'missing';
      const filter = {
        _id: oid(questionId),
        questionPaperId: paper._id,
        ...baseTenant(scope),
        ...questionOwner(scope),
      };
      const question = await QuestionModel.findOne(filter).session(session).exec();
      if (!question) return 'missing';
      const nextTotalMarks = roundMarks(paper.totalQuestionMarks - question.marks);
      const paperUpdate = await QuestionPaperModel.updateOne({
        _id: paper._id,
        ...baseTenant(scope),
        status: 'draft',
        totalQuestionMarks: { $eq: paper.totalQuestionMarks, $gte: question.marks },
        questionCount: { $eq: paper.questionCount, $gt: 0 },
        __v: paper.__v,
        ...(scope.role === 'teacher' ? { createdBy: oid(scope.actorId) } : {}),
      }, {
        $set: { totalQuestionMarks: nextTotalMarks },
        $inc: { questionCount: -1, __v: 1 },
      }, { session }).exec();
      if (paperUpdate.modifiedCount !== 1) throw transactionConflict();
      const removed = await QuestionModel.deleteOne(filter, { session }).exec();
      return removed.deletedCount === 1 ? 'deleted' : 'conflict';
    });
  }
}

export function normalizeName(value: string): string {
  return value.trim().normalize('NFKC').toLowerCase();
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === 11000;
}
