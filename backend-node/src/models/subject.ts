import { model, Schema, Types } from 'mongoose';

export interface SubjectFields {
  institutionId: Types.ObjectId;
  name: string;
  normalizedName: string;
  code?: string;
  description?: string;
  active: boolean;
  examCount: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const subjectSchema = new Schema<SubjectFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  normalizedName: { type: String, required: true, lowercase: true, trim: true, maxlength: 120 },
  code: { type: String, trim: true, maxlength: 32 },
  description: { type: String, trim: true, maxlength: 2000 },
  active: { type: Boolean, default: true, required: true },
  examCount: { type: Number, min: 0, default: 0, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
}, {
  collection: 'node_subjects',
  timestamps: true,
  strict: 'throw',
});

subjectSchema.index(
  { institutionId: 1, normalizedName: 1 },
  { unique: true, name: 'uniq_node_subject_institution_name' },
);
subjectSchema.index({ institutionId: 1, active: 1, name: 1 }, { name: 'node_subject_tenant_active_name' });

export const SubjectModel = model<SubjectFields>('NodeSubject', subjectSchema, 'node_subjects');
