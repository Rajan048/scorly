import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from './app-error.js';

export interface RequestSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

export const validateRequest = (schemas: RequestSchemas): RequestHandler => (req, res, next) => {
  const validated: { body?: unknown; params?: unknown; query?: unknown } = {};
  const sources: Array<keyof RequestSchemas> = ['body', 'params', 'query'];

  for (const source of sources) {
    const schema = schemas[source];
    if (!schema) continue;

    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        source,
        path: issue.path.map(String).join('.'),
        code: issue.code,
      }));
      next(new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', details));
      return;
    }
    validated[source] = result.data;
  }

  res.locals.validated = validated;
  next();
};
