import type { UserRole } from '../models/user.js';
import type { SubmissionStatus } from '../models/answer-sheet.js';
import type { StoredDocumentMetadata } from './cloudinary-storage.js';

export interface AnswerSheetScope {
  institutionId: string;
  actorId: string;
  role: UserRole;
}

export interface AnswerSheetRecord {
  id: string;
  institutionId: string;
  examId: string;
  questionPaperId: string;
  subjectId: string;
  teacherId: string;
  studentName: string;
  studentRoll: string | null;
  submissionStatus: SubmissionStatus;
  processingError: string | null;
  storage: StoredDocumentMetadata;
  createdAt: Date;
  updatedAt: Date;
}

export interface AnswerSheetCreateInput {
  examId: string;
  questionPaperId: string;
  subjectId: string;
  studentName: string;
  studentRoll?: string | null;
  storage: StoredDocumentMetadata;
}

export interface AnswerSheetUpdateInput {
  studentName?: string;
  studentRoll?: string | null;
  submissionStatus?: SubmissionStatus;
  processingError?: string | null;
}

export interface AnswerSheetListFilter {
  examId?: string;
  questionPaperId?: string;
  submissionStatus?: SubmissionStatus;
}

export interface UploadTarget {
  examId: string;
  questionPaperId: string;
  subjectId: string;
}

export interface AnswerSheetRepository {
  verifyUploadTarget(scope: AnswerSheetScope, examId: string, questionPaperId: string): Promise<UploadTarget | null>;
  hasDuplicateRoll(institutionId: string, questionPaperId: string, normalizedRoll: string): Promise<boolean>;
  create(scope: AnswerSheetScope, input: AnswerSheetCreateInput): Promise<AnswerSheetRecord>;
  list(scope: AnswerSheetScope, filter?: AnswerSheetListFilter): Promise<AnswerSheetRecord[]>;
  getById(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null>;
  update(id: string, scope: AnswerSheetScope, input: AnswerSheetUpdateInput): Promise<AnswerSheetRecord | null>;
  delete(id: string, scope: AnswerSheetScope): Promise<AnswerSheetRecord | null>;
}
