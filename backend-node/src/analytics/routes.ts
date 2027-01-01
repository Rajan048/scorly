import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth } from '../auth/auth-middleware.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';
import {
  analyticsBaseQuerySchema,
  analyticsListQuerySchema,
  teacherStatsParamsSchema,
  type AnalyticsBaseQuery,
  type AnalyticsListQuery,
} from './schemas.js';
import type { AnalyticsService } from './service.js';

export function createAnalyticsRouter(authService: AuthService, analyticsService: AnalyticsService): Router {
  const router = Router();
  const authenticate = requireAuth(authService);
  const baseQuery = validateRequest({ query: analyticsBaseQuerySchema });
  const listQuery = validateRequest({ query: analyticsListQuerySchema });
  const teacherParams = validateRequest({ params: teacherStatsParamsSchema, query: analyticsBaseQuerySchema });
  const teacherListParams = validateRequest({ params: teacherStatsParamsSchema, query: analyticsListQuerySchema });

  const getQuery = <T>(res: Parameters<RequestHandler>[1]): T => res.locals.validated?.query as T;
  const getTeacherId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { teacherId: string }).teacherId;

  router.use(authenticate);

  router.get('/institution/summary', baseQuery, async (_req, res) => {
    const summary = await analyticsService.getInstitutionSummary(
      res.locals.authPrincipal!,
      getQuery<AnalyticsBaseQuery>(res),
    );
    sendSuccess(res, { summary });
  });

  router.get('/institution/processing', baseQuery, async (_req, res) => {
    const processing = await analyticsService.getInstitutionProcessing(
      res.locals.authPrincipal!,
      getQuery<AnalyticsBaseQuery>(res),
    );
    sendSuccess(res, processing);
  });

  router.get('/institution/exams', listQuery, async (_req, res) => {
    const result = await analyticsService.listInstitutionExams(
      res.locals.authPrincipal!,
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/institution/question-papers', listQuery, async (_req, res) => {
    const result = await analyticsService.listInstitutionQuestionPapers(
      res.locals.authPrincipal!,
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/teachers', listQuery, async (_req, res) => {
    const result = await analyticsService.listTeachers(
      res.locals.authPrincipal!,
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/teachers/me', baseQuery, async (_req, res) => {
    const summary = await analyticsService.getMySummary(
      res.locals.authPrincipal!,
      getQuery<AnalyticsBaseQuery>(res),
    );
    sendSuccess(res, { summary });
  });

  router.get('/teachers/me/exams', listQuery, async (_req, res) => {
    const result = await analyticsService.listMyExams(
      res.locals.authPrincipal!,
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/teachers/me/question-papers', listQuery, async (_req, res) => {
    const result = await analyticsService.listMyQuestionPapers(
      res.locals.authPrincipal!,
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/teachers/:teacherId', teacherParams, async (_req, res) => {
    const summary = await analyticsService.getTeacherSummary(
      res.locals.authPrincipal!,
      getTeacherId(res),
      getQuery<AnalyticsBaseQuery>(res),
    );
    sendSuccess(res, { summary });
  });

  router.get('/teachers/:teacherId/exams', teacherListParams, async (_req, res) => {
    const result = await analyticsService.listTeacherExams(
      res.locals.authPrincipal!,
      getTeacherId(res),
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  router.get('/teachers/:teacherId/question-papers', teacherListParams, async (_req, res) => {
    const result = await analyticsService.listTeacherQuestionPapers(
      res.locals.authPrincipal!,
      getTeacherId(res),
      getQuery<AnalyticsListQuery>(res),
    );
    sendSuccess(res, result);
  });

  return router;
}
