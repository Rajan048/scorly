import { randomUUID } from 'node:crypto';
import type { DocumentStorageProvider, StoredDocumentMetadata } from '../../src/answer-sheets/cloudinary-storage.js';
import type { ValidatedDocument } from '../../src/answer-sheets/file-validation.js';
import { AppError } from '../../src/middleware/app-error.js';
import type { CloudinaryDeliveryType } from '../../src/models/answer-sheet.js';

export class MockDocumentStorageProvider implements DocumentStorageProvider {
  readonly stored = new Map<string, StoredDocumentMetadata>();
  readonly deletedPublicIds: string[] = [];
  failNextUpload = false;
  failNextDelete = false;

  async upload(input: {
    file: ValidatedDocument;
    institutionId: string;
    questionPaperId: string;
  }): Promise<StoredDocumentMetadata> {
    if (this.failNextUpload) {
      this.failNextUpload = false;
      throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to upload document to storage');
    }

    const publicId = `scorely/answer-sheets/${input.institutionId}/${input.questionPaperId}/${randomUUID().replace(/-/g, '')}`;
    const metadata: StoredDocumentMetadata = {
      provider: 'cloudinary',
      publicId,
      assetId: `asset_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      resourceType: input.file.format === 'pdf' ? 'raw' : 'image',
      format: input.file.format,
      bytes: input.file.bytes,
      deliveryType: 'authenticated',
      originalFilename: input.file.originalFilename,
      safeFilename: input.file.safeFilename,
      mimeType: input.file.mimeType,
      sha256: input.file.sha256,
    };
    this.stored.set(publicId, metadata);
    return metadata;
  }

  async delete(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
  }): Promise<void> {
    if (this.failNextDelete) {
      this.failNextDelete = false;
      throw new AppError(502, 'STORAGE_DELETE_FAILED', 'Failed to delete document from storage');
    }
    this.deletedPublicIds.push(input.publicId);
    this.stored.delete(input.publicId);
  }

  generateSignedDownloadUrl(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
    format: string;
  }): string {
    return `https://res.cloudinary.com/mock-cloud/${input.resourceType}/${input.deliveryType}/s--mock--/${input.publicId}.${input.format}`;
  }
}
