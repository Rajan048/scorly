import { z } from 'zod';
import { marksSchema, objectIdSchema } from '../academic/schemas.js';

const multipartMarksSchema = z.union([z.string(), z.number()])
  .transform((value, context) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
        context.addIssue({ code: 'custom', message: 'maxMarks must be a positive number' });
        return z.NEVER;
      }
      return Number(trimmed);
    }
    return value;
  })
  .pipe(marksSchema);

export const questionPaperImportBodySchema = z.object({
  examId: objectIdSchema,
  subjectId: objectIdSchema,
  title: z.string().trim().min(2).max(180),
  maxMarks: multipartMarksSchema,
  includeReferenceAnswers: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
}).strict();

export type QuestionPaperImportBody = z.infer<typeof questionPaperImportBodySchema>;
