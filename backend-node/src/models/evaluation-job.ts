import { model, Schema, Types } from 'mongoose';

export const EVALUATION_JOB_STATUSES = ['pending', 'processing', 'completed', 'failed'] as const;
export type EvaluationJobStatus = (typeof EVALUATION_JOB_STATUSES)[number];

export interface EvaluationJobFields {
  institutionId: Types.ObjectId;
  answerSheetId: Types.ObjectId;
  examId: Types.ObjectId;
  questionPaperId: Types.ObjectId;
  teacherId: Types.ObjectId;
  status: EvaluationJobStatus;
  idempotencyKey?: string | null;
  attemptCount: number;
  maxAttempts: number;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  leaseOwner?: string | null;
  leaseExpiresAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const evaluationJobSchema = new Schema<EvaluationJobFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  answerSheetId: { type: Schema.Types.ObjectId, ref: 'NodeAnswerSheet', required: true },
  examId: { type: Schema.Types.ObjectId, ref: 'NodeExam', required: true },
  questionPaperId: { type: Schema.Types.ObjectId, ref: 'NodeQuestionPaper', required: true },
  teacherId: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
  status: { type: String, enum: EVALUATION_JOB_STATUSES, default: 'pending', required: true },
  idempotencyKey: { type: String, trim: true, maxlength: 128, default: null },
  attemptCount: { type: Number, required: true, min: 0, default: 0 },
  maxAttempts: { type: Number, required: true, min: 1, max: 10, default: 3 },
  lastErrorCode: { type: String, trim: true, maxlength: 64, default: null },
  lastErrorMessage: { type: String, trim: true, maxlength: 500, default: null },
  leaseOwner: { type: String, trim: true, maxlength: 64, default: null },
  leaseExpiresAt: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
}, {
  collection: 'node_evaluation_jobs',
  timestamps: true,
  strict: 'throw',
});

evaluationJobSchema.index(
  { institutionId: 1, answerSheetId: 1 },
  {
    unique: true,
    name: 'uniq_node_eval_job_active_or_completed_sheet',
    partialFilterExpression: { status: { $in: ['pending', 'processing', 'completed'] } },
  },
);
evaluationJobSchema.index(
  { institutionId: 1, teacherId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: 'uniq_node_eval_job_tenant_teacher_idempotency',
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
evaluationJobSchema.index(
  { status: 1, updatedAt: 1 },
  { name: 'node_eval_job_recovery_status' },
);
evaluationJobSchema.index(
  { status: 1, leaseExpiresAt: 1 },
  { name: 'node_eval_job_lease_recovery' },
);
evaluationJobSchema.index(
  { institutionId: 1, teacherId: 1, status: 1 },
  { name: 'node_eval_job_tenant_teacher_status' },
);

export const EvaluationJobModel = model<EvaluationJobFields>(
  'NodeEvaluationJob',
  evaluationJobSchema,
  'node_evaluation_jobs',
);
