import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export const requestContextMiddleware: RequestHandler = (_req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.locals.requestContext = Object.freeze({ requestId });
  res.setHeader('X-Request-ID', requestId);
  next();
};
