import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { AcademicService } from '../src/academic/service.js';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/auth/auth-service.js';
import { AppError } from '../src/middleware/app-error.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { QuestionPaperImportService } from '../src/question-paper-import/service.js';
import { MemoryAcademicRepository } from './support/memory-academic-repository.js';
import { MemoryAuthRepository, FakePasswordService } from './support/memory-auth-repository.js';
import { MockQuestionExtractionClient } from './support/mock-question-extraction-client.js';

const validPassword = 'StrongTest!Password2026';
const MAX_FILE_SIZE = 4096;
const pdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii');
const otherPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title /Different >>\nendobj\n%%EOF\n', 'ascii');

interface SetupOptions {
  maxFileSizeBytes?: number;
}

function setup(options: SetupOptions = {}) {
  resetRateLimitsForTests();
  const authRepo = new MemoryAuthRepository();
  const academicRepo = new MemoryAcademicRepository();
  const extractor = new MockQuestionExtractionClient();
  const authService = new AuthService(authRepo, new FakePasswordService());
  const importService = new QuestionPaperImportService(
    academicRepo,
    extractor,
    options.maxFileSizeBytes ?? MAX_FILE_SIZE,
  );
  const app = createApp({
    isDatabaseReady: () => true,
    authService,
    academicService: new AcademicService(academicRepo),
    questionPaperImportService: importService,
    maxUploadFileSizeBytes: options.maxFileSizeBytes ?? MAX_FILE_SIZE,
  });

  const instAId = authRepo.seedInstitution('Alpha Academy', 'alpha-academy');
  const instBId = authRepo.seedInstitution('Beta College', 'beta-college');
  academicRepo.seedInstitution({ id: instAId, name: 'Alpha Academy', slug: 'alpha-academy' });
  academicRepo.seedInstitution({ id: instBId, name: 'Beta College', slug: 'beta-college' });

  const seedUser = (
    name: string,
    email: string,
    role: 'platform_super_admin' | 'institution_admin' | 'teacher',
    institutionId: string | null,
  ) => authRepo.seedUser({
    name,
    email,
    role,
    institutionId,
    passwordHash: `test-hash:${validPassword}`,
  });

  const superAdmin = seedUser('Platform Admin', 'platform@example.org', 'platform_super_admin', null);
  const adminA = seedUser('Admin A', 'admin.a@example.org', 'institution_admin', instAId);
  const teacherA = seedUser('Teacher A', 'teacher.a@example.org', 'teacher', instAId);
  const adminB = seedUser('Admin B', 'admin.b@example.org', 'institution_admin', instBId);

  return {
    app,
    authRepo,
    academicRepo,
    extractor,
    instAId,
    instBId,
    superAdmin,
    adminA,
    teacherA,
    adminB,
  };
}

async function loginToken(app: ReturnType<typeof createApp>, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: validPassword });
  assert.equal(res.status, 200);
  return res.body.data.accessToken as string;
}

async function seedAcademicTargets(ctx: ReturnType<typeof setup>) {
  const scopeA = {
    institutionId: ctx.instAId,
    actorId: ctx.adminA.id,
    role: 'institution_admin' as const,
  };
  const scopeB = {
    institutionId: ctx.instBId,
    actorId: ctx.adminB.id,
    role: 'institution_admin' as const,
  };
  const subjectA = await ctx.academicRepo.createSubject(scopeA, { name: 'Physics', code: 'PHY' });
  const examA = await ctx.academicRepo.createExam(scopeA, { subjectId: subjectA.id, name: 'Midterm' });
  const subjectB = await ctx.academicRepo.createSubject(scopeB, { name: 'Physics', code: 'PHY' });
  const examB = await ctx.academicRepo.createExam(scopeB, { subjectId: subjectB.id, name: 'Midterm B' });
  return { subjectA, examA, subjectB, examB };
}

