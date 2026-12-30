import type { ErrorRequestHandler } from 'express';
import { AppError } from './app-error.js';
import { sendFailure } from '../lib/api-response.js';
import { logger } from '../lib/logger.js';

interface ParserError extends Error {
  type?: string;
  status?: number;
}

function isParserError(error: Error): error is ParserError {
  return 'type' in error;
}

export const errorHandler: ErrorRequestHandler = (error: Error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = res.locals.requestId ?? 'unavailable';

  if (error instanceof AppError) {
    const logData = { requestId, statusCode: error.statusCode, errorCode: error.code };
    if (error.statusCode >= 500) logger.error(logData, 'Request failed');
    else logger.warn(logData, 'Request rejected');
    sendFailure(res, error.statusCode, error.code, error.message, error.details);
    return;
  }

  if (isParserError(error) && error.type === 'entity.parse.failed') {
    sendFailure(res, 400, 'INVALID_JSON', 'Request body must contain valid JSON');
    return;
  }

  if (isParserError(error) && error.type === 'entity.too.large') {
    sendFailure(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size');
    return;
  }

  // Do not log request bodies, raw error messages, connection strings, or stacks.
  logger.error({ requestId, errorType: error?.name ?? 'UnknownError' }, 'Unhandled request failure');
  sendFailure(res, 500, 'INTERNAL_ERROR', 'An internal error occurred');
};
