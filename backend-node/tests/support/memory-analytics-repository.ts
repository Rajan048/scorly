import type {
  AnswerSheetProcessingStats,
  AnalyticsFilter,
  AnalyticsRepository,
  AnalyticsScope,
  AnalyticsSummary,
  ExamStatistics,
  EvaluationStatusStats,
  MarksStats,
  PaginatedStats,
  QuestionPaperStatistics,
  StatusCounts,
  TeacherStatistics,
} from '../../src/analytics/types.js';
import type { AnswerSheetRecord } from '../../src/answer-sheets/types.js';
import type { EvaluationJobRecord, EvaluationResultRecord } from '../../src/evaluations/types.js';
import type { MemoryAcademicRepository } from './memory-academic-repository.js';
import type { MemoryAnswerSheetRepository } from './memory-answer-sheet-repository.js';
import type { MemoryEvaluationRepository } from './memory-evaluation-repository.js';
import type { MemoryAuthRepository } from './memory-auth-repository.js';

const round2 = (value: number): number => Math.round(value * 100) / 100;
const round4 = (value: number): number => Math.round(value * 10000) / 10000;
const rate = (part: number, total: number): number => (total > 0 ? round2((part / total) * 100) : 0);

function inPeriod(date: Date, filter: AnalyticsFilter): boolean {
  if (filter.from && date < filter.from) return false;
  if (filter.to && date > filter.to) return false;
  return true;
}

interface SubjectRefs {
  examIds: Set<string> | null;
  questionPaperIds: Set<string> | null;
}

const NO_SUBJECT_REFS: SubjectRefs = { examIds: null, questionPaperIds: null };

function matchesBase(
  row: { institutionId: string; examId: string; questionPaperId: string; teacherId: string; createdAt: Date },
  scope: AnalyticsScope,
  filter: AnalyticsFilter,
  subjectRefs: SubjectRefs,
): boolean {
  return row.institutionId === scope.institutionId
    && inPeriod(row.createdAt, filter)
    && (!filter.examId || row.examId === filter.examId)
    && (!filter.questionPaperId || row.questionPaperId === filter.questionPaperId)
    && (!subjectRefs.examIds || subjectRefs.examIds.has(row.examId))
    && (!subjectRefs.questionPaperIds || subjectRefs.questionPaperIds.has(row.questionPaperId))
    && (!filter.teacherId || row.teacherId === filter.teacherId);
}

function answerSheetStats(rows: AnswerSheetRecord[]): AnswerSheetProcessingStats {
  const byStatus = { uploaded: 0, processing: 0, processed: 0, failed: 0 };
  for (const row of rows) byStatus[row.submissionStatus] += 1;
  const total = rows.length;
  const pending = byStatus.uploaded + byStatus.processing;
  return {
    total,
    pending,
    succeeded: byStatus.processed,
    failed: byStatus.failed,
    successRate: rate(byStatus.processed, total),
    failureRate: rate(byStatus.failed, total),
    pendingRate: rate(pending, total),
    byStatus,
  };
}

function evaluationStats(rows: EvaluationJobRecord[]): EvaluationStatusStats {
  const byStatus = { pending: 0, processing: 0, completed: 0, failed: 0 };
  for (const row of rows) byStatus[row.status] += 1;
  const total = rows.length;
  return {
    total,
    pending: byStatus.pending,
    processing: byStatus.processing,
    succeeded: byStatus.completed,
    failed: byStatus.failed,
    successRate: rate(byStatus.completed, total),
    failureRate: rate(byStatus.failed, total),
    pendingRate: rate(byStatus.pending + byStatus.processing, total),
    byStatus,
  };
}

function marksStats(rows: EvaluationResultRecord[]): MarksStats {
  if (rows.length === 0) {
    return {
      resultCount: 0,
      totalMarksObtained: 0,
      totalMaxMarks: 0,
      averageMarksObtained: 0,
      averagePercentage: 0,
      averageSimilarityScore: 0,
    };
  }
  const totalMarksObtained = rows.reduce((sum, row) => sum + row.totalMarksObtained, 0);
  const totalMaxMarks = rows.reduce((sum, row) => sum + row.maxTotalMarks, 0);
  const percentages = rows.filter((row) => row.maxTotalMarks > 0)
    .map((row) => (row.totalMarksObtained / row.maxTotalMarks) * 100);
  const similarities = rows.flatMap((row) => row.questionResults.map((q) => q.similarityScore));
  return {
    resultCount: rows.length,
    totalMarksObtained: round2(totalMarksObtained),
    totalMaxMarks: round2(totalMaxMarks),
    averageMarksObtained: round2(totalMarksObtained / rows.length),
    averagePercentage: percentages.length > 0
      ? round2(percentages.reduce((sum, value) => sum + value, 0) / percentages.length)
      : 0,
    averageSimilarityScore: similarities.length > 0
      ? round4(similarities.reduce((sum, value) => sum + value, 0) / similarities.length)
      : 0,
  };
}

