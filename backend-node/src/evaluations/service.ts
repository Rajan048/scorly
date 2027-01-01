import { randomUUID } from 'node:crypto';
import type { DocumentStorageProvider } from '../answer-sheets/cloudinary-storage.js';
import type { AuthPrincipal } from '../auth/types.js';
import { config } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/app-error.js';
import { EvaluationClientError, type AiEvaluationClient } from './fastapi-client.js';
import type {
  EvaluationJobListFilter,
  EvaluationJobRecord,
  EvaluationRepository,
  EvaluationResultListFilter,
  EvaluationResultRecord,
  EvaluationScope,
  QuestionResultRecord,
} from './types.js';

export class EvaluationService {
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly workerId: string;
  private readonly leaseDurationMs: number;

  constructor(
    private readonly repository: EvaluationRepository,
    private readonly storage: DocumentStorageProvider,
    private readonly aiClient: AiEvaluationClient,
    private readonly maxAttempts: number = config.evaluationMaxRetries + 1,
    options: { workerId?: string; leaseDurationMs?: number } = {},
  ) {
    this.workerId = options.workerId ?? randomUUID();
    this.leaseDurationMs = options.leaseDurationMs ?? config.evaluationRequestTimeoutMs + 30_000;
  }

  async submitEvaluation(
    principal: AuthPrincipal,
    input: { answerSheetId: string; idempotencyKey?: string | null; requestId?: string },
  ): Promise<{ job: EvaluationJobRecord; reused: boolean }> {
    const scope = this.requireInstitutionScope(principal);
    const context = await this.repository.loadEvaluationContext(scope, input.answerSheetId);
    if (!context) {
      throw new AppError(404, 'ANSWER_SHEET_NOT_FOUND', 'Answer sheet not found');
    }
    if (context.questions.length === 0) {
      throw new AppError(409, 'PAPER_HAS_NO_QUESTIONS', 'Cannot evaluate an answer sheet for a paper without questions');
    }

    const { job, created } = await this.repository.createOrReuseJob(scope, context, {
      idempotencyKey: input.idempotencyKey ?? null,
      maxAttempts: this.maxAttempts,
    });

    if (created || job.status === 'pending') {
      this.dispatchJob(job.id, false, input.requestId);
    }

    return { job, reused: !created };
  }

  async recoverInterruptedJobs(): Promise<number> {
    const jobs = await this.repository.listRecoverableJobs();
    for (const job of jobs) {
      this.dispatchJob(job.id, true);
    }
    return jobs.length;
  }

