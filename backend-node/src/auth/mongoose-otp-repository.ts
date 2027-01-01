import { Types, type ClientSession, type HydratedDocument } from 'mongoose';
import {
  PasswordResetOtpModel,
  type PasswordResetOtpFields,
} from '../models/password-reset-otp.js';
import type {
  NewOtpRecord,
  OtpRecord,
  OtpRepository,
} from './types.js';

function toOtpRecord(doc: HydratedDocument<PasswordResetOtpFields>): OtpRecord {
  return {
    id: doc._id.toString(),
    email: doc.email,
    purpose: doc.purpose,
    otpHash: doc.otpHash,
    expiresAt: doc.expiresAt,
    used: doc.used,
    attempts: doc.attempts,
    maxAttempts: doc.maxAttempts,
    resendCount: doc.resendCount,
    createdAt: doc.createdAt,
  };
}

export class MongooseOtpRepository implements OtpRepository {
  async findRecent(email: string, purpose: OtpRecord['purpose'], since: Date): Promise<OtpRecord[]> {
    const docs = await PasswordResetOtpModel.find({
      email,
      purpose,
      createdAt: { $gte: since },
    }).sort({ createdAt: -1 }).select('+otpHash').exec();
    return docs.map(toOtpRecord);
  }

  async findActiveLatest(email: string, purpose: OtpRecord['purpose']): Promise<OtpRecord | null> {
    const doc = await PasswordResetOtpModel.findOne({ email, purpose, used: 0 })
      .sort({ createdAt: -1 })
      .select('+otpHash')
      .exec();
    return doc ? toOtpRecord(doc) : null;
  }

  async create(record: NewOtpRecord, session?: unknown): Promise<OtpRecord> {
    const [created] = await PasswordResetOtpModel.create([record], {
      session: session as ClientSession | undefined,
    });
    if (!created) throw new Error('OTP creation returned no document');
    return toOtpRecord(created);
  }

  async invalidateActive(email: string, purpose: OtpRecord['purpose'], session?: unknown): Promise<void> {
    await PasswordResetOtpModel.updateMany(
      { email, purpose, used: 0 },
      { $set: { used: 1 } },
      { session: session as ClientSession | undefined },
    ).exec();
  }

  async consume(recordId: string, session?: unknown, now: Date = new Date()): Promise<boolean> {
    if (!Types.ObjectId.isValid(recordId)) return false;
    const result = await PasswordResetOtpModel.updateOne(
      {
        _id: new Types.ObjectId(recordId),
        used: 0,
        expiresAt: { $gt: now },
      },
      { $set: { used: 1 } },
      { session: session as ClientSession | undefined },
    ).exec();
    return result.modifiedCount === 1;
  }

  async recordFailedAttempt(recordId: string, maxAttempts: number, session?: unknown): Promise<void> {
    if (!Types.ObjectId.isValid(recordId)) return;
    const mongooseSession = session as ClientSession | undefined;
    const updated = await PasswordResetOtpModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(recordId),
        used: 0,
        attempts: { $lt: maxAttempts },
      },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after', session: mongooseSession },
    ).exec();
    if (updated && updated.attempts >= maxAttempts) {
      await PasswordResetOtpModel.updateOne(
        { _id: new Types.ObjectId(recordId), used: 0 },
        { $set: { used: 1 } },
        { session: mongooseSession },
      ).exec();
    }
  }

  async invalidateById(recordId: string, session?: unknown): Promise<void> {
    if (!Types.ObjectId.isValid(recordId)) return;
    await PasswordResetOtpModel.updateOne(
      { _id: new Types.ObjectId(recordId), used: 0 },
      { $set: { used: 1 } },
      { session: session as ClientSession | undefined },
    ).exec();
  }
}
