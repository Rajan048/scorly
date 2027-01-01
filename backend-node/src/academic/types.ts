import type { UserRole } from '../models/user.js';

export const EXAM_STATUSES = ['draft', 'scheduled', 'published', 'completed', 'cancelled'] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];
export const QUESTION_PAPER_STATUSES = ['draft', 'published'] as const;
export type QuestionPaperStatus = (typeof QUESTION_PAPER_STATUSES)[number];
export const QUESTION_TYPES = ['short_answer', 'long_answer', 'multiple_choice', 'true_false', 'essay', 'numerical'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export interface AcademicScope {
  institutionId: string;
  actorId: string;
  role: UserRole;
}

export interface InstitutionProfile {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  contactEmail: string | null;
  status: 'active' | 'suspended';
  createdAt: Date;
  updatedAt: Date;
}

export interface SubjectRecord {
  id: string;
  institutionId: string;
  name: string;
  normalizedName: string;
  code: string | null;
  description: string | null;
  active: boolean;
  examCount: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExamRecord {
  id: string;
  institutionId: string;
  subjectId: string;
  name: string;
  description: string | null;
  examDate: Date | null;
  durationMinutes: number | null;
  status: ExamStatus;
  paperCount: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuestionPaperRecord {
  id: string;
  institutionId: string;
  examId: string;
  subjectId: string;
  title: string;
  maxMarks: number;
  totalQuestionMarks: number;
  questionCount: number;
  status: QuestionPaperStatus;
  publishedAt: Date | null;
  importSha256?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuestionRecord {
  id: string;
  institutionId: string;
  questionPaperId: string;
  text: string;
  type: QuestionType;
  marks: number;
  expectedAnswer: string | null;
  options: string[];
  order: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export type SubjectCreate = Pick<SubjectRecord, 'name'> & Partial<Pick<SubjectRecord, 'code' | 'description'>>;
export type SubjectUpdate = Partial<SubjectCreate>;

export interface ExamCreate {
  subjectId: string;
  name: string;
  description?: string | null;
  examDate?: Date | null;
  durationMinutes?: number | null;
}

export type ExamUpdate = Partial<Omit<ExamCreate, 'subjectId'>> & { status?: ExamStatus };

export interface QuestionPaperCreate {
  examId: string;
  subjectId: string;
  title: string;
  maxMarks: number;
  importSha256?: string;
}

export interface QuestionImportInput {
  text: string;
  marks: number;
  expectedAnswer: string | null;
  type?: QuestionType;
}

export type QuestionPaperUpdate = Partial<Pick<QuestionPaperRecord, 'title' | 'maxMarks' | 'status'>>;

export interface QuestionCreate {
  text: string;
  type: QuestionType;
  marks: number;
  expectedAnswer?: string | null;
  options?: string[];
  order: number;
}

export type QuestionUpdate = Partial<QuestionCreate>;

export type InstitutionProfileUpdate = Partial<Pick<InstitutionProfile, 'name' | 'slug' | 'description' | 'contactEmail'>>;

export interface AcademicRepository {
  getInstitution(institutionId: string): Promise<InstitutionProfile | null>;
  updateInstitution(institutionId: string, update: InstitutionProfileUpdate): Promise<InstitutionProfile | null>;

  listSubjects(scope: AcademicScope): Promise<SubjectRecord[]>;
  getSubject(id: string, scope: AcademicScope): Promise<SubjectRecord | null>;
  createSubject(scope: AcademicScope, input: SubjectCreate): Promise<SubjectRecord>;
  updateSubject(id: string, scope: AcademicScope, input: SubjectUpdate): Promise<SubjectRecord | null>;
  deleteSubject(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'>;

  listExams(scope: AcademicScope): Promise<ExamRecord[]>;
  getExam(id: string, scope: AcademicScope, forWrite?: boolean): Promise<ExamRecord | null>;
  createExam(scope: AcademicScope, input: ExamCreate): Promise<ExamRecord>;
  updateExam(id: string, scope: AcademicScope, input: ExamUpdate): Promise<ExamRecord | null>;
  deleteExam(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'>;

  listQuestionPapers(scope: AcademicScope): Promise<QuestionPaperRecord[]>;
  hasImportedPaper(scope: AcademicScope, examId: string, importSha256: string): Promise<boolean>;
  getQuestionPaper(id: string, scope: AcademicScope, forWrite?: boolean): Promise<QuestionPaperRecord | null>;
  createQuestionPaper(scope: AcademicScope, input: QuestionPaperCreate): Promise<QuestionPaperRecord>;
  importQuestionPaper(
    scope: AcademicScope,
    input: QuestionPaperCreate & { importSha256: string; questions: QuestionImportInput[] },
  ): Promise<QuestionPaperRecord>;
  updateQuestionPaper(id: string, scope: AcademicScope, input: QuestionPaperUpdate): Promise<QuestionPaperRecord | null>;
  deleteQuestionPaper(id: string, scope: AcademicScope): Promise<'deleted' | 'missing' | 'conflict'>;

  listQuestions(questionPaperId: string, scope: AcademicScope): Promise<QuestionRecord[]>;
  getQuestion(questionPaperId: string, questionId: string, scope: AcademicScope, forWrite?: boolean): Promise<QuestionRecord | null>;
  createQuestion(questionPaperId: string, scope: AcademicScope, input: QuestionCreate): Promise<QuestionRecord>;
  updateQuestion(questionPaperId: string, questionId: string, scope: AcademicScope, input: QuestionUpdate): Promise<QuestionRecord | null>;
  deleteQuestion(questionPaperId: string, questionId: string, scope: AcademicScope): Promise<'deleted' | 'missing' | 'conflict'>;
}
