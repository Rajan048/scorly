import { model, Schema } from 'mongoose';

export const OTP_PURPOSES = ['password_reset'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export interface PasswordResetOtpFields {
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  used: number;
  attempts: number;
  maxAttempts: number;
  resendCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetOtpSchema = new Schema<PasswordResetOtpFields>({
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  purpose: { type: String, enum: OTP_PURPOSES, required: true, default: 'password_reset' },
  otpHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  used: { type: Number, required: true, enum: [0, 1], default: 0 },
  attempts: { type: Number, required: true, min: 0, default: 0 },
  maxAttempts: { type: Number, required: true, min: 1, default: 5 },
  resendCount: { type: Number, required: true, min: 1, default: 1 },
}, {
  collection: 'node_password_reset_otps',
  timestamps: true,
  strict: 'throw',
});

// Only one unconsumed OTP per email/purpose; resends invalidate prior codes before insert.
passwordResetOtpSchema.index(
  { email: 1, purpose: 1 },
  { unique: true, partialFilterExpression: { used: 0 }, name: 'uniq_active_node_otp_email_purpose' },
);
passwordResetOtpSchema.index(
  { email: 1, purpose: 1, used: 1, createdAt: -1 },
  { name: 'node_otp_latest_lookup' },
);
passwordResetOtpSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_node_otp_expires_at' },
);

export const PasswordResetOtpModel = model<PasswordResetOtpFields>(
  'NodePasswordResetOtp',
  passwordResetOtpSchema,
  'node_password_reset_otps',
);