  async waitForIdle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight.values()]);
    }
  }

  async listJobs(
    principal: AuthPrincipal,
    filter: EvaluationJobListFilter = {},
    targetInstitutionId?: string,
  ): Promise<EvaluationJobRecord[]> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    return this.repository.listJobs(scope, filter);
  }

  async getJob(
    principal: AuthPrincipal,
    jobId: string,
    targetInstitutionId?: string,
  ): Promise<EvaluationJobRecord> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    const job = await this.repository.getJob(jobId, scope);
    if (!job) {
      throw new AppError(404, 'EVALUATION_JOB_NOT_FOUND', 'Evaluation job not found');
    }
    return job;
  }

  async listResults(
    principal: AuthPrincipal,
    filter: EvaluationResultListFilter = {},
    targetInstitutionId?: string,
  ): Promise<EvaluationResultRecord[]> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    return this.repository.listResults(scope, filter);
  }

  async getResult(
    principal: AuthPrincipal,
    resultId: string,
    targetInstitutionId?: string,
  ): Promise<EvaluationResultRecord> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    const result = await this.repository.getResult(resultId, scope);
    if (!result) {
      throw new AppError(404, 'EVALUATION_RESULT_NOT_FOUND', 'Evaluation result not found');
    }
    return result;
  }

  async getResultByAnswerSheet(
    principal: AuthPrincipal,
    answerSheetId: string,
    targetInstitutionId?: string,
  ): Promise<EvaluationResultRecord> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    const result = await this.repository.getResultByAnswerSheet(answerSheetId, scope);
    if (!result) {
      throw new AppError(404, 'EVALUATION_RESULT_NOT_FOUND', 'Evaluation result not found');
    }
    return result;
  }

  private dispatchJob(jobId: string, allowProcessingRecovery: boolean, requestId?: string): void {
    if (this.inFlight.has(jobId)) return;
    const promise = this.processJob(jobId, allowProcessingRecovery, requestId)
      .catch((error) => {
        logger.error({ err: error, jobId }, 'Unhandled error in evaluation job runner');
      })
      .finally(() => {
        this.inFlight.delete(jobId);
      });
    this.inFlight.set(jobId, promise);
  }

  private async processJob(
    jobId: string,
    allowProcessingRecovery: boolean,
    requestId?: string,
  ): Promise<void> {
    let claimed: EvaluationJobRecord | null;
    try {
      claimed = await this.repository.claimJobForProcessing({
        jobId,
        allowProcessingRecovery,
        leaseOwner: this.workerId,
        leaseDurationMs: this.leaseDurationMs,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'ANSWER_SHEET_NOT_FOUND') return;
      throw error;
    }
    if (!claimed || claimed.leaseOwner !== this.workerId) return;

    const startedAtMs = Date.now();
    const context = await this.repository.loadContextByJob(claimed.id, claimed.institutionId);
    if (!context || context.questions.length === 0) {
      await this.repository.recordJobAttemptFailure({
        jobId: claimed.id,
        institutionId: claimed.institutionId,
        answerSheetId: claimed.answerSheetId,
        errorCode: 'EVALUATION_CONTEXT_MISSING',
        errorMessage: 'Answer sheet or question paper is no longer available',
        retryable: false,
        leaseOwner: claimed.leaseOwner,
      });
      return;
    }

    try {
      const documentUrl = this.storage.generateSignedDownloadUrl({
        publicId: context.storage.publicId,
        resourceType: context.storage.resourceType,
        deliveryType: context.storage.deliveryType,
        format: context.storage.format,
      });

      const aiOutput = await this.aiClient.evaluate({
        documentUrl,
        format: context.storage.format,
        questions: context.questions,
        ...(requestId ? { requestId } : {}),
      });

      const questionResults: QuestionResultRecord[] = [];
      let totalMarksObtained = 0;
      let maxTotalMarks = 0;

      for (const question of context.questions) {
        const rawMark = aiOutput.marks[question.id];
        const rawSim = aiOutput.similarityScores[question.id];
        if (typeof rawMark !== 'number' || !Number.isFinite(rawMark) || rawMark < 0 || rawMark > question.marks + 0.01) {
          throw new EvaluationClientError('INVALID_AI_RESPONSE', 'AI evaluation marks are out of bounds', false);
        }
        if (typeof rawSim !== 'number' || !Number.isFinite(rawSim) || rawSim < 0 || rawSim > 1) {
          throw new EvaluationClientError('INVALID_AI_RESPONSE', 'AI similarity score is out of bounds', false);
        }

        const clampedMark = Math.round(Math.min(rawMark, question.marks) * 100) / 100;
        const clampedSim = Math.round(rawSim * 10000) / 10000;
        totalMarksObtained += clampedMark;
        maxTotalMarks += question.marks;

        questionResults.push({
          questionId: question.id,
          order: question.order,
          maxMarks: question.marks,
          marksObtained: clampedMark,
          similarityScore: clampedSim,
          extractedAnswer: String(aiOutput.answers[question.id] ?? ''),
        });
      }

      await this.repository.completeJobAndPersistResult({
        jobId: claimed.id,
        context,
        questionResults,
        totalMarksObtained: Math.round(totalMarksObtained * 100) / 100,
        maxTotalMarks: Math.round(maxTotalMarks * 100) / 100,
        attemptCount: claimed.attemptCount,
        durationMs: Math.max(0, Date.now() - startedAtMs),
        leaseOwner: claimed.leaseOwner,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'EVALUATION_LEASE_LOST') return;

      const classified = error instanceof EvaluationClientError
        ? error
        : new EvaluationClientError('EVALUATION_FAILED', 'AI evaluation failed', false);

      const updated = await this.repository.recordJobAttemptFailure({
        jobId: claimed.id,
        institutionId: claimed.institutionId,
        answerSheetId: claimed.answerSheetId,
        errorCode: classified.code,
        errorMessage: classified.message,
        retryable: classified.retryable,
        leaseOwner: claimed.leaseOwner,
      });

      if (updated && updated.status === 'pending') {
        this.inFlight.delete(jobId);
        this.dispatchJob(jobId, false, requestId);
      }
    }
  }

  private requireInstitutionScope(principal: AuthPrincipal): EvaluationScope {
    if ((principal.role !== 'institution_admin' && principal.role !== 'teacher') || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Institution-scoped evaluation access required');
    }
    return {
      institutionId: principal.institutionId,
      actorId: principal.userId,
      role: principal.role,
    };
  }

  private resolveReadScope(principal: AuthPrincipal, targetInstitutionId?: string): EvaluationScope {
    if (principal.role === 'platform_super_admin') {
      if (!targetInstitutionId) {
        throw new AppError(403, 'FORBIDDEN', 'Institution-scoped evaluation access required');
      }
      return {
        institutionId: targetInstitutionId,
        actorId: principal.userId,
        role: principal.role,
      };
    }
    return this.requireInstitutionScope(principal);
  }
}
