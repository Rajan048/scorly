import { Types } from 'mongoose';
import type {
  EvaluationContext,
  EvaluationJobListFilter,
  EvaluationJobRecord,
  EvaluationRepository,
  EvaluationResultListFilter,
  EvaluationResultRecord,
  EvaluationScope,
  QuestionResultRecord,
} from '../../src/evaluations/types.js';
import { AppError } from '../../src/middleware/app-error.js';
import type { MemoryAcademicRepository } from './memory-academic-repository.js';
import type { MemoryAnswerSheetRepository } from './memory-answer-sheet-repository.js';

const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);

export class MemoryEvaluationRepository implements EvaluationRepository {
  readonly jobs = new Map<string, EvaluationJobRecord>();
  readonly results = new Map<string, EvaluationResultRecord>();

  constructor(
    private readonly academicRepo: MemoryAcademicRepository,
    private readonly sheetRepo: MemoryAnswerSheetRepository,
  ) {}

  async loadEvaluationContext(scope: EvaluationScope, answerSheetId: string): Promise<EvaluationContext | null> {
    if (!isValidId(scope.institutionId) || !isValidId(answerSheetId)) return null;
    const sheet = await this.sheetRepo.getById(answerSheetId, {
      institutionId: scope.institutionId,
      actorId: scope.actorId,
      role: scope.role,
    });
    if (!sheet) return null;

    const questions = [...this.academicRepo.questions.values()]
      .filter((q) => q.institutionId === scope.institutionId && q.questionPaperId === sheet.questionPaperId)
      .sort((a, b) => a.order - b.order);

    return {
      institutionId: sheet.institutionId,
      answerSheetId: sheet.id,
      examId: sheet.examId,
      questionPaperId: sheet.questionPaperId,
      teacherId: sheet.teacherId,
      studentName: sheet.studentName,
      studentRoll: sheet.studentRoll,
      storage: {
        publicId: sheet.storage.publicId,
        resourceType: sheet.storage.resourceType,
        deliveryType: sheet.storage.deliveryType,
        format: sheet.storage.format,
      },
      questions: questions.map((q) => ({
        id: q.id,
        order: q.order,
        text: q.text,
        marks: q.marks,
        expectedAnswer: q.expectedAnswer,
      })),
    };
  }

  async loadContextByJob(jobId: string, institutionId: string): Promise<EvaluationContext | null> {
    const job = this.jobs.get(jobId);
    if (!job || job.institutionId !== institutionId) return null;
    return this.loadEvaluationContext(
      { institutionId, actorId: job.teacherId, role: 'institution_admin' },
      job.answerSheetId,
    );
  }

  async createOrReuseJob(
    scope: EvaluationScope,
    context: EvaluationContext,
    input: { idempotencyKey: string | null; maxAttempts: number },
  ): Promise<{ job: EvaluationJobRecord; created: boolean }> {
    if (input.idempotencyKey) {
      const existingByKey = [...this.jobs.values()].find((j) =>
        j.institutionId === scope.institutionId
        && j.teacherId === context.teacherId
        && j.idempotencyKey === input.idempotencyKey,
      );
      if (existingByKey) {
        if (existingByKey.answerSheetId !== context.answerSheetId) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key already used for a different answer sheet');
        }
        return { job: existingByKey, created: false };
      }
    }

    const existingForSheet = [...this.jobs.values()].find((j) =>
      j.institutionId === scope.institutionId
      && j.answerSheetId === context.answerSheetId
      && ['pending', 'processing', 'completed'].includes(j.status),
    );
    if (existingForSheet) {
      throw new AppError(409, 'DUPLICATE_EVALUATION', 'An evaluation job already exists for this answer sheet');
    }

