import { z } from 'zod';
import { objectIdSchema } from '../academic/schemas.js';

export const MAX_ANALYTICS_WINDOW_DAYS = 366;
export const MAX_ANALYTICS_PAGE_SIZE = 50;
export const MAX_ANALYTICS_PAGE = 1000;

const dateSchema = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const paginationShape = {
  page: z.coerce.number().int().min(1).max(MAX_ANALYTICS_PAGE).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_ANALYTICS_PAGE_SIZE).default(20),
};

export const analyticsFilterShape = {
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  examId: objectIdSchema.optional(),
  subjectId: objectIdSchema.optional(),
  questionPaperId: objectIdSchema.optional(),
};

export const analyticsBaseQuerySchema = z.object({
  ...analyticsFilterShape,
  institutionId: objectIdSchema.optional(),
}).strict().superRefine((value, context) => {
  const from = value.from instanceof Date ? value.from : null;
  const to = value.to instanceof Date ? value.to : null;
  if (from && to && from > to) {
    context.addIssue({ code: 'custom', path: ['from'], message: 'from must be on or before to' });
  }
  if (from) {
    const spanMs = (to?.getTime() ?? Date.now()) - from.getTime();
    if (spanMs > MAX_ANALYTICS_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
      context.addIssue({
        code: 'custom',
        path: ['from'],
        message: `Analytics window cannot exceed ${MAX_ANALYTICS_WINDOW_DAYS} days`,
      });
    }
  }
});

export const analyticsListQuerySchema = analyticsBaseQuerySchema.extend(paginationShape);
export const teacherStatsParamsSchema = z.object({ teacherId: objectIdSchema }).passthrough();

export type AnalyticsBaseQuery = z.infer<typeof analyticsBaseQuerySchema>;
export type AnalyticsListQuery = z.infer<typeof analyticsListQuerySchema>;
