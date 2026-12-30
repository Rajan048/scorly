import { pinoHttp } from 'pino-http';
import type { Request, Response } from 'express';
import { logger } from '../lib/logger.js';

export const requestLogger = pinoHttp<Request, Response>({
  logger,
  genReqId: (_req, res) => String(res.locals.requestId ?? 'unavailable'),
  customProps: (_req, res) => ({ requestId: res.locals.requestId }),
  wrapSerializers: false,
  serializers: {
    req: (req) => ({
      method: req.method,
      // Do not log query strings, which may contain user-supplied secrets.
      path: req.url.split('?', 1)[0],
      remoteAddress: req.socket.remoteAddress,
    }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
  customLogLevel: (_req, res, error) => {
    if (error || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
});
