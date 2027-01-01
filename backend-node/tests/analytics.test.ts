import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import request from 'supertest';
import { AcademicService } from '../src/academic/service.js';
import { AnalyticsService } from '../src/analytics/service.js';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/auth/auth-service.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import type { AnalyticsRepository } from '../src/analytics/types.js';
import type { AnswerSheetRecord } from '../src/answer-sheets/types.js';
import type { EvaluationJobRecord, EvaluationResultRecord } from '../src/evaluations/types.js';
import { MemoryAcademicRepository } from './support/memory-academic-repository.js';
import { MemoryAnalyticsRepository } from './support/memory-analytics-repository.js';
import { MemoryAnswerSheetRepository } from './support/memory-answer-sheet-repository.js';
import { MemoryAuthRepository, FakePasswordService } from './support/memory-auth-repository.js';
import { MemoryEvaluationRepository } from './support/memory-evaluation-repository.js';

const validPassword = 'StrongTest!Password2026';
const now = new Date('2026-06-15T12:00:00.000Z');
const day = 24 * 60 * 60 * 1000;
const recent = new Date(now.getTime() - 2 * day);
const older = new Date(now.getTime() - 30 * day);

function setup() {
  resetRateLimitsForTests();
  const authRepo = new MemoryAuthRepository();
  const academicRepo = new MemoryAcademicRepository();
  const sheetRepo = new MemoryAnswerSheetRepository(academicRepo);
  const evaluationRepo = new MemoryEvaluationRepository(academicRepo, sheetRepo);
  const passwords = new FakePasswordService();
  const authService = new AuthService(authRepo, passwords);
  const academicService = new AcademicService(academicRepo);
  const analyticsRepository: AnalyticsRepository = new MemoryAnalyticsRepository(
    academicRepo,
    sheetRepo,
    evaluationRepo,
    authRepo,
  );
  const analyticsService = new AnalyticsService(analyticsRepository);
  const app = createApp({
    isDatabaseReady: () => true,
    authService,
    academicService,
    analyticsService,
  });

  const instAId = authRepo.seedInstitution('Alpha Academy', 'alpha-academy');
  const instBId = authRepo.seedInstitution('Beta College', 'beta-college');
  academicRepo.seedInstitution({ id: instAId, name: 'Alpha Academy', slug: 'alpha-academy' });
  academicRepo.seedInstitution({ id: instBId, name: 'Beta College', slug: 'beta-college' });

  const seedUser = (name: string, email: string, role: 'platform_super_admin' | 'institution_admin' | 'teacher', institutionId: string | null) =>
    authRepo.seedUser({
      name,
      email,
      passwordHash: `test-hash:${validPassword}`,
      role,
      institutionId,
    });

  const superAdmin = seedUser('Super Admin', 'super@platform.org', 'platform_super_admin', null);
  const adminA = seedUser('Admin A', 'admin.a@example.org', 'institution_admin', instAId);
  const adminB = seedUser('Admin B', 'admin.b@example.org', 'institution_admin', instBId);
  const teacherA1 = seedUser('Teacher A1', 'teacher.a1@example.org', 'teacher', instAId);
  const teacherA2 = seedUser('Teacher A2', 'teacher.a2@example.org', 'teacher', instAId);
  const teacherB1 = seedUser('Teacher B1', 'teacher.b1@example.org', 'teacher', instBId);

  return {
    app,
    authRepo,
    academicRepo,
    sheetRepo,
    evaluationRepo,
    instAId,
    instBId,
    superAdmin,
    adminA,
    adminB,
    teacherA1,
    teacherA2,
    teacherB1,
  };
}

async function loginToken(app: ReturnType<typeof createApp>, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: validPassword });
  assert.equal(res.status, 200);
  return res.body.data.accessToken as string;
}

