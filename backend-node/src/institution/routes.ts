import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { institutionUserParamsSchema } from '../auth/schemas.js';
import {
  AcademicService,
  MongooseAcademicRepository,
  institutionProfileUpdateSchema,
  type InstitutionProfileUpdateInput,
} from '../academic/index.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';

export function createInstitutionRouter(
  authService: AuthService,
  academicService: AcademicService = new AcademicService(new MongooseAcademicRepository()),
): Router {
  const router = Router();
  const params = validateRequest({ params: institutionUserParamsSchema });
  const profileInput = validateRequest({ body: institutionProfileUpdateSchema });
  const getUserId = (res: Parameters<RequestHandler>[1]): string => {
    const validated = res.locals.validated?.params as { userId: string } | undefined;
    return validated!.userId;
  };
  const getProfileInput = (res: Parameters<RequestHandler>[1]): InstitutionProfileUpdateInput =>
    res.locals.validated?.body as InstitutionProfileUpdateInput;

  router.get(
    '/profile',
    requireAuth(authService),
    requireRole('institution_admin'),
    async (_req, res) => {
      const institution = await academicService.getInstitutionProfile(res.locals.authPrincipal!);
      sendSuccess(res, { institution });
    },
  );

  router.patch(
    '/profile',
    requireAuth(authService),
    requireRole('institution_admin'),
    profileInput,
    async (_req, res) => {
      const institution = await academicService.updateInstitutionProfile(
        res.locals.authPrincipal!,
        getProfileInput(res),
      );
      sendSuccess(res, { institution });
    },
  );

  router.get(
    '/users/:userId',
    requireAuth(authService),
    requireRole('institution_admin'),
    params,
    async (_req, res) => {
      const user = await authService.getInstitutionUser(res.locals.authPrincipal!, getUserId(res));
      sendSuccess(res, { user });
    },
  );

  return router;
}
