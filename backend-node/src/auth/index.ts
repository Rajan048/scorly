export { AuthService, normalizeEmail, toPublicUser } from './auth-service.js';
export { requireAuth, requireRole } from './auth-middleware.js';
export { BcryptPasswordService, passwordPolicy } from './password.js';
export { createAuthRouter } from './routes.js';
export { createInstitutionRouter } from '../institution/routes.js';
export { createPlatformRouter } from '../platform/routes.js';
export type { AuthPrincipal, AuthRepository, AuthUser, PasswordService, PublicUser, UserRole } from './types.js';
