import { Router } from 'express';
import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { config } from '../config/env.js';
import { sendSuccess } from '../lib/api-response.js';
import { AppError } from '../middleware/app-error.js';
import { validateRequest } from '../middleware/validate-request.js';
import {
  answerSheetIdParamsSchema,
  answerSheetListQuerySchema,
  answerSheetUpdateSchema,
  answerSheetUploadBodySchema,
  type AnswerSheetListQuery,
  type AnswerSheetUpdateBody,
  type AnswerSheetUploadBody,
} from './schemas.js';
import type { AnswerSheetService } from './service.js';

export function createAnswerSheetRouter(
  authService: AuthService,
  answerSheetService: AnswerSheetService,
  maxFileSizeBytes: number = config.maxUploadFileSizeBytes,
): Router {
  const router = Router();
  const authenticate = requireAuth(authService);
  const tenantRoles = requireRole('institution_admin', 'teacher');
  const idParams = validateRequest({ params: answerSheetIdParamsSchema });

  const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSizeBytes,
      files: 1,
    },
  }).single('file');

  const handleUpload: RequestHandler = (req, res, next) => {
    uploadMiddleware(req, res, (err: unknown) => {
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(new AppError(413, 'FILE_TOO_LARGE', `File exceeds maximum allowed size of ${maxFileSizeBytes} bytes`));
          return;
        }
        next(new AppError(400, 'UPLOAD_ERROR', 'Invalid multipart upload'));
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  const getParam = (res: Parameters<RequestHandler>[1], key: string): string =>
    (res.locals.validated?.params as Record<string, string>)[key]!;
  const getBody = <T>(res: Parameters<RequestHandler>[1]): T =>
    res.locals.validated?.body as T;
  const getQuery = <T>(res: Parameters<RequestHandler>[1]): T =>
    res.locals.validated?.query as T;

  router.use(authenticate, tenantRoles);

  router.post(
    '/',
    handleUpload,
    validateRequest({ body: answerSheetUploadBodySchema }),
    async (req, res) => {
      const body = getBody<AnswerSheetUploadBody>(res);
      const file = req.file;
      const answerSheet = await answerSheetService.uploadAnswerSheet(res.locals.authPrincipal!, {
        examId: body.examId,
        questionPaperId: body.questionPaperId,
        studentName: body.studentName,
        studentRoll: body.studentRoll ?? null,
        ...(file ? {
          file: {
            buffer: file.buffer,
            originalname: file.originalname,
            mimetype: file.mimetype,
          },
        } : {}),
      });
      sendSuccess(res, { answerSheet }, 201);
    },
  );

  router.get(
    '/',
    validateRequest({ query: answerSheetListQuerySchema }),
    async (_req, res) => {
      const query = getQuery<AnswerSheetListQuery>(res);
      const answerSheets = await answerSheetService.listAnswerSheets(res.locals.authPrincipal!, {
        ...(query.examId ? { examId: query.examId } : {}),
        ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
        ...(query.submissionStatus ? { submissionStatus: query.submissionStatus } : {}),
      });
      sendSuccess(res, { answerSheets });
    },
  );

  router.get('/:answerSheetId', idParams, async (_req, res) => {
    const answerSheet = await answerSheetService.getAnswerSheet(
      res.locals.authPrincipal!,
      getParam(res, 'answerSheetId'),
    );
    sendSuccess(res, { answerSheet });
  });

  router.patch(
    '/:answerSheetId',
    validateRequest({ params: answerSheetIdParamsSchema, body: answerSheetUpdateSchema }),
    async (_req, res) => {
      const answerSheet = await answerSheetService.updateAnswerSheet(
        res.locals.authPrincipal!,
        getParam(res, 'answerSheetId'),
        getBody<AnswerSheetUpdateBody>(res),
      );
      sendSuccess(res, { answerSheet });
    },
  );

  router.delete('/:answerSheetId', idParams, async (_req, res) => {
    const result = await answerSheetService.deleteAnswerSheet(
      res.locals.authPrincipal!,
      getParam(res, 'answerSheetId'),
    );
    sendSuccess(res, result);
  });

  return router;
}
