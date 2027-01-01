import mongoose from 'mongoose';
import { config, type AppConfig } from '../config/env.js';
import { AnswerSheetModel } from '../models/answer-sheet.js';
import { EvaluationJobModel } from '../models/evaluation-job.js';
import { EvaluationResultModel } from '../models/evaluation-result.js';
import { ExamModel } from '../models/exam.js';
import { InstitutionModel } from '../models/institution.js';
import { PasswordResetOtpModel } from '../models/password-reset-otp.js';
import { QuestionPaperModel } from '../models/question-paper.js';
import { QuestionModel } from '../models/question.js';
import { SubjectModel } from '../models/subject.js';
import { UserModel } from '../models/user.js';

export const NODE_MODELS = [
  UserModel,
  InstitutionModel,
  PasswordResetOtpModel,
  SubjectModel,
  ExamModel,
  QuestionPaperModel,
  QuestionModel,
  AnswerSheetModel,
  EvaluationJobModel,
  EvaluationResultModel,
] as const;

export const LEGACY_EVALUATION_JOB_IDEMPOTENCY_INDEX = 'uniq_node_eval_job_idempotency';

interface IndexCollection {
  listIndexes(): { toArray(): Promise<Array<{ name?: string; key?: Record<string, unknown> }>> }
    | Promise<{ toArray(): Promise<Array<{ name?: string; key?: Record<string, unknown> }>> }>;
  dropIndex(name: string): Promise<unknown>;
}

function isIgnorableIndexError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && [26, 27].includes((error as { code?: unknown }).code as number);
}

/**
 * Remove the pre-Phase-6A index that scoped idempotency keys only by institution.
 * It is dropped only when its key pattern matches the legacy shape, so a correctly
 * scoped index with the same legacy name is never removed.
 */
export async function dropLegacyEvaluationJobIdempotencyIndex(
  collection: IndexCollection = EvaluationJobModel.collection,
): Promise<boolean> {
  const cursor = await collection.listIndexes();
  const indexes = await cursor.toArray();
  const legacy = indexes.find((index) => index.name === LEGACY_EVALUATION_JOB_IDEMPOTENCY_INDEX
    && index.key
    && index.key.institutionId === 1
    && index.key.idempotencyKey === 1
    && index.key.teacherId === undefined);
  if (!legacy?.name) return false;

  try {
    await collection.dropIndex(legacy.name);
    return true;
  } catch (error) {
    if (isIgnorableIndexError(error)) return false;
    throw error;
  }
}

export async function ensureModelIndexes(): Promise<void> {
  await Promise.all(NODE_MODELS.map((model) => model.init()));
  // init() is cached per process; createIndexes() guarantees declared indexes exist
  // even if a collection's indexes were altered after initial connection.
  await Promise.all(NODE_MODELS.map((model) => model.createIndexes()));
  await dropLegacyEvaluationJobIdempotencyIndex();
}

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
  ensureIndexes: ensureModelIndexes,
};

export async function connectDatabase(
  settings: Pick<AppConfig, 'mongoUri' | 'mongoDbName'> = config,
  adapter: MongooseAdapter = mongooseAdapter,
): Promise<void> {
  try {
    if (adapter.readyState() !== 1) {
      await adapter.connect(settings.mongoUri, { dbName: settings.mongoDbName });
    }
    await adapter.ensureIndexes?.();
  } catch (error) {
    try {
      await adapter.disconnect();
    } catch {
      // Preserve the original connection/index error; do not expose connection details here.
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
