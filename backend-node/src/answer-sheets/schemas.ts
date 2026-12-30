import { z } from 'zod';
import { objectIdSchema } from '../academic/schemas.js';
import { SUBMISSION_STATUSES } from '../models/answer-sheet.js';

export const answerSheetIdParamsSchema = z.object({ answerSheetId: objectIdSchema }).passthrough();

export const answerSheetUploadBodySchema = z.object({
  examId: objectIdSchema,
  questionPaperId: objectIdSchema,
  studentName: z.string().trim().min(1).max(160),
  studentRoll: z.string().trim().min(1).max(64).nullable().optional(),
}).strict();

export const answerSheetListQuerySchema = z.object({
  examId: objectIdSchema.optional(),
  questionPaperId: objectIdSchema.optional(),
  submissionStatus: z.enum(SUBMISSION_STATUSES).optional(),
}).strict();

export const answerSheetUpdateSchema = z.object({
  studentName: z.string().trim().min(1).max(160).optional(),
  studentRoll: z.string().trim().min(1).max(64).nullable().optional(),
  submissionStatus: z.enum(SUBMISSION_STATUSES).optional(),
  processingError: z.string().trim().max(1000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');

export type AnswerSheetUploadBody = z.infer<typeof answerSheetUploadBodySchema>;
export type AnswerSheetListQuery = z.infer<typeof answerSheetListQuerySchema>;
export type AnswerSheetUpdateBody = z.infer<typeof answerSheetUpdateSchema>;
