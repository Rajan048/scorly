import { z } from 'zod';

const normalizedEmail = z.string().trim().pipe(z.email()).transform((email) => email.toLowerCase());
const passwordBytes = (password: string): number => Buffer.byteLength(password, 'utf8');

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
  userId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid user identifier'),
}).strict();

export type LoginBody = z.infer<typeof loginBodySchema>;
export type CreateTeacherBody = z.infer<typeof createTeacherBodySchema>;
export type ProvisionInstitutionBody = z.infer<typeof provisionInstitutionBodySchema>;
