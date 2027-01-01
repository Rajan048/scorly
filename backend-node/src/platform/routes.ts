import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import {
  institutionListQuerySchema,
  institutionStatusBodySchema,
  institutionUserParamsSchema,
  platformUserListQuerySchema,
  provisionInstitutionBodySchema,
  userStatusBodySchema,
  type InstitutionListQuery,
  type InstitutionStatusBody,
  type PlatformUserListQuery,
  type ProvisionInstitutionBody,
  type UserStatusBody,
} from '../auth/schemas.js';
import {
  AcademicService,
  MongooseAcademicRepository,
  institutionIdParamsSchema,
  institutionProfileUpdateSchema,
  type InstitutionProfileUpdateInput,
} from '../academic/index.js';
import {
  AnswerSheetService,
  CloudinaryStorageProvider,
  MongooseAnswerSheetRepository,
  answerSheetIdParamsSchema,
  answerSheetListQuerySchema,
  type AnswerSheetListQuery,
} from '../answer-sheets/index.js';
import {
  EvaluationService,
  FastApiEvaluationClient,
  MongooseEvaluationRepository,
  evaluationJobListQuerySchema,
  evaluationResultListQuerySchema,
  jobIdParamsSchema,
  resultIdParamsSchema,
  type EvaluationJobListQuery,
  type EvaluationResultListQuery,
} from '../evaluations/index.js';
import { sendSuccess } from '../lib/api-response.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { validateRequest } from '../middleware/validate-request.js';

