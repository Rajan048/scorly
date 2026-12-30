import mongoose from 'mongoose';
import { config, type AppConfig } from '../config/env.js';
import { InstitutionModel } from '../models/institution.js';
import { UserModel } from '../models/user.js';

export interface MongooseAdapter {
  connect(uri: string, options: { dbName: string }): Promise<unknown>;
  disconnect(): Promise<unknown>;
  readyState(): number;
  ensureIndexes?(): Promise<void>;
}

const mongooseAdapter: MongooseAdapter = {
  connect: (uri, options) => mongoose.connect(uri, options),
  disconnect: () => mongoose.disconnect(),
  readyState: () => mongoose.connection.readyState,
  ensureIndexes: async () => {
    await Promise.all([UserModel.init(), InstitutionModel.init()]);
  },
};

export async function connectDatabase(
  settings: Pick<AppConfig, 'mongoUri' | 'mongoDbName'> = config,
  adapter: MongooseAdapter = mongooseAdapter,
): Promise<void> {
  if (adapter.readyState() === 1) {
    await adapter.ensureIndexes?.();
    return;
  }

  try {
    await adapter.connect(settings.mongoUri, { dbName: settings.mongoDbName });
    await adapter.ensureIndexes?.();
  } catch (error) {
    try {
      await adapter.disconnect();
    } catch {
      // Preserve the original connection error; do not expose connection details here.
    }
    throw error;
  }
}

export function isDatabaseReady(adapter: MongooseAdapter = mongooseAdapter): boolean {
  return adapter.readyState() === 1;
}

export async function closeDatabase(adapter: MongooseAdapter = mongooseAdapter): Promise<void> {
  if (adapter.readyState() !== 0) {
    await adapter.disconnect();
  }
}
