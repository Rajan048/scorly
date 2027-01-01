import { z } from 'zod';
import { EXAM_STATUSES, QUESTION_PAPER_STATUSES, QUESTION_TYPES } from './types.js';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');
const nonEmptyUpdate = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) => schema.refine(
  (value) => Object.keys(value).length > 0,
  'At least one field must be provided',
);

export const institutionIdParamsSchema = z.object({ institutionId: objectIdSchema }).passthrough();
export const subjectIdParamsSchema = z.object({ subjectId: objectIdSchema }).passthrough();
export const examIdParamsSchema = z.object({ examId: objectIdSchema }).passthrough();
export const paperIdParamsSchema = z.object({ paperId: objectIdSchema }).passthrough();
export const questionIdParamsSchema = z.object({ questionId: objectIdSchema }).passthrough();

export const institutionProfileUpdateSchema = nonEmptyUpdate(z.object({
  name: z.string().trim().min(2).max(160).optional(),
  slug: z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  contactEmail: z.string().trim().email().transform((value) => value.toLowerCase()).nullable().optional(),
}).strict());

export const subjectCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().max(32).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
}).strict();

export const subjectUpdateSchema = nonEmptyUpdate(z.object({
  name: z.string().trim().min(2).max(120).optional(),
  code: z.string().trim().max(32).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
}).strict());

const dateSchema = z.string().datetime({ offset: true }).transform((value) => new Date(value));
export const marksSchema = z.number().finite().positive().max(100000)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8, 'Marks may have at most two decimal places')
  .transform((value) => Math.round(value * 100) / 100);
const optionsSchema = z.array(z.string().trim().min(1).max(500)).max(20);
const examCoreSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  examDate: dateSchema.nullable().optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
});

export const examCreateSchema = examCoreSchema.extend({
  subjectId: objectIdSchema,
}).strict();

export const examUpdateSchema = nonEmptyUpdate(z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  examDate: dateSchema.nullable().optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  status: z.enum(EXAM_STATUSES).optional(),
}).strict());

export const questionPaperCreateSchema = z.object({
  examId: objectIdSchema,
  subjectId: objectIdSchema,
  title: z.string().trim().min(2).max(180),
  maxMarks: marksSchema,
}).strict();

export const questionPaperUpdateSchema = nonEmptyUpdate(z.object({
  title: z.string().trim().min(2).max(180).optional(),
  maxMarks: marksSchema.optional(),
  status: z.enum(QUESTION_PAPER_STATUSES).optional(),
}).strict());

export const questionCreateSchema = z.object({
  text: z.string().trim().min(1).max(20000),
  type: z.enum(QUESTION_TYPES),
  marks: marksSchema,
  expectedAnswer: z.string().trim().max(20000).nullable().optional(),
  options: optionsSchema.optional(),
  order: z.number().int().min(1).max(10000),
}).strict().superRefine((value, context) => {
  if (value.type === 'multiple_choice' && (value.options?.length ?? 0) < 2) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Multiple-choice questions require at least two options' });
  }
});

export const questionUpdateSchema = nonEmptyUpdate(z.object({
  text: z.string().trim().min(1).max(20000).optional(),
  type: z.enum(QUESTION_TYPES).optional(),
  marks: marksSchema.optional(),
  expectedAnswer: z.string().trim().max(20000).nullable().optional(),
  options: optionsSchema.optional(),
  order: z.number().int().min(1).max(10000).optional(),
}).strict());

export type InstitutionProfileUpdateInput = z.infer<typeof institutionProfileUpdateSchema>;
export type SubjectCreateInput = z.infer<typeof subjectCreateSchema>;
export type SubjectUpdateInput = z.infer<typeof subjectUpdateSchema>;
export type ExamCreateInput = z.infer<typeof examCreateSchema>;
export type ExamUpdateInput = z.infer<typeof examUpdateSchema>;
export type QuestionPaperCreateInput = z.infer<typeof questionPaperCreateSchema>;
export type QuestionPaperUpdateInput = z.infer<typeof questionPaperUpdateSchema>;
export type QuestionCreateInput = z.infer<typeof questionCreateSchema>;
export type QuestionUpdateInput = z.infer<typeof questionUpdateSchema>;
