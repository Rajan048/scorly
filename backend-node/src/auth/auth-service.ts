import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../middleware/app-error.js';
import { issueAccessToken, verifyAccessToken } from '../lib/jwt.js';
import { MongooseOtpRepository } from './mongoose-otp-repository.js';
import { OtpService } from './otp-service.js';
import { BcryptPasswordService } from './password.js';
import { isDuplicateKeyError } from './mongoose-auth-repository.js';
import { mongooseTransactionRunner } from './transaction.js';
import type {
  AuthPrincipal,
  AuthRepository,
  AuthUser,
  InstitutionListView,
  NewInstitutionAdmin,
  PaginatedResult,
  PaginationInput,
  PasswordService,
  PublicUser,
  TransactionRunner,
  UserManagementView,
  UserStatus,
} from './types.js';
import type { InstitutionStatus } from '../models/institution.js';

export class AuthService {
  private readonly dummyPasswordHash: Promise<string>;

  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService = new BcryptPasswordService(),
    private readonly otpService: OtpService = new OtpService(new MongooseOtpRepository()),
    private readonly transaction: TransactionRunner = mongooseTransactionRunner,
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
      throw forbidden();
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
      throw forbidden();
    }
    const user = await this.repository.findInstitutionUserById(userId, principal.institutionId);
    if (!user) throw userNotFound();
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
      throw forbidden();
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

  async changePassword(principal: AuthPrincipal, currentPassword: string, newPassword: string): Promise<void> {
    const dummyHash = await this.dummyPasswordHash;
    const user = await this.repository.findByEmail(principal.email);
    const matches = await this.passwords.verify(currentPassword, user?.passwordHash ?? dummyHash);

    if (!user || user.id !== principal.userId || user.status !== 'active' || !matches) {
      throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    }
    if (user.institutionId && !await this.repository.isInstitutionActive(user.institutionId)) {
      throw unauthorized();
    }

    const passwordHash = await this.passwords.hash(newPassword);
    const updated = await this.repository.changePasswordWithTokenInvalidation(
      user.id,
      principal.tokenVersion,
      passwordHash,
    );
    if (!updated) throw unauthorized();
  }

  /** Always performs the same checks; the route returns a generic response regardless of outcome. */
  async forgotPassword(email: string): Promise<void> {
    const cleanEmail = normalizeEmail(email);
    // Enforce resend limits independent of account existence.
    await this.otpService.checkResendLimit(cleanEmail);
    // Equalize OTP derivation work for unknown or ineligible accounts.
    this.otpService.generateHashedOtp();

    const user = await this.repository.findByEmail(cleanEmail);
    if (
      user
      && user.status === 'active'
      && (!user.institutionId || await this.repository.isInstitutionActive(user.institutionId))
    ) {
      await this.otpService.issue(cleanEmail);
    }
  }

  async verifyOtp(email: string, otp: string): Promise<void> {
    await this.otpService.verify(normalizeEmail(email), otp);
  }

  async resetPassword(input: { email: string; otp: string; newPassword: string }): Promise<void> {
    const cleanEmail = normalizeEmail(input.email);
    const passwordHash = await this.passwords.hash(input.newPassword);

    await this.transaction(async (session) => {
      await this.otpService.verify(cleanEmail, input.otp, { consume: true, session });
      const user = await this.repository.findByEmail(cleanEmail);
      if (user?.institutionId && !await this.repository.isInstitutionActive(user.institutionId)) {
        throw invalidOtp();
      }
      const updated = await this.repository.updatePasswordAndBumpTokenVersion(cleanEmail, passwordHash, session);
      if (!updated) throw invalidOtp();
    });
  }

  async listInstitutionTeachers(
    principal: AuthPrincipal,
    input: PaginationInput,
  ): Promise<PaginatedResult<UserManagementView>> {
    const institutionId = this.requireInstitutionAdmin(principal);
    return this.repository.listInstitutionTeachers(institutionId, input);
  }

  async setInstitutionUserStatus(
    principal: AuthPrincipal,
    userId: string,
    status: UserStatus,
  ): Promise<UserManagementView> {
    const institutionId = this.requireInstitutionAdmin(principal);
    if (userId === principal.userId) {
      throw new AppError(400, 'INVALID_STATUS_UPDATE', 'Administrators cannot change their own status');
    }
    const updated = await this.repository.setInstitutionUserStatus(userId, institutionId, status);
    if (!updated) throw userNotFound();
    return updated;
  }

  async revokeInstitutionUserSessions(principal: AuthPrincipal, userId: string): Promise<void> {
    const institutionId = this.requireInstitutionAdmin(principal);
    if (userId === principal.userId) {
      throw new AppError(400, 'INVALID_STATUS_UPDATE', 'Administrators cannot revoke their own sessions');
    }
    const result = await this.repository.revokeInstitutionUserSessions(userId, institutionId);
    if (result !== 'updated') throw userNotFound();
  }

  async listInstitutions(principal: AuthPrincipal, input: PaginationInput): Promise<PaginatedResult<InstitutionListView>> {
    this.requirePlatformAdmin(principal);
    return this.repository.listInstitutions(input);
  }

  async setInstitutionStatus(
    principal: AuthPrincipal,
    institutionId: string,
    status: InstitutionStatus,
  ): Promise<InstitutionListView> {
    this.requirePlatformAdmin(principal);
    const updated = await this.repository.setInstitutionStatus(institutionId, status);
    if (!updated) throw institutionNotFound();
    return updated;
  }

  async listUsers(principal: AuthPrincipal, input: PaginationInput): Promise<PaginatedResult<UserManagementView>> {
    this.requirePlatformAdmin(principal);
    return this.repository.listUsers(input);
  }

  async setPlatformUserStatus(
    principal: AuthPrincipal,
    userId: string,
    status: UserStatus,
  ): Promise<UserManagementView> {
    this.requirePlatformAdmin(principal);
    if (userId === principal.userId) {
      throw new AppError(400, 'INVALID_STATUS_UPDATE', 'Administrators cannot change their own status');
    }
    const updated = await this.repository.setPlatformUserStatus(userId, status);
    if (!updated) throw userNotFound();
    return updated;
  }

  async revokeUserSessions(principal: AuthPrincipal, userId: string): Promise<void> {
    this.requirePlatformAdmin(principal);
    if (userId === principal.userId) {
      throw new AppError(400, 'INVALID_STATUS_UPDATE', 'Administrators cannot revoke their own sessions');
    }
    const result = await this.repository.revokeUserSessions(userId);
    if (result !== 'updated') throw userNotFound();
  }

  private requireInstitutionAdmin(principal: AuthPrincipal): string {
    if (principal.role !== 'institution_admin' || !principal.institutionId) throw forbidden();
    return principal.institutionId;
  }

  private requirePlatformAdmin(principal: AuthPrincipal): void {
    if (principal.role !== 'platform_super_admin') throw forbidden();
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

function forbidden(): AppError {
  return new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
}

function userNotFound(): AppError {
  return new AppError(404, 'USER_NOT_FOUND', 'User not found');
}

function institutionNotFound(): AppError {
  return new AppError(404, 'INSTITUTION_NOT_FOUND', 'Institution not found');
}

function registrationFailed(): AppError {
  return new AppError(400, 'REGISTRATION_FAILED', 'Registration could not be completed');
}

function invalidOtp(): AppError {
  return new AppError(400, 'INVALID_OR_EXPIRED_OTP', 'Invalid or expired OTP');
}
