import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../middleware/app-error.js';
import { issueAccessToken, verifyAccessToken } from '../lib/jwt.js';
import { BcryptPasswordService } from './password.js';
import { isDuplicateKeyError } from './mongoose-auth-repository.js';
import type {
  AuthPrincipal,
  AuthRepository,
  AuthUser,
  NewInstitutionAdmin,
  PasswordService,
  PublicUser,
} from './types.js';

export class AuthService {
  private readonly dummyPasswordHash: Promise<string>;

  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService = new BcryptPasswordService(),
  ) {
    // Start the dummy hash during service setup so the first unknown-email login
    // does not incur a one-off timing difference from a known-email login.
    this.dummyPasswordHash = passwords.hash(randomBytes(32).toString('base64url'));
  }

  async login(email: string, password: string): Promise<{
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    user: PublicUser;
  }> {
    const dummyHash = await this.dummyPasswordHash;
    const user = await this.repository.findByEmail(normalizeEmail(email));
    const hashToVerify = user?.passwordHash ?? dummyHash;
    const candidateCheck = this.passwords.verify(password, hashToVerify);
    const passwordMatches = user?.passwordHash?.startsWith('$pbkdf2-sha256$')
      ? (await Promise.all([candidateCheck, this.passwords.verify(password, dummyHash)]))[0]
      : await candidateCheck;

    if (!user || user.status !== 'active' || !passwordMatches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (user.institutionId && !await this.repository.isInstitutionActive(user.institutionId)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const accessToken = await issueAccessToken(user.id, { ver: user.tokenVersion });
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: config.jwtAccessTokenTtlSeconds,
      user: toPublicUser(user),
    };
  }

  async authenticateAccessToken(token: string): Promise<AuthPrincipal> {
    let payload;
    try {
      payload = await verifyAccessToken(token);
    } catch {
      throw unauthorized();
    }

    if (typeof payload.sub !== 'string'
      || !Number.isSafeInteger(payload.ver)
      || (payload.ver as number) < 0) {
      throw unauthorized();
    }

    const user = await this.repository.findActiveByIdAndVersion(payload.sub, payload.ver as number);
    if (!user || user.status !== 'active') throw unauthorized();
    if (user.role !== 'platform_super_admin' && !user.institutionId) throw unauthorized();
    if (user.institutionId && !await this.repository.isInstitutionActive(user.institutionId)) throw unauthorized();

    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId,
      tokenVersion: user.tokenVersion,
    };
  }

  async logout(principal: AuthPrincipal): Promise<void> {
    const invalidated = await this.repository.incrementTokenVersion(principal.userId, principal.tokenVersion);
    if (!invalidated) throw unauthorized();
  }

  async me(principal: AuthPrincipal): Promise<PublicUser> {
    const user = await this.repository.findActiveByIdAndVersion(principal.userId, principal.tokenVersion);
    if (!user) throw unauthorized();
    if (user.institutionId && !await this.repository.isInstitutionActive(user.institutionId)) throw unauthorized();
    return toPublicUser(user);
  }

  async registerTeacher(
    principal: AuthPrincipal,
    input: { name: string; email: string; password: string },
  ): Promise<PublicUser> {
    if (principal.role !== 'institution_admin' || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
    }

    const email = normalizeEmail(input.email);
    if (await this.repository.findByEmail(email)) throw registrationFailed();

    try {
      const created = await this.repository.createTeacher(principal.institutionId, {
        name: input.name.trim(),
        email,
        passwordHash: await this.passwords.hash(input.password),
      });
      return toPublicUser(created);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw registrationFailed();
      throw error;
    }
  }

  async getInstitutionUser(principal: AuthPrincipal, userId: string): Promise<PublicUser> {
    if (principal.role !== 'institution_admin' || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
    }
    const user = await this.repository.findInstitutionUserById(userId, principal.institutionId);
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    return toPublicUser(user);
  }

  async provisionInstitution(
    principal: AuthPrincipal,
    input: {
      institution: { name: string; slug: string };
      admin: { name: string; email: string; password: string };
    },
  ): Promise<{ institutionId: string; admin: PublicUser }> {
    if (principal.role !== 'platform_super_admin') {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
    }

    const admin: NewInstitutionAdmin = {
      name: input.admin.name.trim(),
      email: normalizeEmail(input.admin.email),
      passwordHash: await this.passwords.hash(input.admin.password),
    };

    try {
      const result = await this.repository.createInstitutionAndAdmin({
        name: input.institution.name.trim(),
        slug: input.institution.slug.trim().toLowerCase(),
        createdBy: principal.userId,
      }, admin);
      return { institutionId: result.institutionId, admin: toPublicUser(result.admin) };
    } catch (error) {
      if (isDuplicateKeyError(error)) throw registrationFailed();
      throw error;
    }
  }

}

export function toPublicUser(user: AuthUser): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    institutionId: user.institutionId,
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function unauthorized(): AppError {
  return new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
}

function registrationFailed(): AppError {
  return new AppError(400, 'REGISTRATION_FAILED', 'Registration could not be completed');
}
