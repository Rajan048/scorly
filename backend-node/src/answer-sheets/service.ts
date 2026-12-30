import type { AuthPrincipal } from '../auth/types.js';
import { config } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/app-error.js';
import type { DocumentStorageProvider } from './cloudinary-storage.js';
import { validateUploadedDocument } from './file-validation.js';
import { normalizeRoll } from './mongoose-repository.js';
import type {
  AnswerSheetListFilter,
  AnswerSheetRecord,
  AnswerSheetRepository,
  AnswerSheetScope,
  AnswerSheetUpdateInput,
} from './types.js';

export interface UploadedFileInput {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export class AnswerSheetService {
  constructor(
    private readonly repository: AnswerSheetRepository,
    private readonly storage: DocumentStorageProvider,
    private readonly maxFileSizeBytes: number = config.maxUploadFileSizeBytes,
  ) {}

  async uploadAnswerSheet(
    principal: AuthPrincipal,
    input: {
      examId: string;
      questionPaperId: string;
      studentName: string;
      studentRoll?: string | null;
      file?: UploadedFileInput;
    },
  ): Promise<AnswerSheetRecord> {
    const scope = this.requireInstitutionScope(principal);
    if (!input.file) {
      throw new AppError(400, 'FILE_REQUIRED', 'An answer sheet document file is required');
    }

    const validatedFile = validateUploadedDocument(input.file, this.maxFileSizeBytes);

    const target = await this.repository.verifyUploadTarget(scope, input.examId, input.questionPaperId);
    if (!target) {
      throw new AppError(404, 'RELATED_RESOURCE_NOT_FOUND', 'Exam or question paper not found');
    }

    const normalizedRoll = normalizeRoll(input.studentRoll);
    if (normalizedRoll) {
      const duplicate = await this.repository.hasDuplicateRoll(
        scope.institutionId,
        target.questionPaperId,
        normalizedRoll,
      );
      if (duplicate) {
        throw new AppError(409, 'DUPLICATE_SUBMISSION', 'An answer sheet for this student roll already exists for this paper');
      }
    }

    const stored = await this.storage.upload({
      file: validatedFile,
      institutionId: scope.institutionId,
      questionPaperId: target.questionPaperId,
    });

    try {
      return await this.repository.create(scope, {
        examId: target.examId,
        questionPaperId: target.questionPaperId,
        subjectId: target.subjectId,
        studentName: input.studentName,
        studentRoll: input.studentRoll ?? null,
        storage: stored,
      });
    } catch (error) {
      try {
        await this.storage.delete({
          publicId: stored.publicId,
          resourceType: stored.resourceType,
          deliveryType: stored.deliveryType,
        });
      } catch (cleanupError) {
        logger.error(
          {
            err: cleanupError,
            institutionId: scope.institutionId,
            publicId: stored.publicId,
          },
          'Failed to clean up orphaned Cloudinary asset after database write failure',
        );
      }
      throw error;
    }
  }

  async listAnswerSheets(
    principal: AuthPrincipal,
    filter: AnswerSheetListFilter = {},
    targetInstitutionId?: string,
  ): Promise<AnswerSheetRecord[]> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    return this.repository.list(scope, filter);
  }

  async getAnswerSheet(
    principal: AuthPrincipal,
    answerSheetId: string,
    targetInstitutionId?: string,
  ): Promise<AnswerSheetRecord> {
    const scope = this.resolveReadScope(principal, targetInstitutionId);
    const sheet = await this.repository.getById(answerSheetId, scope);
    if (!sheet) {
      throw new AppError(404, 'ANSWER_SHEET_NOT_FOUND', 'Answer sheet not found');
    }
    return sheet;
  }

  async updateAnswerSheet(
    principal: AuthPrincipal,
    answerSheetId: string,
    input: AnswerSheetUpdateInput,
  ): Promise<AnswerSheetRecord> {
    const scope = this.requireInstitutionScope(principal);
    const updated = await this.repository.update(answerSheetId, scope, input);
    if (!updated) {
      throw new AppError(404, 'ANSWER_SHEET_NOT_FOUND', 'Answer sheet not found');
    }
    return updated;
  }

  async deleteAnswerSheet(
    principal: AuthPrincipal,
    answerSheetId: string,
    targetInstitutionId?: string,
  ): Promise<{ deleted: true; storageDeleted: boolean }> {
    const scope = this.resolveDeleteScope(principal, targetInstitutionId);
    const deleted = await this.repository.delete(answerSheetId, scope);
    if (!deleted) {
      throw new AppError(404, 'ANSWER_SHEET_NOT_FOUND', 'Answer sheet not found');
    }

    let storageDeleted = true;
    try {
      await this.storage.delete({
        publicId: deleted.storage.publicId,
        resourceType: deleted.storage.resourceType,
        deliveryType: deleted.storage.deliveryType,
      });
    } catch (cleanupError) {
      storageDeleted = false;
      logger.error(
        {
          err: cleanupError,
          institutionId: scope.institutionId,
          answerSheetId: deleted.id,
          publicId: deleted.storage.publicId,
        },
        'Failed to delete Cloudinary asset while deleting answer sheet; asset is orphaned',
      );
    }

    return { deleted: true, storageDeleted };
  }

  private requireInstitutionScope(principal: AuthPrincipal): AnswerSheetScope {
    if ((principal.role !== 'institution_admin' && principal.role !== 'teacher') || !principal.institutionId) {
      throw new AppError(403, 'FORBIDDEN', 'Institution-scoped answer sheet access required');
    }
    return {
      institutionId: principal.institutionId,
      actorId: principal.userId,
      role: principal.role,
    };
  }

  private resolveReadScope(principal: AuthPrincipal, targetInstitutionId?: string): AnswerSheetScope {
    if (principal.role === 'platform_super_admin') {
      if (!targetInstitutionId) {
        throw new AppError(403, 'FORBIDDEN', 'Institution-scoped answer sheet access required');
      }
      return {
        institutionId: targetInstitutionId,
        actorId: principal.userId,
        role: principal.role,
      };
    }
    return this.requireInstitutionScope(principal);
  }

  private resolveDeleteScope(principal: AuthPrincipal, targetInstitutionId?: string): AnswerSheetScope {
    return this.resolveReadScope(principal, targetInstitutionId);
  }
}
