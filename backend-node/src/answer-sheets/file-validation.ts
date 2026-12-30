import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { AppError } from '../middleware/app-error.js';

export type AllowedFormat = 'pdf' | 'jpg' | 'png';

export interface ValidatedDocument {
  buffer: Buffer;
  originalFilename: string;
  safeFilename: string;
  format: AllowedFormat;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  bytes: number;
  sha256: string;
}

interface FormatSpec {
  format: AllowedFormat;
  mimeType: ValidatedDocument['mimeType'];
  signatures: readonly Buffer[];
}

const PDF_SPEC: FormatSpec = {
  format: 'pdf',
  mimeType: 'application/pdf',
  signatures: [Buffer.from('%PDF-', 'ascii')],
};

const JPEG_SPEC: FormatSpec = {
  format: 'jpg',
  mimeType: 'image/jpeg',
  signatures: [Buffer.from([0xff, 0xd8, 0xff])],
};

const PNG_SPEC: FormatSpec = {
  format: 'png',
  mimeType: 'image/png',
  signatures: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
};

const EXTENSION_SPECS = new Map<string, FormatSpec>([
  ['.pdf', PDF_SPEC],
  ['.jpg', JPEG_SPEC],
  ['.jpeg', JPEG_SPEC],
  ['.png', PNG_SPEC],
]);

export function sanitizeOriginalFilename(rawFilename: string): string {
  if (!rawFilename || typeof rawFilename !== 'string') {
    throw new AppError(400, 'INVALID_FILENAME', 'A valid filename is required');
  }
  if (rawFilename.includes('\0') || rawFilename.includes('/') || rawFilename.includes('\\') || rawFilename.includes('..')) {
    throw new AppError(400, 'INVALID_FILENAME', 'Filename contains disallowed path characters');
  }
  const trimmed = rawFilename.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    throw new AppError(400, 'INVALID_FILENAME', 'A valid filename is required');
  }
  return trimmed.slice(0, 255);
}

export function generateSafeFilename(originalFilename: string, format: AllowedFormat): string {
  const stem = path.posix.basename(originalFilename, path.posix.extname(originalFilename))
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'answer_sheet';
  return `${stem}_${randomUUID().replace(/-/g, '').slice(0, 12)}.${format}`;
}

export function validateUploadedDocument(
  input: {
    buffer: Buffer;
    originalname: string;
    mimetype: string;
  },
  maxFileSizeBytes: number,
): ValidatedDocument {
  const originalFilename = sanitizeOriginalFilename(input.originalname);
  const ext = path.posix.extname(originalFilename).toLowerCase();
  const spec = EXTENSION_SPECS.get(ext);
  if (!spec) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'Only PDF, JPEG, and PNG files are allowed');
  }

  const normalizedMime = (input.mimetype ?? '').trim().toLowerCase().split(';')[0] ?? '';
  const acceptedMime = normalizedMime === spec.mimeType
    || (spec.format === 'jpg' && normalizedMime === 'image/pjpeg');
  if (!acceptedMime) {
    throw new AppError(400, 'MIME_MISMATCH', 'Declared MIME type does not match the file extension');
  }

  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file cannot be empty');
  }
  if (input.buffer.length > maxFileSizeBytes) {
    throw new AppError(413, 'FILE_TOO_LARGE', `File exceeds maximum allowed size of ${maxFileSizeBytes} bytes`);
  }

  const matchesSignature = spec.signatures.some((sig) =>
    input.buffer.length >= sig.length && input.buffer.subarray(0, sig.length).equals(sig),
  );
  if (!matchesSignature) {
    throw new AppError(400, 'FILE_SIGNATURE_MISMATCH', 'File contents do not match the declared file type');
  }

  const safeFilename = generateSafeFilename(originalFilename, spec.format);
  const sha256 = createHash('sha256').update(input.buffer).digest('hex');

  return {
    buffer: input.buffer,
    originalFilename,
    safeFilename,
    format: spec.format,
    mimeType: spec.mimeType,
    bytes: input.buffer.length,
    sha256,
  };
}
