import { z } from 'zod';
import { objectIdSchema } from '../academic/schemas.js';
import { INSTITUTION_STATUSES } from '../models/institution.js';
import { USER_ROLES, USER_STATUSES } from '../models/user.js';

const normalizedEmail = z.string().trim().pipe(z.email()).transform((email) => email.toLowerCase());
const passwordBytes = (password: string): number => Buffer.byteLength(password, 'utf8');
const otpCode = z.string().trim().regex(/^\d{6,8}$/, 'Invalid OTP');
const search = z.string().trim().min(1).max(120).optional();

export const loginBodySchema = z.object({
  email: normalizedEmail,
  password: z.string().min(1).max(72).refine((value) => passwordBytes(value) <= 72, 'Password is too long'),
}).strict();

export const registrationPasswordSchema = z.string()
  .min(12, 'Password must be at least 12 characters')
  .max(72, 'Password must not exceed bcrypt’s 72-character limit')
  .refine((value) => passwordBytes(value) <= 72, 'Password must not exceed 72 UTF-8 bytes')
  .refine((value) => /[a-z]/.test(value), 'Password must include a lowercase letter')
  .refine((value) => /[A-Z]/.test(value), 'Password must include an uppercase letter')
  .refine((value) => /\d/.test(value), 'Password must include a number')
  .refine((value) => /[^A-Za-z0-9]/.test(value), 'Password must include a symbol');

export const createTeacherBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: normalizedEmail,
  password: registrationPasswordSchema,
}).strict();

export const provisionInstitutionBodySchema = z.object({
  institution: z.object({
    name: z.string().trim().min(2).max(160),
    slug: z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  }).strict(),
  admin: z.object({
    name: z.string().trim().min(2).max(120),
    email: normalizedEmail,
    password: registrationPasswordSchema,
  }).strict(),
}).strict();

export const institutionUserParamsSchema = z.object({
  userId: objectIdSchema,
}).strict();

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(72).refine((value) => passwordBytes(value) <= 72, 'Password is too long'),
  newPassword: registrationPasswordSchema,
}).strict().refine((value) => value.currentPassword !== value.newPassword, 'New password must differ from current password');

export const forgotPasswordBodySchema = z.object({
  email: normalizedEmail,
}).strict();

export const verifyOtpBodySchema = z.object({
  email: normalizedEmail,
  otp: otpCode,
}).strict();

export const resetPasswordBodySchema = z.object({
  email: normalizedEmail,
  otp: otpCode,
  newPassword: registrationPasswordSchema,
}).strict();

export const userStatusBodySchema = z.object({
  status: z.enum(USER_STATUSES),
}).strict();

export const institutionStatusBodySchema = z.object({
  status: z.enum(INSTITUTION_STATUSES),
}).strict();

const paginationShape = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const teacherListQuerySchema = z.object({
  ...paginationShape,
  status: z.enum(USER_STATUSES).optional(),
  search,
}).strict();

export const institutionListQuerySchema = z.object({
  ...paginationShape,
  status: z.enum(INSTITUTION_STATUSES).optional(),
  search,
}).strict();

export const platformUserListQuerySchema = z.object({
  ...paginationShape,
  institutionId: objectIdSchema.optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  search,
}).strict();

export type LoginBody = z.infer<typeof loginBodySchema>;
export type CreateTeacherBody = z.infer<typeof createTeacherBodySchema>;
export type ProvisionInstitutionBody = z.infer<typeof provisionInstitutionBodySchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>;
export type VerifyOtpBody = z.infer<typeof verifyOtpBodySchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;
export type UserStatusBody = z.infer<typeof userStatusBodySchema>;
export type InstitutionStatusBody = z.infer<typeof institutionStatusBodySchema>;
export type TeacherListQuery = z.infer<typeof teacherListQuerySchema>;
export type InstitutionListQuery = z.infer<typeof institutionListQuerySchema>;
export type PlatformUserListQuery = z.infer<typeof platformUserListQuerySchema>;
