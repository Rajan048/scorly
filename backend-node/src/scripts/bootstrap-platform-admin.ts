import mongoose from 'mongoose';
import { z } from 'zod';
import { config } from '../config/env.js';
import { connectDatabase, closeDatabase } from '../db/mongoose.js';
import { logger } from '../lib/logger.js';
import { registrationPasswordSchema } from '../auth/schemas.js';
import { BcryptPasswordService } from '../auth/password.js';
import { UserModel } from '../models/user.js';

const bootstrapEmailSchema = z.string().trim().pipe(z.email()).transform((value) => value.toLowerCase());
const LOCK_ID = 'initial-platform-super-admin-v1';

async function main(): Promise<void> {
  const parsedEmail = bootstrapEmailSchema.safeParse(process.env.BOOTSTRAP_PLATFORM_ADMIN_EMAIL);
  const parsedPassword = registrationPasswordSchema.safeParse(process.env.BOOTSTRAP_PLATFORM_ADMIN_PASSWORD);
  if (!parsedEmail.success || !parsedPassword.success) {
    console.error('Bootstrap refused: provide a valid email and strong password through the one-time environment variables.');
    process.exitCode = 1;
    return;
  }

  await connectDatabase();
  const locks = mongoose.connection.collection<{ _id: string; createdAt: Date }>('_node_bootstrap_locks');
  try {
    if (await UserModel.exists({ role: 'platform_super_admin' })) {
      throw new Error('A platform super admin already exists');
    }

    try {
      await locks.insertOne({ _id: LOCK_ID, createdAt: new Date() });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new Error('Platform super-admin bootstrap is already claimed');
      throw error;
    }

    try {
      if (await UserModel.exists({ role: 'platform_super_admin' })) {
        throw new Error('A platform super admin already exists');
      }
      const passwordHash = await new BcryptPasswordService().hash(parsedPassword.data);
      await UserModel.create({
        name: 'Platform Super Admin',
        email: parsedEmail.data,
        passwordHash,
        role: 'platform_super_admin',
      });
    } catch (error) {
      await locks.deleteOne({ _id: LOCK_ID });
      throw error;
    }

    console.info('Platform super admin created. Remove the one-time bootstrap variables from the environment.');
  } finally {
    await closeDatabase();
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === 11000;
}

void main().catch((error: unknown) => {
  // Error text is omitted because database/provider errors may contain sensitive details.
  const errorType = error instanceof Error ? error.name : 'UnknownError';
  logger.error({ errorType }, 'Platform super-admin bootstrap failed');
  console.error('Platform super-admin bootstrap failed. No credentials were printed.');
  void closeDatabase().finally(() => { process.exitCode = 1; });
});