function toStatusCounts<T extends string>(rows: Array<{ status: T }>): StatusCounts<T> {
  const byStatus = {} as Record<T, number>;
  for (const row of rows) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
  return { total: rows.length, byStatus };
}

function paginate<T>(items: T[], page: number, pageSize: number): PaginatedStats<T> {
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    pagination: {
      page,
      pageSize,
      total: items.length,
      totalPages: items.length === 0 ? 0 : Math.ceil(items.length / pageSize),
    },
  };
}

export class MemoryAnalyticsRepository implements AnalyticsRepository {
  constructor(
    private readonly academic: MemoryAcademicRepository,
    private readonly sheets: MemoryAnswerSheetRepository,
    private readonly evaluations: MemoryEvaluationRepository,
    private readonly auth: MemoryAuthRepository,
  ) {}

  async getTeacherUser(
    institutionId: string,
    teacherId: string,
  ): Promise<{ id: string; name: string; email: string } | null> {
    const user = this.auth.users.get(teacherId);
    if (!user || user.role !== 'teacher' || user.institutionId !== institutionId) return null;
    return { id: user.id, name: user.name, email: user.email };
  }

  async getSummary(scope: AnalyticsScope, filter: AnalyticsFilter): Promise<AnalyticsSummary> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = this.resolveSubjectRefs(scope, filter);
    const [paperIds, examIds] = isTeacher ? this.relevantPaperAndExamIds(scope, filter, subjectRefs) : [null, null];
    const exams = [...this.academic.exams.values()].filter((exam) =>
      exam.institutionId === scope.institutionId
      && inPeriod(exam.createdAt, filter)
      && (!filter.examId || exam.id === filter.examId)
      && (!filter.subjectId || exam.subjectId === filter.subjectId)
      && (!examIds || examIds.has(exam.id)),
    );
    const papers = [...this.academic.papers.values()].filter((paper) =>
      paper.institutionId === scope.institutionId
      && inPeriod(paper.createdAt, filter)
      && (!filter.examId || paper.examId === filter.examId)
      && (!filter.subjectId || paper.subjectId === filter.subjectId)
      && (!filter.questionPaperId || paper.id === filter.questionPaperId)
      && (!paperIds || paperIds.has(paper.id)),
    );
    const examSubjectIds = new Set(exams.map((exam) => exam.subjectId));
    const questions = [...this.academic.questions.values()].filter((question) =>
      question.institutionId === scope.institutionId
      && inPeriod(question.createdAt, filter)
      && (!filter.questionPaperId || question.questionPaperId === filter.questionPaperId)
      && (!paperIds || paperIds.has(question.questionPaperId))
      && ((!filter.examId && !filter.subjectId) || papers.some((paper) => paper.id === question.questionPaperId)),
    );

    const sheetRows = this.sheetRows(scope, filter, subjectRefs);
    const jobRows = this.jobRows(scope, filter, subjectRefs);
    const resultRows = this.resultRows(scope, filter, subjectRefs);

