import type { RequestHandler } from 'express';
import type { AuthService } from './auth-service.js';
import type { UserRole } from '../models/user.js';
import { AppError } from '../middleware/app-error.js';
import type { InstitutionId } from '../types/tenant-context.js';

export function requireAuth(authService: AuthService): RequestHandler {
  return async (req, res, next) => {
    const authorization = req.get('authorization') ?? '';
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match?.[1]) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }

    try {
      const principal = await authService.authenticateAccessToken(match[1]);
      res.locals.authPrincipal = principal;
      if (principal.institutionId) {
        res.locals.tenantContext = {
          institutionId: principal.institutionId as InstitutionId,
        };
      }
      const requestId = res.locals.requestId;
      if (requestId) {
        res.locals.requestContext = Object.freeze({
          requestId,
          ...(res.locals.tenantContext ? { tenant: res.locals.tenantContext } : {}),
        });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (_req, res, next) => {
    const principal = res.locals.authPrincipal;
    if (!principal) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
      return;
    }
    if (!allowedRoles.includes(principal.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
      return;
    }
    next();
  };
}
