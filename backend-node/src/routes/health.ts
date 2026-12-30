import { Router } from 'express';
import type { RequestHandler } from 'express';
import { sendSuccess } from '../lib/api-response.js';
import { AppError } from '../middleware/app-error.js';

export function createHealthRouter(databaseReady: () => boolean): Router {
  const router = Router();

  const live: RequestHandler = (_req, res) => {
    sendSuccess(res, { status: 'ok' });
  };

  const ready: RequestHandler = (_req, res, next) => {
    if (!databaseReady()) {
      next(new AppError(503, 'SERVICE_NOT_READY', 'Service is not ready'));
      return;
    }
    sendSuccess(res, { status: 'ready' });
  };

  router.get('/health', live);
  router.get('/ready', ready);
  return router;
}
