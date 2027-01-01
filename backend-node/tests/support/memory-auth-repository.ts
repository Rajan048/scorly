import { Types } from 'mongoose';
import type {
  AuthRepository,
  AuthUser,
  InstitutionListView,
  NewInstitution,
  NewInstitutionAdmin,
  NewUser,
  PaginatedResult,
  PaginationInput,
  UserManagementView,
} from '../../src/auth/types.js';
import type { InstitutionStatus } from '../../src/models/institution.js';
import type { UserStatus } from '../../src/models/user.js';

interface MemoryInstitution {
  id: string;
  name: string;
  slug: string;
  createdBy: string;
  status: InstitutionStatus;
  createdAt: Date;
}

function matchesSearch(search: string, needle?: string): boolean {
  const value = needle?.trim().toLowerCase();
  return !value || search.toLowerCase().includes(value);
}

function paginate<T>(items: T[], input: PaginationInput): PaginatedResult<T> {
  const total = items.length;
  const start = (input.page - 1) * input.pageSize;
  return {
    items: items.slice(start, start + input.pageSize),
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / input.pageSize),
    },
  };
}

function toUserManagementView(user: AuthUser): UserManagementView {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    institutionId: user.institutionId,
    status: user.status,
    createdAt: user.createdAt ?? new Date(0),
  };
}

function toInstitutionListView(institution: MemoryInstitution): InstitutionListView {
  return {
    id: institution.id,
    name: institution.name,
    slug: institution.slug,
    status: institution.status,
    createdAt: institution.createdAt,
  };
}

export class MemoryAuthRepository implements AuthRepository {
  readonly users = new Map<string, AuthUser>();
  readonly institutions = new Map<string, MemoryInstitution>();

  seedUser(
    input: Omit<AuthUser, 'id' | 'tokenVersion' | 'status' | 'createdAt'>
      & Partial<Pick<AuthUser, 'id' | 'tokenVersion' | 'status' | 'createdAt'>>,
  ): AuthUser {
    const user: AuthUser = {
      id: input.id ?? new Types.ObjectId().toString(),
      name: input.name,
      email: input.email.trim().toLowerCase(),
      role: input.role,
      institutionId: input.institutionId,
      status: input.status ?? 'active',
      tokenVersion: input.tokenVersion ?? 0,
      createdAt: input.createdAt ?? new Date(),
      ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
    };
    this.users.set(user.id, user);
    return user;
  }

  seedInstitution(name = 'Institution A', slug = 'institution-a', createdBy = new Types.ObjectId().toString()): string {
    const id = new Types.ObjectId().toString();
    this.institutions.set(id, {
      id,
      name,
      slug,
      createdBy,
      status: 'active',
      createdAt: new Date(),
    });
    return id;
  }

  setInstitutionStatusInMemory(institutionId: string, status: InstitutionStatus): void {
    const institution = this.institutions.get(institutionId);
    if (!institution) return;
    institution.status = status;
    if (status === 'suspended') {
      for (const user of this.users.values()) {
        if (user.institutionId === institutionId) user.tokenVersion += 1;
      }
    }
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
    return this.seedUser({
      ...input,
      role: 'teacher',
      institutionId,
      passwordHash: input.passwordHash,
    });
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

  async changePasswordWithTokenInvalidation(
    userId: string,
    expectedVersion: number,
    passwordHash: string,
  ): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user || user.status !== 'active' || user.tokenVersion !== expectedVersion) return false;
    user.passwordHash = passwordHash;
    user.tokenVersion += 1;
    return true;
  }

  async updatePasswordAndBumpTokenVersion(email: string, passwordHash: string): Promise<boolean> {
    const user = await this.findByEmail(email);
    if (!user || user.status !== 'active') return false;
    user.passwordHash = passwordHash;
    user.tokenVersion += 1;
    return true;
  }

  async listInstitutionTeachers(institutionId: string, input: PaginationInput): Promise<PaginatedResult<UserManagementView>> {
    const users = [...this.users.values()]
      .filter((user) => user.institutionId === institutionId && user.role === 'teacher')
      .filter((user) => (!input.status || user.status === input.status)
        && matchesSearch(`${user.name} ${user.email}`, input.search))
      .sort((a, b) => a.email.localeCompare(b.email))
      .map(toUserManagementView);
    return paginate(users, input);
  }

  async setInstitutionUserStatus(
    userId: string,
    institutionId: string,
    status: UserStatus,
  ): Promise<UserManagementView | null> {
    const user = this.users.get(userId);
    if (!user || user.institutionId !== institutionId || !['institution_admin', 'teacher'].includes(user.role)) {
      return null;
    }
    user.status = status;
    user.tokenVersion += 1;
    return toUserManagementView(user);
  }

  async revokeInstitutionUserSessions(userId: string, institutionId: string): Promise<'updated' | 'missing'> {
    const user = this.users.get(userId);
    if (!user || user.institutionId !== institutionId || !['institution_admin', 'teacher'].includes(user.role)) {
      return 'missing';
    }
    user.tokenVersion += 1;
    return 'updated';
  }

  async listInstitutions(input: PaginationInput): Promise<PaginatedResult<InstitutionListView>> {
    const institutions = [...this.institutions.values()]
      .filter((inst) => (!input.status || inst.status === input.status)
        && matchesSearch(`${inst.name} ${inst.slug}`, input.search))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(toInstitutionListView);
    return paginate(institutions, input);
  }

  async setInstitutionStatus(
    institutionId: string,
    status: InstitutionStatus,
  ): Promise<InstitutionListView | null> {
    const institution = this.institutions.get(institutionId);
    if (!institution) return null;
    institution.status = status;
    if (status === 'suspended') {
      for (const user of this.users.values()) {
        if (user.institutionId === institutionId) user.tokenVersion += 1;
      }
    }
    return toInstitutionListView(institution);
  }

  async listUsers(input: PaginationInput): Promise<PaginatedResult<UserManagementView>> {
    const users = [...this.users.values()]
      .filter((user) => (!input.institutionId || user.institutionId === input.institutionId)
        && (!input.role || user.role === input.role)
        && (!input.status || user.status === input.status)
        && matchesSearch(`${user.name} ${user.email}`, input.search))
      .sort((a, b) => a.email.localeCompare(b.email))
      .map(toUserManagementView);
    return paginate(users, input);
  }

  async setPlatformUserStatus(userId: string, status: UserStatus): Promise<UserManagementView | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    user.status = status;
    user.tokenVersion += 1;
    return toUserManagementView(user);
  }

  async revokeUserSessions(userId: string): Promise<'updated' | 'missing'> {
    const user = this.users.get(userId);
    if (!user) return 'missing';
    user.tokenVersion += 1;
    return 'updated';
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
