import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../middleware/app-error.js';
import type { CloudinaryDeliveryType } from '../models/answer-sheet.js';
import type { ValidatedDocument } from './file-validation.js';

export interface StoredDocumentMetadata {
  provider: 'cloudinary';
  publicId: string;
  assetId: string | null;
  resourceType: string;
  format: string;
  bytes: number;
  deliveryType: CloudinaryDeliveryType;
  originalFilename: string;
  safeFilename: string;
  mimeType: string;
  sha256: string;
}

export interface DocumentStorageProvider {
  upload(input: {
    file: ValidatedDocument;
    institutionId: string;
    questionPaperId: string;
  }): Promise<StoredDocumentMetadata>;

  delete(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
  }): Promise<void>;

  generateSignedDownloadUrl(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
    format: string;
  }): string;
}

export interface CloudinaryConfig {
  cloudName?: string;
  apiKey?: string;
  apiSecret?: string;
  uploadFolder: string;
}

export function signCloudinaryParams(params: Record<string, string | number | boolean>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

export class CloudinaryStorageProvider implements DocumentStorageProvider {
  private readonly settings: CloudinaryConfig;

  constructor(settings?: CloudinaryConfig) {
    this.settings = settings ?? {
      cloudName: config.cloudinaryCloudName,
      apiKey: config.cloudinaryApiKey,
      apiSecret: config.cloudinaryApiSecret,
      uploadFolder: config.cloudinaryUploadFolder,
    };
  }

  async upload(input: {
    file: ValidatedDocument;
    institutionId: string;
    questionPaperId: string;
  }): Promise<StoredDocumentMetadata> {
    const { cloudName, apiKey, apiSecret, uploadFolder } = this.requireCredentials();
    const resourceType = input.file.format === 'pdf' ? 'raw' : 'image';
    const deliveryType: CloudinaryDeliveryType = 'authenticated';
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `${uploadFolder}/${input.institutionId}/${input.questionPaperId}`;
    const publicIdStem = `${randomUUID().replace(/-/g, '')}`;

    const signedParams = {
      folder,
      public_id: publicIdStem,
      timestamp,
      type: deliveryType,
    };
    const signature = signCloudinaryParams(signedParams, apiSecret);

    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.file.buffer)], { type: input.file.mimeType });
    form.append('file', blob, input.file.safeFilename);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicIdStem);
    form.append('type', deliveryType);
    form.append('signature', signature);

    let response: Response;
    try {
      response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`, {
        method: 'POST',
        body: form,
      });
    } catch {
      throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to upload document to storage');
    }

    if (!response.ok) {
      throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to upload document to storage');
    }

    const payload = await response.json() as {
      public_id?: string;
      asset_id?: string;
      resource_type?: string;
      format?: string;
      bytes?: number;
      type?: string;
    };

    if (!payload.public_id) {
      throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Storage provider returned incomplete metadata');
    }

    return {
      provider: 'cloudinary',
      publicId: payload.public_id,
      assetId: payload.asset_id ?? null,
      resourceType: payload.resource_type ?? resourceType,
      format: payload.format ?? input.file.format,
      bytes: payload.bytes ?? input.file.bytes,
      deliveryType: payload.type === 'private' ? 'private' : 'authenticated',
      originalFilename: input.file.originalFilename,
      safeFilename: input.file.safeFilename,
      mimeType: input.file.mimeType,
      sha256: input.file.sha256,
    };
  }

  async delete(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
  }): Promise<void> {
    const { cloudName, apiKey, apiSecret } = this.requireCredentials();
    const timestamp = Math.floor(Date.now() / 1000);
    const signedParams = {
      invalidate: 'true',
      public_id: input.publicId,
      timestamp,
      type: input.deliveryType,
    };
    const signature = signCloudinaryParams(signedParams, apiSecret);

    const form = new FormData();
    form.append('public_id', input.publicId);
    form.append('type', input.deliveryType);
    form.append('invalidate', 'true');
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature);

    let response: Response;
    try {
      response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${encodeURIComponent(input.resourceType)}/destroy`,
        { method: 'POST', body: form },
      );
    } catch {
      throw new AppError(502, 'STORAGE_DELETE_FAILED', 'Failed to delete document from storage');
    }

    if (!response.ok) {
      throw new AppError(502, 'STORAGE_DELETE_FAILED', 'Failed to delete document from storage');
    }
  }

  generateSignedDownloadUrl(input: {
    publicId: string;
    resourceType: string;
    deliveryType: CloudinaryDeliveryType;
    format: string;
  }): string {
    const { cloudName, apiSecret } = this.requireCredentials();
    const assetPath = input.resourceType === 'raw'
      ? input.publicId
      : `${input.publicId}.${input.format}`;
    const toSign = `${assetPath}${apiSecret}`;
    const sig = createHash('sha1')
      .update(toSign)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .slice(0, 8);
    return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${encodeURIComponent(input.resourceType)}/${encodeURIComponent(input.deliveryType)}/s--${sig}--/${assetPath}`;
  }

  private requireCredentials(): { cloudName: string; apiKey: string; apiSecret: string; uploadFolder: string } {
    if (!this.settings.cloudName || !this.settings.apiKey || !this.settings.apiSecret) {
      throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Document storage is not configured');
    }
    return {
      cloudName: this.settings.cloudName,
      apiKey: this.settings.apiKey,
      apiSecret: this.settings.apiSecret,
      uploadFolder: this.settings.uploadFolder,
    };
  }
}
