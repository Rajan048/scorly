import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import request from 'supertest';
import { AcademicService } from '../src/academic/service.js';
import { AnswerSheetService } from '../src/answer-sheets/service.js';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/auth/auth-service.js';
import { FastApiEvaluationClient } from '../src/evaluations/fastapi-client.js';
import { EvaluationService } from '../src/evaluations/service.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { EvaluationJobModel } from '../src/models/evaluation-job.js';
import { EvaluationResultModel } from '../src/models/evaluation-result.js';
import { MemoryAcademicRepository } from './support/memory-academic-repository.js';
import { MemoryAnswerSheetRepository } from './support/memory-answer-sheet-repository.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';
import { MemoryEvaluationRepository } from './support/memory-evaluation-repository.js';
import { MockDocumentStorageProvider } from './support/mock-document-storage.js';
import { MockFastApiClient } from './support/mock-fastapi-client.js';

const validPassword = 'StrongTest!Password2026';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'ascii');

async function setup(maxAttempts = 3) {
  resetRateLimitsForTests();
  const authRepo = new MemoryAuthRepository();
  const academicRepo = new MemoryAcademicRepository();
  const sheetRepo = new MemoryAnswerSheetRepository(academicRepo);
  const evalRepo = new MemoryEvaluationRepository(academicRepo, sheetRepo);
  sheetRepo.evaluationRepository = evalRepo;
  const storage = new MockDocumentStorageProvider();
  const aiClient = new MockFastApiClient();
  const passwords = new FakePasswordService();

  const authService = new AuthService(authRepo, passwords);
  const academicService = new AcademicService(academicRepo);
  const answerSheetService = new AnswerSheetService(sheetRepo, storage, 1024 * 1024);
  const evaluationService = new EvaluationService(evalRepo, storage, aiClient, maxAttempts);

  const app = createApp({
    isDatabaseReady: () => true,
    authService,
    academicService,
    answerSheetService,
    evaluationService,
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

  const scopeAdminA = { institutionId: instAId, actorId: adminA.id, role: 'institution_admin' as const };
  const subjectA = await academicRepo.createSubject(scopeAdminA, { name: 'Physics' });
  const examA = await academicRepo.createExam(scopeAdminA, { subjectId: subjectA.id, name: 'Midterm' });
  await academicRepo.updateExam(examA.id, scopeAdminA, { status: 'published' });

  const scopeTeacher1 = { institutionId: instAId, actorId: teacherA1.id, role: 'teacher' as const };
  const paperA = await academicRepo.createQuestionPaper(scopeTeacher1, {
    examId: examA.id,
    subjectId: subjectA.id,
    title: 'Set A',
    maxMarks: 10,
  });
  const q1 = await academicRepo.createQuestion(paperA.id, scopeTeacher1, {
    text: 'State Newton first law.',
    type: 'short_answer',
    marks: 5,
    expectedAnswer: 'An object remains at rest or uniform motion unless acted on by a force.',
    order: 1,
  });
  const q2 = await academicRepo.createQuestion(paperA.id, scopeTeacher1, {
    text: 'Calculate F for m=2kg, a=2.5m/s^2.',
    type: 'numerical',
    marks: 5,
    expectedAnswer: '5 N',
    order: 2,
  });
  const emptyPaper = await academicRepo.createQuestionPaper(scopeTeacher1, {
    examId: examA.id,
    subjectId: subjectA.id,
    title: 'Empty Paper',
    maxMarks: 10,
  });

  const stored = await storage.upload({
    file: {
      buffer: PDF_BYTES,
      originalFilename: 'student1.pdf',
      safeFilename: 'student1_abc.pdf',
      format: 'pdf',
      mimeType: 'application/pdf',
      bytes: PDF_BYTES.length,
      sha256: 'a'.repeat(64),
    },
    institutionId: instAId,
    questionPaperId: paperA.id,
  });

  const sheet1 = await sheetRepo.create(scopeTeacher1, {
    examId: examA.id,
    questionPaperId: paperA.id,
    subjectId: subjectA.id,
    studentName: 'Aarav Singh',
    studentRoll: 'ROLL-1',
    storage: stored,
  });
  const emptyPaperSheet = await sheetRepo.create(scopeTeacher1, {
    examId: examA.id,
    questionPaperId: emptyPaper.id,
    subjectId: subjectA.id,
    studentName: 'Empty Student',
    studentRoll: 'ROLL-EMPTY',
    storage: stored,
  });
  const stored2 = await storage.upload({
    file: {
      buffer: PDF_BYTES,
      originalFilename: 'student2.pdf',
      safeFilename: 'student2_def.pdf',
      format: 'pdf',
      mimeType: 'application/pdf',
      bytes: PDF_BYTES.length,
      sha256: 'b'.repeat(64),
    },
    institutionId: instAId,
    questionPaperId: paperA.id,
  });
  const sheet2 = await sheetRepo.create(
    { institutionId: instAId, actorId: teacherA2.id, role: 'teacher' },
    {
      examId: examA.id,
      questionPaperId: paperA.id,
      subjectId: subjectA.id,
      studentName: 'Beta Student',
      studentRoll: 'ROLL-2',
      storage: stored2,
    },
  );

  return {
    app,
    evalRepo,
    sheetRepo,
    storage,
    aiClient,
    evaluationService,
    instAId,
    instBId,
    superAdmin,
    adminA,
    adminB,
    teacherA1,
    teacherA2,
    paperA,
    q1,
    q2,
    sheet1,
    sheet2,
    emptyPaperSheet,
  };
}

async function loginToken(app: ReturnType<typeof createApp>, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: validPassword });
  assert.equal(res.status, 200);
  return res.body.data.accessToken as string;
}

