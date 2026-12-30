import type { AuthPrincipal } from '../auth/types.js';
import { AppError } from '../middleware/app-error.js';
import type {
  AcademicRepository,
  AcademicScope,
  ExamCreate,
  ExamRecord,
  ExamUpdate,
  InstitutionProfile,
  InstitutionProfileUpdate,
  QuestionCreate,
  QuestionPaperCreate,
  QuestionPaperRecord,
  QuestionPaperUpdate,
  QuestionRecord,
  QuestionUpdate,
  SubjectCreate,
  SubjectRecord,
  SubjectUpdate,
} from './types.js';

export class AcademicService {
  constructor(private readonly repository: AcademicRepository) {}

  async getInstitutionProfile(principal: AuthPrincipal, targetInstitutionId?: string): Promise<InstitutionProfile> {
    const institutionId = this.resolveInstitutionProfileTarget(principal, targetInstitutionId);
    const institution = await this.repository.getInstitution(institutionId);
    if (!institution) {
      throw new AppError(404, 'INSTITUTION_NOT_FOUND', 'Institution not found');
    }
    return institution;
  }

  async updateInstitutionProfile(
    principal: AuthPrincipal,
    input: InstitutionProfileUpdate,
    targetInstitutionId?: string,
  ): Promise<InstitutionProfile> {
    const institutionId = this.resolveInstitutionProfileTarget(principal, targetInstitutionId);
    const updated = await this.repository.updateInstitution(institutionId, input);
    if (!updated) {
      throw new AppError(404, 'INSTITUTION_NOT_FOUND', 'Institution not found');
    }
    return updated;
  }

  async listSubjects(principal: AuthPrincipal): Promise<SubjectRecord[]> {
    const scope = this.requireInstitutionScope(principal);
    return this.repository.listSubjects(scope);
  }

  async getSubject(principal: AuthPrincipal, subjectId: string): Promise<SubjectRecord> {
    const scope = this.requireInstitutionScope(principal);
    const subject = await this.repository.getSubject(subjectId, scope);
    if (!subject) {
      throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found');
    }
    return subject;
  }

  async createSubject(principal: AuthPrincipal, input: SubjectCreate): Promise<SubjectRecord> {
    const scope = this.requireInstitutionAdminScope(principal);
    return this.repository.createSubject(scope, input);
  }

  async updateSubject(principal: AuthPrincipal, subjectId: string, input: SubjectUpdate): Promise<SubjectRecord> {
    const scope = this.requireInstitutionAdminScope(principal);
    const updated = await this.repository.updateSubject(subjectId, scope, input);
    if (!updated) {
      throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found');
    }
    return updated;
  }

  async deleteSubject(principal: AuthPrincipal, subjectId: string): Promise<{ deleted: true }> {
    const scope = this.requireInstitutionAdminScope(principal);
    const result = await this.repository.deleteSubject(subjectId, scope);
    if (result === 'missing') {
      throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found');
    }
    if (result === 'referenced') {
      throw new AppError(409, 'SUBJECT_IN_USE', 'Cannot delete a subject that has exams');
    }
    return { deleted: true };
  }

  async listExams(principal: AuthPrincipal): Promise<ExamRecord[]> {
    const scope = this.requireInstitutionScope(principal);
    return this.repository.listExams(scope);
  }

