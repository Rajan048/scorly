import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import request from 'supertest';
import { AcademicService } from '../src/academic/service.js';
import { validateUploadedDocument } from '../src/answer-sheets/file-validation.js';
import { AnswerSheetService } from '../src/answer-sheets/service.js';
import type { AnswerSheetUpdateInput } from '../src/answer-sheets/types.js';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/auth/auth-service.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { AnswerSheetModel } from '../src/models/answer-sheet.js';
import { MemoryAcademicRepository } from './support/memory-academic-repository.js';
import { MemoryAnswerSheetRepository } from './support/memory-answer-sheet-repository.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';
import { MockDocumentStorageProvider } from './support/mock-document-storage.js';

const validPassword = 'StrongTest!Password2026';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'ascii');
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

async function setup(maxUploadFileSizeBytes = 1024 * 1024) {
  resetRateLimitsForTests();
  const authRepo = new MemoryAuthRepository();
  const academicRepo = new MemoryAcademicRepository();
  const sheetRepo = new MemoryAnswerSheetRepository(academicRepo);
  const storage = new MockDocumentStorageProvider();
  const passwords = new FakePasswordService();
  const authService = new AuthService(authRepo, passwords);
  const academicService = new AcademicService(academicRepo);
  const answerSheetService = new AnswerSheetService(sheetRepo, storage, maxUploadFileSizeBytes);
  const app = createApp({
    isDatabaseReady: () => true,
    authService,
    academicService,
    answerSheetService,
    maxUploadFileSizeBytes,
  });

  const instAId = authRepo.seedInstitution('Alpha Academy', 'alpha-academy');
  academicRepo.seedInstitution({ id: instAId, name: 'Alpha Academy', slug: 'alpha-academy' });
  const instBId = authRepo.seedInstitution('Beta College', 'beta-college');
  academicRepo.seedInstitution({ id: instBId, name: 'Beta College', slug: 'beta-college' });

  const superAdmin = authRepo.seedUser({
    name: 'Super Admin',
    email: 'super@platform.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'platform_super_admin',
    institutionId: null,
  });
  const adminA = authRepo.seedUser({
    name: 'Admin A',
    email: 'admin.a@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin',
    institutionId: instAId,
  });
  const adminB = authRepo.seedUser({
    name: 'Admin B',
    email: 'admin.b@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin',
    institutionId: instBId,
  });
  const teacherA1 = authRepo.seedUser({
    name: 'Teacher A1',
    email: 'teacher.a1@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'teacher',
    institutionId: instAId,
  });
  const teacherA2 = authRepo.seedUser({
    name: 'Teacher A2',
    email: 'teacher.a2@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'teacher',
    institutionId: instAId,
  });

  const scopeA = { institutionId: instAId, actorId: adminA.id, role: 'institution_admin' as const };
  const subjectA = await academicRepo.createSubject(scopeA, { name: 'Mathematics' });
  const examA = await academicRepo.createExam(scopeA, { subjectId: subjectA.id, name: 'Midterm' });
  await academicRepo.updateExam(examA.id, scopeA, { status: 'published' });
  const paperA = await academicRepo.createQuestionPaper(
    { institutionId: instAId, actorId: teacherA1.id, role: 'teacher' },
    { examId: examA.id, subjectId: subjectA.id, title: 'Paper A', maxMarks: 10 },
  );
  const draftPaperA2 = await academicRepo.createQuestionPaper(
    { institutionId: instAId, actorId: teacherA2.id, role: 'teacher' },
    { examId: examA.id, subjectId: subjectA.id, title: 'Draft Paper A2', maxMarks: 10 },
  );

  return {
    app,
    sheetRepo,
    storage,
    instAId,
    instBId,
    superAdmin,
    adminA,
    adminB,
    teacherA1,
    teacherA2,
    examA,
    paperA,
    draftPaperA2,
  };
}

async function loginToken(app: ReturnType<typeof createApp>, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: validPassword });
  assert.equal(res.status, 200);
  return res.body.data.accessToken as string;
}

