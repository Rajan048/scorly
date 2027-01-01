import { model, Schema, Types } from 'mongoose';
import { QUESTION_PAPER_STATUSES, type QuestionPaperStatus } from '../academic/types.js';

export interface QuestionPaperFields {
  institutionId: Types.ObjectId;
  examId: Types.ObjectId;
  subjectId: Types.ObjectId;
  title: string;
  normalizedTitle: string;
  maxMarks: number;
  totalQuestionMarks: number;
  questionCount: number;
  status: QuestionPaperStatus;
  publishedAt?: Date | null;
  importSha256?: string | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const questionPaperSchema = new Schema<QuestionPaperFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  examId: { type: Schema.Types.ObjectId, ref: 'NodeExam', required: true },
  subjectId: { type: Schema.Types.ObjectId, ref: 'NodeSubject', required: true },
  title: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
  normalizedTitle: { type: String, required: true, lowercase: true, trim: true, maxlength: 180 },
  maxMarks: { type: Number, required: true, min: 0.01, max: 100000 },
  totalQuestionMarks: { type: Number, required: true, min: 0, default: 0 },
  questionCount: { type: Number, required: true, min: 0, default: 0 },
  status: { type: String, enum: QUESTION_PAPER_STATUSES, default: 'draft', required: true },
  publishedAt: { type: Date, default: null },
  importSha256: { type: String, match: /^[a-f0-9]{64}$/, default: null },
  createdBy: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
}, {
  collection: 'node_question_papers',
  timestamps: true,
  strict: 'throw',
});

questionPaperSchema.index(
  { institutionId: 1, examId: 1, normalizedTitle: 1 },
  { unique: true, name: 'uniq_node_paper_tenant_exam_title' },
);
questionPaperSchema.index(
  { institutionId: 1, examId: 1, importSha256: 1 },
  {
    unique: true,
    name: 'uniq_node_paper_tenant_exam_import_hash',
    partialFilterExpression: { importSha256: { $type: 'string' } },
  },
);
questionPaperSchema.index({ institutionId: 1, status: 1, examId: 1 }, { name: 'node_paper_tenant_status_exam' });
questionPaperSchema.index({ institutionId: 1, createdBy: 1, status: 1 }, { name: 'node_paper_tenant_owner_status' });

export const QuestionPaperModel = model<QuestionPaperFields>('NodeQuestionPaper', questionPaperSchema, 'node_question_papers');