test('successful evaluation creates job, calls FastAPI with signed URL, and stores institution-scoped result', async () => {
  const { app, sheetRepo, aiClient, evaluationService, instAId, teacherA1, q1, q2, sheet1 } = await setup();
  const teacherToken = await loginToken(app, teacherA1.email);

  const submitRes = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'eval-key-1' });
  assert.equal(submitRes.status, 202);
  assert.equal(submitRes.body.data.reused, false);
  const jobId = submitRes.body.data.job.id as string;

  await evaluationService.waitForIdle();

  assert.equal(aiClient.calls.length, 1);
  assert.ok(aiClient.calls[0]!.documentUrl.startsWith('https://res.cloudinary.com/'));

  const jobRes = await request(app)
    .get(`/api/evaluations/jobs/${jobId}`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(jobRes.status, 200);
  assert.equal(jobRes.body.data.job.status, 'completed');

  const resultRes = await request(app)
    .get(`/api/evaluations/answer-sheets/${sheet1.id}/result`)
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(resultRes.status, 200);
  const result = resultRes.body.data.result;
  assert.equal(result.institutionId, instAId);
  assert.equal(result.totalMarksObtained, 10);
  assert.equal(result.maxTotalMarks, 10);
  assert.equal(result.questionResults.length, 2);
  assert.equal(result.questionResults[0].questionId, q1.id);
  assert.equal(result.questionResults[1].questionId, q2.id);
  assert.equal(JSON.stringify(result).includes('res.cloudinary.com'), false);
  assert.equal(sheetRepo.sheets.get(sheet1.id)?.submissionStatus, 'processed');
});

test('duplicate job prevention, idempotency reuse/conflict, and idempotent result persistence', async () => {
  const { app, evalRepo, evaluationService, teacherA1, q1, q2, sheet1, emptyPaperSheet } = await setup();
  const teacherToken = await loginToken(app, teacherA1.email);

  const first = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'idem-1' });
  assert.equal(first.status, 202);
  await evaluationService.waitForIdle();

  // Same idempotencyKey + same sheet -> reuses existing job (200)
  const reused = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'idem-1' });
  assert.equal(reused.status, 200);
  assert.equal(reused.body.data.reused, true);
  assert.equal(reused.body.data.job.id, first.body.data.job.id);

  // Same idempotencyKey + different sheet -> 409 IDEMPOTENCY_CONFLICT
  const conflict = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: emptyPaperSheet.id, idempotencyKey: 'idem-1' });
  assert.equal(conflict.status, 409);

  // Different idempotencyKey on already completed sheet -> 409 DUPLICATE_EVALUATION
  const duplicate = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'idem-2' });
  assert.equal(duplicate.status, 409);

  // Calling completeJobAndPersistResult twice does not create duplicate results
  const ctx = (await evalRepo.loadContextByJob(first.body.data.job.id, sheet1.institutionId))!;
  await evalRepo.completeJobAndPersistResult({
    jobId: first.body.data.job.id,
    context: ctx,
    questionResults: [
      { questionId: q1.id, order: 1, maxMarks: 5, marksObtained: 5, similarityScore: 1, extractedAnswer: 'a' },
      { questionId: q2.id, order: 2, maxMarks: 5, marksObtained: 5, similarityScore: 1, extractedAnswer: 'b' },
    ],
    totalMarksObtained: 10,
    maxTotalMarks: 10,
    attemptCount: 1,
    durationMs: 10,
  });
  assert.equal(evalRepo.results.size, 1);
});

