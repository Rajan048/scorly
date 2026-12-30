import mongoose, { Types, type HydratedDocument } from 'mongoose';
import { InstitutionModel } from '../models/institution.js';
import { UserModel, type UserFields } from '../models/user.js';
import type {
  AuthRepository,
  AuthUser,
  NewInstitution,
  NewInstitutionAdmin,
  NewUser,
} from './types.js';

export function buildTenantUserFilter(userId: string, institutionId: string) {
  return {
    _id: new Types.ObjectId(userId),
    institutionId: new Types.ObjectId(institutionId),
    role: { $in: ['institution_admin', 'teacher'] },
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
  };
  if (includePasswordHash) base.passwordHash = doc.passwordHash;
  return base;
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
}

export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === 11000;
}

