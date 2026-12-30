import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from './auth-service.js';
import type { CreateTeacherBody, LoginBody } from './schemas.js';
import { createTeacherBodySchema, loginBodySchema } from './schemas.js';
import { requireAuth, requireRole } from './auth-middleware.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';
import { rateLimit } from '../middleware/rate-limit.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const loginInput = validateRequest({ body: loginBodySchema });
  const teacherInput = validateRequest({ body: createTeacherBodySchema });
  const loginBody = (res: Parameters<RequestHandler>[1]): LoginBody => res.locals.validated?.body as LoginBody;
  const teacherBody = (res: Parameters<RequestHandler>[1]): CreateTeacherBody => res.locals.validated?.body as CreateTeacherBody;

  router.post(
    '/login',
    loginInput,
    rateLimit(
      { namespace: 'login-ip', limit: 20, windowMs: 15 * 60 * 1000, key: (req) => req.ip ?? req.socket.remoteAddress ?? 'unknown' },
      { namespace: 'login-email', limit: 5, windowMs: 15 * 60 * 1000, key: (_req, res) => loginBody(res).email },
    ),
    async (_req, res) => {
      const input = loginBody(res);
      sendSuccess(res, await authService.login(input.email, input.password));
    },
  );

  router.get('/me', requireAuth(authService), async (_req, res) => {
    const principal = res.locals.authPrincipal!;
    sendSuccess(res, { user: await authService.me(principal) });
  });

  router.post('/logout', requireAuth(authService), async (_req, res) => {
    await authService.logout(res.locals.authPrincipal!);
    sendSuccess(res, { loggedOut: true });
  });

  // Controlled registration: only an authenticated institution admin can create a teacher.
  // Role and institutionId are intentionally absent from the request schema.
  router.post(
    '/register',
    requireAuth(authService),
    requireRole('institution_admin'),
    teacherInput,
    rateLimit(
      { namespace: 'teacher-register-ip', limit: 20, windowMs: 60 * 60 * 1000, key: (req) => req.ip ?? req.socket.remoteAddress ?? 'unknown' },
      { namespace: 'teacher-register-email', limit: 5, windowMs: 60 * 60 * 1000, key: (_req, res) => teacherBody(res).email },
    ),
    async (_req, res) => {
      const created = await authService.registerTeacher(res.locals.authPrincipal!, teacherBody(res));
      sendSuccess(res, { user: created }, 201);
    },
  );

  return router;
}