test('transient timeouts retry within bounds, exhausted retries fail safely, and invalid AI responses do not retry', async () => {
  // 1. Transient failure followed by success
  const s1 = await setup(3);
  const t1 = await loginToken(s1.app, s1.teacherA1.email);
  s1.aiClient.queueResponse(MockFastApiClient.transientError('EVALUATION_TIMEOUT', 'AI evaluation service timed out'));

  const okRes = await request(s1.app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${t1}`)
    .send({ answerSheetId: s1.sheet1.id });
  assert.equal(okRes.status, 202);
  await s1.evaluationService.waitForIdle();

  assert.equal(s1.aiClient.calls.length, 2);
  const okJob = s1.evalRepo.jobs.get(okRes.body.data.job.id)!;
  assert.equal(okJob.status, 'completed');
  assert.equal(okJob.attemptCount, 2);

  // 2. Retry limit exhausted -> job fails and sheet marked failed
  const s2 = await setup(2);
  const t2 = await loginToken(s2.app, s2.teacherA1.email);
  s2.aiClient.queueResponse(MockFastApiClient.transientError());
  s2.aiClient.queueResponse(MockFastApiClient.transientError());

  const failRes = await request(s2.app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${t2}`)
    .send({ answerSheetId: s2.sheet1.id });
  await s2.evaluationService.waitForIdle();

  const failedJob = s2.evalRepo.jobs.get(failRes.body.data.job.id)!;
  assert.equal(failedJob.status, 'failed');
  assert.equal(failedJob.attemptCount, 2);
  assert.equal(s2.sheetRepo.sheets.get(s2.sheet1.id)?.submissionStatus, 'failed');

  // 3. Invalid AI marks (> question.marks) -> fails immediately without retrying
  const s3 = await setup(3);
  const t3 = await loginToken(s3.app, s3.teacherA1.email);
  s3.aiClient.queueResponse({
    answers: { [s3.q1.id]: 'ans', [s3.q2.id]: 'ans' },
    similarityScores: { [s3.q1.id]: 0.9, [s3.q2.id]: 0.9 },
    marks: { [s3.q1.id]: 999, [s3.q2.id]: 5 },
    totalMarks: 1004,
  });

  const invalidAiRes = await request(s3.app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${t3}`)
    .send({ answerSheetId: s3.sheet1.id });
  await s3.evaluationService.waitForIdle();

  const invalidJob = s3.evalRepo.jobs.get(invalidAiRes.body.data.job.id)!;
  assert.equal(invalidJob.status, 'failed');
  assert.equal(invalidJob.attemptCount, 1);
  assert.equal(invalidJob.lastErrorCode, 'INVALID_AI_RESPONSE');
});

test('interrupted pending/processing jobs recover cleanly on startup without duplicate processing', async () => {
  const { evalRepo, evaluationService, instAId, sheet1 } = await setup(3);
  const now = new Date();
  const interruptedJobId = new Types.ObjectId().toString();
  evalRepo.jobs.set(interruptedJobId, {
    id: interruptedJobId,
    institutionId: instAId,
    answerSheetId: sheet1.id,
    examId: sheet1.examId,
    questionPaperId: sheet1.questionPaperId,
    teacherId: sheet1.teacherId,
    status: 'processing',
    idempotencyKey: null,
    attemptCount: 1,
    maxAttempts: 3,
    lastErrorCode: null,
    lastErrorMessage: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    startedAt: now,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  const recoveredCount = await evaluationService.recoverInterruptedJobs();
  assert.equal(recoveredCount, 1);
  await evaluationService.waitForIdle();

  const recovered = evalRepo.jobs.get(interruptedJobId)!;
  assert.equal(recovered.status, 'completed');
  assert.equal(recovered.attemptCount, 2);
  assert.equal(evalRepo.results.size, 1);
});

test('authorization, cross-institution isolation, IDOR prevention, and invalid requests', async () => {
  const { app, evaluationService, instAId, instBId, superAdmin, adminB, teacherA1, teacherA2, sheet1, emptyPaperSheet } = await setup();
  const superToken = await loginToken(app, superAdmin.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacher1Token = await loginToken(app, teacherA1.email);
  const teacher2Token = await loginToken(app, teacherA2.email);

  // Paper with no questions -> 409
  const noQuestions = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ answerSheetId: emptyPaperSheet.id });
  assert.equal(noQuestions.status, 409);

  // Caller-supplied institutionId rejected -> 400
  const spoofed = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ answerSheetId: sheet1.id, institutionId: instBId });
  assert.equal(spoofed.status, 400);

  // Malformed answerSheetId -> 400
  const malformed = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ answerSheetId: 'bad-id' });
  assert.equal(malformed.status, 400);

  // Teacher 2 cannot submit Teacher 1's sheet (IDOR -> 404)
  const idorSubmit = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher2Token}`)
    .send({ answerSheetId: sheet1.id });
  assert.equal(idorSubmit.status, 404);

  // Cross-institution Admin B cannot submit -> 404
  const crossSubmit = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${adminBToken}`)
    .send({ answerSheetId: sheet1.id });
  assert.equal(crossSubmit.status, 404);

  // Teacher 1 submits and completes evaluation
  const ok = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ answerSheetId: sheet1.id });
  assert.equal(ok.status, 202);
  await evaluationService.waitForIdle();
  const jobId = ok.body.data.job.id as string;

  // Teacher 2 and Admin B cannot access job or result
  assert.equal((await request(app).get(`/api/evaluations/jobs/${jobId}`).set('Authorization', `Bearer ${teacher2Token}`)).status, 404);
  assert.equal((await request(app).get(`/api/evaluations/jobs/${jobId}`).set('Authorization', `Bearer ${adminBToken}`)).status, 404);
  assert.equal((await request(app).get(`/api/evaluations/answer-sheets/${sheet1.id}/result`).set('Authorization', `Bearer ${teacher2Token}`)).status, 404);
  assert.equal((await request(app).get(`/api/evaluations/answer-sheets/${sheet1.id}/result`).set('Authorization', `Bearer ${adminBToken}`)).status, 404);

  // Platform super admin cannot call tenant /api/evaluations, but can read via platform route
  assert.equal((await request(app).get('/api/evaluations/jobs').set('Authorization', `Bearer ${superToken}`)).status, 403);
  const platformJobs = await request(app)
    .get(`/api/platform/institutions/${instAId}/evaluations/jobs`)
    .set('Authorization', `Bearer ${superToken}`);
  assert.equal(platformJobs.status, 200);
  assert.equal(platformJobs.body.data.jobs.length, 1);
});

test('FastApiEvaluationClient enforces secret header, retries 503, and rejects invalid JSON/payload', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let attempts = 0;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      attempts += 1;
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['X-Internal-Service-Secret'], 'super-secret-internal-key-32-bytes-min');
      if (attempts === 1) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(JSON.stringify({
        answers: { q1: 'ans' },
        similarity_scores: { q1: 0.8 },
        marks: { q1: 4 },
        total_marks: 4,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const client = new FastApiEvaluationClient({
      baseUrl: 'http://127.0.0.1:8000',
      internalSecret: 'super-secret-internal-key-32-bytes-min',
      timeoutMs: 2000,
      maxRetries: 1,
      retryDelayMs: 1,
    });
    const out = await client.evaluate({
      documentUrl: 'https://res.cloudinary.com/demo/raw/authenticated/s--sig--/file.pdf',
      format: 'pdf',
      questions: [{ id: 'q1', order: 1, text: 'Q1', marks: 5, expectedAnswer: 'ans' }],
    });
    assert.equal(attempts, 2);
    assert.equal(out.totalMarks, 4);

    // Invalid response schema is rejected without retry
    globalThis.fetch = (async () => new Response(JSON.stringify({ bad: true }), { status: 200 })) as typeof fetch;
    await assert.rejects(
      client.evaluate({
        documentUrl: 'https://res.cloudinary.com/demo/raw/authenticated/s--sig--/file.pdf',
        format: 'pdf',
        questions: [{ id: 'q1', order: 1, text: 'Q1', marks: 5, expectedAnswer: 'ans' }],
      }),
      (err: unknown) => err instanceof Error && 'code' in err && (err as { code?: string }).code === 'INVALID_AI_RESPONSE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('EvaluationJobModel and EvaluationResultModel enforce tenant isolation and unique indexes', async () => {
  assert.equal(EvaluationJobModel.collection.name, 'node_evaluation_jobs');
  assert.equal(EvaluationResultModel.collection.name, 'node_evaluation_results');

  const jobIndexes = EvaluationJobModel.schema.indexes();
  assert.ok(jobIndexes.some(([keys, opts]) =>
    keys.institutionId === 1 && keys.answerSheetId === 1 && opts.unique === true,
  ));
  assert.ok(jobIndexes.some(([keys, opts]) =>
    keys.institutionId === 1 && keys.idempotencyKey === 1 && opts.unique === true,
  ));

  const resultIndexes = EvaluationResultModel.schema.indexes();
  assert.ok(resultIndexes.some(([keys, opts]) =>
    keys.institutionId === 1 && keys.answerSheetId === 1 && opts.unique === true,
  ));

  const missingTenantJob = new EvaluationJobModel({
    answerSheetId: new Types.ObjectId(),
    examId: new Types.ObjectId(),
    questionPaperId: new Types.ObjectId(),
    teacherId: new Types.ObjectId(),
  });
  await assert.rejects(missingTenantJob.validate(), /institutionId/);

  const missingTenantResult = new EvaluationResultModel({
    jobId: new Types.ObjectId(),
    answerSheetId: new Types.ObjectId(),
    examId: new Types.ObjectId(),
    questionPaperId: new Types.ObjectId(),
    teacherId: new Types.ObjectId(),
    studentName: 'Student',
    questionResults: [],
    totalMarksObtained: 0,
    maxTotalMarks: 10,
    processingMetadata: { attemptCount: 1, durationMs: 10, evaluatedAt: new Date() },
  });
  await assert.rejects(missingTenantResult.validate(), /institutionId/);
});

test('idempotency keys are scoped by institution and teacher, preventing cross-teacher job reuse', async () => {
  const { app, evalRepo, evaluationService, adminA, adminB, teacherA1, teacherA2, sheet1, sheet2 } = await setup();
  const adminAToken = await loginToken(app, adminA.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacher1Token = await loginToken(app, teacherA1.email);
  const teacher2Token = await loginToken(app, teacherA2.email);

  // Teacher 2 claims the key for their own sheet first
  const teacher2Submit = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher2Token}`)
    .send({ answerSheetId: sheet2.id, idempotencyKey: 'shared-key' });
  assert.equal(teacher2Submit.status, 202);
  const teacher2JobId = teacher2Submit.body.data.job.id as string;
  await evaluationService.waitForIdle();

  // Teacher 1 can use the same key for their own sheet in the same institution
  const teacher1Submit = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'shared-key' });
  assert.equal(teacher1Submit.status, 202);
  assert.equal(teacher1Submit.body.data.reused, false);
  const teacher1JobId = teacher1Submit.body.data.job.id as string;
  assert.notEqual(teacher1JobId, teacher2JobId);
  assert.equal(teacher1Submit.body.data.job.teacherId, teacherA1.id);
  await evaluationService.waitForIdle();

  // Admin reuse resolves to the owner of the answer sheet, never across teachers
  const adminReuseSheet1 = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ answerSheetId: sheet1.id, idempotencyKey: 'shared-key' });
  assert.equal(adminReuseSheet1.status, 200);
  assert.equal(adminReuseSheet1.body.data.job.id, teacher1JobId);
  const adminReuseSheet2 = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ answerSheetId: sheet2.id, idempotencyKey: 'shared-key' });
  assert.equal(adminReuseSheet2.status, 200);
  assert.equal(adminReuseSheet2.body.data.job.id, teacher2JobId);

  // Cross-institution isolation is preserved
  assert.equal((await request(app).get(`/api/evaluations/jobs/${teacher1JobId}`).set('Authorization', `Bearer ${adminBToken}`)).status, 404);
  assert.equal((await request(app).get(`/api/evaluations/jobs/${teacher2JobId}`).set('Authorization', `Bearer ${adminBToken}`)).status, 404);
  assert.equal(evalRepo.jobs.size, 2);

  const instBContext = {
    institutionId: adminB.institutionId!,
    answerSheetId: new Types.ObjectId().toString(),
    examId: new Types.ObjectId().toString(),
    questionPaperId: new Types.ObjectId().toString(),
    teacherId: new Types.ObjectId().toString(),
    studentName: 'Beta Student',
    studentRoll: null,
    storage: { publicId: 'beta/public', resourceType: 'raw', deliveryType: 'authenticated' as const, format: 'pdf' },
    questions: [],
  };
  const instBResult = await evalRepo.createOrReuseJob(
    { institutionId: adminB.institutionId!, actorId: teacherA2.id, role: 'institution_admin' },
    instBContext,
    { idempotencyKey: 'shared-key', maxAttempts: 3 },
  );
  assert.equal(instBResult.created, true);
  assert.notEqual(instBResult.job.id, teacher1JobId);
  assert.notEqual(instBResult.job.id, teacher2JobId);
});