    return {
      scope: {
        institutionId: scope.institutionId,
        teacherId: isTeacher ? (filter.teacherId ?? scope.actorId) : null,
      },
      period: { from: filter.from, to: filter.to },
      filters: {
        examId: filter.examId ?? null,
        subjectId: filter.subjectId ?? null,
        questionPaperId: filter.questionPaperId ?? null,
      },
      academic: {
        subjectCount: examSubjectIds.size,
        exams: toStatusCounts(exams),
        questionPapers: toStatusCounts(papers),
        questionCount: questions.length,
      },
      answerSheetProcessing: answerSheetStats(sheetRows),
      evaluations: evaluationStats(jobRows),
      marks: marksStats(resultRows),
    };
  }

  async listExamStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<ExamStatistics>> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = this.resolveSubjectRefs(scope, filter);
    const [, examIds] = isTeacher ? this.relevantPaperAndExamIds(scope, filter, subjectRefs) : [null, null];
    const exams = [...this.academic.exams.values()]
      .filter((exam) =>
        exam.institutionId === scope.institutionId
        && inPeriod(exam.createdAt, filter)
        && (!filter.examId || exam.id === filter.examId)
        && (!filter.subjectId || exam.subjectId === filter.subjectId)
        && (!examIds || examIds.has(exam.id)))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

    const selected = paginate(exams, page, pageSize);
    const selectedIds = new Set(selected.items.map((exam) => exam.id));
    const papers = this.paperRows(scope, filter, subjectRefs).filter((paper) => selectedIds.has(paper.examId));
    const sheets = this.sheetRows(scope, filter, subjectRefs).filter((sheet) => selectedIds.has(sheet.examId));
    const jobs = this.jobRows(scope, filter, subjectRefs).filter((job) => selectedIds.has(job.examId));
    const results = this.resultRows(scope, filter, subjectRefs).filter((result) => selectedIds.has(result.examId));

    const items: ExamStatistics[] = selected.items.map((exam) => {
      const examPapers = papers.filter((paper) => paper.examId === exam.id);
      return {
        examId: exam.id,
        name: exam.name,
        status: exam.status,
        subjectId: exam.subjectId,
        questionPaperCount: examPapers.length,
        questionCount: examPapers.reduce((sum, paper) => sum + paper.questionCount, 0),
        answerSheetProcessing: answerSheetStats(sheets.filter((sheet) => sheet.examId === exam.id)),
        evaluations: evaluationStats(jobs.filter((job) => job.examId === exam.id)),
        marks: marksStats(results.filter((result) => result.examId === exam.id)),
      };
    });
    return { items, pagination: selected.pagination };
  }

  async listQuestionPaperStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<QuestionPaperStatistics>> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = this.resolveSubjectRefs(scope, filter);
    const [paperIds] = isTeacher ? this.relevantPaperAndExamIds(scope, filter, subjectRefs) : [null, null];
    const papers = [...this.academic.papers.values()]
      .filter((paper) =>
        paper.institutionId === scope.institutionId
        && inPeriod(paper.createdAt, filter)
        && (!filter.examId || paper.examId === filter.examId)
        && (!filter.subjectId || paper.subjectId === filter.subjectId)
        && (!filter.questionPaperId || paper.id === filter.questionPaperId)
        && (!paperIds || paperIds.has(paper.id)))
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

    const selected = paginate(papers, page, pageSize);
    const selectedIds = new Set(selected.items.map((paper) => paper.id));
    const sheets = this.sheetRows(scope, filter, subjectRefs).filter((sheet) => selectedIds.has(sheet.questionPaperId));
    const jobs = this.jobRows(scope, filter, subjectRefs).filter((job) => selectedIds.has(job.questionPaperId));
    const results = this.resultRows(scope, filter, subjectRefs).filter((result) => selectedIds.has(result.questionPaperId));
    const questions = [...this.academic.questions.values()].filter((q) => selectedIds.has(q.questionPaperId));

    const items: QuestionPaperStatistics[] = selected.items.map((paper) => ({
      questionPaperId: paper.id,
      title: paper.title,
      examId: paper.examId,
      subjectId: paper.subjectId,
      status: paper.status,
      maxMarks: paper.maxMarks,
      totalQuestionMarks: paper.totalQuestionMarks,
      questionCount: questions.filter((q) => q.questionPaperId === paper.id).length || paper.questionCount,
      answerSheetProcessing: answerSheetStats(sheets.filter((sheet) => sheet.questionPaperId === paper.id)),
      evaluations: evaluationStats(jobs.filter((job) => job.questionPaperId === paper.id)),
      marks: marksStats(results.filter((result) => result.questionPaperId === paper.id)),
    }));
    return { items, pagination: selected.pagination };
  }

  async listTeacherStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<TeacherStatistics>> {
    const subjectRefs = this.resolveSubjectRefs(scope, filter);
    const sheets = this.sheetRows(scope, filter, subjectRefs);
    const jobs = this.jobRows(scope, filter, subjectRefs);
    const results = this.resultRows(scope, filter, subjectRefs);
    const teacherIds = new Set<string>([
      ...sheets.map((row) => row.teacherId),
      ...jobs.map((row) => row.teacherId),
      ...results.map((row) => row.teacherId),
    ]);
    const sorted = [...teacherIds].sort((a, b) => {
      const marksA = results.filter((r) => r.teacherId === a).reduce((sum, r) => sum + r.totalMarksObtained, 0);
      const marksB = results.filter((r) => r.teacherId === b).reduce((sum, r) => sum + r.totalMarksObtained, 0);
      return marksB !== marksA ? marksB - marksA : a.localeCompare(b);
    });
    const selected = paginate(sorted, page, pageSize);
    const items: TeacherStatistics[] = selected.items.map((teacherId) => {
      const user = this.auth.users.get(teacherId);
      return {
        teacherId,
        teacherName: user?.name ?? null,
        teacherEmail: user?.email ?? null,
        answerSheetProcessing: answerSheetStats(sheets.filter((row) => row.teacherId === teacherId)),
        evaluations: evaluationStats(jobs.filter((row) => row.teacherId === teacherId)),
        marks: marksStats(results.filter((row) => row.teacherId === teacherId)),
      };
    });
    return { items, pagination: selected.pagination };
  }

  private sheetRows(scope: AnalyticsScope, filter: AnalyticsFilter, subjectRefs: SubjectRefs): AnswerSheetRecord[] {
    return [...this.sheets.sheets.values()].filter((row) => matchesBase(row, scope, filter, subjectRefs));
  }

  private jobRows(scope: AnalyticsScope, filter: AnalyticsFilter, subjectRefs: SubjectRefs): EvaluationJobRecord[] {
    return [...this.evaluations.jobs.values()].filter((row) => matchesBase(row, scope, filter, subjectRefs));
  }

  private resultRows(scope: AnalyticsScope, filter: AnalyticsFilter, subjectRefs: SubjectRefs): EvaluationResultRecord[] {
    return [...this.evaluations.results.values()].filter((row) => matchesBase(row, scope, filter, subjectRefs));
  }

  private resolveSubjectRefs(scope: AnalyticsScope, filter: AnalyticsFilter): SubjectRefs {
    if (!filter.subjectId) return NO_SUBJECT_REFS;
    const exams = [...this.academic.exams.values()].filter((exam) =>
      exam.institutionId === scope.institutionId
      && inPeriod(exam.createdAt, filter)
      && exam.subjectId === filter.subjectId
      && (!filter.examId || exam.id === filter.examId));
    const papers = [...this.academic.papers.values()].filter((paper) =>
      paper.institutionId === scope.institutionId
      && inPeriod(paper.createdAt, filter)
      && paper.subjectId === filter.subjectId
      && (!filter.examId || paper.examId === filter.examId)
      && (!filter.questionPaperId || paper.id === filter.questionPaperId));
    return {
      examIds: new Set(exams.map((exam) => exam.id)),
      questionPaperIds: new Set(papers.map((paper) => paper.id)),
    };
  }

  private paperRows(scope: AnalyticsScope, filter: AnalyticsFilter, subjectRefs: SubjectRefs) {
    return [...this.academic.papers.values()].filter((paper) =>
      paper.institutionId === scope.institutionId
      && inPeriod(paper.createdAt, filter)
      && (!filter.examId || paper.examId === filter.examId)
      && (!filter.questionPaperId || paper.id === filter.questionPaperId)
      && (!subjectRefs.examIds || subjectRefs.examIds.has(paper.examId))
      && (!subjectRefs.questionPaperIds || subjectRefs.questionPaperIds.has(paper.id)));
  }

  private relevantPaperAndExamIds(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    subjectRefs: SubjectRefs,
  ): [Set<string>, Set<string>] {
    const teacherId = filter.teacherId ?? scope.actorId;
    const sheets = this.sheetRows(scope, filter, subjectRefs);
    const jobs = this.jobRows(scope, filter, subjectRefs);
    const results = this.resultRows(scope, filter, subjectRefs);
    const createdPapers = [...this.academic.papers.values()].filter((paper) =>
      paper.institutionId === scope.institutionId
      && paper.createdBy === teacherId
      && inPeriod(paper.createdAt, filter)
      && (!filter.examId || paper.examId === filter.examId)
      && (!subjectRefs.examIds || subjectRefs.examIds.has(paper.examId))
      && (!subjectRefs.questionPaperIds || subjectRefs.questionPaperIds.has(paper.id)));

    const paperIds = new Set<string>([
      ...sheets.map((s) => s.questionPaperId),
      ...jobs.map((j) => j.questionPaperId),
      ...results.map((r) => r.questionPaperId),
      ...createdPapers.map((p) => p.id),
    ]);
    const examIds = new Set<string>([
      ...sheets.map((s) => s.examId),
      ...jobs.map((j) => j.examId),
      ...results.map((r) => r.examId),
      ...createdPapers.map((p) => p.examId),
    ]);
    return [paperIds, examIds];
  }
}
