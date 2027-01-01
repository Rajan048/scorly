import type { AcademicRepository, AcademicScope, QuestionImportInput, QuestionPaperRecord } from '../academic/types.js';
import { normalizeName } from '../academic/mongoose-repository.js';
import type { AuthPrincipal } from '../auth/types.js';
import { config } from '../config/env.js';
import { AppError } from '../middleware/app-error.js';
import { validateUploadedDocument } from '../answer-sheets/file-validation.js';
import type { UploadedFileInput } from '../answer-sheets/service.js';
import type { QuestionPaperExtractionClient } from './fastapi-client.js';

export interface QuestionPaperImportInput {
  examId: string;
  subjectId: string;
  title: string;
  maxMarks: number;
  includeReferenceAnswers: boolean;
  file?: UploadedFileInput;
}

export interface QuestionPaperImportResult {
  questionPaper: QuestionPaperRecord;
  questionsImported: number;
  totalQuestionMarks: number;
  warnings: {
    referenceAnswersMissing: number;
    skippedDuplicates: number;
  };
}

interface ValidationIssue {
  index: number;
  field: string;
  message: string;
}

const MAX_IMPORT_QUESTIONS = 200;
const round2 = (value: number): number => Math.round(value * 100) / 100;

export class QuestionPaperImportService {
  constructor(
    private readonly repository: AcademicRepository,
    private readonly extractor: QuestionPaperExtractionClient,
    private readonly maxFileSizeBytes: number = config.maxUploadFileSizeBytes,
  ) {}

  async importPdf(principal: AuthPrincipal, input: QuestionPaperImportInput): Promise<QuestionPaperImportResult> {
    const scope = this.requireInstitutionScope(principal);
    if (!input.file) {
      throw new AppError(400, 'FILE_REQUIRED', 'A PDF question-paper file is required');
    }

    const validated = validateUploadedDocument(input.file, this.maxFileSizeBytes);
    if (validated.format !== 'pdf') {
      throw new AppError(400, 'INVALID_FILE_TYPE', 'Only PDF question papers are supported');
    }

    await this.verifyTargetAndDuplicates(scope, input, validated.sha256);

    const extracted = await this.extractor.extract({
      file: validated.buffer,
      includeReferenceAnswers: input.includeReferenceAnswers,
    });
    const questions = this.validateQuestions(extracted.questions, input.maxMarks);
    const referenceAnswersMissing = questions.filter((q) => !q.expectedAnswer).length;

    const questionPaper = await this.repository.importQuestionPaper(scope, {
      examId: input.examId,
      subjectId: input.subjectId,
      title: input.title,
      maxMarks: input.maxMarks,
      importSha256: validated.sha256,
      questions,
    });

    return {
      questionPaper,
      questionsImported: questions.length,
      totalQuestionMarks: round2(questions.reduce((sum, q) => sum + q.marks, 0)),
      warnings: {
        referenceAnswersMissing,
        skippedDuplicates: Math.max(0, extracted.rawQuestionCount - questions.length),
      },
    };
  }

  private requireInstitutionScope(principal: AuthPrincipal): AcademicScope {
    if ((principal.role !== 'institution_admin' && principal.role !== 'teacher') || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Institution-scoped question-paper import required');
    }
    return {
      institutionId: principal.institutionId,
      actorId: principal.userId,
      role: principal.role,
    };
  }

  private async verifyTargetAndDuplicates(
    scope: AcademicScope,
    input: QuestionPaperImportInput,
    sha256: string,
  ): Promise<void> {
    const exam = await this.repository.getExam(input.examId, scope);
    const subject = await this.repository.getSubject(input.subjectId, scope);
    if (!exam || !subject || exam.subjectId !== subject.id || exam.status === 'cancelled') {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'Exam or subject not found');
    }

    const normalizedTitle = normalizeName(input.title);
    const [papers, duplicateHash] = await Promise.all([
      this.repository.listQuestionPapers(scope),
      this.repository.hasImportedPaper(scope, exam.id, sha256),
    ]);
    const duplicate = duplicateHash || papers.some((paper) =>
      paper.examId === exam.id && normalizeName(paper.title) === normalizedTitle);
    if (duplicate) {
      throw new AppError(409, 'DUPLICATE_IMPORT', 'This question paper has already been imported');
    }
  }

  private validateQuestions(
    questions: Array<{ text: string; marks: number; expectedAnswer: string | null; order: number }>,
    maxMarks: number,
  ): QuestionImportInput[] {
    const issues: ValidationIssue[] = [];
    if (questions.length === 0 || questions.length > MAX_IMPORT_QUESTIONS) {
      throw new AppError(422, 'EXTRACTION_VALIDATION_FAILED', `Extracted question count must be between 1 and ${MAX_IMPORT_QUESTIONS}`);
    }

    const validated: QuestionImportInput[] = [];
    for (let index = 0; index < questions.length; index += 1) {
      const question = questions[index]!;
      const text = question.text.trim();
      if (!text || text.length > 20000) {
        issues.push({ index, field: 'text', message: 'Question text must be between 1 and 20000 characters' });
      }
      if (!Number.isFinite(question.marks) || question.marks <= 0 || question.marks > 100000) {
        issues.push({ index, field: 'marks', message: 'Marks must be a finite positive number up to 100000' });
      } else if (Math.abs(question.marks * 100 - Math.round(question.marks * 100)) >= 1e-8) {
        issues.push({ index, field: 'marks', message: 'Marks may have at most two decimal places' });
      }
      validated.push({
        text,
        marks: round2(question.marks),
        expectedAnswer: question.expectedAnswer?.trim() || null,
        type: 'short_answer',
      });
    }

    if (issues.length > 0) {
      throw new AppError(422, 'EXTRACTION_VALIDATION_FAILED', 'Extracted questions failed validation', { issues });
    }

    const totalMarks = round2(validated.reduce((sum, q) => sum + q.marks, 0));
    if (totalMarks !== round2(maxMarks)) {
      throw new AppError(422, 'MARKS_MISMATCH', 'Extracted question marks must equal the paper maximum marks', {
        expected: round2(maxMarks),
        extracted: totalMarks,
      });
    }

    return validated;
  }
}
