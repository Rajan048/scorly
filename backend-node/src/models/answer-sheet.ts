import { model, Schema, Types } from 'mongoose';

export const SUBMISSION_STATUSES = ['uploaded', 'processing', 'processed', 'failed'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const STORAGE_PROVIDERS = ['cloudinary'] as const;
export type StorageProvider = (typeof STORAGE_PROVIDERS)[number];

export const CLOUDINARY_DELIVERY_TYPES = ['authenticated', 'private'] as const;
export type CloudinaryDeliveryType = (typeof CLOUDINARY_DELIVERY_TYPES)[number];

export interface AnswerSheetStorageFields {
  provider: StorageProvider;
  publicId: string;
  assetId?: string | null;
  resourceType: string;
  format: string;
  bytes: number;
  deliveryType: CloudinaryDeliveryType;
  originalFilename: string;
  safeFilename: string;
  mimeType: string;
  sha256: string;
}

export interface AnswerSheetFields {
  institutionId: Types.ObjectId;
  examId: Types.ObjectId;
  questionPaperId: Types.ObjectId;
  subjectId: Types.ObjectId;
  teacherId: Types.ObjectId;
  studentName: string;
  studentRoll?: string | null;
  normalizedStudentRoll?: string | null;
  submissionStatus: SubmissionStatus;
  processingError?: string | null;
  storage: AnswerSheetStorageFields;
  createdAt: Date;
  updatedAt: Date;
}

const storageSchema = new Schema<AnswerSheetStorageFields>({
  provider: { type: String, enum: STORAGE_PROVIDERS, default: 'cloudinary', required: true },
  publicId: { type: String, required: true, trim: true, maxlength: 512 },
  assetId: { type: String, trim: true, maxlength: 256, default: null },
  resourceType: { type: String, required: true, trim: true, maxlength: 32 },
  format: { type: String, required: true, trim: true, lowercase: true, maxlength: 16 },
  bytes: { type: Number, required: true, min: 1 },
  deliveryType: { type: String, enum: CLOUDINARY_DELIVERY_TYPES, default: 'authenticated', required: true },
  originalFilename: { type: String, required: true, trim: true, maxlength: 255 },
  safeFilename: { type: String, required: true, trim: true, maxlength: 255 },
  mimeType: { type: String, required: true, trim: true, lowercase: true, maxlength: 128 },
  sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
}, { _id: false, strict: 'throw' });

const answerSheetSchema = new Schema<AnswerSheetFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  examId: { type: Schema.Types.ObjectId, ref: 'NodeExam', required: true },
  questionPaperId: { type: Schema.Types.ObjectId, ref: 'NodeQuestionPaper', required: true },
  subjectId: { type: Schema.Types.ObjectId, ref: 'NodeSubject', required: true },
  teacherId: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
  studentName: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  studentRoll: { type: String, trim: true, maxlength: 64, default: null },
  normalizedStudentRoll: { type: String, trim: true, lowercase: true, maxlength: 64, default: null },
  submissionStatus: { type: String, enum: SUBMISSION_STATUSES, default: 'uploaded', required: true },
  processingError: { type: String, trim: true, maxlength: 1000, default: null },
  storage: { type: storageSchema, required: true },
}, {
  collection: 'node_answer_sheets',
  timestamps: true,
  strict: 'throw',
});

answerSheetSchema.index(
  { institutionId: 1, questionPaperId: 1, normalizedStudentRoll: 1 },
  {
    unique: true,
    name: 'uniq_node_answer_sheet_paper_roll',
    partialFilterExpression: { normalizedStudentRoll: { $type: 'string' } },
  },
);
answerSheetSchema.index(
  { institutionId: 1, 'storage.publicId': 1 },
  { unique: true, name: 'uniq_node_answer_sheet_storage_public_id' },
);
answerSheetSchema.index(
  { institutionId: 1, teacherId: 1, submissionStatus: 1 },
  { name: 'node_answer_sheet_tenant_teacher_status' },
);
answerSheetSchema.index(
  { institutionId: 1, examId: 1, questionPaperId: 1 },
  { name: 'node_answer_sheet_tenant_exam_paper' },
);

export const AnswerSheetModel = model<AnswerSheetFields>(
  'NodeAnswerSheet',
  answerSheetSchema,
  'node_answer_sheets',
);
