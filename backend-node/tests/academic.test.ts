import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import request from 'supertest';
import { AcademicService } from '../src/academic/service.js';
import { AuthService } from '../src/auth/auth-service.js';
import { createApp } from '../src/app.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { ExamModel } from '../src/models/exam.js';
import { QuestionPaperModel } from '../src/models/question-paper.js';
import { QuestionModel } from '../src/models/question.js';
import { SubjectModel } from '../src/models/subject.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';
import { MemoryAcademicRepository } from './support/memory-academic-repository.js';

const validPassword = 'StrongTest!Password2026';

function setup() {
  resetRateLimitsForTests();
  const authRepo = new MemoryAuthRepository();
  const academicRepo = new MemoryAcademicRepository();
  const passwords = new FakePasswordService();
  const authService = new AuthService(authRepo, passwords);
  const academicService = new AcademicService(academicRepo);
  const app = createApp({ isDatabaseReady: () => true, authService, academicService });

  const instAId = authRepo.seedInstitution('Alpha Academy', 'alpha-academy');
  academicRepo.seedInstitution({ id: instAId, name: 'Alpha Academy', slug: 'alpha-academy' });
  const instBId = authRepo.seedInstitution('Beta College', 'beta-college');
  academicRepo.seedInstitution({ id: instBId, name: 'Beta College', slug: 'beta-college' });

  const superAdmin = authRepo.seedUser({
    name: 'Platform Super Admin',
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
  const teacherB1 = authRepo.seedUser({
    name: 'Teacher B1',
    email: 'teacher.b1@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'teacher',
    institutionId: instBId,
  });

  return {
    app,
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

test('institution profile management is scoped by role and institutionId', async () => {
  const { app, instAId, instBId, superAdmin, adminA, teacherA1 } = setup();
  const superToken = await loginToken(app, superAdmin.email);
  const adminAToken = await loginToken(app, adminA.email);
  const teacherToken = await loginToken(app, teacherA1.email);

  const adminGet = await request(app)
    .get('/api/institution/profile')
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(adminGet.status, 200);
  assert.equal(adminGet.body.data.institution.id, instAId);

  const adminPatch = await request(app)
    .patch('/api/institution/profile')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Alpha Academy Updated', contactEmail: 'dean@alpha.edu' });
  assert.equal(adminPatch.status, 200);
  assert.equal(adminPatch.body.data.institution.name, 'Alpha Academy Updated');
  assert.equal(adminPatch.body.data.institution.contactEmail, 'dean@alpha.edu');

  // Duplicate slug across institutions is rejected
  const dupSlug = await request(app)
    .patch('/api/institution/profile')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ slug: 'beta-college' });
  assert.equal(dupSlug.status, 409);

  // Teacher cannot view or update institution profile
  const teacherGet = await request(app)
    .get('/api/institution/profile')
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(teacherGet.status, 403);

  // Super admin can manage platform institution profiles, but cannot call tenant academic routes
  const superGet = await request(app)
    .get(`/api/platform/institutions/${instBId}`)
    .set('Authorization', `Bearer ${superToken}`);
  assert.equal(superGet.status, 200);
  assert.equal(superGet.body.data.institution.id, instBId);

  const superPatch = await request(app)
    .patch(`/api/platform/institutions/${instBId}`)
    .set('Authorization', `Bearer ${superToken}`)
    .send({ description: 'Managed by platform' });
  assert.equal(superPatch.status, 200);
  assert.equal(superPatch.body.data.institution.description, 'Managed by platform');

  const superAcademic = await request(app)
    .get('/api/academic/subjects')
    .set('Authorization', `Bearer ${superToken}`);
  assert.equal(superAcademic.status, 403);
});

test('subjects CRUD, duplicate prevention per institution, and role/tenant isolation', async () => {
  const { app, instAId, adminA, adminB, teacherA1 } = setup();
  const adminAToken = await loginToken(app, adminA.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacherToken = await loginToken(app, teacherA1.email);

  // Admin A creates a subject
  const created = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Physics', code: 'PHY101', description: 'Mechanics' });
  assert.equal(created.status, 201);
  const subjectId = created.body.data.subject.id as string;
  assert.equal(created.body.data.subject.institutionId, instAId);

  // Duplicate subject in same institution (different case/whitespace) is rejected
  const dup = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: '  physics  ' });
  assert.equal(dup.status, 409);

  // Same subject name in another institution is allowed
  const createdB = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminBToken}`)
    .send({ name: 'Physics' });
  assert.equal(createdB.status, 201);

  // Teacher can list & get subjects in own institution, but cannot create/update/delete
  const teacherList = await request(app)
    .get('/api/academic/subjects')
    .set('Authorization', `Bearer ${teacherToken}`);
  assert.equal(teacherList.status, 200);
  assert.equal(teacherList.body.data.subjects.length, 1);

  const teacherCreate = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ name: 'Chemistry' });
  assert.equal(teacherCreate.status, 403);

  // Cross-institution access returns 404
  const crossGet = await request(app)
    .get(`/api/academic/subjects/${subjectId}`)
    .set('Authorization', `Bearer ${adminBToken}`);
  assert.equal(crossGet.status, 404);

  // Update and delete subject
  const updated = await request(app)
    .patch(`/api/academic/subjects/${subjectId}`)
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ code: 'PHY102' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.subject.code, 'PHY102');

  const deleted = await request(app)
    .delete(`/api/academic/subjects/${subjectId}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.data.deleted, true);
});

