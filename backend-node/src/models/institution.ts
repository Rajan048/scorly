import { model, Schema, Types } from 'mongoose';

export const INSTITUTION_STATUSES = ['active', 'suspended'] as const;
export type InstitutionStatus = (typeof INSTITUTION_STATUSES)[number];

export interface InstitutionFields {
  name: string;
  slug: string;
  description?: string;
  contactEmail?: string;
  status: InstitutionStatus;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const institutionSchema = new Schema<InstitutionFields>({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 4000 },
  contactEmail: { type: String, lowercase: true, trim: true, maxlength: 254 },
  slug: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    maxlength: 80,
  },
  status: { type: String, enum: INSTITUTION_STATUSES, default: 'active', required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
}, {
  collection: 'institutions',
  timestamps: true,
  strict: 'throw',
});

institutionSchema.index({ slug: 1 }, { unique: true, name: 'uniq_institution_slug' });
institutionSchema.index({ status: 1, name: 1 }, { name: 'institution_status_name' });

export const InstitutionModel = model<InstitutionFields>('Institution', institutionSchema, 'institutions');
