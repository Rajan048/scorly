import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { provisionInstitutionBodySchema, type ProvisionInstitutionBody } from '../auth/schemas.js';
import { sendSuccess } from '../lib/api-response.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { validateRequest } from '../middleware/validate-request.js';

export function createPlatformRouter(authService: AuthService): Router {
  const router = Router();
  const input = validateRequest({ body: provisionInstitutionBodySchema });
  const getInput = (res: Parameters<RequestHandler>[1]): ProvisionInstitutionBody =>
    res.locals.validated?.body as ProvisionInstitutionBody;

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

  return router;
}