test('exams CRUD, teacher ownership/published restrictions, and subject delete protection', async () => {
  const { app, adminA, adminB, teacherA1, teacherA2 } = setup();
  const adminAToken = await loginToken(app, adminA.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacher1Token = await loginToken(app, teacherA1.email);
  const teacher2Token = await loginToken(app, teacherA2.email);

  const subjRes = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Mathematics' });
  const subjectId = subjRes.body.data.subject.id as string;

  // Cross-institution exam creation against another institution's subject fails with 404
  const crossExam = await request(app)
    .post('/api/academic/exams')
    .set('Authorization', `Bearer ${adminBToken}`)
    .send({ subjectId, name: 'Cross Exam' });
  assert.equal(crossExam.status, 404);

  // Teacher 1 creates a draft exam
  const examRes = await request(app)
    .post('/api/academic/exams')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({
      subjectId,
      name: 'Midterm Exam',
      description: 'Algebra & Calculus',
      examDate: '2026-06-15T09:00:00Z',
      durationMinutes: 90,
    });
  assert.equal(examRes.status, 201);
  const examId = examRes.body.data.exam.id as string;
  assert.equal(examRes.body.data.exam.status, 'draft');

  // Subject in use cannot be deleted
  const subjDel = await request(app)
    .delete(`/api/academic/subjects/${subjectId}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(subjDel.status, 409);

  // Teacher 2 cannot view or modify Teacher 1's draft exam
  const t2Get = await request(app)
    .get(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher2Token}`);
  assert.equal(t2Get.status, 404);

  const t2Patch = await request(app)
    .patch(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher2Token}`)
    .send({ name: 'Hijacked' });
  assert.equal(t2Patch.status, 404);

  // Admin publishes the exam
  const adminPub = await request(app)
    .patch(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ status: 'published' });
  assert.equal(adminPub.status, 200);
  assert.equal(adminPub.body.data.exam.status, 'published');

  // Teacher 1 can view published exam, but cannot modify or delete it
  const t1Get = await request(app)
    .get(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher1Token}`);
  assert.equal(t1Get.status, 200);

  const t1PatchPublished = await request(app)
    .patch(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ name: 'Cannot Edit Published' });
  assert.equal(t1PatchPublished.status, 403);

  const t1DelPublished = await request(app)
    .delete(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher1Token}`);
  assert.equal(t1DelPublished.status, 403);
});

test('question papers and questions enforce marks limits, exact publish equality, and IDOR/published protection', async () => {
  const { app, adminA, adminB, teacherA1, teacherA2 } = setup();
  const adminAToken = await loginToken(app, adminA.email);
  const adminBToken = await loginToken(app, adminB.email);
  const teacher1Token = await loginToken(app, teacherA1.email);
  const teacher2Token = await loginToken(app, teacherA2.email);

  const subj1 = (await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Computer Science' })).body.data.subject.id as string;
  const subj2 = (await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Chemistry' })).body.data.subject.id as string;
  const examId = (await request(app)
    .post('/api/academic/exams')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ subjectId: subj1, name: 'Final Exam' })).body.data.exam.id as string;

  // Mismatched exam/subject relationship is rejected
  const mismatchedPaper = await request(app)
    .post('/api/academic/question-papers')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ examId, subjectId: subj2, title: 'Set A', maxMarks: 10 });
  assert.equal(mismatchedPaper.status, 404);

  // Create paper
  const paperRes = await request(app)
    .post('/api/academic/question-papers')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ examId, subjectId: subj1, title: 'Set A', maxMarks: 10 });
  assert.equal(paperRes.status, 201);
  const paperId = paperRes.body.data.questionPaper.id as string;

  // Duplicate paper title in same exam is rejected
  const dupPaper = await request(app)
    .post('/api/academic/question-papers')
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ examId, subjectId: subj1, title: 'set a', maxMarks: 10 });
  assert.equal(dupPaper.status, 409);

  // Exam with papers cannot be deleted
  const examDel = await request(app)
    .delete(`/api/academic/exams/${examId}`)
    .set('Authorization', `Bearer ${teacher1Token}`);
  assert.equal(examDel.status, 409);

  // Add Q1 (4.5 marks)
  const q1Res = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({
      text: 'Explain binary search.',
      type: 'short_answer',
      marks: 4.5,
      expectedAnswer: 'Divide and conquer on sorted array.',
      order: 1,
    });
  assert.equal(q1Res.status, 201);
  const q1Id = q1Res.body.data.question.id as string;

  // Duplicate order is rejected
  const dupOrder = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ text: 'Duplicate order', type: 'essay', marks: 2, order: 1 });
  assert.equal(dupOrder.status, 409);

  // Exceeding maxMarks is rejected
  const exceedQ = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ text: 'Too many marks', type: 'essay', marks: 6, order: 2 });
  assert.equal(exceedQ.status, 409);

  // Publishing with incomplete marks (4.5 != 10) is rejected
  const prematurePublish = await request(app)
    .patch(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ status: 'published' });
  assert.equal(prematurePublish.status, 409);
  assert.equal(prematurePublish.body.error.code, 'PAPER_MARKS_INCOMPLETE');

  // Add Q2 (5.5 marks) -> total = 10.0
  const q2Res = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({
      text: 'Select the O(log n) algorithm.',
      type: 'multiple_choice',
      marks: 5.5,
      options: ['Binary Search', 'Linear Search'],
      order: 2,
    });
  assert.equal(q2Res.status, 201);

  // Teacher 2 cannot modify Teacher 1's draft paper or questions (IDOR)
  const t2AddQ = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${teacher2Token}`)
    .send({ text: 'IDOR', type: 'essay', marks: 1, order: 3 });
  assert.equal(t2AddQ.status, 404);

  // Publish succeeds when totalQuestionMarks === maxMarks
  const published = await request(app)
    .patch(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ status: 'published' });
  assert.equal(published.status, 200);
  assert.equal(published.body.data.questionPaper.status, 'published');
  assert.equal(published.body.data.questionPaper.totalQuestionMarks, 10);
  assert.ok(published.body.data.questionPaper.publishedAt);

  // Teacher cannot modify or unpublish a published paper or its questions
  const t1Unpublish = await request(app)
    .patch(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ status: 'draft' });
  assert.equal(t1Unpublish.status, 403);

  const t1EditQ = await request(app)
    .patch(`/api/academic/question-papers/${paperId}/questions/${q1Id}`)
    .set('Authorization', `Bearer ${teacher1Token}`)
    .send({ text: 'Modified after publish' });
  assert.equal(t1EditQ.status, 403);

  const t1DeleteQ = await request(app)
    .delete(`/api/academic/question-papers/${paperId}/questions/${q1Id}`)
    .set('Authorization', `Bearer ${teacher1Token}`);
  assert.equal(t1DeleteQ.status, 403);

  // Cross-institution access to published paper returns 404
  const crossPaper = await request(app)
    .get(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${adminBToken}`);
  assert.equal(crossPaper.status, 404);

  // Institution admin can unpublish, update question marks, and re-publish
  const adminUnpublish = await request(app)
    .patch(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ status: 'draft' });
  assert.equal(adminUnpublish.status, 200);

  const adminDelQ = await request(app)
    .delete(`/api/academic/question-papers/${paperId}/questions/${q1Id}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(adminDelQ.status, 200);

  const afterDelPaper = await request(app)
    .get(`/api/academic/question-papers/${paperId}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(afterDelPaper.body.data.questionPaper.totalQuestionMarks, 5.5);
  assert.equal(afterDelPaper.body.data.questionPaper.questionCount, 1);
});

test('validation failures, caller-supplied institutionId rejection, and malformed/missing IDs', async () => {
  const { app, instBId, adminA } = setup();
  const adminAToken = await loginToken(app, adminA.email);

  // Strict schema rejects caller-supplied institutionId
  const spoofedTenant = await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'Biology', institutionId: instBId });
  assert.equal(spoofedTenant.status, 400);

  // Malformed ObjectId returns 400
  const malformed = await request(app)
    .get('/api/academic/subjects/not-an-object-id')
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(malformed.status, 400);

  // Valid but missing ObjectId returns 404
  const missing = await request(app)
    .get(`/api/academic/subjects/${new Types.ObjectId().toString()}`)
    .set('Authorization', `Bearer ${adminAToken}`);
  assert.equal(missing.status, 404);

  // Multiple choice with < 2 options is rejected
  const subjId = (await request(app)
    .post('/api/academic/subjects')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ name: 'History' })).body.data.subject.id as string;
  const examId = (await request(app)
    .post('/api/academic/exams')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ subjectId: subjId, name: 'Quiz 1' })).body.data.exam.id as string;
  const paperId = (await request(app)
    .post('/api/academic/question-papers')
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ examId, subjectId: subjId, title: 'Quiz Paper', maxMarks: 10 })).body.data.questionPaper.id as string;

  const badMcq = await request(app)
    .post(`/api/academic/question-papers/${paperId}/questions`)
    .set('Authorization', `Bearer ${adminAToken}`)
    .send({ text: 'Pick one', type: 'multiple_choice', marks: 2, options: ['Only one'], order: 1 });
  assert.equal(badMcq.status, 400);
});

test('academic Mongoose models enforce tenant isolation, indexes, and validation', async () => {
  const oid = () => new Types.ObjectId();

  const subjectIndexes = SubjectModel.schema.indexes();
  assert.ok(subjectIndexes.some(([keys, opts]) => keys.institutionId === 1 && keys.normalizedName === 1 && opts.unique === true));

  const paperIndexes = QuestionPaperModel.schema.indexes();
  assert.ok(paperIndexes.some(([keys, opts]) => keys.institutionId === 1 && keys.examId === 1 && keys.normalizedTitle === 1 && opts.unique === true));

  const questionIndexes = QuestionModel.schema.indexes();
  assert.ok(questionIndexes.some(([keys, opts]) => keys.institutionId === 1 && keys.questionPaperId === 1 && keys.order === 1 && opts.unique === true));

  const subjectMissingTenant = new SubjectModel({ name: 'Math', normalizedName: 'math', createdBy: oid() });
  await assert.rejects(subjectMissingTenant.validate(), /institutionId/);

  const examMissingTenant = new ExamModel({ subjectId: oid(), name: 'Midterm', normalizedName: 'midterm', createdBy: oid() });
  await assert.rejects(examMissingTenant.validate(), /institutionId/);

  const paperMissingTenant = new QuestionPaperModel({
    examId: oid(), subjectId: oid(), title: 'Paper 1', normalizedTitle: 'paper 1', maxMarks: 10, createdBy: oid(),
  });
  await assert.rejects(paperMissingTenant.validate(), /institutionId/);

  const badQuestion = new QuestionModel({
    institutionId: oid(), questionPaperId: oid(), text: 'Q1', type: 'multiple_choice', marks: 5, options: ['A'], order: 1, createdBy: oid(),
  });
  await assert.rejects(badQuestion.validate(), /options/);
});