  async getExam(principal: AuthPrincipal, examId: string): Promise<ExamRecord> {
    const scope = this.requireInstitutionScope(principal);
    const exam = await this.repository.getExam(examId, scope, false);
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found');
    }
    return exam;
  }

  async createExam(principal: AuthPrincipal, input: ExamCreate): Promise<ExamRecord> {
    const scope = this.requireInstitutionScope(principal);
    return this.repository.createExam(scope, input);
  }

  async updateExam(principal: AuthPrincipal, examId: string, input: ExamUpdate): Promise<ExamRecord> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensureExamEditable(examId, scope);
    const updated = await this.repository.updateExam(examId, scope, input);
    if (!updated) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found');
    }
    return updated;
  }

  async deleteExam(principal: AuthPrincipal, examId: string): Promise<{ deleted: true }> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensureExamEditable(examId, scope);
    const result = await this.repository.deleteExam(examId, scope);
    if (result === 'missing') {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found');
    }
    if (result === 'referenced') {
      throw new AppError(409, 'EXAM_IN_USE', 'Cannot delete an exam that has question papers');
    }
    return { deleted: true };
  }

  async listQuestionPapers(principal: AuthPrincipal): Promise<QuestionPaperRecord[]> {
    const scope = this.requireInstitutionScope(principal);
    return this.repository.listQuestionPapers(scope);
  }

  async getQuestionPaper(principal: AuthPrincipal, paperId: string): Promise<QuestionPaperRecord> {
    const scope = this.requireInstitutionScope(principal);
    const paper = await this.repository.getQuestionPaper(paperId, scope, false);
    if (!paper) {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    return paper;
  }

  async createQuestionPaper(principal: AuthPrincipal, input: QuestionPaperCreate): Promise<QuestionPaperRecord> {
    const scope = this.requireInstitutionScope(principal);
    return this.repository.createQuestionPaper(scope, input);
  }

  async updateQuestionPaper(
    principal: AuthPrincipal,
    paperId: string,
    input: QuestionPaperUpdate,
  ): Promise<QuestionPaperRecord> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensurePaperEditableForTeacher(paperId, scope);
    const updated = await this.repository.updateQuestionPaper(paperId, scope, input);
    if (!updated) {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    return updated;
  }

  async deleteQuestionPaper(principal: AuthPrincipal, paperId: string): Promise<{ deleted: true }> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensurePaperEditableForTeacher(paperId, scope);
    const result = await this.repository.deleteQuestionPaper(paperId, scope);
    if (result === 'missing') {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    if (result === 'conflict') {
      throw new AppError(409, 'ACADEMIC_RESOURCE_CONFLICT', 'The question paper changed; reload and retry');
    }
    return { deleted: true };
  }

  async listQuestions(principal: AuthPrincipal, paperId: string): Promise<QuestionRecord[]> {
    const scope = this.requireInstitutionScope(principal);
    const paper = await this.repository.getQuestionPaper(paperId, scope, false);
    if (!paper) {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    return this.repository.listQuestions(paperId, scope);
  }

  async getQuestion(principal: AuthPrincipal, paperId: string, questionId: string): Promise<QuestionRecord> {
    const scope = this.requireInstitutionScope(principal);
    const question = await this.repository.getQuestion(paperId, questionId, scope, false);
    if (!question) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found');
    }
    return question;
  }

  async createQuestion(principal: AuthPrincipal, paperId: string, input: QuestionCreate): Promise<QuestionRecord> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensurePaperQuestionsEditable(paperId, scope);
    return this.repository.createQuestion(paperId, scope, input);
  }

  async updateQuestion(
    principal: AuthPrincipal,
    paperId: string,
    questionId: string,
    input: QuestionUpdate,
  ): Promise<QuestionRecord> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensurePaperQuestionsEditable(paperId, scope);
    const updated = await this.repository.updateQuestion(paperId, questionId, scope, input);
    if (!updated) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found');
    }
    return updated;
  }

  async deleteQuestion(
    principal: AuthPrincipal,
    paperId: string,
    questionId: string,
  ): Promise<{ deleted: true }> {
    const scope = this.requireInstitutionScope(principal);
    await this.ensurePaperQuestionsEditable(paperId, scope);
    const result = await this.repository.deleteQuestion(paperId, questionId, scope);
    if (result === 'missing') {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found');
    }
    if (result === 'conflict') {
      throw new AppError(409, 'ACADEMIC_RESOURCE_CONFLICT', 'The question changed; reload and retry');
    }
    return { deleted: true };
  }

  private resolveInstitutionProfileTarget(principal: AuthPrincipal, targetInstitutionId?: string): string {
    if (principal.role === 'platform_super_admin') {
      if (!targetInstitutionId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Target institutionId is required');
      }
      return targetInstitutionId;
    }
    if (principal.role === 'institution_admin' && principal.institutionId) {
      return principal.institutionId;
    }
    throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
  }

  private requireInstitutionScope(principal: AuthPrincipal): AcademicScope {
    if ((principal.role !== 'institution_admin' && principal.role !== 'teacher') || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Institution-scoped academic access required');
    }
    return {
      institutionId: principal.institutionId,
      actorId: principal.userId,
      role: principal.role,
    };
  }

  private requireInstitutionAdminScope(principal: AuthPrincipal): AcademicScope {
    const scope = this.requireInstitutionScope(principal);
    if (scope.role !== 'institution_admin') {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
    }
    return scope;
  }

  private async ensureExamEditable(examId: string, scope: AcademicScope): Promise<void> {
    const visible = await this.repository.getExam(examId, scope, false);
    if (!visible) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found');
    }
    if (scope.role === 'teacher' && (visible.createdBy !== scope.actorId || visible.status !== 'draft')) {
      throw new AppError(403, 'FORBIDDEN', 'Teachers can only modify their own draft exams');
    }
  }

  private async ensurePaperEditableForTeacher(paperId: string, scope: AcademicScope): Promise<void> {
    const visible = await this.repository.getQuestionPaper(paperId, scope, false);
    if (!visible) {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    if (scope.role === 'teacher' && (visible.createdBy !== scope.actorId || visible.status !== 'draft')) {
      throw new AppError(403, 'FORBIDDEN', 'Teachers can only modify their own draft question papers');
    }
  }

  private async ensurePaperQuestionsEditable(paperId: string, scope: AcademicScope): Promise<void> {
    const visible = await this.repository.getQuestionPaper(paperId, scope, false);
    if (!visible) {
      throw new AppError(404, 'QUESTION_PAPER_NOT_FOUND', 'Question paper not found');
    }
    if (scope.role === 'teacher' && (visible.createdBy !== scope.actorId || visible.status !== 'draft')) {
      throw new AppError(403, 'FORBIDDEN', 'Teachers can only modify questions on their own draft question papers');
    }
    if (visible.status !== 'draft') {
      throw new AppError(409, 'PAPER_PUBLISHED', 'Unpublish the question paper before modifying questions');
    }
  }
}
