import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { config, type AppConfig } from '../config/env.js';
import { FastApiEmailClient, type InternalEmailClient } from '../lib/fastapi-email-client.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/app-error.js';
import { isDuplicateKeyError } from './mongoose-auth-repository.js';
import { mongooseTransactionRunner } from './transaction.js';
import type { OtpRepository, TransactionRunner } from './types.js';

const OTP_HASH_DOMAIN = 'scorely-node-password-reset-otp';
const DUMMY_OTP_HASH = (() => {
  const salt = '00000000000000000000000000000000';
  return `${salt}$${createHmac('sha256', config.jwtSecret)
    .update(`${OTP_HASH_DOMAIN}:${salt}:000000`)
    .digest('hex')}`;
})();

type OtpSettings = Pick<
  AppConfig,
  | 'passwordResetOtpTtlSeconds'
  | 'passwordResetOtpLength'
  | 'passwordResetOtpMaxAttempts'
  | 'passwordResetOtpMaxResends'
  | 'passwordResetOtpResendWindowSeconds'
  | 'passwordResetOtpMinResendIntervalSeconds'
>;

export function hashOtp(otp: string, salt: string, secret: string = config.jwtSecret): string {
  const digest = createHmac('sha256', secret)
    .update(`${OTP_HASH_DOMAIN}:${salt}:${otp}`)
    .digest('hex');
  return `${salt}$${digest}`;
}

export function verifyOtpHash(otp: string, storedHash: string, secret: string = config.jwtSecret): boolean {
  const separator = storedHash.indexOf('$');
  if (separator <= 0) return false;
  const salt = storedHash.slice(0, separator);
  const expected = storedHash.slice(separator + 1);
  if (!/^[a-f\d]{64}$/i.test(expected)) return false;

  const actual = hashOtp(otp, salt, secret).slice(separator + 1);
  const actualBytes = Buffer.from(actual, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export class OtpService {
  constructor(
    private readonly repository: OtpRepository,
    private readonly emailClient: InternalEmailClient = new FastApiEmailClient(),
    private readonly settings: OtpSettings = config,
    private readonly transaction: TransactionRunner = mongooseTransactionRunner,
  ) {}

  /** Returns the recent OTP count within the resend window, or rejects with a generic 429. */
  async checkResendLimit(email: string): Promise<number> {
    const now = new Date();
    const windowStart = new Date(now.getTime() - this.settings.passwordResetOtpResendWindowSeconds * 1000);
    const recent = await this.repository.findRecent(email, 'password_reset', windowStart);

    const tooMany = recent.length >= this.settings.passwordResetOtpMaxResends;
    const tooSoon = recent.length > 0
      && now.getTime() - recent[0]!.createdAt.getTime() < this.settings.passwordResetOtpMinResendIntervalSeconds * 1000;
    if (tooMany || tooSoon) throw rateLimited();
    return recent.length;
  }

  generateHashedOtp(): { otp: string; otpHash: string } {
    let otp = '';
    for (let index = 0; index < this.settings.passwordResetOtpLength; index += 1) {
      otp += String(randomInt(0, 10));
    }
    const salt = randomBytes(16).toString('hex');
    return { otp, otpHash: hashOtp(otp, salt) };
  }

  /** Issue, persist and deliver a new OTP. Returns false when delivery fails. */
  async issue(email: string): Promise<boolean> {
    const recentCount = await this.checkResendLimit(email);
    const { otp, otpHash } = this.generateHashedOtp();
    const now = new Date();

    let record;
    try {
      record = await this.transaction(async (session) => {
        await this.repository.invalidateActive(email, 'password_reset', session);
        return this.repository.create({
          email,
          purpose: 'password_reset',
          otpHash,
          expiresAt: new Date(now.getTime() + this.settings.passwordResetOtpTtlSeconds * 1000),
          attempts: 0,
          maxAttempts: this.settings.passwordResetOtpMaxAttempts,
          resendCount: recentCount + 1,
        }, session);
      });
    } catch (error) {
      // Concurrent resends may race on the partial unique active-OTP index.
      if (isDuplicateKeyError(error)) throw rateLimited();
      throw error;
    }

    const delivered = await this.emailClient.sendPasswordResetOtp(
      email,
      otp,
      Math.round(this.settings.passwordResetOtpTtlSeconds / 60),
    );
    if (!delivered) {
      // Never leave a usable code that the user did not receive.
      await this.repository.invalidateById(record.id);
      logger.warn({ templateType: 'password_reset_otp' }, 'Password reset OTP invalidated after delivery failure');
      return false;
    }
    return true;
  }

  /**
   * Verify an OTP with expiry/attempt checks. When `consume` is true, the code is
   * atomically transitioned from unused to used (optionally inside `session`).
   */
  async verify(email: string, otp: string, options: { consume?: boolean; session?: unknown } = {}): Promise<void> {
    const session = options.session;
    const candidate = typeof otp === 'string' ? otp.trim() : '';
    const record = await this.repository.findActiveLatest(email, 'password_reset');

    // Equalize work when no active OTP exists so responses cannot reveal account/OTP state by timing.
    verifyOtpHash(candidate, DUMMY_OTP_HASH);

    if (!record) throw invalidOtp();

    const now = new Date();
    if (record.expiresAt <= now || record.attempts >= record.maxAttempts) {
      await this.repository.invalidateById(record.id, session);
      throw invalidOtp();
    }
    if (candidate.length !== this.settings.passwordResetOtpLength
      || !verifyOtpHash(candidate, record.otpHash)) {
      await this.repository.recordFailedAttempt(record.id, record.maxAttempts, session);
      throw invalidOtp();
    }
    if (options.consume) {
      const consumed = await this.repository.consume(record.id, session, now);
      if (!consumed) throw invalidOtp();
    }
  }
}

function rateLimited(): AppError {
  return new AppError(429, 'RATE_LIMITED', 'Too many OTP requests; try again later');
}

function invalidOtp(): AppError {
  return new AppError(400, 'INVALID_OR_EXPIRED_OTP', 'Invalid or expired OTP');
}
