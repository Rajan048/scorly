import 'dotenv/config';
import { z } from 'zod';

const DEFAULT_CORS_ORIGINS = 'http://localhost:3000,http://127.0.0.1:3000';
const PLACEHOLDER_JWT_VALUES = new Set([
  'your-secret-key',
  'your-super-secret-key-change-in-production',
  'change-me',
  'changeme',
  'replace-me',
  'secret',
]);

function isMongoUri(value: string): boolean {
  try {
    const parsed = new URL(value);
    return ['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function validateJwtSecret(value: string): boolean {
  const normalized = value.trim();
  const lower = normalized.toLowerCase();
  return Buffer.byteLength(normalized, 'utf8') >= 32
    && new Set(normalized).size >= 12
    && !PLACEHOLDER_JWT_VALUES.has(lower)
    && !lower.includes('change-in-production')
    && !lower.includes('replace-me');
}

function parseCorsOrigins(raw: string): string[] {
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new Error('must contain at least one explicit origin');
  }

  const origins = parts.map((part) => {
    if (part === '*' || part.toLowerCase() === 'null' || /\s/.test(part)) {
      throw new Error('wildcard, null, and whitespace origins are not allowed');
    }

    let parsed: URL;
    try {
      parsed = new URL(part);
    } catch {
      throw new Error('each value must be an absolute HTTP(S) origin');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)
      || !parsed.hostname
      || parsed.username
      || parsed.password
      || parsed.pathname !== '/'
      || parsed.search
      || parsed.hash) {
      throw new Error('each value must be an origin without credentials, path, query, or fragment');
    }

    const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
    if (parsed.protocol !== 'https:' && !localHosts.has(parsed.hostname.toLowerCase())) {
      throw new Error('non-local origins must use HTTPS');
    }
    return parsed.origin;
  });

  return [...new Set(origins)];
}

const EnvironmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8001),
  MONGODB_URI: z.string().trim().min(1, 'is required').refine(isMongoUri, 'must be a valid mongodb:// or mongodb+srv:// URI'),
  MONGODB_DB_NAME: z.string().trim().min(1, 'is required'),
  JWT_SECRET: z.string().trim().refine(validateJwtSecret, 'must be a non-placeholder secret of at least 32 bytes with sufficient diversity'),
  JWT_ISSUER: z.string().trim().min(1).default('scorely-node-api'),
  JWT_AUDIENCE: z.string().trim().min(1).default('scorely-client'),
  JWT_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
  CORS_ORIGINS: z.string().default(DEFAULT_CORS_ORIGINS).transform((raw, context) => {
    try {
      return parseCorsOrigins(raw);
    } catch (error) {
      context.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'is invalid',
      });
      return z.NEVER;
    }
  }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MAX_UPLOAD_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).max(50 * 1024 * 1024).default(10 * 1024 * 1024),
  CLOUDINARY_CLOUD_NAME: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  CLOUDINARY_API_KEY: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  CLOUDINARY_API_SECRET: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  CLOUDINARY_UPLOAD_FOLDER: z.string().trim().min(1).max(120).default('scorely/answer-sheets'),
  FASTAPI_INTERNAL_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().url().optional(),
  ),
  INTERNAL_SERVICE_SECRET: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(32).optional(),
  ),
  EVALUATION_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(120000),
  EVALUATION_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  PASSWORD_RESET_OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  PASSWORD_RESET_OTP_LENGTH: z.coerce.number().int().min(6).max(8).default(6),
  PASSWORD_RESET_OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  PASSWORD_RESET_OTP_MAX_RESENDS: z.coerce.number().int().min(1).max(20).default(5),
  PASSWORD_RESET_OTP_RESEND_WINDOW_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  PASSWORD_RESET_OTP_MIN_RESEND_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
});

export type AppConfig = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongoUri: string;
  mongoDbName: string;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  jwtAccessTokenTtlSeconds: number;
  corsOrigins: string[];
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  maxUploadFileSizeBytes: number;
  cloudinaryCloudName: string | undefined;
  cloudinaryApiKey: string | undefined;
  cloudinaryApiSecret: string | undefined;
  cloudinaryUploadFolder: string;
  fastapiInternalUrl: string | undefined;
  internalServiceSecret: string | undefined;
  evaluationRequestTimeoutMs: number;
  evaluationMaxRetries: number;
  passwordResetOtpTtlSeconds: number;
  passwordResetOtpLength: number;
  passwordResetOtpMaxAttempts: number;
  passwordResetOtpMaxResends: number;
  passwordResetOtpResendWindowSeconds: number;
  passwordResetOtpMinResendIntervalSeconds: number;
};

export function parseEnvironment(source: Record<string, string | undefined>): AppConfig {
  const parsed = EnvironmentSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => {
      const field = issue.path.length ? issue.path.join('.') : 'environment';
      return `${field}: ${issue.message}`;
    });
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    mongoUri: parsed.data.MONGODB_URI,
    mongoDbName: parsed.data.MONGODB_DB_NAME,
    jwtSecret: parsed.data.JWT_SECRET,
    jwtIssuer: parsed.data.JWT_ISSUER,
    jwtAudience: parsed.data.JWT_AUDIENCE,
    jwtAccessTokenTtlSeconds: parsed.data.JWT_ACCESS_TOKEN_TTL_SECONDS,
    corsOrigins: parsed.data.CORS_ORIGINS,
    logLevel: parsed.data.LOG_LEVEL,
    maxUploadFileSizeBytes: parsed.data.MAX_UPLOAD_FILE_SIZE_BYTES,
    cloudinaryCloudName: parsed.data.CLOUDINARY_CLOUD_NAME,
    cloudinaryApiKey: parsed.data.CLOUDINARY_API_KEY,
    cloudinaryApiSecret: parsed.data.CLOUDINARY_API_SECRET,
    cloudinaryUploadFolder: parsed.data.CLOUDINARY_UPLOAD_FOLDER,
    fastapiInternalUrl: parsed.data.FASTAPI_INTERNAL_URL,
    internalServiceSecret: parsed.data.INTERNAL_SERVICE_SECRET,
    evaluationRequestTimeoutMs: parsed.data.EVALUATION_REQUEST_TIMEOUT_MS,
    evaluationMaxRetries: parsed.data.EVALUATION_MAX_RETRIES,
    passwordResetOtpTtlSeconds: parsed.data.PASSWORD_RESET_OTP_TTL_SECONDS,
    passwordResetOtpLength: parsed.data.PASSWORD_RESET_OTP_LENGTH,
    passwordResetOtpMaxAttempts: parsed.data.PASSWORD_RESET_OTP_MAX_ATTEMPTS,
    passwordResetOtpMaxResends: parsed.data.PASSWORD_RESET_OTP_MAX_RESENDS,
    passwordResetOtpResendWindowSeconds: parsed.data.PASSWORD_RESET_OTP_RESEND_WINDOW_SECONDS,
    passwordResetOtpMinResendIntervalSeconds: parsed.data.PASSWORD_RESET_OTP_MIN_RESEND_INTERVAL_SECONDS,
  };
}

export const config = Object.freeze(parseEnvironment(process.env));
