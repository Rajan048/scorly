import mongoose, { Types, type ClientSession, type HydratedDocument, type QueryFilter } from 'mongoose';
import { InstitutionModel, type InstitutionFields } from '../models/institution.js';
import { UserModel, type UserFields } from '../models/user.js';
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
} from './types.js';

export function buildTenantUserFilter(userId: string, institutionId: string) {
  return {
    _id: new Types.ObjectId(userId),
    institutionId: new Types.ObjectId(institutionId),
    role: { $in: ['institution_admin', 'teacher'] },
  } as const;
}

export function buildTenantTeacherFilter(userId: string, institutionId: string) {
  return {
    _id: new Types.ObjectId(userId),
    institutionId: new Types.ObjectId(institutionId),
    role: 'teacher',
  } as const;
}

function toAuthUser(doc: HydratedDocument<UserFields>, includePasswordHash = false): AuthUser {
  const base: AuthUser = {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    institutionId: doc.institutionId?.toString() ?? null,
    status: doc.status,
    tokenVersion: doc.tokenVersion,
    createdAt: doc.createdAt,
  };
  if (includePasswordHash) base.passwordHash = doc.passwordHash;
  return base;
}

function toUserManagementView(doc: HydratedDocument<UserFields>): UserManagementView {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    institutionId: doc.institutionId?.toString() ?? null,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}