async function seedData(ctx: ReturnType<typeof setup>) {
  const { academicRepo, sheetRepo, evaluationRepo, instAId, instBId, teacherA1, teacherA2, teacherB1 } = ctx;
  const teacherScopeA1 = { institutionId: instAId, actorId: teacherA1.id, role: 'teacher' as const };
  const teacherScopeA2 = { institutionId: instAId, actorId: teacherA2.id, role: 'teacher' as const };
  const teacherScopeB = { institutionId: instBId, actorId: teacherB1.id, role: 'teacher' as const };

  const mathA = await academicRepo.createSubject(teacherScopeA1, { name: 'Mathematics', code: 'MATH' });
  const physA = await academicRepo.createSubject(teacherScopeA2, { name: 'Physics', code: 'PHYS' });
  const mathB = await academicRepo.createSubject(teacherScopeB, { name: 'Mathematics', code: 'MATH' });

  const examA1 = await academicRepo.createExam(teacherScopeA1, { subjectId: mathA.id, name: 'Midterm A' });
  const examA2 = await academicRepo.createExam(teacherScopeA2, { subjectId: physA.id, name: 'Final A' });
  const examB1 = await academicRepo.createExam(teacherScopeB, { subjectId: mathB.id, name: 'Midterm B' });

  const paperA1 = await academicRepo.createQuestionPaper(teacherScopeA1, {
    examId: examA1.id,
    subjectId: mathA.id,
    title: 'Paper A1',
    maxMarks: 20,
  });
  await academicRepo.createQuestion(paperA1.id, teacherScopeA1, { text: 'Q1', marks: 10, order: 1 });
  await academicRepo.createQuestion(paperA1.id, teacherScopeA1, { text: 'Q2', marks: 10, order: 2 });
  const paperA2 = await academicRepo.createQuestionPaper(teacherScopeA2, {
    examId: examA2.id,
    subjectId: physA.id,
    title: 'Paper A2',
    maxMarks: 10,
  });
  const paperB1 = await academicRepo.createQuestionPaper(teacherScopeB, {
    examId: examB1.id,
    subjectId: mathB.id,
    title: 'Paper B1',
    maxMarks: 50,
  });

  const storage = (id: string): AnswerSheetRecord['storage'] => ({
    provider: 'cloudinary',
    publicId: id,
    assetId: null,
    resourceType: 'raw',
    format: 'pdf',
    bytes: 100,
    deliveryType: 'upload',
    originalFilename: `${id}.pdf`,
    safeFilename: `${id}.pdf`,
    mimeType: 'application/pdf',
    sha256: 'a'.repeat(64),
  });

  const addSheet = (input: {
    id: string;
    institutionId: string;
    examId: string;
    paperId: string;
    subjectId: string;
    teacherId: string;
    status: AnswerSheetRecord['submissionStatus'];
    createdAt: Date;
  }): AnswerSheetRecord => {
    const record: AnswerSheetRecord = {
      id: input.id,
      institutionId: input.institutionId,
      examId: input.examId,
      questionPaperId: input.paperId,
      subjectId: input.subjectId,
      teacherId: input.teacherId,
      studentName: `Student ${input.id}`,
      studentRoll: null,
      submissionStatus: input.status,
      processingError: null,
      storage: storage(input.id),
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    };
    sheetRepo.sheets.set(record.id, record);
    return record;
  };

  const addJob = (input: {
    id: string;
    sheet: AnswerSheetRecord;
    status: EvaluationJobRecord['status'];
    createdAt: Date;
  }): EvaluationJobRecord => {
    const record: EvaluationJobRecord = {
      id: input.id,
      institutionId: input.sheet.institutionId,
      answerSheetId: input.sheet.id,
      examId: input.sheet.examId,
      questionPaperId: input.sheet.questionPaperId,
      teacherId: input.sheet.teacherId,
      status: input.status,
      idempotencyKey: null,
      attemptCount: 1,
      maxAttempts: 3,
      lastErrorCode: null,
      lastErrorMessage: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      startedAt: null,
      completedAt: null,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    };
    evaluationRepo.jobs.set(record.id, record);
    return record;
  };

  const addResult = (input: {
    id: string;
    job: EvaluationJobRecord;
    teacherId: string;
    obtained: number;
    max: number;
    similarity: number;
    createdAt: Date;
  }): EvaluationResultRecord => {
    const record: EvaluationResultRecord = {
      id: input.id,
      institutionId: input.job.institutionId,
      jobId: input.job.id,
      answerSheetId: input.job.answerSheetId,
      examId: input.job.examId,
      questionPaperId: input.job.questionPaperId,
      teacherId: input.teacherId,
      studentName: 'Student',
      studentRoll: null,
      questionResults: [{
        questionId: new Types.ObjectId().toString(),
        order: 1,
        maxMarks: input.max,
        marksObtained: input.obtained,
        similarityScore: input.similarity,
        extractedAnswer: 'answer',
      }],
      totalMarksObtained: input.obtained,
      maxTotalMarks: input.max,
      processingMetadata: { attemptCount: 1, durationMs: 100, evaluatedAt: input.createdAt },
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    };
    evaluationRepo.results.set(record.id, record);
    return record;
  };

  // Institution A, Teacher A1, recent:
  // 4 sheets: processed=2, uploaded=1, failed=1; 4 jobs: completed=2, pending=1, failed=1
  // 2 results: 16/20 (80%, sim 0.9), 10/20 (50%, sim 0.7) => avg marks 13, avg % 65, avg sim 0.8
  const s1 = addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA1.id, paperId: paperA1.id, subjectId: mathA.id, teacherId: teacherA1.id, status: 'processed', createdAt: recent });
  const s2 = addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA1.id, paperId: paperA1.id, subjectId: mathA.id, teacherId: teacherA1.id, status: 'processed', createdAt: recent });
  addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA1.id, paperId: paperA1.id, subjectId: mathA.id, teacherId: teacherA1.id, status: 'uploaded', createdAt: recent });
  addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA1.id, paperId: paperA1.id, subjectId: mathA.id, teacherId: teacherA1.id, status: 'failed', createdAt: recent });
  const j1 = addJob({ id: new Types.ObjectId().toString(), sheet: s1, status: 'completed', createdAt: recent });
  const j2 = addJob({ id: new Types.ObjectId().toString(), sheet: s2, status: 'completed', createdAt: recent });
  addJob({ id: new Types.ObjectId().toString(), sheet: s1, status: 'pending', createdAt: recent });
  addJob({ id: new Types.ObjectId().toString(), sheet: s2, status: 'failed', createdAt: recent });
  addResult({ id: new Types.ObjectId().toString(), job: j1, teacherId: teacherA1.id, obtained: 16, max: 20, similarity: 0.9, createdAt: recent });
  addResult({ id: new Types.ObjectId().toString(), job: j2, teacherId: teacherA1.id, obtained: 10, max: 20, similarity: 0.7, createdAt: recent });

  // Institution A, Teacher A2, recent, other exam/paper
  const s3 = addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA2.id, paperId: paperA2.id, subjectId: physA.id, teacherId: teacherA2.id, status: 'processed', createdAt: recent });
  const j3 = addJob({ id: new Types.ObjectId().toString(), sheet: s3, status: 'completed', createdAt: recent });
  addResult({ id: new Types.ObjectId().toString(), job: j3, teacherId: teacherA2.id, obtained: 9, max: 10, similarity: 0.95, createdAt: recent });

  // Institution A, older period (should be excluded from 7-day window)
  const sOld = addSheet({ id: new Types.ObjectId().toString(), institutionId: instAId, examId: examA1.id, paperId: paperA1.id, subjectId: mathA.id, teacherId: teacherA1.id, status: 'processed', createdAt: older });
  const jOld = addJob({ id: new Types.ObjectId().toString(), sheet: sOld, status: 'completed', createdAt: older });
  addResult({ id: new Types.ObjectId().toString(), job: jOld, teacherId: teacherA1.id, obtained: 20, max: 20, similarity: 1, createdAt: older });

  // Institution B (must never leak to A)
  const sB = addSheet({ id: new Types.ObjectId().toString(), institutionId: instBId, examId: examB1.id, paperId: paperB1.id, subjectId: mathB.id, teacherId: teacherB1.id, status: 'processed', createdAt: recent });
  const jB = addJob({ id: new Types.ObjectId().toString(), sheet: sB, status: 'completed', createdAt: recent });
  addResult({ id: new Types.ObjectId().toString(), job: jB, teacherId: teacherB1.id, obtained: 45, max: 50, similarity: 0.99, createdAt: recent });

  return { mathA, physA, mathB, examA1, examA2, examB1, paperA1, paperA2, paperB1 };
}

