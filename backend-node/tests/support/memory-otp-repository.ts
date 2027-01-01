import { Types } from 'mongoose';
import type { InternalEmailClient } from '../../src/lib/fastapi-email-client.js';
import type { NewOtpRecord, OtpPurpose, OtpRecord, OtpRepository } from '../../src/auth/types.js';

export interface SentOtpEmail {
  email: string;
  otp: string;
  expiresInMinutes: number;
}

export class FakeEmailClient implements InternalEmailClient {
  deliver = true;
  readonly sent: SentOtpEmail[] = [];

  async sendPasswordResetOtp(email: string, otp: string, expiresInMinutes: number): Promise<boolean> {
    if (!this.deliver) return false;
    this.sent.push({ email, otp, expiresInMinutes });
    return true;
  }
}

export class MemoryOtpRepository implements OtpRepository {
  readonly records = new Map<string, OtpRecord>();
  delayMs = 0;

  async findRecent(email: string, purpose: OtpPurpose, since: Date): Promise<OtpRecord[]> {
    return [...this.records.values()]
      .filter((r) => r.email === email && r.purpose === purpose && r.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  }

  async findActiveLatest(email: string, purpose: OtpPurpose): Promise<OtpRecord | null> {
    const active = [...this.records.values()]
      .filter((r) => r.email === email && r.purpose === purpose && r.used === 0 && r.attempts < r.maxAttempts)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return active[0] ?? null;
  }

  async create(record: NewOtpRecord): Promise<OtpRecord> {
    const created: OtpRecord = {
      id: new Types.ObjectId().toString(),
      ...record,
      used: 0,
      createdAt: new Date(),
    };
    this.records.set(created.id, created);
    return created;
  }

  async invalidateActive(email: string, purpose: OtpPurpose): Promise<void> {
    for (const record of this.records.values()) {
      if (record.email === email && record.purpose === purpose && record.used === 0) {
        record.used = 1;
      }
    }
  }

  async consume(recordId: string, _session?: unknown, now: Date = new Date()): Promise<boolean> {
    const record = this.records.get(recordId);
    if (!record || record.used !== 0 || record.expiresAt <= now || record.attempts >= record.maxAttempts) {
      return false;
    }
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    if (record.used !== 0) return false;
    record.used = 1;
    return true;
  }

  async recordFailedAttempt(recordId: string, maxAttempts: number): Promise<void> {
    const record = this.records.get(recordId);
    if (!record) return;
    record.attempts += 1;
    if (record.attempts >= maxAttempts) record.used = 1;
  }

  async invalidateById(recordId: string): Promise<void> {
    const record = this.records.get(recordId);
    if (record) record.used = 1;
  }
}