function importRequest(
  app: ReturnType<typeof createApp>,
  token: string,
  fields: { examId: string; subjectId: string; title: string; maxMarks: number; includeReferenceAnswers?: string },
  file: { buffer: Buffer; filename?: string; mimetype?: string } = { buffer: pdfBuffer },
) {
  let req = request(app)
    .post('/api/academic/question-papers/import')
    .set('Authorization', `Bearer ${token}`)
    .field('examId', fields.examId)
    .field('subjectId', fields.subjectId)
    .field('title', fields.title)
    .field('maxMarks', String(fields.maxMarks));
  if (fields.includeReferenceAnswers !== undefined) {
    req = req.field('includeReferenceAnswers', fields.includeReferenceAnswers);
  }
  return req.attach('file', file.buffer, {
    filename: file.filename ?? 'question-paper.pdf',
    contentType: file.mimetype ?? 'application/pdf',
  });
}

test('valid PDF import persists paper and questions, validates marks, and reports reference-answer warnings', async () => {
  const ctx = setup();
  const { subjectA, examA } = await seedAcademicTargets(ctx);
  const token = await loginToken(ctx.app, ctx.adminA.email);
  ctx.extractor.queueResponse({
    rawQuestionCount: 3,
    questions: [
      { text: 'Explain Newton\'s first law', marks: 10, expectedAnswer: 'Inertia', order: 1 },
      { text: 'Define momentum', marks: 10, expectedAnswer: null, order: 2 },
    ],
  });

  const res = await importRequest(ctx.app, token, {
    examId: examA.id,
    subjectId: subjectA.id,
    title: 'Midterm Physics Paper',
    maxMarks: 20,
    includeReferenceAnswers: 'true',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(ctx.extractor.calls.length, 1);
  assert.equal(ctx.extractor.calls[0]!.includeReferenceAnswers, true);
  assert.equal(ctx.extractor.calls[0]!.file.equals(pdfBuffer), true);

  const body = res.body.data;
  assert.equal(body.questionsImported, 2);
  assert.equal(body.totalQuestionMarks, 20);
  assert.deepEqual(body.warnings, { referenceAnswersMissing: 1, skippedDuplicates: 1 });
  assert.equal(body.questionPaper.title, 'Midterm Physics Paper');
  assert.equal(body.questionPaper.status, 'draft');
  assert.equal(body.questionPaper.maxMarks, 20);
  assert.equal(body.questionPaper.totalQuestionMarks, 20);
  assert.equal(body.questionPaper.questionCount, 2);
  assert.equal('importSha256' in body.questionPaper, false);

  const savedQuestions = [...ctx.academicRepo.questions.values()]
    .filter((q) => q.questionPaperId === body.questionPaper.id)
    .sort((a, b) => a.order - b.order);
  assert.equal(savedQuestions.length, 2);
  assert.deepEqual(savedQuestions.map((q) => q.marks), [10, 10]);
  assert.deepEqual(savedQuestions.map((q) => q.expectedAnswer), ['Inertia', null]);
  assert.equal(ctx.academicRepo.exams.get(examA.id)!.paperCount, 1);
});

test('malformed, empty, wrong-MIME, and oversize uploads are rejected before extraction', async () => {
  const ctx = setup({ maxFileSizeBytes: 128 });
  const { subjectA, examA } = await seedAcademicTargets(ctx);
  const token = await loginToken(ctx.app, ctx.adminA.email);
  const fields = { examId: examA.id, subjectId: subjectA.id, title: 'Physics Paper', maxMarks: 20 };

  const malformed = await importRequest(ctx.app, token, fields, {
    buffer: Buffer.from('not a pdf at all'),
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'FILE_SIGNATURE_MISMATCH');

  const wrongMime = await importRequest(ctx.app, token, fields, {
    buffer: pdfBuffer,
    mimetype: 'image/png',
  });
  assert.equal(wrongMime.status, 400);
  assert.equal(wrongMime.body.error.code, 'MIME_MISMATCH');

  const empty = await importRequest(ctx.app, token, fields, { buffer: Buffer.alloc(0) });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.code, 'EMPTY_FILE');

  const oversize = await importRequest(ctx.app, token, fields, {
    buffer: Buffer.concat([pdfBuffer, Buffer.alloc(200, 0x20)]),
  });
  assert.equal(oversize.status, 413);
  assert.equal(oversize.body.error.code, 'FILE_TOO_LARGE');

  const missingFile = await request(ctx.app)
    .post('/api/academic/question-papers/import')
    .set('Authorization', `Bearer ${token}`)
    .field('examId', examA.id)
    .field('subjectId', subjectA.id)
    .field('title', 'Physics Paper')
    .field('maxMarks', '20');
  assert.equal(missingFile.status, 400);
  assert.equal(missingFile.body.error.code, 'FILE_REQUIRED');

  assert.equal(ctx.extractor.calls.length, 0);
  assert.equal(ctx.academicRepo.papers.size, 0);
});

test('extraction failures, invalid questions, and marks mismatches do not persist a paper', async () => {
  const ctx = setup();
  const { subjectA, examA } = await seedAcademicTargets(ctx);
  const token = await loginToken(ctx.app, ctx.adminA.email);
  const fields = { examId: examA.id, subjectId: subjectA.id, title: 'Physics Paper', maxMarks: 20 };

  ctx.extractor.queueResponse(new AppError(422, 'EXTRACTION_FAILED', 'Could not extract valid questions from the PDF'));
  const extractionFailed = await importRequest(ctx.app, token, fields);
  assert.equal(extractionFailed.status, 422);
  assert.equal(extractionFailed.body.error.code, 'EXTRACTION_FAILED');

  ctx.extractor.queueResponse({ rawQuestionCount: 0, questions: [] });
  const emptyExtraction = await importRequest(ctx.app, token, fields);
  assert.equal(emptyExtraction.status, 422);
  assert.equal(emptyExtraction.body.error.code, 'EXTRACTION_VALIDATION_FAILED');

  ctx.extractor.queueResponse({
    rawQuestionCount: 1,
    questions: [{ text: 'Invalid marks', marks: 12.345, expectedAnswer: null, order: 1 }],
  });
  const invalidMarks = await importRequest(ctx.app, token, fields);
  assert.equal(invalidMarks.status, 422);
  assert.equal(invalidMarks.body.error.code, 'EXTRACTION_VALIDATION_FAILED');

  ctx.extractor.queueResponse({
    rawQuestionCount: 1,
    questions: [{ text: 'Sum mismatch', marks: 15, expectedAnswer: null, order: 1 }],
  });
  const mismatch = await importRequest(ctx.app, token, fields);
  assert.equal(mismatch.status, 422);
  assert.equal(mismatch.body.error.code, 'MARKS_MISMATCH');
  assert.deepEqual(mismatch.body.error.details, { expected: 20, extracted: 15 });

  assert.equal(ctx.extractor.calls.length, 4);
  assert.equal(ctx.academicRepo.papers.size, 0);
  assert.equal(ctx.academicRepo.exams.get(examA.id)!.paperCount, 0);
});

test('duplicate detection blocks repeat imports by file hash or normalized title', async () => {
  const ctx = setup();
  const { subjectA, examA } = await seedAcademicTargets(ctx);
  const token = await loginToken(ctx.app, ctx.adminA.email);
  const fields = { examId: examA.id, subjectId: subjectA.id, title: 'Midterm Physics Paper', maxMarks: 20 };

  const first = await importRequest(ctx.app, token, fields);
  assert.equal(first.status, 201);

  const sameFileNewTitle = await importRequest(ctx.app, token, { ...fields, title: 'Renamed Paper' });
  assert.equal(sameFileNewTitle.status, 409);
  assert.equal(sameFileNewTitle.body.error.code, 'DUPLICATE_IMPORT');

  const newFileSameTitle = await importRequest(ctx.app, token, fields, { buffer: otherPdfBuffer });
  assert.equal(newFileSameTitle.status, 409);
  assert.equal(newFileSameTitle.body.error.code, 'DUPLICATE_IMPORT');

  const caseAndSpaceVariant = await importRequest(ctx.app, token, {
    ...fields,
    title: '  MIDTERM PHYSICS PAPER  ',
  }, { buffer: otherPdfBuffer });
  assert.equal(caseAndSpaceVariant.status, 409);

  assert.equal(ctx.extractor.calls.length, 1);
  assert.equal(ctx.academicRepo.papers.size, 1);
  assert.equal(ctx.academicRepo.exams.get(examA.id)!.paperCount, 1);
});

test('import enforces role and tenant isolation', async () => {
  const ctx = setup();
  const { subjectA, examA, subjectB, examB } = await seedAcademicTargets(ctx);
  await ctx.academicRepo.updateExam(examA.id, {
    institutionId: ctx.instAId,
    actorId: ctx.adminA.id,
    role: 'institution_admin',
  }, { status: 'published' });
  const superToken = await loginToken(ctx.app, ctx.superAdmin.email);
  const teacherToken = await loginToken(ctx.app, ctx.teacherA.email);
  const adminBToken = await loginToken(ctx.app, ctx.adminB.email);

  const unauthenticated = await importRequest(ctx.app, '', {
    examId: examA.id, subjectId: subjectA.id, title: 'Paper', maxMarks: 20,
  });
  assert.equal(unauthenticated.status, 401);

  const platformBlocked = await importRequest(ctx.app, superToken, {
    examId: examA.id, subjectId: subjectA.id, title: 'Paper', maxMarks: 20,
  });
  assert.equal(platformBlocked.status, 403);

  const crossTenantExam = await importRequest(ctx.app, adminBToken, {
    examId: examA.id, subjectId: subjectB.id, title: 'Cross Tenant', maxMarks: 20,
  });
  assert.equal(crossTenantExam.status, 404);
  assert.equal(crossTenantExam.body.error.code, 'RELATED_RESOURCE_NOT_FOUND');

  const mismatchedSubject = await importRequest(ctx.app, teacherToken, {
    examId: examA.id, subjectId: subjectB.id, title: 'Wrong Subject', maxMarks: 20,
  });
  assert.equal(mismatchedSubject.status, 404);

  const teacherImport = await importRequest(ctx.app, teacherToken, {
    examId: examA.id, subjectId: subjectA.id, title: 'Teacher Import', maxMarks: 20,
  });
  assert.equal(teacherImport.status, 201);
  assert.equal(teacherImport.body.data.questionPaper.institutionId, ctx.instAId);

  const sameFileOtherTenant = await importRequest(ctx.app, adminBToken, {
    examId: examB.id, subjectId: subjectB.id, title: 'Beta Paper', maxMarks: 20,
  });
  assert.equal(sameFileOtherTenant.status, 201);
  assert.equal(sameFileOtherTenant.body.data.questionPaper.institutionId, ctx.instBId);

  assert.equal(ctx.academicRepo.papers.size, 2);
});

test('import applies per-user rate limiting and body validation', async () => {
  const ctx = setup();
  const { subjectA, examA } = await seedAcademicTargets(ctx);
  const token = await loginToken(ctx.app, ctx.adminA.email);
  const fields = { examId: examA.id, subjectId: subjectA.id, title: 'Physics Paper', maxMarks: 20 };

  const badBody = await importRequest(ctx.app, token, { ...fields, maxMarks: -5 });
  assert.equal(badBody.status, 400);
  assert.equal(badBody.body.error.code, 'VALIDATION_ERROR');
  resetRateLimitsForTests();

  for (let i = 0; i < 20; i += 1) {
    const res = await importRequest(ctx.app, token, { ...fields, title: `Physics Paper ${i}` }, {
      buffer: Buffer.concat([pdfBuffer, Buffer.from(`\n% ${i}\n`, 'ascii')]),
    });
    assert.equal(res.status, 201, `iteration ${i}: ${JSON.stringify(res.body)}`);
  }

  const limited = await importRequest(ctx.app, token, { ...fields, title: 'Physics Paper 21' }, {
    buffer: Buffer.concat([pdfBuffer, Buffer.from('\n% 21\n', 'ascii')]),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});
