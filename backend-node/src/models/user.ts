import { model, Schema, Types } from 'mongoose';

export const USER_ROLES = ['platform_super_admin', 'institution_admin', 'teacher'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface UserFields {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  institutionId?: Types.ObjectId;
  status: UserStatus;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserFields>({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: {
    type: String,
    required: true,
    select: false,
    validate: {
      validator: (value: string) => /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value)
        || /^\$pbkdf2-sha256\$\d+\$[./A-Za-z0-9]+\$[./A-Za-z0-9]+$/.test(value),
      message: 'passwordHash must use a supported password hash format',
    },
  },
  role: { type: String, enum: USER_ROLES, required: true },
  institutionId: {
    type: Schema.Types.ObjectId,
    ref: 'Institution',
    required: function (this: UserFields) { return this.role !== 'platform_super_admin'; },
    default: undefined,
  },
  status: { type: String, enum: USER_STATUSES, required: true, default: 'active' },
  tokenVersion: { type: Number, required: true, min: 0, default: 0 },
}, {
  collection: 'node_users',
  timestamps: true,
  strict: 'throw',
});

userSchema.pre('validate', function () {
  if (this.role === 'platform_super_admin' && this.institutionId) {
    this.invalidate('institutionId', 'Platform super admins cannot belong to an institution');
  }
  if (this.role !== 'platform_super_admin' && !this.institutionId) {
    this.invalidate('institutionId', 'Institution-owned users require an institutionId');
  }
});

userSchema.index({ email: 1 }, { unique: true, name: 'uniq_node_user_email' });
userSchema.index({ institutionId: 1, role: 1, status: 1 }, { name: 'institution_role_status' });
userSchema.index({ institutionId: 1, role: 1, createdAt: -1 }, { name: 'institution_role_created' });

export const UserModel = model<UserFields>('NodeUser', userSchema, 'node_users');
