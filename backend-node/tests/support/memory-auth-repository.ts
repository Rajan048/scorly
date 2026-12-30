import { Types } from 'mongoose';
import type { AuthRepository, AuthUser, NewInstitution, NewInstitutionAdmin, NewUser } from '../../src/auth/types.js';

export class MemoryAuthRepository implements AuthRepository {
  readonly users = new Map<string, AuthUser>();
  readonly institutions = new Map<string, { id: string; name: string; slug: string; createdBy: string; status: 'active' | 'suspended' }>();

  seedUser(input: Omit<AuthUser, 'id' | 'tokenVersion' | 'status'> & Partial<Pick<AuthUser, 'id' | 'tokenVersion' | 'status'>>): AuthUser {
    const user: AuthUser = {
      id: input.id ?? new Types.ObjectId().toString(),
      name: input.name,
      email: input.email.trim().toLowerCase(),
      role: input.role,
      institutionId: input.institutionId,
      status: input.status ?? 'active',
      tokenVersion: input.tokenVersion ?? 0,
      ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
    };
    this.users.set(user.id, user);
    return user;
  }

  seedInstitution(name = 'Institution A', slug = 'institution-a', createdBy = new Types.ObjectId().toString()): string {
    const id = new Types.ObjectId().toString();
    this.institutions.set(id, { id, name, slug, createdBy, status: 'active' });
    return id;
  }

  async findByEmail(email: string): Promise<AuthUser | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async findActiveByIdAndVersion(userId: string, tokenVersion: number): Promise<AuthUser | null> {
    const user = this.users.get(userId);
    return user?.status === 'active' && user.tokenVersion === tokenVersion ? user : null;
  }

  async isInstitutionActive(institutionId: string): Promise<boolean> {
    return this.institutions.get(institutionId)?.status === 'active';
  }

  async createTeacher(institutionId: string, input: Omit<NewUser, 'role' | 'institutionId'>): Promise<AuthUser> {
    if ([...this.users.values()].some((user) => user.email === input.email)) {
      throw Object.assign(new Error('duplicate key'), { code: 11000 });
    }
    const user = this.seedUser({
      ...input,
      role: 'teacher',
      institutionId,
      passwordHash: input.passwordHash,
    });
    return user;
  }

  async findInstitutionUserById(userId: string, institutionId: string): Promise<AuthUser | null> {
    const user = this.users.get(userId);
    if (!user || user.institutionId !== institutionId) return null;
    if (!['institution_admin', 'teacher'].includes(user.role)) return null;
    return user;
  }

  async createInstitutionAndAdmin(
    institution: NewInstitution,
    admin: NewInstitutionAdmin,
  ): Promise<{ institutionId: string; admin: AuthUser }> {
    if ([...this.users.values()].some((user) => user.email === admin.email)
      || [...this.institutions.values()].some((existing) => existing.slug === institution.slug)) {
      throw Object.assign(new Error('duplicate key'), { code: 11000 });
    }

    const institutionId = this.seedInstitution(institution.name, institution.slug, institution.createdBy);
    const user = this.seedUser({
      ...admin,
      role: 'institution_admin',
      institutionId,
    });
    return { institutionId, admin: user };
  }

  async hasPlatformSuperAdmin(): Promise<boolean> {
    return [...this.users.values()].some((user) => user.role === 'platform_super_admin');
  }

  async createPlatformSuperAdmin(input: Omit<NewUser, 'role' | 'institutionId'>): Promise<AuthUser> {
    if (await this.hasPlatformSuperAdmin()) throw Object.assign(new Error('already exists'), { code: 11000 });
    return this.seedUser({ ...input, role: 'platform_super_admin', institutionId: null });
  }

  async incrementTokenVersion(userId: string, expectedVersion: number): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user || user.status !== 'active' || user.tokenVersion !== expectedVersion) return false;
    user.tokenVersion += 1;
    return true;
  }
}

export class FakePasswordService {
  async hash(password: string): Promise<string> {
    return `test-hash:${password}`;
  }

  async verify(password: string, encoded: string): Promise<boolean> {
    return encoded === `test-hash:${password}`;
  }
}