    const now = new Date();
    const job: EvaluationJobRecord = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      answerSheetId: context.answerSheetId,
      examId: context.examId,
      questionPaperId: context.questionPaperId,
      teacherId: context.teacherId,
      status: 'pending',
      idempotencyKey: input.idempotencyKey,
      attemptCount: 0,
      maxAttempts: input.maxAttempts,
      lastErrorCode: null,
      lastErrorMessage: null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    return { job, created: true };
  }

  async claimJobForProcessing(input: {
    jobId: string;
    allowProcessingRecovery?: boolean;
    leaseOwner: string;
    leaseDurationMs: number;
  }): Promise<EvaluationJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job) return null;
    const allowed = input.allowProcessingRecovery ? ['pending', 'processing'] : ['pending'];
    if (!allowed.includes(job.status) || job.attemptCount >= job.maxAttempts) {
      return null;
    }
    if (job.status === 'processing' && !input.allowProcessingRecovery) {
      if (job.leaseExpiresAt && job.leaseExpiresAt.getTime() > Date.now()) return null;
    }
    if (job.status === 'processing' && input.allowProcessingRecovery
      && job.leaseExpiresAt && job.leaseExpiresAt.getTime() > Date.now()) {
      return null;
    }
    const updated: EvaluationJobRecord = {
      ...job,
      status: 'processing',
      attemptCount: job.attemptCount + 1,
      startedAt: new Date(),
      leaseOwner: input.leaseOwner,
      leaseExpiresAt: new Date(Date.now() + input.leaseDurationMs),
      updatedAt: new Date(),
    };
    this.jobs.set(input.jobId, updated);
    const sheet = this.sheetRepo.sheets.get(job.answerSheetId);
    if (sheet) {
      sheet.submissionStatus = 'processing';
      sheet.processingError = null;
    }
    return updated;
  }

  async completeJobAndPersistResult(input: {
    jobId: string;
    context: EvaluationContext;
    questionResults: QuestionResultRecord[];
    totalMarksObtained: number;
    maxTotalMarks: number;
    attemptCount: number;
    durationMs: number;
    leaseOwner?: string | null;
  }): Promise<EvaluationResultRecord> {
    const jobBefore = this.jobs.get(input.jobId);
    if (jobBefore?.status === 'processing'
      && jobBefore.leaseOwner
      && input.leaseOwner
      && jobBefore.leaseOwner !== input.leaseOwner) {
      throw Object.assign(new Error('Evaluation lease lost'), { code: 'EVALUATION_LEASE_LOST' });
    }

    const existing = [...this.results.values()].find((r) =>
      r.institutionId === input.context.institutionId && r.answerSheetId === input.context.answerSheetId,
    );
    let result = existing;
    if (!result) {
      const now = new Date();
      result = {
        id: new Types.ObjectId().toString(),
        institutionId: input.context.institutionId,
        jobId: input.jobId,
        answerSheetId: input.context.answerSheetId,
        examId: input.context.examId,
        questionPaperId: input.context.questionPaperId,
        teacherId: input.context.teacherId,
        studentName: input.context.studentName,
        studentRoll: input.context.studentRoll,
        questionResults: input.questionResults,
        totalMarksObtained: input.totalMarksObtained,
        maxTotalMarks: input.maxTotalMarks,
        processingMetadata: {
          attemptCount: input.attemptCount,
          durationMs: input.durationMs,
          evaluatedAt: now,
        },
        createdAt: now,
        updatedAt: now,
      };
      this.results.set(result.id, result);
    } else {
      const now = new Date();
      result = {
        ...result,
        questionResults: input.questionResults,
        totalMarksObtained: input.totalMarksObtained,
        maxTotalMarks: input.maxTotalMarks,
        processingMetadata: {
          attemptCount: input.attemptCount,
          durationMs: input.durationMs,
          evaluatedAt: now,
        },
        updatedAt: now,
      };
      this.results.set(result.id, result);
    }

    const job = this.jobs.get(input.jobId);
    if (job) {
      this.jobs.set(input.jobId, {
        ...job,
        status: 'completed',
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: new Date(),
      });
    }
    const sheet = this.sheetRepo.sheets.get(input.context.answerSheetId);
    if (sheet) {
      sheet.submissionStatus = 'processed';
      sheet.processingError = null;
    }

    return result;
  }

  async recordJobAttemptFailure(input: {
    jobId: string;
    institutionId: string;
    answerSheetId: string;
    errorCode: string;
    errorMessage: string;
    retryable: boolean;
  }): Promise<EvaluationJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job || job.institutionId !== input.institutionId) return null;

    const canRetry = input.retryable && job.attemptCount < job.maxAttempts;
    const updated: EvaluationJobRecord = {
      ...job,
      status: canRetry ? 'pending' : 'failed',
      lastErrorCode: input.errorCode,
      lastErrorMessage: input.errorMessage,
      completedAt: canRetry ? null : new Date(),
      updatedAt: new Date(),
    };
    this.jobs.set(job.id, updated);

    if (!canRetry) {
      const sheet = this.sheetRepo.sheets.get(input.answerSheetId);
      if (sheet) {
        sheet.submissionStatus = 'failed';
        sheet.processingError = input.errorMessage;
      }
    }

    return updated;
  }

  async listRecoverableJobs(): Promise<EvaluationJobRecord[]> {
    return [...this.jobs.values()].filter((j) => {
      if (j.status === 'pending') return true;
      if (j.status !== 'processing') return false;
      return !j.leaseExpiresAt || j.leaseExpiresAt.getTime() <= Date.now();
    });
  }

  async listJobs(scope: EvaluationScope, filter: EvaluationJobListFilter = {}): Promise<EvaluationJobRecord[]> {
    return [...this.jobs.values()].filter((j) => {
      if (j.institutionId !== scope.institutionId) return false;
      if (scope.role === 'teacher' && j.teacherId !== scope.actorId) return false;
      if (filter.answerSheetId && j.answerSheetId !== filter.answerSheetId) return false;
      if (filter.questionPaperId && j.questionPaperId !== filter.questionPaperId) return false;
      if (filter.status && j.status !== filter.status) return false;
      return true;
    });
  }

  async getJob(id: string, scope: EvaluationScope): Promise<EvaluationJobRecord | null> {
    if (!isValidId(id)) return null;
    const job = this.jobs.get(id);
    if (!job || job.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && job.teacherId !== scope.actorId) return null;
    return job;
  }

  async listResults(scope: EvaluationScope, filter: EvaluationResultListFilter = {}): Promise<EvaluationResultRecord[]> {
    return [...this.results.values()].filter((r) => {
      if (r.institutionId !== scope.institutionId) return false;
      if (scope.role === 'teacher' && r.teacherId !== scope.actorId) return false;
      if (filter.examId && r.examId !== filter.examId) return false;
      if (filter.questionPaperId && r.questionPaperId !== filter.questionPaperId) return false;
      return true;
    });
  }

  async getResult(id: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null> {
    if (!isValidId(id)) return null;
    const result = this.results.get(id);
    if (!result || result.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && result.teacherId !== scope.actorId) return null;
    return result;
  }

  async getResultByAnswerSheet(answerSheetId: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null> {
    if (!isValidId(answerSheetId)) return null;
    const result = [...this.results.values()].find((r) =>
      r.answerSheetId === answerSheetId && r.institutionId === scope.institutionId,
    );
    if (!result) return null;
    if (scope.role === 'teacher' && result.teacherId !== scope.actorId) return null;
    return result;
  }
}