test('institution analytics produce accurate status, processing, evaluation and marks summaries with period and reference filters', async () => {
  const ctx = setup();
  const refs = await seedData(ctx);
  const adminToken = await loginToken(ctx.app, ctx.adminA.email);
  const from = '2026-06-01T00:00:00.000Z';
  const to = '2027-01-02T23:59:59.000Z';

  const summaryRes = await request(ctx.app)
    .get('/api/analytics/institution/summary')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to });
  assert.equal(summaryRes.status, 200);
  const summary = summaryRes.body.data.summary;
  assert.equal(summary.scope.institutionId, ctx.instAId);
  assert.equal(summary.scope.teacherId, null);
  assert.equal(summary.academic.subjectCount, 2);
  assert.equal(summary.academic.exams.total, 2);
  assert.equal(summary.academic.questionPapers.total, 2);
  assert.equal(summary.academic.questionCount, 2);
  assert.equal(summary.answerSheetProcessing.total, 5);
  assert.deepEqual(summary.answerSheetProcessing.byStatus, { uploaded: 1, processing: 0, processed: 3, failed: 1 });
  assert.equal(summary.answerSheetProcessing.pending, 1);
  assert.equal(summary.answerSheetProcessing.succeeded, 3);
  assert.equal(summary.answerSheetProcessing.failed, 1);
  assert.equal(summary.answerSheetProcessing.successRate, 60);
  assert.equal(summary.answerSheetProcessing.failureRate, 20);
  assert.equal(summary.answerSheetProcessing.pendingRate, 20);
  assert.equal(summary.evaluations.total, 5);
  assert.deepEqual(summary.evaluations.byStatus, { pending: 1, processing: 0, completed: 3, failed: 1 });
  assert.equal(summary.evaluations.successRate, 60);
  assert.equal(summary.evaluations.failureRate, 20);
  assert.equal(summary.evaluations.pendingRate, 20);
  assert.equal(summary.marks.resultCount, 3);
  assert.equal(summary.marks.totalMarksObtained, 35);
  assert.equal(summary.marks.totalMaxMarks, 50);
  assert.equal(summary.marks.averageMarksObtained, 11.67);
  assert.equal(summary.marks.averagePercentage, 73.33);
  assert.equal(summary.marks.averageSimilarityScore, 0.85);

  const processingRes = await request(ctx.app)
    .get('/api/analytics/institution/processing')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to, examId: refs.examA1.id });
  assert.equal(processingRes.status, 200);
  assert.equal(processingRes.body.data.answerSheetProcessing.total, 4);
  assert.equal(processingRes.body.data.evaluations.total, 4);

  const examList = await request(ctx.app)
    .get('/api/analytics/institution/exams')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to, page: 1, pageSize: 1 });
  assert.equal(examList.status, 200);
  assert.equal(examList.body.data.pagination.total, 2);
  assert.equal(examList.body.data.pagination.totalPages, 2);
  assert.equal(examList.body.data.items.length, 1);
  assert.equal(examList.body.data.items[0].examId, refs.examA2.id);
  assert.equal(examList.body.data.items[0].questionPaperCount, 1);
  assert.equal(examList.body.data.items[0].questionCount, 0);
  assert.equal(examList.body.data.items[0].marks.resultCount, 1);

  const examPage2 = await request(ctx.app)
    .get('/api/analytics/institution/exams')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to, page: 2, pageSize: 1 });
  assert.equal(examPage2.status, 200);
  assert.equal(examPage2.body.data.items[0].examId, refs.examA1.id);
  assert.equal(examPage2.body.data.items[0].questionCount, 2);
  assert.equal(examPage2.body.data.items[0].marks.resultCount, 2);

  const paperList = await request(ctx.app)
    .get('/api/analytics/institution/question-papers')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to, subjectId: refs.physA.id });
  assert.equal(paperList.status, 200);
  assert.equal(paperList.body.data.items.length, 1);
  assert.equal(paperList.body.data.items[0].questionPaperId, refs.paperA2.id);
  assert.equal(paperList.body.data.items[0].marks.averageMarksObtained, 9);

  const teacherList = await request(ctx.app)
    .get('/api/analytics/teachers')
    .set('Authorization', `Bearer ${adminToken}`)
    .query({ from, to, page: 1, pageSize: 10 });
  assert.equal(teacherList.status, 200);
  assert.equal(teacherList.body.data.pagination.total, 2);
  assert.equal(teacherList.body.data.items[0].teacherId, ctx.teacherA1.id);
  assert.equal(teacherList.body.data.items[0].teacherName, 'Teacher A1');
  assert.equal(teacherList.body.data.items[0].answerSheetProcessing.total, 4);
  assert.equal(teacherList.body.data.items[1].teacherId, ctx.teacherA2.id);
});

