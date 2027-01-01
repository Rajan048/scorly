import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from './auth-service.js';
import type {
  ChangePasswordBody,
  CreateTeacherBody,
  ForgotPasswordBody,
  LoginBody,
  ResetPasswordBody,
  VerifyOtpBody,
} from './schemas.js';
import {
  changePasswordBodySchema,
  createTeacherBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  verifyOtpBodySchema,
} from './schemas.js';
import { requireAuth, requireRole } from './auth-middleware.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';
import { rateLimit } from '../middleware/rate-limit.js';

const GENERIC_FORGOT_RESPONSE = {
  message: 'If an account exists for this email, password reset instructions will be sent',
};
const ipKey = (req: Parameters<RequestHandler>[0]): string =>
  req.ip ?? req.socket.remoteAddress ?? 'unknown';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const loginInput = validateRequest({ body: loginBodySchema });
  const teacherInput = validateRequest({ body: createTeacherBodySchema });
  const changePasswordInput = validateRequest({ body: changePasswordBodySchema });
  const forgotPasswordInput = validateRequest({ body: forgotPasswordBodySchema });
  const verifyOtpInput = validateRequest({ body: verifyOtpBodySchema });
  const resetPasswordInput = validateRequest({ body: resetPasswordBodySchema });
  const body = <T>(res: Parameters<RequestHandler>[1]): T => res.locals.validated?.body as T;

  router.post(
    '/login',
    loginInput,
    rateLimit(
      { namespace: 'login-ip', limit: 20, windowMs: 15 * 60 * 1000, key: ipKey },
      { namespace: 'login-email', limit: 5, windowMs: 15 * 60 * 1000, key: (_req, res) => body<LoginBody>(res).email },
    ),
    async (_req, res) => {
      const input = body<LoginBody>(res);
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

  router.post(
    '/change-password',
    requireAuth(authService),
    changePasswordInput,
    rateLimit(
      { namespace: 'change-password-ip', limit: 20, windowMs: 15 * 60 * 1000, key: ipKey },
      { namespace: 'change-password-user', limit: 10, windowMs: 15 * 60 * 1000, key: (_req, res) => res.locals.authPrincipal!.userId },
    ),
    async (_req, res) => {
      const input = body<ChangePasswordBody>(res);
      await authService.changePassword(res.locals.authPrincipal!, input.currentPassword, input.newPassword);
      sendSuccess(res, { changed: true });
    },
  );

  router.post(
    '/forgot-password',
    forgotPasswordInput,
    rateLimit(
      { namespace: 'forgot-password-ip', limit: 10, windowMs: 15 * 60 * 1000, key: ipKey },
      { namespace: 'forgot-password-email', limit: 5, windowMs: 15 * 60 * 1000, key: (_req, res) => body<ForgotPasswordBody>(res).email },
    ),
    async (_req, res) => {
      const input = body<ForgotPasswordBody>(res);
      await authService.forgotPassword(input.email);
      // Identical response for existing, disabled, and unknown accounts.
      sendSuccess(res, GENERIC_FORGOT_RESPONSE);
    },
  );

  router.post(
    '/verify-otp',
    verifyOtpInput,
    rateLimit(
      { namespace: 'verify-otp-ip', limit: 20, windowMs: 5 * 60 * 1000, key: ipKey },
      { namespace: 'verify-otp-email', limit: 10, windowMs: 5 * 60 * 1000, key: (_req, res) => body<VerifyOtpBody>(res).email },
    ),
    async (_req, res) => {
      const input = body<VerifyOtpBody>(res);
      await authService.verifyOtp(input.email, input.otp);
      sendSuccess(res, { verified: true });
    },
  );

  router.post(
    '/reset-password',
    resetPasswordInput,
    rateLimit(
      { namespace: 'reset-password-ip', limit: 10, windowMs: 5 * 60 * 1000, key: ipKey },
      { namespace: 'reset-password-email', limit: 5, windowMs: 5 * 60 * 1000, key: (_req, res) => body<ResetPasswordBody>(res).email },
    ),
    async (_req, res) => {
      const input = body<ResetPasswordBody>(res);
      await authService.resetPassword(input);
      sendSuccess(res, { reset: true });
    },
  );

  // Controlled registration: only an authenticated institution admin can create a teacher.
  // Role and institutionId are intentionally absent from the request schema.
  router.post(
    '/register',
    requireAuth(authService),
    requireRole('institution_admin'),
    teacherInput,
    rateLimit(
      { namespace: 'teacher-register-ip', limit: 20, windowMs: 60 * 60 * 1000, key: ipKey },
      { namespace: 'teacher-register-email', limit: 5, windowMs: 60 * 60 * 1000, key: (_req, res) => body<CreateTeacherBody>(res).email },
    ),
    async (_req, res) => {
      const created = await authService.registerTeacher(res.locals.authPrincipal!, body<CreateTeacherBody>(res));
      sendSuccess(res, { user: created }, 201);
    },
  );

  return router;
}
