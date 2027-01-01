import { Router } from 'express';
import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { config } from '../config/env.js';
import { sendSuccess } from '../lib/api-response.js';
import { AppError } from '../middleware/app-error.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { validateRequest } from '../middleware/validate-request.js';
import { questionPaperImportBodySchema, type QuestionPaperImportBody } from './schemas.js';
import type { QuestionPaperImportService } from './service.js';

export function createQuestionPaperImportRouter(
  authService: AuthService,
  importService: QuestionPaperImportService,
  maxFileSizeBytes: number = config.maxUploadFileSizeBytes,
): Router {
  const router = Router();
  const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSizeBytes, files: 1 },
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

  router.post(
    '/',
    requireAuth(authService),
    requireRole('institution_admin', 'teacher'),
    rateLimit({
      namespace: 'question-paper-import',
      limit: 20,
      windowMs: 10 * 60 * 1000,
      key: (req, res) => String(res.locals.authPrincipal?.userId ?? req.ip ?? 'unknown'),
    }),
    handleUpload,
    validateRequest({ body: questionPaperImportBodySchema }),
    async (req, res) => {
      const body = res.locals.validated?.body as QuestionPaperImportBody;
      const file = req.file;
      const result = await importService.importPdf(res.locals.authPrincipal!, {
        examId: body.examId,
        subjectId: body.subjectId,
        title: body.title,
        maxMarks: body.maxMarks,
        includeReferenceAnswers: body.includeReferenceAnswers,
        ...(file ? {
          file: {
            buffer: file.buffer,
            originalname: file.originalname,
            mimetype: file.mimetype,
          },
        } : {}),
      });
      sendSuccess(res, result, 201);
    },
  );

  return router;
}
