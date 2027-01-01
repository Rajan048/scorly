import type { UserRole } from '../models/user.js';
import type { EvaluationJobStatus } from '../models/evaluation-job.js';
import type { CloudinaryDeliveryType } from '../models/answer-sheet.js';

export interface EvaluationScope {
  institutionId: string;
  actorId: string;
  role: UserRole;
}

export interface EvaluationQuestionContext {
  id: string;
  order: number;
  text: string;
  marks: number;
  expectedAnswer: string | null;
}

export interface EvaluationContext {
  institutionId: string;
  answerSheetId: string;
  examId: string;
  questionPaperId: string;
  teacherId: string;
  studentName: string;
  studentRoll: string | null;
  storage: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
    format: string;
  };
  questions: EvaluationQuestionContext[];
}

export interface EvaluationJobRecord {
  id: string;
  institutionId: string;
  answerSheetId: string;
  examId: string;
  questionPaperId: string;
  teacherId: string;
  status: EvaluationJobStatus;
  idempotencyKey: string | null;
  attemptCount: number;
  maxAttempts: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuestionResultRecord {
  questionId: string;
  order: number;
  maxMarks: number;
  marksObtained: number;
  similarityScore: number;
  extractedAnswer: string;
}

export interface EvaluationResultRecord {
  id: string;
  institutionId: string;
  jobId: string;
  answerSheetId: string;
  examId: string;
  questionPaperId: string;
  teacherId: string;
  studentName: string;
  studentRoll: string | null;
  questionResults: QuestionResultRecord[];
  totalMarksObtained: number;
  maxTotalMarks: number;
  processingMetadata: {
    attemptCount: number;
    durationMs: number;
    evaluatedAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface EvaluationJobListFilter {
  answerSheetId?: string;
  questionPaperId?: string;
  status?: EvaluationJobStatus;
}

export interface EvaluationResultListFilter {
  examId?: string;
  questionPaperId?: string;
}

export interface EvaluationRepository {
  loadEvaluationContext(scope: EvaluationScope, answerSheetId: string): Promise<EvaluationContext | null>;
  loadContextByJob(jobId: string, institutionId: string): Promise<EvaluationContext | null>;
  createOrReuseJob(
    scope: EvaluationScope,
    context: EvaluationContext,
    input: { idempotencyKey: string | null; maxAttempts: number },
  ): Promise<{ job: EvaluationJobRecord; created: boolean }>;
  claimJobForProcessing(input: {
    jobId: string;
    allowProcessingRecovery?: boolean;
    leaseOwner: string;
    leaseDurationMs: number;
  }): Promise<EvaluationJobRecord | null>;
  completeJobAndPersistResult(input: {
    jobId: string;
    context: EvaluationContext;
    questionResults: QuestionResultRecord[];
    totalMarksObtained: number;
    maxTotalMarks: number;
    attemptCount: number;
    durationMs: number;
    leaseOwner?: string | null;
  }): Promise<EvaluationResultRecord>;
  recordJobAttemptFailure(input: {
    jobId: string;
    institutionId: string;
    answerSheetId: string;
    errorCode: string;
    errorMessage: string;
    retryable: boolean;
    leaseOwner?: string | null;
  }): Promise<EvaluationJobRecord | null>;
  listRecoverableJobs(now?: Date): Promise<EvaluationJobRecord[]>;
  listJobs(scope: EvaluationScope, filter?: EvaluationJobListFilter): Promise<EvaluationJobRecord[]>;
  getJob(id: string, scope: EvaluationScope): Promise<EvaluationJobRecord | null>;
  listResults(scope: EvaluationScope, filter?: EvaluationResultListFilter): Promise<EvaluationResultRecord[]>;
  getResult(id: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null>;
  getResultByAnswerSheet(answerSheetId: string, scope: EvaluationScope): Promise<EvaluationResultRecord | null>;
}
