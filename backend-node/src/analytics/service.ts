import type { AuthPrincipal } from '../auth/types.js';
import { AppError } from '../middleware/app-error.js';
import { MAX_ANALYTICS_WINDOW_DAYS, type AnalyticsBaseQuery, type AnalyticsListQuery } from './schemas.js';
import type {
  AnalyticsFilter,
  AnalyticsRepository,
  AnalyticsScope,
  AnalyticsSummary,
  ExamStatistics,
  PaginatedStats,
  QuestionPaperStatistics,
  TeacherStatistics,
} from './types.js';

export class AnalyticsService {
  constructor(private readonly repository: AnalyticsRepository) {}

  async getInstitutionSummary(
    principal: AuthPrincipal,
    query: AnalyticsBaseQuery,
  ): Promise<AnalyticsSummary> {
    const scope = this.resolveInstitutionScope(principal, query.institutionId);
    return this.repository.getSummary(scope, this.resolveFilter(query));
  }

  async getInstitutionProcessing(
    principal: AuthPrincipal,
    query: AnalyticsBaseQuery,
  ): Promise<Pick<AnalyticsSummary, 'answerSheetProcessing' | 'evaluations'>> {
    const summary = await this.getInstitutionSummary(principal, query);
    return {
      answerSheetProcessing: summary.answerSheetProcessing,
      evaluations: summary.evaluations,
    };
  }

  async listInstitutionExams(
    principal: AuthPrincipal,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<ExamStatistics>> {
    const scope = this.resolveInstitutionScope(principal, query.institutionId);
    return this.repository.listExamStatistics(scope, this.resolveFilter(query), query.page, query.pageSize);
  }

  async listInstitutionQuestionPapers(
    principal: AuthPrincipal,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<QuestionPaperStatistics>> {
    const scope = this.resolveInstitutionScope(principal, query.institutionId);
    return this.repository.listQuestionPaperStatistics(scope, this.resolveFilter(query), query.page, query.pageSize);
  }

  async listTeachers(
    principal: AuthPrincipal,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<TeacherStatistics>> {
    const scope = this.resolveInstitutionScope(principal, query.institutionId);
    return this.repository.listTeacherStatistics(scope, this.resolveFilter(query), query.page, query.pageSize);
  }

  async getMySummary(principal: AuthPrincipal, query: AnalyticsBaseQuery): Promise<AnalyticsSummary> {
    if (principal.role !== 'teacher' || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Teacher analytics access required');
    }
    const scope: AnalyticsScope = {
      institutionId: principal.institutionId,
      actorId: principal.userId,
      role: 'teacher',
    };
    return this.repository.getSummary(scope, this.resolveFilter(query, principal.userId));
  }

  async listMyExams(
    principal: AuthPrincipal,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<ExamStatistics>> {
    const scope = this.requireSelfTeacherScope(principal);
    return this.repository.listExamStatistics(scope, this.resolveFilter(query, scope.actorId), query.page, query.pageSize);
  }

  async listMyQuestionPapers(
    principal: AuthPrincipal,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<QuestionPaperStatistics>> {
    const scope = this.requireSelfTeacherScope(principal);
    return this.repository.listQuestionPaperStatistics(scope, this.resolveFilter(query, scope.actorId), query.page, query.pageSize);
  }

  async getTeacherSummary(
    principal: AuthPrincipal,
    teacherId: string,
    query: AnalyticsBaseQuery,
  ): Promise<AnalyticsSummary> {
    const scope = await this.resolveTeacherTargetScope(principal, query.institutionId, teacherId);
    return this.repository.getSummary(scope, this.resolveFilter(query, teacherId));
  }

  async listTeacherExams(
    principal: AuthPrincipal,
    teacherId: string,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<ExamStatistics>> {
    const scope = await this.resolveTeacherTargetScope(principal, query.institutionId, teacherId);
    return this.repository.listExamStatistics(scope, this.resolveFilter(query, teacherId), query.page, query.pageSize);
  }

  async listTeacherQuestionPapers(
    principal: AuthPrincipal,
    teacherId: string,
    query: AnalyticsListQuery,
  ): Promise<PaginatedStats<QuestionPaperStatistics>> {
    const scope = await this.resolveTeacherTargetScope(principal, query.institutionId, teacherId);
    return this.repository.listQuestionPaperStatistics(scope, this.resolveFilter(query, teacherId), query.page, query.pageSize);
  }

  private resolveInstitutionScope(principal: AuthPrincipal, targetInstitutionId?: string): AnalyticsScope {
    if (principal.role === 'institution_admin' && principal.institutionId) {
      return { institutionId: principal.institutionId, actorId: principal.userId, role: principal.role };
    }
    if (principal.role === 'platform_super_admin') {
      if (!targetInstitutionId) {
        throw new AppError(403, 'FORBIDDEN', 'Institution-scoped analytics access requires institutionId');
      }
      return { institutionId: targetInstitutionId, actorId: principal.userId, role: principal.role };
    }
    throw new AppError(403, 'FORBIDDEN', 'Institution-scoped analytics access required');
  }

  private requireSelfTeacherScope(principal: AuthPrincipal): AnalyticsScope {
    if (principal.role !== 'teacher' || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Teacher analytics access required');
    }
    return { institutionId: principal.institutionId, actorId: principal.userId, role: 'teacher' };
  }

  private async resolveTeacherTargetScope(
    principal: AuthPrincipal,
    targetInstitutionId: string | undefined,
    teacherId: string,
  ): Promise<AnalyticsScope> {
    if (principal.role === 'teacher' && principal.institutionId) {
      if (teacherId !== principal.userId) {
        throw new AppError(403, 'FORBIDDEN', 'Teachers can only view their own analytics');
      }
      return { institutionId: principal.institutionId, actorId: principal.userId, role: 'teacher' };
    }
    const institutionScope = this.resolveInstitutionScope(principal, targetInstitutionId);
    const teacher = await this.repository.getTeacherUser(institutionScope.institutionId, teacherId);
    if (!teacher) {
      throw new AppError(404, 'TEACHER_NOT_FOUND', 'Teacher not found in the requested institution');
    }
    return { ...institutionScope, actorId: teacherId, role: 'teacher' };
  }

  private resolveFilter(query: AnalyticsBaseQuery, teacherId?: string): AnalyticsFilter {
    const now = new Date();
    const maxWindowMs = MAX_ANALYTICS_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const to = query.to ?? (query.from ? new Date(Math.min(now.getTime(), query.from.getTime() + maxWindowMs)) : now);
    const from = query.from ?? new Date(to.getTime() - maxWindowMs);

    return {
      from,
      to,
      ...(query.examId ? { examId: query.examId } : {}),
      ...(query.subjectId ? { subjectId: query.subjectId } : {}),
      ...(query.questionPaperId ? { questionPaperId: query.questionPaperId } : {}),
      ...(teacherId ? { teacherId } : {}),
    };
  }
}
