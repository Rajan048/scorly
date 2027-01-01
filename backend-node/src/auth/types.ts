import type { InstitutionStatus } from '../models/institution.js';
import type { OtpPurpose } from '../models/password-reset-otp.js';
import type { UserRole, UserStatus } from '../models/user.js';
export type { UserRole, UserStatus } from '../models/user.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  institutionId: string | null;
  status: UserStatus;
  tokenVersion: number;
  passwordHash?: string;
  createdAt?: Date;
}

export type PublicUser = Omit<AuthUser, 'passwordHash' | 'tokenVersion' | 'status' | 'createdAt'>;

export interface UserManagementView extends PublicUser {
  status: UserStatus;
  createdAt: Date;
}

export interface InstitutionListView {
  id: string;
  name: string;
  slug: string;
  status: InstitutionStatus;
  createdAt: Date;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface PaginationInput {
  page: number;
  pageSize: number;
  status?: UserStatus | InstitutionStatus;
  search?: string;
  role?: UserRole;
  institutionId?: string;
}

export interface AuthPrincipal {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  institutionId: string | null;
  tokenVersion: number;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  institutionId?: string;
}

export interface NewInstitution {
  name: string;
  slug: string;
  createdBy: string;
}

export interface NewInstitutionAdmin {
  name: string;
  email: string;
  passwordHash: string;
}

export type TransactionRunner = <T>(fn: (session: unknown) => Promise<T>) => Promise<T>;

export interface AuthRepository {
  findByEmail(email: string): Promise<AuthUser | null>;
  findActiveByIdAndVersion(userId: string, tokenVersion: number): Promise<AuthUser | null>;
  isInstitutionActive(institutionId: string): Promise<boolean>;
  createTeacher(institutionId: string, user: Omit<NewUser, 'role' | 'institutionId'>): Promise<AuthUser>;
  findInstitutionUserById(userId: string, institutionId: string): Promise<AuthUser | null>;
  createInstitutionAndAdmin(
    institution: NewInstitution,
    admin: NewInstitutionAdmin,
  ): Promise<{ institutionId: string; admin: AuthUser }>;
  hasPlatformSuperAdmin(): Promise<boolean>;
  createPlatformSuperAdmin(user: Omit<NewUser, 'role' | 'institutionId'>): Promise<AuthUser>;
  incrementTokenVersion(userId: string, expectedVersion: number): Promise<boolean>;
  changePasswordWithTokenInvalidation(
    userId: string,
    expectedVersion: number,
    passwordHash: string,
  ): Promise<boolean>;
  updatePasswordAndBumpTokenVersion(email: string, passwordHash: string, session?: unknown): Promise<boolean>;
  listInstitutionTeachers(institutionId: string, input: PaginationInput): Promise<PaginatedResult<UserManagementView>>;
  setInstitutionUserStatus(
    userId: string,
    institutionId: string,
    status: UserStatus,
  ): Promise<UserManagementView | null>;
  revokeInstitutionUserSessions(userId: string, institutionId: string): Promise<'updated' | 'missing'>;
  listInstitutions(input: PaginationInput): Promise<PaginatedResult<InstitutionListView>>;
  setInstitutionStatus(
    institutionId: string,
    status: InstitutionStatus,
  ): Promise<InstitutionListView | null>;
  listUsers(input: PaginationInput): Promise<PaginatedResult<UserManagementView>>;
  setPlatformUserStatus(userId: string, status: UserStatus): Promise<UserManagementView | null>;
  revokeUserSessions(userId: string): Promise<'updated' | 'missing'>;
}

export interface OtpRecord {
  id: string;
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  used: number;
  attempts: number;
  maxAttempts: number;
  resendCount: number;
  createdAt: Date;
}

export interface NewOtpRecord {
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  resendCount: number;
}

export interface OtpRepository {
  findRecent(email: string, purpose: OtpPurpose, since: Date): Promise<OtpRecord[]>;
  findActiveLatest(email: string, purpose: OtpPurpose): Promise<OtpRecord | null>;
  create(record: NewOtpRecord, session?: unknown): Promise<OtpRecord>;
  invalidateActive(email: string, purpose: OtpPurpose, session?: unknown): Promise<void>;
  consume(recordId: string, session?: unknown, now?: Date): Promise<boolean>;
  recordFailedAttempt(recordId: string, maxAttempts: number, session?: unknown): Promise<void>;
  invalidateById(recordId: string, session?: unknown): Promise<void>;
}

export interface PasswordService {
  hash(password: string): Promise<string>;
  verify(password: string, passwordHash: string): Promise<boolean>;
}