export function createPlatformRouter(
  authService: AuthService,
  academicService: AcademicService = new AcademicService(new MongooseAcademicRepository()),
  answerSheetService: AnswerSheetService = new AnswerSheetService(
    new MongooseAnswerSheetRepository(),
    new CloudinaryStorageProvider(),
  ),
  evaluationService: EvaluationService = new EvaluationService(
    new MongooseEvaluationRepository(),
    new CloudinaryStorageProvider(),
    new FastApiEvaluationClient(),
  ),
): Router {
  const router = Router();
  const input = validateRequest({ body: provisionInstitutionBodySchema });
  const institutionParams = validateRequest({ params: institutionIdParamsSchema });
  const institutionUpdate = validateRequest({
    params: institutionIdParamsSchema,
    body: institutionProfileUpdateSchema,
  });
  const getInput = (res: Parameters<RequestHandler>[1]): ProvisionInstitutionBody =>
    res.locals.validated?.body as ProvisionInstitutionBody;
  const getInstitutionId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { institutionId: string }).institutionId;
  const getProfileInput = (res: Parameters<RequestHandler>[1]): InstitutionProfileUpdateInput =>
    res.locals.validated?.body as InstitutionProfileUpdateInput;
  const getAnswerSheetId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { answerSheetId: string }).answerSheetId;
  const getSheetQuery = (res: Parameters<RequestHandler>[1]): AnswerSheetListQuery =>
    res.locals.validated?.query as AnswerSheetListQuery;
  const getJobId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { jobId: string }).jobId;
  const getResultId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { resultId: string }).resultId;
  const getJobQuery = (res: Parameters<RequestHandler>[1]): EvaluationJobListQuery =>
    res.locals.validated?.query as EvaluationJobListQuery;
  const getResultQuery = (res: Parameters<RequestHandler>[1]): EvaluationResultListQuery =>
    res.locals.validated?.query as EvaluationResultListQuery;
  const getInstitutionListQuery = (res: Parameters<RequestHandler>[1]): InstitutionListQuery =>
    res.locals.validated?.query as InstitutionListQuery;
  const getInstitutionStatus = (res: Parameters<RequestHandler>[1]): InstitutionStatusBody =>
    res.locals.validated?.body as InstitutionStatusBody;
  const getUserListQuery = (res: Parameters<RequestHandler>[1]): PlatformUserListQuery =>
    res.locals.validated?.query as PlatformUserListQuery;
  const getUserStatus = (res: Parameters<RequestHandler>[1]): UserStatusBody =>
    res.locals.validated?.body as UserStatusBody;
  const getUserId = (res: Parameters<RequestHandler>[1]): string =>
    (res.locals.validated?.params as { userId: string }).userId;

  router.get(
    '/institutions/:institutionId/evaluations/jobs',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema, query: evaluationJobListQuerySchema }),
    async (_req, res) => {
      const query = getJobQuery(res);
      const jobs = await evaluationService.listJobs(
        res.locals.authPrincipal!,
        {
          ...(query.answerSheetId ? { answerSheetId: query.answerSheetId } : {}),
          ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
          ...(query.status ? { status: query.status } : {}),
        },
        getInstitutionId(res),
      );
      sendSuccess(res, { jobs });
    },
  );

  router.get(
    '/institutions/:institutionId/evaluations/jobs/:jobId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema.merge(jobIdParamsSchema) }),
    async (_req, res) => {
      const job = await evaluationService.getJob(
        res.locals.authPrincipal!,
        getJobId(res),
        getInstitutionId(res),
      );
      sendSuccess(res, { job });
    },
  );

  router.get(
    '/institutions/:institutionId/evaluations/results',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema, query: evaluationResultListQuerySchema }),
    async (_req, res) => {
      const query = getResultQuery(res);
      const results = await evaluationService.listResults(
        res.locals.authPrincipal!,
        {
          ...(query.examId ? { examId: query.examId } : {}),
          ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
        },
        getInstitutionId(res),
      );
      sendSuccess(res, { results });
    },
  );

  router.get(
    '/institutions/:institutionId/evaluations/results/:resultId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema.merge(resultIdParamsSchema) }),
    async (_req, res) => {
      const result = await evaluationService.getResult(
        res.locals.authPrincipal!,
        getResultId(res),
        getInstitutionId(res),
      );
      sendSuccess(res, { result });
    },
  );

  router.get(
    '/institutions/:institutionId/answer-sheets',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema, query: answerSheetListQuerySchema }),
    async (_req, res) => {
      const query = getSheetQuery(res);
      const answerSheets = await answerSheetService.listAnswerSheets(
        res.locals.authPrincipal!,
        {
          ...(query.examId ? { examId: query.examId } : {}),
          ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
          ...(query.submissionStatus ? { submissionStatus: query.submissionStatus } : {}),
        },
        getInstitutionId(res),
      );
      sendSuccess(res, { answerSheets });
    },
  );

  router.get(
    '/institutions/:institutionId/answer-sheets/:answerSheetId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema.merge(answerSheetIdParamsSchema) }),
    async (_req, res) => {
      const answerSheet = await answerSheetService.getAnswerSheet(
        res.locals.authPrincipal!,
        getAnswerSheetId(res),
        getInstitutionId(res),
      );
      sendSuccess(res, { answerSheet });
    },
  );

  router.delete(
    '/institutions/:institutionId/answer-sheets/:answerSheetId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema.merge(answerSheetIdParamsSchema) }),
    async (_req, res) => {
      const result = await answerSheetService.deleteAnswerSheet(
        res.locals.authPrincipal!,
        getAnswerSheetId(res),
        getInstitutionId(res),
      );
      sendSuccess(res, result);
    },
  );

  router.get(
    '/institutions/:institutionId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    institutionParams,
    async (_req, res) => {
      const institution = await academicService.getInstitutionProfile(
        res.locals.authPrincipal!,
        getInstitutionId(res),
      );
      sendSuccess(res, { institution });
    },
  );

  router.patch(
    '/institutions/:institutionId',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    institutionUpdate,
    async (_req, res) => {
      const institution = await academicService.updateInstitutionProfile(
        res.locals.authPrincipal!,
        getProfileInput(res),
        getInstitutionId(res),
      );
      sendSuccess(res, { institution });
    },
  );

  router.post(
    '/institutions',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    input,
    rateLimit({
      namespace: 'platform-institution-provision',
      limit: 10,
      windowMs: 60 * 60 * 1000,
      key: (req) => req.ip ?? req.socket.remoteAddress ?? 'unknown',
    }),
    async (_req, res) => {
      const created = await authService.provisionInstitution(res.locals.authPrincipal!, getInput(res));
      sendSuccess(res, created, 201);
    },
  );

  router.get(
    '/institutions',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ query: institutionListQuerySchema }),
    async (_req, res) => {
      const result = await authService.listInstitutions(res.locals.authPrincipal!, getInstitutionListQuery(res));
      sendSuccess(res, { institutions: result.items, pagination: result.pagination });
    },
  );

  router.patch(
    '/institutions/:institutionId/status',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionIdParamsSchema, body: institutionStatusBodySchema }),
    async (_req, res) => {
      const principal = res.locals.authPrincipal!;
      const institution = await authService.setInstitutionStatus(
        principal,
        getInstitutionId(res),
        getInstitutionStatus(res).status,
      );
      sendSuccess(res, { institution });
    },
  );

  router.get(
    '/users',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ query: platformUserListQuerySchema }),
    async (_req, res) => {
      const result = await authService.listUsers(res.locals.authPrincipal!, getUserListQuery(res));
      sendSuccess(res, { users: result.items, pagination: result.pagination });
    },
  );

  router.patch(
    '/users/:userId/status',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionUserParamsSchema, body: userStatusBodySchema }),
    async (_req, res) => {
      const user = await authService.setPlatformUserStatus(
        res.locals.authPrincipal!,
        getUserId(res),
        getUserStatus(res).status,
      );
      sendSuccess(res, { user });
    },
  );

  router.post(
    '/users/:userId/revoke-sessions',
    requireAuth(authService),
    requireRole('platform_super_admin'),
    validateRequest({ params: institutionUserParamsSchema }),
    async (_req, res) => {
      await authService.revokeUserSessions(res.locals.authPrincipal!, getUserId(res));
      sendSuccess(res, { revoked: true });
    },
  );

  return router;
}
