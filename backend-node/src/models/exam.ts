import { model, Schema, Types } from 'mongoose';
import { EXAM_STATUSES, type ExamStatus } from '../academic/types.js';

export interface ExamFields {
  institutionId: Types.ObjectId;
  subjectId: Types.ObjectId;
  name: string;
  normalizedName: string;
  description?: string;
  examDate?: Date | null;
  durationMinutes?: number | null;
  status: ExamStatus;
  paperCount: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const examSchema = new Schema<ExamFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  subjectId: { type: Schema.Types.ObjectId, ref: 'NodeSubject', required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  normalizedName: { type: String, required: true, lowercase: true, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 4000 },
  examDate: { type: Date, default: null },
  durationMinutes: { type: Number, min: 1, max: 1440, default: null },
  status: { type: String, enum: EXAM_STATUSES, default: 'draft', required: true },
  paperCount: { type: Number, min: 0, default: 0, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
}, {
  collection: 'node_exams',
  timestamps: true,
  strict: 'throw',
});

examSchema.index({ institutionId: 1, subjectId: 1, status: 1, examDate: 1 }, { name: 'node_exam_tenant_subject_status_date' });
examSchema.index({ institutionId: 1, createdBy: 1, status: 1 }, { name: 'node_exam_tenant_owner_status' });

export const ExamModel = model<ExamFields>('NodeExam', examSchema, 'node_exams');