function toInstitutionListView(doc: HydratedDocument<InstitutionFields>): InstitutionListView {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex(search?: string): RegExp | undefined {
  const trimmed = search?.trim();
  return trimmed ? new RegExp(escapeRegex(trimmed), 'i') : undefined;
}

function pagination(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

function paginateOptions(input: PaginationInput) {
  return {
    skip: (input.page - 1) * input.pageSize,
    limit: input.pageSize,
    sort: { createdAt: -1 as const, _id: -1 as const },
  };
}

export class MongooseAuthRepository implements AuthRepository {
  async findByEmail(email: string): Promise<AuthUser | null> {
    const user = await UserModel.findOne({ email }).select('+passwordHash').exec();
    return user ? toAuthUser(user, true) : null;
  }

  async findActiveByIdAndVersion(userId: string, tokenVersion: number): Promise<AuthUser | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const user = await UserModel.findOne({
      _id: new Types.ObjectId(userId),
      tokenVersion,
      status: 'active',
    }).exec();
    return user ? toAuthUser(user) : null;
  }

  async isInstitutionActive(institutionId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(institutionId)) return false;
    return Boolean(await InstitutionModel.exists({
      _id: new Types.ObjectId(institutionId),
      status: 'active',
    }));
  }

  async createTeacher(
    institutionId: string,
    user: Omit<NewUser, 'role' | 'institutionId'>,
  ): Promise<AuthUser> {
    const created = await UserModel.create({
      ...user,
      role: 'teacher',
      institutionId: new Types.ObjectId(institutionId),
    });
    return toAuthUser(created);
  }

  async findInstitutionUserById(userId: string, institutionId: string): Promise<AuthUser | null> {
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(institutionId)) return null;
    const user = await UserModel.findOne(buildTenantUserFilter(userId, institutionId)).exec();
    return user ? toAuthUser(user) : null;
  }

  async createInstitutionAndAdmin(
    institution: NewInstitution,
    admin: NewInstitutionAdmin,
  ): Promise<{ institutionId: string; admin: AuthUser }> {
    return mongoose.connection.transaction(async (session) => {
      const [createdInstitution] = await InstitutionModel.create([{
        name: institution.name,
        slug: institution.slug,
        createdBy: new Types.ObjectId(institution.createdBy),
      }], { session });
      if (!createdInstitution) throw new Error('Institution creation returned no document');

      const [createdAdmin] = await UserModel.create([{
        name: admin.name,
        email: admin.email,
        passwordHash: admin.passwordHash,
        role: 'institution_admin',
        institutionId: createdInstitution._id,
      }], { session });
      if (!createdAdmin) throw new Error('Institution admin creation returned no document');

      return {
        institutionId: createdInstitution._id.toString(),
        admin: toAuthUser(createdAdmin),
      };
    });
  }

  async hasPlatformSuperAdmin(): Promise<boolean> {
    return Boolean(await UserModel.exists({ role: 'platform_super_admin' }));
  }

  async createPlatformSuperAdmin(user: Omit<NewUser, 'role' | 'institutionId'>): Promise<AuthUser> {
    const created = await UserModel.create({ ...user, role: 'platform_super_admin' });
    return toAuthUser(created);
  }

  async incrementTokenVersion(userId: string, expectedVersion: number): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const result = await UserModel.updateOne({
      _id: new Types.ObjectId(userId),
      tokenVersion: expectedVersion,
      status: 'active',
    }, { $inc: { tokenVersion: 1 } }).exec();
    return result.modifiedCount === 1;
  }

  async changePasswordWithTokenInvalidation(
    userId: string,
    expectedVersion: number,
    passwordHash: string,
  ): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const result = await UserModel.updateOne({
      _id: new Types.ObjectId(userId),
      tokenVersion: expectedVersion,
      status: 'active',
    }, {
      $set: { passwordHash },
      $inc: { tokenVersion: 1 },
    }).exec();
    return result.modifiedCount === 1;
  }

  async updatePasswordAndBumpTokenVersion(
    email: string,
    passwordHash: string,
    session?: unknown,
  ): Promise<boolean> {
    const result = await UserModel.updateOne(
      { email, status: 'active' },
      {
        $set: { passwordHash },
        $inc: { tokenVersion: 1 },
      },
      { session: session as ClientSession | undefined },
    ).exec();
    return result.modifiedCount === 1;
  }

  async listInstitutionTeachers(
    institutionId: string,
    input: PaginationInput,
  ): Promise<PaginatedResult<UserManagementView>> {
    if (!Types.ObjectId.isValid(institutionId)) {
      return { items: [], pagination: pagination(input.page, input.pageSize, 0) };
    }
    const filter: QueryFilter<UserFields> = {
      institutionId: new Types.ObjectId(institutionId),
      role: 'teacher',
    };
    if (input.status) filter.status = input.status as UserFields['status'];
    const search = buildSearchRegex(input.search);
    if (search) filter.$or = [{ name: search }, { email: search }];

    const [docs, total] = await Promise.all([
      UserModel.find(filter, null, paginateOptions(input)).exec(),
      UserModel.countDocuments(filter).exec(),
    ]);
    return {
      items: docs.map(toUserManagementView),
      pagination: pagination(input.page, input.pageSize, total),
    };
  }

  async setInstitutionUserStatus(
    userId: string,
    institutionId: string,
    status: 'active' | 'disabled',
  ): Promise<UserManagementView | null> {
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(institutionId)) return null;
    const updated = await UserModel.findOneAndUpdate(
      buildTenantTeacherFilter(userId, institutionId),
      { $set: { status }, $inc: { tokenVersion: 1 } },
      { returnDocument: 'after' },
    ).exec();
    return updated ? toUserManagementView(updated) : null;
  }

  async revokeInstitutionUserSessions(userId: string, institutionId: string): Promise<'updated' | 'missing'> {
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(institutionId)) return 'missing';
    const result = await UserModel.updateOne(
      buildTenantTeacherFilter(userId, institutionId),
      { $inc: { tokenVersion: 1 } },
    ).exec();
    return result.matchedCount === 1 ? 'updated' : 'missing';
  }

  async listInstitutions(input: PaginationInput): Promise<PaginatedResult<InstitutionListView>> {
    const filter: QueryFilter<InstitutionFields> = {};
    if (input.status) filter.status = input.status as InstitutionFields['status'];
    const search = buildSearchRegex(input.search);
    if (search) filter.$or = [{ name: search }, { slug: search }];

    const [docs, total] = await Promise.all([
      InstitutionModel.find(filter, null, paginateOptions(input)).exec(),
      InstitutionModel.countDocuments(filter).exec(),
    ]);
    return {
      items: docs.map(toInstitutionListView),
      pagination: pagination(input.page, input.pageSize, total),
    };
  }

  async setInstitutionStatus(
    institutionId: string,
    status: 'active' | 'suspended',
  ): Promise<InstitutionListView | null> {
    if (!Types.ObjectId.isValid(institutionId)) return null;
    return mongoose.connection.transaction(async (session) => {
      const updated = await InstitutionModel.findOneAndUpdate(
        { _id: new Types.ObjectId(institutionId) },
        { $set: { status } },
        { returnDocument: 'after', session },
      ).exec();
      if (!updated) return null;

      if (status === 'suspended') {
        // Revoke all outstanding sessions for this institution in the same transaction.
        await UserModel.updateMany(
          { institutionId: new Types.ObjectId(institutionId) },
          { $inc: { tokenVersion: 1 } },
          { session },
        ).exec();
      }
      return toInstitutionListView(updated);
    });
  }

  async listUsers(input: PaginationInput): Promise<PaginatedResult<UserManagementView>> {
    const filter: QueryFilter<UserFields> = {};
    if (input.institutionId) {
      if (!Types.ObjectId.isValid(input.institutionId)) {
        return { items: [], pagination: pagination(input.page, input.pageSize, 0) };
      }
      filter.institutionId = new Types.ObjectId(input.institutionId);
    }
    if (input.role) filter.role = input.role;
    if (input.status) filter.status = input.status as UserFields['status'];
    const search = buildSearchRegex(input.search);
    if (search) filter.$or = [{ name: search }, { email: search }];

    const [docs, total] = await Promise.all([
      UserModel.find(filter, null, paginateOptions(input)).exec(),
      UserModel.countDocuments(filter).exec(),
    ]);
    return {
      items: docs.map(toUserManagementView),
      pagination: pagination(input.page, input.pageSize, total),
    };
  }

  async setPlatformUserStatus(userId: string, status: 'active' | 'disabled'): Promise<UserManagementView | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const updated = await UserModel.findOneAndUpdate(
      { _id: new Types.ObjectId(userId) },
      { $set: { status }, $inc: { tokenVersion: 1 } },
      { returnDocument: 'after' },
    ).exec();
    return updated ? toUserManagementView(updated) : null;
  }

  async revokeUserSessions(userId: string): Promise<'updated' | 'missing'> {
    if (!Types.ObjectId.isValid(userId)) return 'missing';
    const result = await UserModel.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $inc: { tokenVersion: 1 } },
    ).exec();
    return result.matchedCount === 1 ? 'updated' : 'missing';
  }
}

export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === 11000;
}