test('valid PDF, JPEG, and PNG uploads store Cloudinary metadata and support CRUD', async () => {
  const { app, storage, instAId, teacherA1, adminA, examA, paperA } = await setup();
  const teacherToken = await loginToken(app, teacherA1.email);
  const adminToken = await loginToken(app, adminA.email);

  // Upload PDF
  const pdfRes = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Aarav Singh')
    .field('studentRoll', 'ROLL-101')
    .attach('file', PDF_BYTES, { filename: 'aarav_sheet.pdf', contentType: 'application/pdf' });
  assert.equal(pdfRes.status, 201);
  const pdfSheet = pdfRes.body.data.answerSheet;
  assert.equal(pdfSheet.institutionId, instAId);
  assert.equal(pdfSheet.teacherId, teacherA1.id);
  assert.equal(pdfSheet.storage.provider, 'cloudinary');
  assert.equal(pdfSheet.storage.deliveryType, 'authenticated');
  assert.equal(pdfSheet.storage.resourceType, 'raw');
  assert.equal(pdfSheet.storage.format, 'pdf');
  assert.equal('buffer' in pdfSheet.storage, false);
  assert.equal(JSON.stringify(pdfSheet).includes('apiSecret'), false);

  // Upload JPEG
  const jpgRes = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Priya Patel')
    .field('studentRoll', 'ROLL-102')
    .attach('file', JPEG_BYTES, { filename: 'priya.jpg', contentType: 'image/jpeg' });
  assert.equal(jpgRes.status, 201);
  assert.equal(jpgRes.body.data.answerSheet.storage.resourceType, 'image');
  assert.equal(jpgRes.body.data.answerSheet.storage.format, 'jpg');

  // Upload PNG
  const pngRes = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Rohit Kumar')
    .attach('file', PNG_BYTES, { filename: 'rohit.png', contentType: 'image/png' });
  assert.equal(pngRes.status, 201);
  assert.equal(pngRes.body.data.answerSheet.storage.format, 'png');
  assert.equal(storage.stored.size, 3);

  // List & filter
  const listRes = await request(app)
    .get(`/api/answer-sheets?questionPaperId=${paperA.id}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.answerSheets.length, 3);

  // Update metadata
  const updateRes = await request(app)
    .patch(`/api/answer-sheets/${pdfSheet.id}`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ studentName: 'Aarav S.' });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.body.data.answerSheet.studentName, 'Aarav S.');
  assert.equal(updateRes.body.data.answerSheet.submissionStatus, 'uploaded');

  // Clients cannot modify evaluation-owned status or error fields
  const statusPatch = await request(app)
    .patch(`/api/answer-sheets/${pdfSheet.id}`)
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ submissionStatus: 'processed' });
  assert.equal(statusPatch.status, 400);
  const errorPatch = await request(app)
    .patch(`/api/answer-sheets/${pdfSheet.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ processingError: 'manually injected' });
  assert.equal(errorPatch.status, 400);
  const afterPatch = await request(app)
    .get(`/api/answer-sheets/${pdfSheet.id}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(afterPatch.body.data.answerSheet.submissionStatus, 'uploaded');
  assert.equal(afterPatch.body.data.answerSheet.processingError, null);

  // Admin deletes answer sheet -> cleans up Cloudinary asset
  const delRes = await request(app)
    .delete(`/api/answer-sheets/${pdfSheet.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.data.deleted, true);
  assert.equal(delRes.body.data.storageDeleted, true);
  assert.equal(storage.stored.has(pdfSheet.storage.publicId), false);
});

test('invalid uploads, MIME/signature mismatches, path traversal, and file-size limits are rejected', async () => {
  const { app, storage, teacherA1, examA, paperA } = await setup(64);
  const teacherToken = await loginToken(app, teacherA1.email);

  // Missing file
  const noFile = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student');
  assert.equal(noFile.status, 400);

  // Unsupported extension
  const badExt = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student')
    .attach('file', Buffer.from('hello'), { filename: 'script.js', contentType: 'application/javascript' });
  assert.equal(badExt.status, 400);

  // MIME / extension mismatch
  const mimeMismatch = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student')
    .attach('file', PDF_BYTES, { filename: 'sheet.pdf', contentType: 'image/png' });
  assert.equal(mimeMismatch.status, 400);

  // Magic-byte signature mismatch (HTML disguised as PDF)
  const sigMismatch = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student')
    .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.pdf', contentType: 'application/pdf' });
  assert.equal(sigMismatch.status, 400);

  // Path traversal & null bytes in filename are rejected by file validation
  assert.throws(
    () => validateUploadedDocument({ buffer: PDF_BYTES, originalname: '../../etc/passwd.pdf', mimetype: 'application/pdf' }, 1024),
    (err: unknown) => err instanceof Error && 'code' in err && (err as { code?: string }).code === 'INVALID_FILENAME',
  );
  assert.throws(
    () => validateUploadedDocument({ buffer: PDF_BYTES, originalname: '..\\evil.pdf', mimetype: 'application/pdf' }, 1024),
    (err: unknown) => err instanceof Error && 'code' in err && (err as { code?: string }).code === 'INVALID_FILENAME',
  );
  assert.throws(
    () => validateUploadedDocument({ buffer: PDF_BYTES, originalname: 'bad\0.pdf', mimetype: 'application/pdf' }, 1024),
    (err: unknown) => err instanceof Error && 'code' in err && (err as { code?: string }).code === 'INVALID_FILENAME',
  );

  // File size limit exceeded (> 64 bytes)
  const oversized = Buffer.concat([PDF_BYTES, Buffer.alloc(100, 0x41)]);
  const tooBig = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student')
    .attach('file', oversized, { filename: 'big.pdf', contentType: 'application/pdf' });
  assert.equal(tooBig.status, 413);
  assert.equal(storage.stored.size, 0);
});

test('Cloudinary failure, DB failure cleanup after upload, and duplicate submissions are handled safely', async () => {
  const { app, sheetRepo, storage, teacherA1, examA, paperA } = await setup();
  const teacherToken = await loginToken(app, teacherA1.email);

  // Cloudinary upload failure -> 502, no DB record
  storage.failNextUpload = true;
  const uploadFail = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student 1')
    .attach('file', PDF_BYTES, { filename: 's1.pdf', contentType: 'application/pdf' });
  assert.equal(uploadFail.status, 502);
  assert.equal(sheetRepo.sheets.size, 0);

  // DB failure after successful Cloudinary upload -> Cloudinary asset is cleaned up
  sheetRepo.failNextCreate = true;
  const dbFail = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student 1')
    .attach('file', PDF_BYTES, { filename: 's1.pdf', contentType: 'application/pdf' });
  assert.equal(dbFail.status, 500);
  assert.equal(storage.stored.size, 0);
  assert.equal(storage.deletedPublicIds.length, 1);

  // Duplicate studentRoll on same paper -> 409 and no extra Cloudinary upload
  const first = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student 1')
    .field('studentRoll', 'ROLL-55')
    .attach('file', PDF_BYTES, { filename: 's1.pdf', contentType: 'application/pdf' });
  assert.equal(first.status, 201);

  const duplicate = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacherToken}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student 1 Dup')
    .field('studentRoll', '  roll-55 ')
    .attach('file', PDF_BYTES, { filename: 's1_dup.pdf', contentType: 'application/pdf' });
  assert.equal(duplicate.status, 409);
  assert.equal(storage.stored.size, 1);

  // Storage delete failure during sheet deletion does not leave broken DB record
  storage.failNextDelete = true;
  const delWithOrphan = await request(app)
    .delete(`/api/answer-sheets/${first.body.data.answerSheet.id}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(delWithOrphan.status, 200);
  assert.equal(delWithOrphan.body.data.deleted, true);
  assert.equal(delWithOrphan.body.data.storageDeleted, false);
  assert.equal(sheetRepo.sheets.size, 0);
});

test('role permissions, paper ownership, cross-institution isolation, IDOR, and malformed IDs', async () => {
  const { app, instAId, instBId, superAdmin, adminB, teacherA1, teacherA2, examA, paperA, draftPaperA2 } = await setup();
  const superToken = await loginToken(app, superAdmin.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacher1Token = await loginToken(app, teacherA1.email);
  const teacher2Token = await loginToken(app, teacherA2.email);

  // Teacher 1 cannot upload to Teacher 2's draft paper
  const unownedPaper = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .field('examId', examA.id)
    .field('questionPaperId', draftPaperA2.id)
    .field('studentName', 'Student')
    .attach('file', PDF_BYTES, { filename: 's.pdf', contentType: 'application/pdf' });
  assert.equal(unownedPaper.status, 404);

  // Caller-supplied institutionId is rejected
  const spoofedTenant = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .field('institutionId', instBId)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student')
    .attach('file', PDF_BYTES, { filename: 's.pdf', contentType: 'application/pdf' });
  assert.equal(spoofedTenant.status, 400);

  // Teacher 1 uploads an answer sheet
  const created = await request(app)
    .post('/api/answer-sheets')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .field('examId', examA.id)
    .field('questionPaperId', paperA.id)
    .field('studentName', 'Student A')
    .attach('file', PDF_BYTES, { filename: 'a.pdf', contentType: 'application/pdf' });
  assert.equal(created.status, 201);
  const sheetId = created.body.data.answerSheet.id as string;

  // Teacher 2 cannot read, update, or delete Teacher 1's answer sheet (IDOR)
  assert.equal((await request(app).get(`/api/answer-sheets/${sheetId}`).set('Authorization', `Bearer ${teacher2Token}`)).status, 404);
  assert.equal((await request(app).patch(`/api/answer-sheets/${sheetId}`).set('Authorization', `Bearer ${teacher2Token}`).send({ studentName: 'X' })).status, 404);
  assert.equal((await request(app).delete(`/api/answer-sheets/${sheetId}`).set('Authorization', `Bearer ${teacher2Token}`)).status, 404);

  // Cross-institution Admin B cannot access Institution A's answer sheet
  assert.equal((await request(app).get(`/api/answer-sheets/${sheetId}`).set('Authorization', `Bearer ${adminBToken}`)).status, 404);

  // Platform super admin cannot call tenant /api/answer-sheets, but can use explicit platform route
  assert.equal((await request(app).get('/api/answer-sheets').set('Authorization', `Bearer ${superToken}`)).status, 403);
  const platformList = await request(app)
    .get(`/api/platform/institutions/${instAId}/answer-sheets`)
    .set('Authorization', `Bearer ${superToken}`);
  assert.equal(platformList.status, 200);
  assert.equal(platformList.body.data.answerSheets.length, 1);

  // Malformed and missing IDs
  assert.equal((await request(app).get('/api/answer-sheets/bad-id').set('Authorization', `Bearer ${teacher1Token}`)).status, 400);
  assert.equal((await request(app).get(`/api/answer-sheets/${new Types.ObjectId().toString()}`).set('Authorization', `Bearer ${teacher1Token}`)).status, 404);
});

test('AnswerSheetModel enforces tenant isolation, isolated collection name, and unique indexes', async () => {
  assert.equal(AnswerSheetModel.collection.name, 'node_answer_sheets');
  const indexes = AnswerSheetModel.schema.indexes();
  assert.ok(indexes.some(([keys, opts]) =>
    keys.institutionId === 1 && keys.questionPaperId === 1 && keys.normalizedStudentRoll === 1 && opts.unique === true,
  ));
  assert.ok(indexes.some(([keys, opts]) =>
    keys.institutionId === 1 && keys['storage.publicId'] === 1 && opts.unique === true,
  ));

  const missingTenant = new AnswerSheetModel({
    examId: new Types.ObjectId(),
    questionPaperId: new Types.ObjectId(),
    subjectId: new Types.ObjectId(),
    teacherId: new Types.ObjectId(),
    studentName: 'Student',
    storage: {
      provider: 'cloudinary',
      publicId: 'folder/id',
      resourceType: 'raw',
      format: 'pdf',
      bytes: 10,
      deliveryType: 'authenticated',
      originalFilename: 'a.pdf',
      safeFilename: 'a_123.pdf',
      mimeType: 'application/pdf',
      sha256: 'a'.repeat(64),
    },
  });
  await assert.rejects(missingTenant.validate(), /institutionId/);
});

test('answer sheet repository ignores client-supplied lifecycle fields even when schema is bypassed', async () => {
  const { sheetRepo, instAId, teacherA1, adminA, examA, paperA } = await setup();
  const scope = { institutionId: instAId, actorId: teacherA1.id, role: 'teacher' as const };
  const sheet = await sheetRepo.create(scope, {
    examId: examA.id,
    questionPaperId: paperA.id,
    subjectId: paperA.subjectId,
    studentName: 'Student',
    storage: {
      provider: 'cloudinary',
      publicId: 'test-public-id',
      assetId: null,
      resourceType: 'raw',
      format: 'pdf',
      bytes: 10,
      deliveryType: 'authenticated',
      originalFilename: 'sheet.pdf',
      safeFilename: 'sheet_1.pdf',
      mimeType: 'application/pdf',
      sha256: 'a'.repeat(64),
    },
  });
  assert.equal(sheet.submissionStatus, 'uploaded');

  const forgedUpdate = {
    studentName: 'Renamed Student',
    submissionStatus: 'processed',
    processingError: 'forged error',
  } as unknown as AnswerSheetUpdateInput;
  const updated = await sheetRepo.update(sheet.id, {
    institutionId: instAId,
    actorId: adminA.id,
    role: 'institution_admin',
  }, forgedUpdate);
  assert.equal(updated?.studentName, 'Renamed Student');
  assert.equal(updated?.submissionStatus, 'uploaded');
  assert.equal(updated?.processingError, null);
});
