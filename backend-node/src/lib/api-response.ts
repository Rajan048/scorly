import type { Response } from 'express';

export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  requestId: string;
}

export interface ErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId: string;
}

export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response<SuccessEnvelope<T>> {
  return res.status(statusCode).json({
    success: true,
    data,
    requestId: res.locals.requestId ?? 'unavailable',
  });
}

export function sendFailure(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): Response<ErrorEnvelope> {
  const error: ErrorEnvelope['error'] = details === undefined
    ? { code, message }
    : { code, message, details };

  return res.status(statusCode).json({
    success: false,
    error,
    requestId: res.locals.requestId ?? 'unavailable',
  });
}
