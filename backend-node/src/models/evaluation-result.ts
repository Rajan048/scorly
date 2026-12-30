import { model, Schema, Types } from 'mongoose';

export interface QuestionEvaluationItem {
  questionId: Types.ObjectId;
  order: number;
  maxMarks: number;
  marksObtained: number;
  similarityScore: number;
  extractedAnswer: string;
}

export interface EvaluationProcessingMetadata {
  attemptCount: number;
  durationMs: number;
  evaluatedAt: Date;
}

export interface EvaluationResultFields {
  institutionId: Types.ObjectId;
  jobId: Types.ObjectId;
  answerSheetId: Types.ObjectId;
  examId: Types.ObjectId;
  questionPaperId: Types.ObjectId;
  teacherId: Types.ObjectId;
  studentName: string;
  studentRoll?: string | null;
  questionResults: QuestionEvaluationItem[];
  totalMarksObtained: number;
  maxTotalMarks: number;
  processingMetadata: EvaluationProcessingMetadata;
  createdAt: Date;
  updatedAt: Date;
}

const questionResultSchema = new Schema<QuestionEvaluationItem>({
  questionId: { type: Schema.Types.ObjectId, ref: 'NodeQuestion', required: true },
  order: { type: Number, required: true, min: 1 },
  maxMarks: { type: Number, required: true, min: 0 },
  marksObtained: { type: Number, required: true, min: 0 },
  similarityScore: { type: Number, required: true, min: 0, max: 1 },
  extractedAnswer: { type: String, default: '', maxlength: 20000 },
}, { _id: false, strict: 'throw' });

const processingMetadataSchema = new Schema<EvaluationProcessingMetadata>({
  attemptCount: { type: Number, required: true, min: 1 },
  durationMs: { type: Number, required: true, min: 0 },
  evaluatedAt: { type: Date, required: true },
}, { _id: false, strict: 'throw' });

const evaluationResultSchema = new Schema<EvaluationResultFields>({
  institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
  jobId: { type: Schema.Types.ObjectId, ref: 'NodeEvaluationJob', required: true },
  answerSheetId: { type: Schema.Types.ObjectId, ref: 'NodeAnswerSheet', required: true },
  examId: { type: Schema.Types.ObjectId, ref: 'NodeExam', required: true },
  questionPaperId: { type: Schema.Types.ObjectId, ref: 'NodeQuestionPaper', required: true },
  teacherId: { type: Schema.Types.ObjectId, ref: 'NodeUser', required: true },
  studentName: { type: String, required: true, trim: true, maxlength: 160 },
  studentRoll: { type: String, trim: true, maxlength: 64, default: null },
  questionResults: { type: [questionResultSchema], required: true },
  totalMarksObtained: { type: Number, required: true, min: 0 },
  maxTotalMarks: { type: Number, required: true, min: 0 },
  processingMetadata: { type: processingMetadataSchema, required: true },
}, {
  collection: 'node_evaluation_results',
  timestamps: true,
  strict: 'throw',
});

evaluationResultSchema.index(
  { institutionId: 1, answerSheetId: 1 },
  { unique: true, name: 'uniq_node_eval_result_sheet' },
);
evaluationResultSchema.index(
  { institutionId: 1, jobId: 1 },
  { unique: true, name: 'uniq_node_eval_result_job' },
);
evaluationResultSchema.index(
  { institutionId: 1, questionPaperId: 1, teacherId: 1 },
  { name: 'node_eval_result_tenant_paper_teacher' },
);

export const EvaluationResultModel = model<EvaluationResultFields>(
  'NodeEvaluationResult',
  evaluationResultSchema,
  'node_evaluation_results',
);
