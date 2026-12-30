import { model, Schema, Types } from 'mongoose';
import { QUESTION_TYPES, type QuestionType } from '../academic/types.js';

export interface QuestionFields {
  institutionId: Types.ObjectId;
  questionPaperId: Types.ObjectId;
  text: string;
  type: QuestionType;
  marks: number;
  expectedAnswer?: string | null;
  options: string[];
  order: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const questionSchema = new Schema<QuestionFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  questionPaperId: { type: Schema.Types.ObjectId, ref: 'NodeQuestionPaper', required: true },
  text: { type: String, required: true, trim: true, minlength: 1, maxlength: 20000 },
  type: { type: String, enum: QUESTION_TYPES, required: true },
  marks: { type: Number, required: true, min: 0.01, max: 100000 },
  expectedAnswer: { type: String, trim: true, maxlength: 20000, default: null },
  options: { type: [String], default: [], validate: (values: string[]) => values.length <= 20 && values.every((value) => value.trim().length > 0 && value.length <= 500) },
  order: { type: Number, required: true, min: 1, max: 10000, validate: Number.isInteger },
  createdBy: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
}, {
  collection: 'node_questions',
  timestamps: true,
  strict: 'throw',
});

questionSchema.pre('validate', function () {
  if (this.type === 'multiple_choice' && this.options.length < 2) {
    this.invalidate('options', 'Multiple-choice questions require at least two options');
  }
});

questionSchema.index(
  { institutionId: 1, questionPaperId: 1, order: 1 },
  { unique: true, name: 'uniq_node_question_paper_order' },
);
questionSchema.index({ institutionId: 1, questionPaperId: 1 }, { name: 'node_question_tenant_paper' });
questionSchema.index({ institutionId: 1, createdBy: 1 }, { name: 'node_question_tenant_creator' });

export const QuestionModel = model<QuestionFields>('NodeQuestion', questionSchema, 'node_questions');
