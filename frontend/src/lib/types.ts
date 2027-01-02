export type UserRole = 'platform_super_admin' | 'institution_admin' | 'teacher'
export type UserStatus = 'active' | 'disabled'
export type InstitutionStatus = 'active' | 'suspended'
export type ExamStatus = 'draft' | 'scheduled' | 'published' | 'completed' | 'cancelled'
export type QuestionPaperStatus = 'draft' | 'published'
export type SubmissionStatus = 'uploaded' | 'processing' | 'processed' | 'failed'
export type EvaluationJobStatus = 'pending' | 'processing' | 'completed' | 'failed'

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
  institutionId: string | null
}

export interface UserManagementView extends User {
  status: UserStatus
  createdAt: string
}

export interface Institution {
  id: string
  name: string
  slug: string
  status: InstitutionStatus
  description?: string | null
  contactEmail?: string | null
  createdAt: string
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface Subject {
  id: string
  name: string
  code: string | null
  description?: string | null
}

export interface Exam {
  id: string
  subjectId: string
  name: string
  description: string | null
  examDate: string | null
  durationMinutes: number | null
  status: ExamStatus
  paperCount: number
  createdBy: string
  createdAt: string
}

export interface QuestionPaper {
  id: string
  subjectId: string
  examId: string
  title: string
  maxMarks: number
  totalQuestionMarks: number
  questionCount: number
  status: QuestionPaperStatus
  createdBy: string
  createdAt: string
}

export interface Question {
  id: string
  text: string
  marks: number
  expectedAnswer: string | null
  type: string
  order: number
}

export interface AnswerSheet {
  id: string
  institutionId: string
  examId: string
  questionPaperId: string
  subjectId: string
  teacherId: string
  studentName: string
  studentRoll: string | null
  submissionStatus: SubmissionStatus
  processingError: string | null
  createdAt: string
  updatedAt: string
}

export interface EvaluationJob {
  id: string
  answerSheetId: string
  examId: string
  questionPaperId: string
  teacherId: string
  status: EvaluationJobStatus
  attemptCount: number
  maxAttempts: number
  lastErrorCode: string | null
  lastErrorMessage: string | null
  createdAt: string
  updatedAt: string
}

export interface QuestionResult {
  questionId: string
  order: number
  maxMarks: number
  marksObtained: number
  similarityScore: number
  extractedAnswer: string
}

export interface EvaluationResult {
  id: string
  jobId: string
  answerSheetId: string
  examId: string
  questionPaperId: string
  studentName: string
  studentRoll: string | null
  questionResults: QuestionResult[]
  totalMarksObtained: number
  maxTotalMarks: number
  createdAt: string
}

export interface StatusCounts<T extends string> {
  total: number
  byStatus: Record<T, number>
}

export interface ProcessingStats {
  total: number
  pending: number
  processing?: number
  succeeded: number
  failed: number
  successRate: number
  failureRate: number
  pendingRate: number
  byStatus: Record<string, number>
}

export interface MarksStats {
  resultCount: number
  totalMarksObtained: number
  totalMaxMarks: number
  averageMarksObtained: number
  averagePercentage: number
  averageSimilarityScore: number
}

export interface AnalyticsSummary {
  scope: { institutionId: string; teacherId: string | null }
  period: { from: string | null; to: string | null }
  filters: { examId: string | null; subjectId: string | null; questionPaperId: string | null }
  academic: {
    subjectCount: number
    exams: StatusCounts<ExamStatus>
    questionPapers: StatusCounts<QuestionPaperStatus>
    questionCount: number
  }
  answerSheetProcessing: ProcessingStats
  evaluations: ProcessingStats
  marks: MarksStats
}

export interface ExamStatistics {
  examId: string
  name: string
  status: ExamStatus
  subjectId: string
  questionPaperCount: number
  questionCount: number
  answerSheetProcessing: ProcessingStats
  evaluations: ProcessingStats
  marks: MarksStats
}

export interface QuestionPaperStatistics {
  questionPaperId: string
  title: string
  examId: string
  subjectId: string
  status: QuestionPaperStatus
  maxMarks: number
  totalQuestionMarks: number
  questionCount: number
  answerSheetProcessing: ProcessingStats
  evaluations: ProcessingStats
  marks: MarksStats
}

export interface TeacherStatistics {
  teacherId: string
  teacherName: string | null
  teacherEmail: string | null
  answerSheetProcessing: ProcessingStats
  evaluations: ProcessingStats
  marks: MarksStats
}

export interface PaginatedStats<T> {
  items: T[]
  pagination: PaginationMeta
}
