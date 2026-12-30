import type { UserRole, UserStatus } from '../models/user.js';
export type { UserRole } from '../models/user.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  institutionId: string | null;
  status: UserStatus;
  tokenVersion: number;
  passwordHash?: string;
}

export type PublicUser = Omit<AuthUser, 'passwordHash' | 'tokenVersion' | 'status'>;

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
}

export interface PasswordService {
  hash(password: string): Promise<string>;
  verify(password: string, passwordHash: string): Promise<boolean>;
}
