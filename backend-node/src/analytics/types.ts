import type { UserRole } from '../models/user.js';
import type { ExamStatus, QuestionPaperStatus } from '../academic/types.js';
import type { SubmissionStatus } from '../models/answer-sheet.js';
import type { EvaluationJobStatus } from '../models/evaluation-job.js';
import type { PaginationMeta } from '../auth/types.js';

export interface AnalyticsScope {
  institutionId: string;
  actorId: string;
  role: UserRole;
}

export interface AnalyticsFilter {
  from: Date | null;
  to: Date | null;
  examId?: string;
  subjectId?: string;
  questionPaperId?: string;
  teacherId?: string;
}

export interface AnalyticsPeriod {
  from: Date | null;
  to: Date | null;
}

export interface StatusCounts<T extends string> {
  total: number;
  byStatus: Record<T, number>;
}

export interface AnswerSheetProcessingStats {
  total: number;
  pending: number;
  succeeded: number;
  failed: number;
  successRate: number;
  failureRate: number;
  pendingRate: number;
  byStatus: Record<SubmissionStatus, number>;
}

export interface EvaluationStatusStats {
  total: number;
  pending: number;
  processing: number;
  succeeded: number;
  failed: number;
  successRate: number;
  failureRate: number;
  pendingRate: number;
  byStatus: Record<EvaluationJobStatus, number>;
}

export interface MarksStats {
  resultCount: number;
  totalMarksObtained: number;
  totalMaxMarks: number;
  averageMarksObtained: number;
  averagePercentage: number;
  averageSimilarityScore: number;
}

export interface AnalyticsSummary {
  scope: { institutionId: string; teacherId: string | null };
  period: AnalyticsPeriod;
  filters: { examId: string | null; subjectId: string | null; questionPaperId: string | null };
  academic: {
    subjectCount: number;
    exams: StatusCounts<ExamStatus>;
    questionPapers: StatusCounts<QuestionPaperStatus>;
    questionCount: number;
  };
  answerSheetProcessing: AnswerSheetProcessingStats;
  evaluations: EvaluationStatusStats;
  marks: MarksStats;
}

export interface ExamStatistics {
  examId: string;
  name: string;
  status: ExamStatus;
  subjectId: string;
  questionPaperCount: number;
  questionCount: number;
  answerSheetProcessing: AnswerSheetProcessingStats;
  evaluations: EvaluationStatusStats;
  marks: MarksStats;
}

export interface QuestionPaperStatistics {
  questionPaperId: string;
  title: string;
  examId: string;
  subjectId: string;
  status: QuestionPaperStatus;
  maxMarks: number;
  totalQuestionMarks: number;
  questionCount: number;
  answerSheetProcessing: AnswerSheetProcessingStats;
  evaluations: EvaluationStatusStats;
  marks: MarksStats;
}

export interface TeacherStatistics {
  teacherId: string;
  teacherName: string | null;
  teacherEmail: string | null;
  answerSheetProcessing: AnswerSheetProcessingStats;
  evaluations: EvaluationStatusStats;
  marks: MarksStats;
}

export interface PaginatedStats<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface AnalyticsRepository {
  getTeacherUser(institutionId: string, teacherId: string): Promise<{ id: string; name: string; email: string } | null>;
  getSummary(scope: AnalyticsScope, filter: AnalyticsFilter): Promise<AnalyticsSummary>;
  listExamStatistics(scope: AnalyticsScope, filter: AnalyticsFilter, page: number, pageSize: number): Promise<PaginatedStats<ExamStatistics>>;
  listQuestionPaperStatistics(scope: AnalyticsScope, filter: AnalyticsFilter, page: number, pageSize: number): Promise<PaginatedStats<QuestionPaperStatistics>>;
  listTeacherStatistics(scope: AnalyticsScope, filter: AnalyticsFilter, page: number, pageSize: number): Promise<PaginatedStats<TeacherStatistics>>;
}