test('teacher analytics are self-scoped, institution-admin teacher views stay in tenant, and platform admins require institutionId', async () => {
  const ctx = setup();
  const refs = await seedData(ctx);
  const adminAToken = await loginToken(ctx.app, ctx.adminA.email);
  const teacherA1Token = await loginToken(ctx.app, ctx.teacherA1.email);
  const teacherA2Token = await loginToken(ctx.app, ctx.teacherA2.email);
  const superToken = await loginToken(ctx.app, ctx.superAdmin.email);
  const period = { from: '2026-01-15T00:00:00.000Z', to: '2027-01-02T23:59:59.000Z' };

  const mySummary = await request(ctx.app)
    .get('/api/analytics/teachers/me')
    .set('Authorization', `Bearer ${teacherA1Token}`)
    .query(period);
  assert.equal(mySummary.status, 200);
  assert.equal(mySummary.body.data.summary.scope.teacherId, ctx.teacherA1.id);
  assert.equal(mySummary.body.data.summary.answerSheetProcessing.total, 5); // 4 recent + 1 older
  assert.equal(mySummary.body.data.summary.academic.exams.total, 1);
  assert.equal(mySummary.body.data.summary.academic.questionPapers.total, 1);

  const myExams = await request(ctx.app)
    .get('/api/analytics/teachers/me/exams')
    .set('Authorization', `Bearer ${teacherA1Token}`)
    .query(period);
  assert.equal(myExams.status, 200);
  assert.equal(myExams.body.data.items.length, 1);
  assert.equal(myExams.body.data.items[0].examId, refs.examA1.id);

  // Teacher A1 cannot view Teacher A2 analytics
  const crossTeacher = await request(ctx.app)
    .get(`/api/analytics/teachers/${ctx.teacherA2.id}`)
    .set('Authorization', `Bearer ${teacherA1Token}`);
  assert.equal(crossTeacher.status, 403);

  // Teacher A2 sees only their own data
  const otherSelf = await request(ctx.app)
    .get('/api/analytics/teachers/me/question-papers')
    .set('Authorization', `Bearer ${teacherA2Token}`)
    .query(period);
  assert.equal(otherSelf.status, 200);
  assert.equal(otherSelf.body.data.items.length, 1);
  assert.equal(otherSelf.body.data.items[0].questionPaperId, refs.paperA2.id);

  // Institution admin can inspect a teacher in its own institution
  const adminViewsTeacher = await request(ctx.app)
    .get(`/api/analytics/teachers/${ctx.teacherA2.id}`)
    .set('Authorization', `Bearer ${adminAToken}`)
    .query(period);
  assert.equal(adminViewsTeacher.status, 200);
  assert.equal(adminViewsTeacher.body.data.summary.scope.teacherId, ctx.teacherA2.id);
  assert.equal(adminViewsTeacher.body.data.summary.marks.resultCount, 1);

  // Admin cannot pass another institutionId or query Teacher B
  const spoofedInst = await request(ctx.app)
    .get('/api/analytics/institution/summary')
    .set('Authorization', `Bearer ${adminAToken}`)
    .query({ institutionId: ctx.instBId });
  assert.equal(spoofedInst.status, 200);
  assert.equal(spoofedInst.body.data.summary.scope.institutionId, ctx.instAId);

  const crossTenantTeacher = await request(ctx.app)
    .get(`/api/analytics/teachers/${ctx.teacherB1.id}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(crossTenantTeacher.status, 404);

  // Platform super admin must pass an institutionId and gets strict tenant scope
  const noInst = await request(ctx.app)
    .get('/api/analytics/institution/summary')
    .set('Authorization', `Bearer ${superToken}`);
  assert.equal(noInst.status, 403);

  const platformB = await request(ctx.app)
    .get('/api/analytics/institution/summary')
    .set('Authorization', `Bearer ${superToken}`)
    .query({ ...period, institutionId: ctx.instBId });
  assert.equal(platformB.status, 200);
  assert.equal(platformB.body.data.summary.scope.institutionId, ctx.instBId);
  assert.equal(platformB.body.data.summary.marks.totalMarksObtained, 45);

  // Role restrictions across endpoints
  const teacherInstitution = await request(ctx.app)
    .get('/api/analytics/institution/exams')
    .set('Authorization', `Bearer ${teacherA1Token}`);
  assert.equal(teacherInstitution.status, 403);
  const adminSelf = await request(ctx.app)
    .get('/api/analytics/teachers/me')
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(adminSelf.status, 403);
  const unauthenticated = await request(ctx.app).get('/api/analytics/institution/summary');
  assert.equal(unauthenticated.status, 401);
});

test('analytics query limits and validation reject invalid windows, pagination, and identifiers', async () => {
  const ctx = setup();
  const adminToken = await loginToken(ctx.app, ctx.adminA.email);
  const auth = { Authorization: `Bearer ${adminToken}` };

  const invalidCases: Array<[string, Record<string, string>]> = [
    ['/api/analytics/institution/summary', { from: '2026-06-10T00:00:00.000Z', to: '2026-06-01T00:00:00.000Z' }],
    ['/api/analytics/institution/summary', { from: '2025-01-01T00:00:00.000Z', to: '2026-06-01T00:00:00.000Z' }],
    ['/api/analytics/institution/summary', { from: 'not-a-date' }],
    ['/api/analytics/institution/exams', { pageSize: '51' }],
    ['/api/analytics/institution/exams', { page: '1001' }],
    ['/api/analytics/institution/exams', { examId: 'invalid' }],
    ['/api/analytics/teachers', { pageSize: '0' }],
  ];

  for (const [path, query] of invalidCases) {
    const res = await request(ctx.app).get(path).set(auth).query(query);
    assert.equal(res.status, 400, `${path}?${JSON.stringify(query)} should fail validation`);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  }

  const badTeacherId = await request(ctx.app)
    .get('/api/analytics/teachers/not-an-id')
    .set(auth);
  assert.equal(badTeacherId.status, 400);
});
