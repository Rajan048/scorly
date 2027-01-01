import { Types } from 'mongoose';
import { AppError } from '../../src/middleware/app-error.js';
import { normalizeName } from '../../src/academic/mongoose-repository.js';
import type {
  AcademicRepository,
  AcademicScope,
  ExamCreate,
  ExamRecord,
  ExamUpdate,
  InstitutionProfile,
  InstitutionProfileUpdate,
  QuestionCreate,
  QuestionImportInput,
  QuestionPaperCreate,
  QuestionPaperRecord,
  QuestionPaperUpdate,
  QuestionRecord,
  QuestionUpdate,
  SubjectCreate,
  SubjectRecord,
  SubjectUpdate,
} from '../../src/academic/types.js';

const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);
const roundMarks = (value: number): number => Math.round(value * 100) / 100;

export class MemoryAcademicRepository implements AcademicRepository {
  readonly institutions = new Map<string, InstitutionProfile>();
  readonly subjects = new Map<string, SubjectRecord>();
  readonly exams = new Map<string, ExamRecord & { normalizedName: string }>();
  readonly papers = new Map<string, QuestionPaperRecord & { normalizedTitle: string; importSha256?: string }>();
  readonly questions = new Map<string, QuestionRecord>();

  seedInstitution(input: { id?: string; name: string; slug: string; status?: 'active' | 'suspended' }): InstitutionProfile {
    const now = new Date();
    const profile: InstitutionProfile = {
      id: input.id ?? new Types.ObjectId().toString(),
      name: input.name,
      slug: input.slug.toLowerCase(),
      description: null,
      contactEmail: null,
      status: input.status ?? 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.institutions.set(profile.id, profile);
    return profile;
  }

  async getInstitution(institutionId: string): Promise<InstitutionProfile | null> {
    if (!isValidId(institutionId)) return null;
    return this.institutions.get(institutionId) ?? null;
  }

  async updateInstitution(institutionId: string, update: InstitutionProfileUpdate): Promise<InstitutionProfile | null> {
    if (!isValidId(institutionId)) return null;
    const current = this.institutions.get(institutionId);
    if (!current) return null;
    const nextSlug = update.slug !== undefined ? update.slug.trim().toLowerCase() : current.slug;
    if ([...this.institutions.values()].some((inst) => inst.id !== institutionId && inst.slug === nextSlug)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    const updated: InstitutionProfile = {
      ...current,
      ...update,
      slug: nextSlug,
      updatedAt: new Date(),
    };
    this.institutions.set(institutionId, updated);
    return updated;
  }

  async listSubjects(scope: AcademicScope): Promise<SubjectRecord[]> {
    return [...this.subjects.values()]
      .filter((s) => s.institutionId === scope.institutionId && s.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getSubject(id: string, scope: AcademicScope): Promise<SubjectRecord | null> {
    if (!isValidId(id)) return null;
    const subject = this.subjects.get(id);
    if (!subject || subject.institutionId !== scope.institutionId || !subject.active) return null;
    return subject;
  }

  async createSubject(scope: AcademicScope, input: SubjectCreate): Promise<SubjectRecord> {
    const normalizedName = normalizeName(input.name);
    if ([...this.subjects.values()].some((s) => s.institutionId === scope.institutionId && s.normalizedName === normalizedName)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    const now = new Date();
    const subject: SubjectRecord = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      name: input.name.trim(),
      normalizedName,
      code: input.code?.trim() || null,
      description: input.description?.trim() || null,
      active: true,
      examCount: 0,
      createdBy: scope.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.subjects.set(subject.id, subject);
    return subject;
  }

  async updateSubject(id: string, scope: AcademicScope, input: SubjectUpdate): Promise<SubjectRecord | null> {
    if (!isValidId(id)) return null;
    const current = await this.getSubject(id, scope);
    if (!current) return null;
    const nextName = input.name !== undefined ? input.name.trim() : current.name;
    const nextNormalized = normalizeName(nextName);
    if ([...this.subjects.values()].some((s) => s.id !== id && s.institutionId === scope.institutionId && s.normalizedName === nextNormalized)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    const updated: SubjectRecord = {
      ...current,
      name: nextName,
      normalizedName: nextNormalized,
      code: input.code !== undefined ? (input.code?.trim() || null) : current.code,
      description: input.description !== undefined ? (input.description?.trim() || null) : current.description,
      updatedAt: new Date(),
    };
    this.subjects.set(id, updated);
    return updated;
  }

  async deleteSubject(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'> {
    const current = await this.getSubject(id, scope);
    if (!current) return 'missing';
    if (current.examCount > 0) return 'referenced';
    this.subjects.delete(id);
    return 'deleted';
  }

  async listExams(scope: AcademicScope): Promise<ExamRecord[]> {
    return [...this.exams.values()]
      .filter((e) => this.isExamVisible(e, scope, false))
      .map(stripExamInternal);
  }

  async getExam(id: string, scope: AcademicScope, forWrite = false): Promise<ExamRecord | null> {
    if (!isValidId(id)) return null;
    const exam = this.exams.get(id);
    if (!exam || !this.isExamVisible(exam, scope, forWrite)) return null;
    return stripExamInternal(exam);
  }

  async createExam(scope: AcademicScope, input: ExamCreate): Promise<ExamRecord> {
    const subject = await this.getSubject(input.subjectId, scope);
    if (!subject) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    subject.examCount += 1;
    const now = new Date();
    const exam: ExamRecord & { normalizedName: string } = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      subjectId: subject.id,
      name: input.name.trim(),
      normalizedName: normalizeName(input.name),
      description: input.description?.trim() || null,
      examDate: input.examDate ?? null,
      durationMinutes: input.durationMinutes ?? null,
      status: 'draft',
      paperCount: 0,
      createdBy: scope.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.exams.set(exam.id, exam);
    return stripExamInternal(exam);
  }

  async updateExam(id: string, scope: AcademicScope, input: ExamUpdate): Promise<ExamRecord | null> {
    if (!isValidId(id)) return null;
    const current = this.exams.get(id);
    if (!current || !this.isExamVisible(current, scope, true)) return null;
    const nextName = input.name !== undefined ? input.name.trim() : current.name;
    const updated: ExamRecord & { normalizedName: string } = {
      ...current,
      name: nextName,
      normalizedName: normalizeName(nextName),
      description: input.description !== undefined ? (input.description?.trim() || null) : current.description,
      examDate: input.examDate !== undefined ? input.examDate : current.examDate,
      durationMinutes: input.durationMinutes !== undefined ? input.durationMinutes : current.durationMinutes,
      status: input.status ?? current.status,
      updatedAt: new Date(),
    };
    this.exams.set(id, updated);
    return stripExamInternal(updated);
  }

  async deleteExam(id: string, scope: AcademicScope): Promise<'deleted' | 'referenced' | 'missing'> {
    if (!isValidId(id)) return 'missing';
    const exam = this.exams.get(id);
    if (!exam || !this.isExamVisible(exam, scope, true)) return 'missing';
    if (exam.paperCount > 0) return 'referenced';
    const subject = this.subjects.get(exam.subjectId);
    if (subject && subject.examCount > 0) subject.examCount -= 1;
    this.exams.delete(id);
    return 'deleted';
  }

  async listQuestionPapers(scope: AcademicScope): Promise<QuestionPaperRecord[]> {
    return [...this.papers.values()]
      .filter((p) => this.isPaperVisible(p, scope, false))
      .sort((a, b) => a.title.localeCompare(b.title))
      .map(stripPaperInternal);
  }

  async hasImportedPaper(scope: AcademicScope, examId: string, importSha256: string): Promise<boolean> {
    return [...this.papers.values()].some((paper) =>
      paper.institutionId === scope.institutionId
      && paper.examId === examId
      && paper.importSha256 === importSha256);
  }

  async getQuestionPaper(id: string, scope: AcademicScope, forWrite = false): Promise<QuestionPaperRecord | null> {
    if (!isValidId(id)) return null;
    const paper = this.papers.get(id);
    if (!paper || !this.isPaperVisible(paper, scope, forWrite)) return null;
    return stripPaperInternal(paper);
  }

  async createQuestionPaper(scope: AcademicScope, input: QuestionPaperCreate): Promise<QuestionPaperRecord> {
    if (!isValidId(input.examId) || !isValidId(input.subjectId)) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const exam = this.exams.get(input.examId);
    const subject = await this.getSubject(input.subjectId, scope);
    if (!exam || !this.isExamVisible(exam, scope, false) || exam.status === 'cancelled' || !subject || exam.subjectId !== subject.id) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const normalizedTitle = normalizeName(input.title);
    if ([...this.papers.values()].some((p) => p.institutionId === scope.institutionId && p.examId === exam.id && p.normalizedTitle === normalizedTitle)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    exam.paperCount += 1;
    const now = new Date();
    const paper: QuestionPaperRecord & { normalizedTitle: string } = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      examId: exam.id,
      subjectId: subject.id,
      title: input.title.trim(),
      normalizedTitle,
      maxMarks: input.maxMarks,
      totalQuestionMarks: 0,
      questionCount: 0,
      status: 'draft',
      publishedAt: null,
      createdBy: scope.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.papers.set(paper.id, paper);
    return stripPaperInternal(paper);
  }

  async importQuestionPaper(
    scope: AcademicScope,
    input: QuestionPaperCreate & { importSha256: string; questions: QuestionImportInput[] },
  ): Promise<QuestionPaperRecord> {
    if (input.questions.length === 0 || input.questions.length > 200) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Imported question count must be between 1 and 200');
    }
    const totalQuestionMarks = roundMarks(input.questions.reduce((sum, q) => sum + q.marks, 0));
    if (totalQuestionMarks !== roundMarks(input.maxMarks)) {
      throw new AppError(422, 'MARKS_MISMATCH', 'Question marks must equal the paper maximum', {
        expected: roundMarks(input.maxMarks),
        extracted: totalQuestionMarks,
      });
    }
    if (!isValidId(input.examId) || !isValidId(input.subjectId)) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const exam = this.exams.get(input.examId);
    const subject = await this.getSubject(input.subjectId, scope);
    if (!exam || !this.isExamVisible(exam, scope, false) || exam.status === 'cancelled' || !subject || exam.subjectId !== subject.id) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const normalizedTitle = normalizeName(input.title);
    const duplicate = [...this.papers.values()].some((p) =>
      p.institutionId === scope.institutionId && p.examId === exam.id
      && (p.normalizedTitle === normalizedTitle || p.importSha256 === input.importSha256));
    if (duplicate) {
      throw new AppError(409, 'DUPLICATE_IMPORT', 'This question paper has already been imported');
    }
    exam.paperCount += 1;
    const now = new Date();
    const paper: QuestionPaperRecord & { normalizedTitle: string; importSha256: string } = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      examId: exam.id,
      subjectId: subject.id,
      title: input.title.trim(),
      normalizedTitle,
      importSha256: input.importSha256,
      maxMarks: roundMarks(input.maxMarks),
      totalQuestionMarks,
      questionCount: input.questions.length,
      status: 'draft',
      publishedAt: null,
      createdBy: scope.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.papers.set(paper.id, paper);
    input.questions.forEach((question, index) => {
      const id = new Types.ObjectId().toString();
      this.questions.set(id, {
        id,
        institutionId: scope.institutionId,
        questionPaperId: paper.id,
        text: question.text.trim(),
        type: question.type ?? 'short_answer',
        marks: roundMarks(question.marks),
        expectedAnswer: question.expectedAnswer?.trim() || null,
        options: [],
        order: index + 1,
        createdBy: scope.actorId,
        createdAt: now,
        updatedAt: now,
      });
    });
    return stripPaperInternal(paper);
  }

  async updateQuestionPaper(id: string, scope: AcademicScope, input: QuestionPaperUpdate): Promise<QuestionPaperRecord | null> {
    if (!isValidId(id)) return null;
    const current = this.papers.get(id);
    if (!current || !this.isPaperVisible(current, scope, true)) return null;
    if ((input.title !== undefined || input.maxMarks !== undefined) && current.status !== 'draft') {
      throw new AppError(409, 'PAPER_PUBLISHED', 'Unpublish the question paper before editing it');
    }
    const nextMax = input.maxMarks ?? current.maxMarks;
    if (roundMarks(current.totalQuestionMarks) > roundMarks(nextMax)) {
      throw new AppError(409, 'QUESTION_MARKS_EXCEED_MAX', 'Question marks cannot exceed the paper maximum');
    }
    const nextStatus = input.status ?? current.status;
    if (nextStatus === 'published' && roundMarks(current.totalQuestionMarks) !== roundMarks(nextMax)) {
      throw new AppError(409, 'PAPER_MARKS_INCOMPLETE', 'Question marks must equal maxMarks before publishing');
    }
    const nextTitle = input.title !== undefined ? input.title.trim() : current.title;
    const nextNormalizedTitle = normalizeName(nextTitle);
    if ([...this.papers.values()].some((p) => p.id !== id && p.institutionId === scope.institutionId && p.examId === current.examId && p.normalizedTitle === nextNormalizedTitle)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    const updated: QuestionPaperRecord & { normalizedTitle: string } = {
      ...current,
      title: nextTitle,
      normalizedTitle: nextNormalizedTitle,
      maxMarks: nextMax,
      status: nextStatus,
      publishedAt: nextStatus === 'published'
        ? (current.status === 'published' ? current.publishedAt : new Date())
        : null,
      updatedAt: new Date(),
    };
    this.papers.set(id, updated);
    return stripPaperInternal(updated);
  }

  async deleteQuestionPaper(id: string, scope: AcademicScope): Promise<'deleted' | 'missing' | 'conflict'> {
    if (!isValidId(id)) return 'missing';
    const paper = this.papers.get(id);
    if (!paper || !this.isPaperVisible(paper, scope, true)) return 'missing';
    for (const [qId, q] of this.questions.entries()) {
      if (q.questionPaperId === id && q.institutionId === scope.institutionId) {
        this.questions.delete(qId);
      }
    }
    const exam = this.exams.get(paper.examId);
    if (exam && exam.paperCount > 0) exam.paperCount -= 1;
    this.papers.delete(id);
    return 'deleted';
  }

  async listQuestions(questionPaperId: string, scope: AcademicScope): Promise<QuestionRecord[]> {
    const paper = await this.getQuestionPaper(questionPaperId, scope, false);
    if (!paper) return [];
    return [...this.questions.values()]
      .filter((q) => q.questionPaperId === paper.id && q.institutionId === scope.institutionId)
      .sort((a, b) => a.order - b.order);
  }

  async getQuestion(questionPaperId: string, questionId: string, scope: AcademicScope, forWrite = false): Promise<QuestionRecord | null> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return null;
    const paper = await this.getQuestionPaper(questionPaperId, scope, forWrite);
    if (!paper) return null;
    const question = this.questions.get(questionId);
    if (!question || question.questionPaperId !== paper.id || question.institutionId !== scope.institutionId) return null;
    if (forWrite && scope.role === 'teacher' && question.createdBy !== scope.actorId) return null;
    return question;
  }

  async createQuestion(questionPaperId: string, scope: AcademicScope, input: QuestionCreate): Promise<QuestionRecord> {
    if (!isValidId(questionPaperId)) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const paper = this.papers.get(questionPaperId);
    if (!paper || !this.isPaperVisible(paper, scope, true) || paper.status !== 'draft') {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'A related resource was not found');
    }
    const nextTotal = roundMarks(paper.totalQuestionMarks + input.marks);
    if (nextTotal > roundMarks(paper.maxMarks)) {
      throw new AppError(409, 'QUESTION_MARKS_EXCEED_MAX', 'Question marks cannot exceed the paper maximum');
    }
    if ([...this.questions.values()].some((q) => q.institutionId === scope.institutionId && q.questionPaperId === paper.id && q.order === input.order)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    paper.totalQuestionMarks = nextTotal;
    paper.questionCount += 1;
    paper.updatedAt = new Date();
    const now = new Date();
    const question: QuestionRecord = {
      id: new Types.ObjectId().toString(),
      institutionId: scope.institutionId,
      questionPaperId: paper.id,
      text: input.text.trim(),
      type: input.type,
      marks: input.marks,
      expectedAnswer: input.expectedAnswer?.trim() || null,
      options: input.options ?? [],
      order: input.order,
      createdBy: scope.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.questions.set(question.id, question);
    return question;
  }

  async updateQuestion(questionPaperId: string, questionId: string, scope: AcademicScope, input: QuestionUpdate): Promise<QuestionRecord | null> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return null;
    const paper = this.papers.get(questionPaperId);
    if (!paper || !this.isPaperVisible(paper, scope, true) || paper.status !== 'draft') return null;
    const current = this.questions.get(questionId);
    if (!current || current.questionPaperId !== paper.id || current.institutionId !== scope.institutionId) return null;
    if (scope.role === 'teacher' && current.createdBy !== scope.actorId) return null;

    const nextType = input.type ?? current.type;
    const nextOptions = input.options ?? current.options;
    if (nextType === 'multiple_choice' && nextOptions.length < 2) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Multiple-choice questions require at least two options');
    }
    const nextOrder = input.order ?? current.order;
    if ([...this.questions.values()].some((q) => q.id !== questionId && q.institutionId === scope.institutionId && q.questionPaperId === paper.id && q.order === nextOrder)) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'A conflicting academic resource already exists');
    }
    const nextMarks = input.marks ?? current.marks;
    const nextTotal = roundMarks(paper.totalQuestionMarks - current.marks + nextMarks);
    if (nextTotal > roundMarks(paper.maxMarks)) {
      throw new AppError(409, 'QUESTION_MARKS_EXCEED_MAX', 'Question marks cannot exceed the paper maximum');
    }
    paper.totalQuestionMarks = nextTotal;
    paper.updatedAt = new Date();
    const updated: QuestionRecord = {
      ...current,
      text: input.text !== undefined ? input.text.trim() : current.text,
      type: nextType,
      marks: nextMarks,
      expectedAnswer: input.expectedAnswer !== undefined ? (input.expectedAnswer?.trim() || null) : current.expectedAnswer,
      options: nextOptions,
      order: nextOrder,
      updatedAt: new Date(),
    };
    this.questions.set(questionId, updated);
    return updated;
  }

  async deleteQuestion(questionPaperId: string, questionId: string, scope: AcademicScope): Promise<'deleted' | 'missing' | 'conflict'> {
    if (!isValidId(questionPaperId) || !isValidId(questionId)) return 'missing';
    const paper = this.papers.get(questionPaperId);
    if (!paper || !this.isPaperVisible(paper, scope, true) || paper.status !== 'draft') return 'missing';
    const question = this.questions.get(questionId);
    if (!question || question.questionPaperId !== paper.id || question.institutionId !== scope.institutionId) return 'missing';
    if (scope.role === 'teacher' && question.createdBy !== scope.actorId) return 'missing';
    paper.totalQuestionMarks = roundMarks(paper.totalQuestionMarks - question.marks);
    paper.questionCount = Math.max(0, paper.questionCount - 1);
    paper.updatedAt = new Date();
    this.questions.delete(questionId);
    return 'deleted';
  }

  private isExamVisible(exam: ExamRecord, scope: AcademicScope, forWrite: boolean): boolean {
    if (exam.institutionId !== scope.institutionId) return false;
    if (scope.role !== 'teacher') return true;
    if (forWrite) return exam.createdBy === scope.actorId && exam.status === 'draft';
    return ['scheduled', 'published', 'completed'].includes(exam.status)
      || (exam.createdBy === scope.actorId && exam.status === 'draft');
  }

  private isPaperVisible(paper: QuestionPaperRecord, scope: AcademicScope, forWrite: boolean): boolean {
    if (paper.institutionId !== scope.institutionId) return false;
    if (scope.role !== 'teacher') return true;
    if (forWrite) return paper.createdBy === scope.actorId && paper.status === 'draft';
    return paper.status === 'published' || (paper.createdBy === scope.actorId && paper.status === 'draft');
  }
}

function stripExamInternal(exam: ExamRecord & { normalizedName?: string }): ExamRecord {
  const { normalizedName: _ignored, ...rest } = exam;
  return rest;
}

function stripPaperInternal(paper: QuestionPaperRecord & { normalizedTitle?: string; importSha256?: string }): QuestionPaperRecord {
  const { normalizedTitle: _ignored, importSha256: _hash, ...rest } = paper;
  return rest;
}