test('answer sheet deletion cleans dependent jobs and results, but is blocked during processing', async () => {
  const { app, evalRepo, sheetRepo, storage, aiClient, evaluationService, adminA, teacherA1, sheet1 } = await setup();
  const adminToken = await loginToken(app, adminA.email);
  const teacherToken = await loginToken(app, teacherA1.email);

  let releaseGate: (() => void) | undefined;
  aiClient.gate = new Promise<void>((resolve) => { releaseGate = resolve; });

  const submitRes = await request(app)
    .post('/api/evaluations')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ answerSheetId: sheet1.id });
  assert.equal(submitRes.status, 202);
  for (let attempt = 0; attempt < 50 && aiClient.calls.length === 0; attempt += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.equal(aiClient.calls.length, 1);

  const blockedDelete = await request(app)
    .delete(`/api/answer-sheets/${sheet1.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(blockedDelete.status, 409);
  assert.equal(blockedDelete.body.error.code, 'ANSWER_SHEET_PROCESSING');
  assert.equal(sheetRepo.sheets.has(sheet1.id), true);
  assert.equal(evalRepo.jobs.size, 1);
  assert.equal(evalRepo.jobs.get(submitRes.body.data.job.id)?.status, 'processing');
  assert.equal(storage.stored.has(sheet1.storage.publicId), true);

  releaseGate!();
  await evaluationService.waitForIdle();
  assert.equal(evalRepo.jobs.get(submitRes.body.data.job.id)?.status, 'completed');
  assert.equal(evalRepo.results.size, 1);

  const deleteRes = await request(app)
    .delete(`/api/answer-sheets/${sheet1.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(deleteRes.status, 200);
  assert.equal(deleteRes.body.data.deleted, true);
  assert.equal(deleteRes.body.data.storageDeleted, true);
  assert.equal(sheetRepo.sheets.has(sheet1.id), false);
  assert.equal(evalRepo.jobs.size, 0);
  assert.equal(evalRepo.results.size, 0);
  assert.equal(storage.stored.has(sheet1.storage.publicId), false);
  assert.ok(storage.deletedPublicIds.includes(sheet1.storage.publicId));
});

test('atomic lease claiming prevents concurrent workers from stealing active leases and recovers expired ones', async () => {
  const { evalRepo, aiClient, storage, instAId, sheet1 } = await setup(3);
  const workerA = new EvaluationService(evalRepo, storage, aiClient, 3, { workerId: 'worker-A', leaseDurationMs: 60_000 });
  const workerB = new EvaluationService(evalRepo, storage, aiClient, 3, { workerId: 'worker-B', leaseDurationMs: 60_000 });
  const scope = { institutionId: instAId, actorId: sheet1.teacherId, role: 'institution_admin' as const };
  const context = (await evalRepo.loadEvaluationContext(scope, sheet1.id))!;
  const { job } = await evalRepo.createOrReuseJob(scope, context, { idempotencyKey: null, maxAttempts: 3 });

  const claims = await Promise.all([
    evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-A', leaseDurationMs: 60_000 }),
    evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-B', leaseDurationMs: 60_000 }),
  ]);
  const winners = claims.filter((claim) => claim !== null);
  assert.equal(winners.length, 1);
  const winner = winners[0]!;
  const loser = winner.leaseOwner === 'worker-A' ? 'worker-B' : 'worker-A';

  // Recovery on another process skips a job with an active lease
  assert.equal(await workerB.recoverInterruptedJobs(), 0);
  assert.equal(evalRepo.jobs.get(job.id)?.leaseOwner, winner.leaseOwner);

  // A stale worker cannot persist a result after losing its lease
  await assert.rejects(
    evalRepo.completeJobAndPersistResult({
      jobId: job.id,
      context,
      questionResults: [],
      totalMarksObtained: 0,
      maxTotalMarks: 10,
      attemptCount: 1,
      durationMs: 1,
      leaseOwner: loser,
    }),
    (err: unknown) => err instanceof Error && 'code' in err && (err as { code?: string }).code === 'EVALUATION_LEASE_LOST',
  );
  assert.equal(evalRepo.results.size, 0);

  // Once the lease expires, another worker recovers and completes the job
  const stale = evalRepo.jobs.get(job.id)!;
  evalRepo.jobs.set(job.id, { ...stale, leaseExpiresAt: new Date(Date.now() - 1000) });
  assert.equal(await workerB.recoverInterruptedJobs(), 1);
  await workerB.waitForIdle();
  const recovered = evalRepo.jobs.get(job.id)!;
  assert.equal(recovered.status, 'completed');
  assert.equal(recovered.attemptCount, 2);
  assert.equal(recovered.leaseOwner, null);
  assert.equal(recovered.leaseExpiresAt, null);
  assert.equal(evalRepo.results.size, 1);
});

test('retry persistence refreshes the existing result idempotently', async () => {
  const { evalRepo, sheet1, q1, q2 } = await setup(3);
  const scope = { institutionId: sheet1.institutionId, actorId: sheet1.teacherId, role: 'institution_admin' as const };
  const context = (await evalRepo.loadEvaluationContext(scope, sheet1.id))!;
  const { job } = await evalRepo.createOrReuseJob(scope, context, { idempotencyKey: null, maxAttempts: 3 });
  const firstClaim = (await evalRepo.claimJobForProcessing({
    jobId: job.id,
    leaseOwner: 'worker-A',
    leaseDurationMs: 60_000,
  }))!;
  const firstResult = await evalRepo.completeJobAndPersistResult({
    jobId: job.id,
    context,
    questionResults: [
      { questionId: q1.id, order: 1, maxMarks: 5, marksObtained: 2, similarityScore: 0.4, extractedAnswer: 'partial' },
      { questionId: q2.id, order: 2, maxMarks: 5, marksObtained: 3, similarityScore: 0.6, extractedAnswer: 'partial' },
    ],
    totalMarksObtained: 5,
    maxTotalMarks: 10,
    attemptCount: firstClaim.attemptCount,
    durationMs: 10,
    leaseOwner: firstClaim.leaseOwner,
  });

  const afterFirst = evalRepo.jobs.get(job.id)!;
  evalRepo.jobs.set(job.id, {
    ...afterFirst,
    status: 'processing',
    completedAt: null,
    leaseExpiresAt: new Date(Date.now() - 1000),
  });
  const secondClaim = (await evalRepo.claimJobForProcessing({
    jobId: job.id,
    allowProcessingRecovery: true,
    leaseOwner: 'worker-B',
    leaseDurationMs: 60_000,
  }))!;
  assert.equal(secondClaim.attemptCount, 2);

  const secondResult = await evalRepo.completeJobAndPersistResult({
    jobId: job.id,
    context,
    questionResults: [
      { questionId: q1.id, order: 1, maxMarks: 5, marksObtained: 5, similarityScore: 1, extractedAnswer: 'full' },
      { questionId: q2.id, order: 2, maxMarks: 5, marksObtained: 5, similarityScore: 1, extractedAnswer: 'full' },
    ],
    totalMarksObtained: 10,
    maxTotalMarks: 10,
    attemptCount: secondClaim.attemptCount,
    durationMs: 20,
    leaseOwner: secondClaim.leaseOwner,
  });

  assert.equal(evalRepo.results.size, 1);
  assert.equal(secondResult.id, firstResult.id);
  assert.equal(secondResult.totalMarksObtained, 10);
  assert.equal(secondResult.questionResults[0]?.marksObtained, 5);
  assert.equal(secondResult.processingMetadata.attemptCount, 2);
  assert.equal(secondResult.processingMetadata.durationMs, 20);
  assert.equal([...evalRepo.results.values()][0]?.totalMarksObtained, 10);
});
