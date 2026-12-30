import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';
import {
  evaluationJobListQuerySchema,
  evaluationResultListQuerySchema,
  jobIdParamsSchema,
  resultIdParamsSchema,
  sheetIdParamsSchema,
  submitEvaluationBodySchema,
  type EvaluationJobListQuery,
  type EvaluationResultListQuery,
  type SubmitEvaluationBody,
} from './schemas.js';
import type { EvaluationService } from './service.js';

export function createEvaluationRouter(
  authService: AuthService,
  evaluationService: EvaluationService,
): Router {
  const router = Router();
  const authenticate = requireAuth(authService);
  const tenantRoles = requireRole('institution_admin', 'teacher');

  const getParam = (res: Parameters<RequestHandler>[1], key: string): string =>
    (res.locals.validated?.params as Record<string, string>)[key]!;
  const getBody = <T>(res: Parameters<RequestHandler>[1]): T =>
    res.locals.validated?.body as T;
  const getQuery = <T>(res: Parameters<RequestHandler>[1]): T =>
    res.locals.validated?.query as T;

  router.use(authenticate, tenantRoles);

  router.post(
    '/',
    validateRequest({ body: submitEvaluationBodySchema }),
    async (req, res) => {
      const body = getBody<SubmitEvaluationBody>(res);
      const headerKey = req.get('x-idempotency-key')?.trim() || undefined;
      const idempotencyKey = body.idempotencyKey ?? headerKey ?? null;
      const requestId = res.locals.requestId;

      const { job, reused } = await evaluationService.submitEvaluation(res.locals.authPrincipal!, {
        answerSheetId: body.answerSheetId,
        idempotencyKey,
        ...(requestId ? { requestId } : {}),
      });
      sendSuccess(res, { job, reused }, reused ? 200 : 202);
    },
  );

  router.get(
    '/jobs',
    validateRequest({ query: evaluationJobListQuerySchema }),
    async (_req, res) => {
      const query = getQuery<EvaluationJobListQuery>(res);
      const jobs = await evaluationService.listJobs(res.locals.authPrincipal!, {
        ...(query.answerSheetId ? { answerSheetId: query.answerSheetId } : {}),
        ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
        ...(query.status ? { status: query.status } : {}),
      });
      sendSuccess(res, { jobs });
    },
  );

  router.get('/jobs/:jobId', validateRequest({ params: jobIdParamsSchema }), async (_req, res) => {
    const job = await evaluationService.getJob(res.locals.authPrincipal!, getParam(res, 'jobId'));
    sendSuccess(res, { job });
  });

  router.get(
    '/results',
    validateRequest({ query: evaluationResultListQuerySchema }),
    async (_req, res) => {
      const query = getQuery<EvaluationResultListQuery>(res);
      const results = await evaluationService.listResults(res.locals.authPrincipal!, {
        ...(query.examId ? { examId: query.examId } : {}),
        ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
      });
      sendSuccess(res, { results });
    },
  );

  router.get('/results/:resultId', validateRequest({ params: resultIdParamsSchema }), async (_req, res) => {
    const result = await evaluationService.getResult(res.locals.authPrincipal!, getParam(res, 'resultId'));
    sendSuccess(res, { result });
  });

  router.get(
    '/answer-sheets/:answerSheetId/result',
    validateRequest({ params: sheetIdParamsSchema }),
    async (_req, res) => {
      const result = await evaluationService.getResultByAnswerSheet(
        res.locals.authPrincipal!,
        getParam(res, 'answerSheetId'),
      );
      sendSuccess(res, { result });
    },
  );

  return router;
}
