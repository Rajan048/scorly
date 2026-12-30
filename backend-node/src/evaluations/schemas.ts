import { z } from 'zod';
import { objectIdSchema } from '../academic/schemas.js';
import { EVALUATION_JOB_STATUSES } from '../models/evaluation-job.js';

export const jobIdParamsSchema = z.object({ jobId: objectIdSchema }).passthrough();
export const resultIdParamsSchema = z.object({ resultId: objectIdSchema }).passthrough();
export const sheetIdParamsSchema = z.object({ answerSheetId: objectIdSchema }).passthrough();

export const submitEvaluationBodySchema = z.object({
  answerSheetId: objectIdSchema,
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
}).strict();

export const evaluationJobListQuerySchema = z.object({
  answerSheetId: objectIdSchema.optional(),
  questionPaperId: objectIdSchema.optional(),
  status: z.enum(EVALUATION_JOB_STATUSES).optional(),
}).strict();

export const evaluationResultListQuerySchema = z.object({
  examId: objectIdSchema.optional(),
  questionPaperId: objectIdSchema.optional(),
}).strict();

export type SubmitEvaluationBody = z.infer<typeof submitEvaluationBodySchema>;
export type EvaluationJobListQuery = z.infer<typeof evaluationJobListQuerySchema>;
export type EvaluationResultListQuery = z.infer<typeof evaluationResultListQuerySchema>;
