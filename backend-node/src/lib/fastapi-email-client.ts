import { z } from 'zod';
import { config } from '../config/env.js';
import { logger } from './logger.js';

export interface InternalEmailClient {
  sendPasswordResetOtp(email: string, otp: string, expiresInMinutes: number): Promise<boolean>;
}

const internalEmailResponseSchema = z.object({ sent: z.boolean() }).strict();
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Delegates EmailJS delivery to FastAPI's authenticated internal endpoint.
 * Node never holds EmailJS credentials and never logs OTP values or shared secrets.
 */
export class FastApiEmailClient implements InternalEmailClient {
  private readonly baseUrl: string | undefined;
  private readonly internalSecret: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: { baseUrl?: string; internalSecret?: string; timeoutMs?: number } = {}) {
    this.baseUrl = options.baseUrl ?? config.fastapiInternalUrl;
    this.internalSecret = options.internalSecret ?? config.internalServiceSecret;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async sendPasswordResetOtp(email: string, otp: string, expiresInMinutes: number): Promise<boolean> {
    if (!this.baseUrl || !this.internalSecret) {
      logger.warn({ templateType: 'password_reset_otp' }, 'Internal email delivery is not configured');
      return false;
    }

    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/api/internal/email`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Secret': this.internalSecret,
        },
        body: JSON.stringify({
          to_email: email.trim().toLowerCase(),
          template_type: 'password_reset_otp',
          template_params: {
            otp,
            expires_in_minutes: expiresInMinutes,
            app_name: 'Scorely',
          },
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      logger.warn({ templateType: 'password_reset_otp' }, 'Internal email delivery request failed');
      return false;
    }

    if (!response.ok) {
      logger.warn(
        { templateType: 'password_reset_otp', statusCode: response.status },
        'Internal email endpoint rejected delivery',
      );
      return false;
    }

    try {
      const parsed = internalEmailResponseSchema.safeParse(await response.json());
      return parsed.success ? parsed.data.sent : false;
    } catch {
      logger.warn({ templateType: 'password_reset_otp' }, 'Internal email endpoint returned an invalid payload');
      return false;
    }
  }
}
