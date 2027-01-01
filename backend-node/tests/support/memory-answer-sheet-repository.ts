import { Types } from 'mongoose';
import { normalizeRoll } from '../../src/answer-sheets/mongoose-repository.js';
import type {
  AnswerSheetCreateInput,
  AnswerSheetListFilter,
  AnswerSheetRecord,
  AnswerSheetRepository,
  AnswerSheetScope,
  AnswerSheetUpdateInput,
  UploadTarget,
} from '../../src/answer-sheets/types.js';
import { AppError } from '../../src/middleware/app-error.js';
import type { MemoryAcademicRepository } from './memory-academic-repository.js';

const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);

export class MemoryAnswerSheetRepository implements AnswerSheetRepository {
  readonly sheets = new Map<string, AnswerSheetRecord & { normalizedStudentRoll: string | null }>();
  failNextCreate = false;
  evaluationRepository?: { jobs: Map<string, unknown>; results: Map<string, unknown> };

  constructor(private readonly academicRepo: MemoryAcademicRepository) {}

  async verifyUploadTarget(
    scope: AnswerSheetScope,
    examId: string,
    questionPaperId: string,
  ): Promise<UploadTarget | null> {
    if (!isValidId(scope.institutionId) || !isValidId(examId) || !isValidId(questionPaperId)) {
      return null;
    }
    const academicScope = {
      institutionId: scope.institutionId,
      actorId: scope.actorId,
      role: scope.role,
    };
    const exam = await this.academicRepo.getExam(examId, academicScope, false);
    const paper = await this.academicRepo.getQuestionPaper(questionPaperId, academicScope, false);
    if (!exam || exam.status === 'cancelled' || !paper || paper.examId !== exam.id) {
      return null;
    }
    return {
      examId: exam.id,
      questionPaperId: paper.id,
      subjectId: paper.subjectId,
    };
  }

  async hasDuplicateRoll(
    institutionId: string,
    questionPaperId: string,
    normalizedRoll: string,
  ): Promise<boolean> {
    return [...this.sheets.values()].some((s) =>
      s.institutionId === institutionId
      && s.questionPaperId === questionPaperId
      && s.normalizedStudentRoll === normalizedRoll,
    );
  }

  async create(scope: AnswerSheetScope, input: AnswerSheetCreateInput): Promise<AnswerSheetRecord> {
    if (this.failNextCreate) {
      this.failNextCreate = false;
      throw new Error('Simulated database failure after upload');
    }

    const normalizedStudentRoll = normalizeRoll(input.studentRoll);
    if (normalizedStudentRoll && await this.hasDuplicateRoll(scope.institutionId, input.questionPaperId, normalizedStudentRoll)) {
      throw new AppError(409, 'DUPLICATE_SUBMISSION', 'An answer sheet for this student roll already exists for this paper');
    }

    const now = new Date();
    const record: AnswerSheetRecord & { normalizedStudentRoll: string | null } = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      examId: input.examId,
      questionPaperId: input.questionPaperId,
      subjectId: input.subjectId,
      teacherId: scope.actorId,
      studentName: input.studentName.trim(),
      studentRoll: input.studentRoll?.trim() || null,
      normalizedStudentRoll,
      submissionStatus: 'uploaded',
      processingError: null,
      storage: input.storage,
      createdAt: now,
      updatedAt: now,
    };
    this.sheets.set(record.id, record);
    return stripInternal(record);
  }

  async list(scope: AnswerSheetScope, filter: AnswerSheetListFilter = {}): Promise<AnswerSheetRecord[]> {
    return [...this.sheets.values()]
      .filter((s) => {
        if (s.institutionId !== scope.institutionId) return false;
        if (scope.role === 'teacher' && s.teacherId !== scope.actorId) return false;
        if (filter.examId && s.examId !== filter.examId) return false;
        if (filter.questionPaperId && s.questionPaperId !== filter.questionPaperId) return false;
        if (filter.submissionStatus && s.submissionStatus !== filter.submissionStatus) return false;
        return true;
      })
      .map(stripInternal);
  }

  async getById(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    const sheet = this.sheets.get(id);
    if (!sheet || sheet.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && sheet.teacherId !== scope.actorId) return null;
    return stripInternal(sheet);
  }

  async update(
    id: string,
    scope: AnswerSheetScope,
    input: AnswerSheetUpdateInput,
  ): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    const current = this.sheets.get(id);
    if (!current || current.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && current.teacherId !== scope.actorId) return null;

    const nextRoll = input.studentRoll !== undefined ? (input.studentRoll?.trim() || null) : current.studentRoll;
    const nextNormalizedRoll = input.studentRoll !== undefined
      ? normalizeRoll(input.studentRoll)
      : current.normalizedStudentRoll;

    if (nextNormalizedRoll && [...this.sheets.values()].some((s) =>
      s.id !== id
      && s.institutionId === scope.institutionId
      && s.questionPaperId === current.questionPaperId
      && s.normalizedStudentRoll === nextNormalizedRoll,
    )) {
      throw new AppError(409, 'DUPLICATE_SUBMISSION', 'An answer sheet for this student roll already exists for this paper');
    }

    const updated: AnswerSheetRecord & { normalizedStudentRoll: string | null } = {
      ...current,
      studentName: input.studentName !== undefined ? input.studentName.trim() : current.studentName,
      studentRoll: nextRoll,
      normalizedStudentRoll: nextNormalizedRoll,
      submissionStatus: current.submissionStatus,
      processingError: current.processingError,
      updatedAt: new Date(),
    };
    this.sheets.set(id, updated);
    return stripInternal(updated);
  }

  async delete(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null> {
    if (!isValidId(id)) return null;
    const current = this.sheets.get(id);
    if (!current || current.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && current.teacherId !== scope.actorId) return null;
    if (current.submissionStatus === 'processing') {
      throw new AppError(409, 'ANSWER_SHEET_PROCESSING', 'Cannot delete an answer sheet while an evaluation is pending or in progress');
    }
    if (this.evaluationRepository) {
      for (const [jobId, job] of this.evaluationRepository.jobs) {
        if ((job as { answerSheetId?: string }).answerSheetId === id) {
          this.evaluationRepository.jobs.delete(jobId);
        }
      }
      for (const [resultId, result] of this.evaluationRepository.results) {
        if ((result as { answerSheetId?: string }).answerSheetId === id) {
          this.evaluationRepository.results.delete(resultId);
        }
      }
    }
    this.sheets.delete(id);
    return stripInternal(current);
  }
}

function stripInternal(record: AnswerSheetRecord & { normalizedStudentRoll?: string | null }): AnswerSheetRecord {
  const { normalizedStudentRoll: _ignored, ...rest } = record;
  return rest;
}
