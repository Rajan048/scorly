import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { institutionUserParamsSchema } from '../auth/schemas.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';

export function createInstitutionRouter(authService: AuthService): Router {
  const router = Router();
  const params = validateRequest({ params: institutionUserParamsSchema });
  const getUserId = (res: Parameters<RequestHandler>[1]): string => {
    const validated = res.locals.validated?.params as { userId: string } | undefined;
    return validated!.userId;
  };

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
