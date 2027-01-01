import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongooseAcademicRepository } from '../src/academic/mongoose-repository.js';
import type { AcademicScope } from '../src/academic/types.js';
import { MongooseAnalyticsRepository } from '../src/analytics/mongoose-repository.js';
import type { AnalyticsFilter, AnalyticsScope } from '../src/analytics/types.js';
import { AppError } from '../src/middleware/app-error.js';
import { AnswerSheetModel } from '../src/models/answer-sheet.js';
import { EvaluationJobModel } from '../src/models/evaluation-job.js';
import { EvaluationResultModel } from '../src/models/evaluation-result.js';
import { ExamModel } from '../src/models/exam.js';
import { InstitutionModel } from '../src/models/institution.js';
import { QuestionPaperModel } from '../src/models/question-paper.js';
import { QuestionModel } from '../src/models/question.js';
import { SubjectModel } from '../src/models/subject.js';
import { UserModel } from '../src/models/user.js';

const testMongoUri = process.env.TEST_MONGODB_URI;

function assertLocalTestUri(uri: string): void {
  assert.ok(uri.startsWith('mongodb://127.0.0.1:') || uri.startsWith('mongodb://localhost:'),
    'Refusing to run integration tests against non-local MongoDB URI');
  assert.equal(uri.startsWith('mongodb+srv://'), false, 'Refusing to touch Atlas SRV URI');
}

if (!testMongoUri) {
  test('Phase 6C Mongoose replica-set integration tests skipped when TEST_MONGODB_URI is unset',
    { skip: 'TEST_MONGODB_URI not set' }, () => {});
} else {
  const uri = testMongoUri;
  assertLocalTestUri(uri);

  const dbName = `scorely_phase6c_test_${process.pid}`;
  const academicRepo = new MongooseAcademicRepository();
  const analyticsRepo = new MongooseAnalyticsRepository();
  const recent = new Date('2026-06-10T12:00:00.000Z');
  const older = new Date('2026-05-20T12:00:00.000Z');
  const periodFilter: AnalyticsFilter = { from: new Date('2026-06-01T00:00:00.000Z'), to: new Date('2026-06-15T23:59:59.000Z') };
  const noFilter: AnalyticsFilter = { from: null, to: null };

  let instAId = '';
  let instBId = '';
  let teacherA1Id = '';
  let teacherA2Id = '';
  let teacherBId = '';
  let adminA: AcademicScope;
  let adminB: AcademicScope;
  let teacherA1: AcademicScope;
  let teacherA2: AcademicScope;
  let examA1Id = '';
  let examA2Id = '';
  let mathAId = '';
  let physAId = '';
  let paperA1Id = '';
  let paperA2Id = '';

  const oid = (value: string) => new Types.ObjectId(value);
  const storage = (index: number) => ({
    provider: 'cloudinary' as const,
    publicId: `scorely/test/sheet-${index}`,
    resourceType: 'raw',
    format: 'pdf',
    bytes: 1024,
    deliveryType: 'authenticated' as const,
    originalFilename: `sheet-${index}.pdf`,
    safeFilename: `sheet-${index}.pdf`,
    mimeType: 'application/pdf',
    sha256: index.toString(16).padStart(64, '0'),
  });

  before(async () => {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      InstitutionModel.init(),
      UserModel.init(),
      SubjectModel.init(),
      ExamModel.init(),
      QuestionPaperModel.init(),
      QuestionModel.init(),
      AnswerSheetModel.init(),
      EvaluationJobModel.init(),
      EvaluationResultModel.init(),
    ]);
  });

  after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      EvaluationResultModel.deleteMany({}),
      EvaluationJobModel.deleteMany({}),
      AnswerSheetModel.deleteMany({}),
      QuestionModel.deleteMany({}),
      QuestionPaperModel.deleteMany({}),
      ExamModel.deleteMany({}),
      SubjectModel.deleteMany({}),
      UserModel.deleteMany({}),
      InstitutionModel.deleteMany({}),
    ]);

    const creatorId = new Types.ObjectId();
    const [instA, instB] = await InstitutionModel.create([
      { name: 'Alpha Academy', slug: 'alpha-academy', createdBy: creatorId },
      { name: 'Beta College', slug: 'beta-college', createdBy: creatorId },
    ]);
    instAId = instA!._id.toString();
    instBId = instB!._id.toString();

    const [adminAUser, teacherA1User, teacherA2User, adminBUser, teacherBUser] = await UserModel.create([
      { name: 'Admin A', email: 'admin.a@phase6c.test', passwordHash: '$2b$12$abcdefghijklmnopqrstuu1234567890123456789012345678901', role: 'institution_admin', institutionId: oid(instAId), tokenVersion: 0 },
      { name: 'Teacher A1', email: 'teacher.a1@phase6c.test', passwordHash: '$2b$12$abcdefghijklmnopqrstuu1234567890123456789012345678901', role: 'teacher', institutionId: oid(instAId), tokenVersion: 0 },
      { name: 'Teacher A2', email: 'teacher.a2@phase6c.test', passwordHash: '$2b$12$abcdefghijklmnopqrstuu1234567890123456789012345678901', role: 'teacher', institutionId: oid(instAId), tokenVersion: 0 },
      { name: 'Admin B', email: 'admin.b@phase6c.test', passwordHash: '$2b$12$abcdefghijklmnopqrstuu1234567890123456789012345678901', role: 'institution_admin', institutionId: oid(instBId), tokenVersion: 0 },
      { name: 'Teacher B', email: 'teacher.b@phase6c.test', passwordHash: '$2b$12$abcdefghijklmnopqrstuu1234567890123456789012345678901', role: 'teacher', institutionId: oid(instBId), tokenVersion: 0 },
    ]);

    adminA = { institutionId: instAId, actorId: adminAUser!._id.toString(), role: 'institution_admin' };
    adminB = { institutionId: instBId, actorId: adminBUser!._id.toString(), role: 'institution_admin' };
    teacherA1 = { institutionId: instAId, actorId: teacherA1User!._id.toString(), role: 'teacher' };
    teacherA2 = { institutionId: instAId, actorId: teacherA2User!._id.toString(), role: 'teacher' };
    teacherA1Id = teacherA1.actorId;
    teacherA2Id = teacherA2.actorId;
    teacherBId = teacherBUser!._id.toString();

    const [mathA, physA, mathB] = await SubjectModel.create([
      { institutionId: oid(instAId), name: 'Mathematics', normalizedName: 'mathematics', code: 'MATH', examCount: 2, createdBy: oid(adminA.actorId), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), name: 'Physics', normalizedName: 'physics', code: 'PHYS', examCount: 1, createdBy: oid(adminA.actorId), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instBId), name: 'Mathematics', normalizedName: 'mathematics', code: 'MATH', examCount: 1, createdBy: oid(adminB.actorId), createdAt: recent, updatedAt: recent },
    ]);
    mathAId = mathA!._id.toString();
    physAId = physA!._id.toString();
    const mathBId = mathB!._id.toString();

    const [examA1, examA2, examB1] = await ExamModel.create([
      { institutionId: oid(instAId), subjectId: oid(mathAId), name: 'Midterm A', normalizedName: 'midterm a', status: 'draft', paperCount: 2, createdBy: oid(teacherA1Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), subjectId: oid(physAId), name: 'Final A', normalizedName: 'final a', status: 'draft', paperCount: 1, createdBy: oid(teacherA2Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instBId), subjectId: oid(mathBId), name: 'Midterm B', normalizedName: 'midterm b', status: 'draft', paperCount: 1, createdBy: oid(teacherBId), createdAt: recent, updatedAt: recent },
    ]);
    examA1Id = examA1!._id.toString();
    examA2Id = examA2!._id.toString();
    const examB1Id = examB1!._id.toString();

    const [paperA1, paperA2, paperB1] = await QuestionPaperModel.create([
      { institutionId: oid(instAId), examId: oid(examA1Id), subjectId: oid(mathAId), title: 'Paper A1', normalizedTitle: 'paper a1', maxMarks: 20, totalQuestionMarks: 20, questionCount: 2, status: 'draft', createdBy: oid(teacherA1Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), examId: oid(examA2Id), subjectId: oid(physAId), title: 'Paper A2', normalizedTitle: 'paper a2', maxMarks: 10, totalQuestionMarks: 10, questionCount: 1, status: 'draft', createdBy: oid(teacherA2Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instBId), examId: oid(examB1Id), subjectId: oid(mathBId), title: 'Paper B1', normalizedTitle: 'paper b1', maxMarks: 50, totalQuestionMarks: 50, questionCount: 1, status: 'draft', createdBy: oid(teacherBId), createdAt: recent, updatedAt: recent },
    ]);
    paperA1Id = paperA1!._id.toString();
    paperA2Id = paperA2!._id.toString();
    const paperB1Id = paperB1!._id.toString();

    await QuestionModel.create([
      { institutionId: oid(instAId), questionPaperId: oid(paperA1Id), text: 'Q1', type: 'short_answer', marks: 10, order: 1, createdBy: oid(teacherA1Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), questionPaperId: oid(paperA1Id), text: 'Q2', type: 'short_answer', marks: 10, order: 2, createdBy: oid(teacherA1Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), questionPaperId: oid(paperA2Id), text: 'Q1', type: 'short_answer', marks: 10, order: 1, createdBy: oid(teacherA2Id), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instBId), questionPaperId: oid(paperB1Id), text: 'Q1', type: 'short_answer', marks: 50, order: 1, createdBy: oid(teacherBId), createdAt: recent, updatedAt: recent },
    ]);

    const sheets = await AnswerSheetModel.create([
      { institutionId: oid(instAId), examId: oid(examA1Id), questionPaperId: oid(paperA1Id), subjectId: oid(mathAId), teacherId: oid(teacherA1Id), studentName: 'S1', studentRoll: 'R1', normalizedStudentRoll: 'r1', submissionStatus: 'processed', storage: storage(1), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), examId: oid(examA1Id), questionPaperId: oid(paperA1Id), subjectId: oid(mathAId), teacherId: oid(teacherA1Id), studentName: 'S2', studentRoll: 'R2', normalizedStudentRoll: 'r2', submissionStatus: 'failed', storage: storage(2), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), examId: oid(examA1Id), questionPaperId: oid(paperA1Id), subjectId: oid(mathAId), teacherId: oid(teacherA1Id), studentName: 'S3', studentRoll: 'R3', normalizedStudentRoll: 'r3', submissionStatus: 'uploaded', storage: storage(3), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), examId: oid(examA2Id), questionPaperId: oid(paperA2Id), subjectId: oid(physAId), teacherId: oid(teacherA2Id), studentName: 'S4', studentRoll: 'R4', normalizedStudentRoll: 'r4', submissionStatus: 'processed', storage: storage(4), createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), examId: oid(examA1Id), questionPaperId: oid(paperA1Id), subjectId: oid(mathAId), teacherId: oid(teacherA1Id), studentName: 'S5', studentRoll: 'R5', normalizedStudentRoll: 'r5', submissionStatus: 'processed', storage: storage(5), createdAt: older, updatedAt: older },
      { institutionId: oid(instBId), examId: oid(examB1Id), questionPaperId: oid(paperB1Id), subjectId: oid(mathBId), teacherId: oid(teacherBId), studentName: 'S6', studentRoll: 'R6', normalizedStudentRoll: 'r6', submissionStatus: 'processed', storage: storage(6), createdAt: recent, updatedAt: recent },
    ]);
    const [s1, s2, s3, s4, s5, s6] = sheets;

    const jobs = await EvaluationJobModel.create([
      { institutionId: oid(instAId), answerSheetId: s1!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), status: 'completed', attemptCount: 1, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), answerSheetId: s2!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), status: 'failed', attemptCount: 3, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), answerSheetId: s3!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), status: 'pending', attemptCount: 0, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), answerSheetId: s4!._id, examId: oid(examA2Id), questionPaperId: oid(paperA2Id), teacherId: oid(teacherA2Id), status: 'completed', attemptCount: 1, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), answerSheetId: s5!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), status: 'completed', attemptCount: 1, createdAt: older, updatedAt: older },
      { institutionId: oid(instBId), answerSheetId: s6!._id, examId: oid(examB1Id), questionPaperId: oid(paperB1Id), teacherId: oid(teacherBId), status: 'completed', attemptCount: 1, createdAt: recent, updatedAt: recent },
    ]);
    const [j1, , , j4, j5, j6] = jobs;

    await EvaluationResultModel.create([
      { institutionId: oid(instAId), jobId: j1!._id, answerSheetId: s1!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), studentName: 'S1', totalMarksObtained: 16, maxTotalMarks: 20, questionResults: [{ questionId: new Types.ObjectId(), order: 1, maxMarks: 20, marksObtained: 16, similarityScore: 0.8, extractedAnswer: 'a' }], processingMetadata: { attemptCount: 1, durationMs: 100, evaluatedAt: recent }, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), jobId: j4!._id, answerSheetId: s4!._id, examId: oid(examA2Id), questionPaperId: oid(paperA2Id), teacherId: oid(teacherA2Id), studentName: 'S4', totalMarksObtained: 9, maxTotalMarks: 10, questionResults: [{ questionId: new Types.ObjectId(), order: 1, maxMarks: 10, marksObtained: 9, similarityScore: 0.9, extractedAnswer: 'a' }], processingMetadata: { attemptCount: 1, durationMs: 100, evaluatedAt: recent }, createdAt: recent, updatedAt: recent },
      { institutionId: oid(instAId), jobId: j5!._id, answerSheetId: s5!._id, examId: oid(examA1Id), questionPaperId: oid(paperA1Id), teacherId: oid(teacherA1Id), studentName: 'S5', totalMarksObtained: 20, maxTotalMarks: 20, questionResults: [{ questionId: new Types.ObjectId(), order: 1, maxMarks: 20, marksObtained: 20, similarityScore: 1, extractedAnswer: 'a' }], processingMetadata: { attemptCount: 1, durationMs: 100, evaluatedAt: older }, createdAt: older, updatedAt: older },
      { institutionId: oid(instBId), jobId: j6!._id, answerSheetId: s6!._id, examId: oid(examB1Id), questionPaperId: oid(paperB1Id), teacherId: oid(teacherBId), studentName: 'S6', totalMarksObtained: 40, maxTotalMarks: 50, questionResults: [{ questionId: new Types.ObjectId(), order: 1, maxMarks: 50, marksObtained: 40, similarityScore: 0.7, extractedAnswer: 'a' }], processingMetadata: { attemptCount: 1, durationMs: 100, evaluatedAt: recent }, createdAt: recent, updatedAt: recent },
    ]);

    await Promise.all([
      AnswerSheetModel.updateMany({ institutionId: oid(instAId) }, { $set: { createdAt: recent, updatedAt: recent } }),
      AnswerSheetModel.updateMany({ _id: s5!._id }, { $set: { createdAt: older, updatedAt: older } }),
      AnswerSheetModel.updateMany({ institutionId: oid(instBId) }, { $set: { createdAt: recent, updatedAt: recent } }),
      EvaluationJobModel.updateMany({ institutionId: oid(instAId) }, { $set: { createdAt: recent, updatedAt: recent } }),
      EvaluationJobModel.updateMany({ _id: j5!._id }, { $set: { createdAt: older, updatedAt: older } }),
      EvaluationJobModel.updateMany({ institutionId: oid(instBId) }, { $set: { createdAt: recent, updatedAt: recent } }),
      EvaluationResultModel.updateMany({ institutionId: oid(instAId) }, { $set: { createdAt: recent, updatedAt: recent } }),
      EvaluationResultModel.updateMany({ studentName: 'S5' }, { $set: { createdAt: older, updatedAt: older } }),
      EvaluationResultModel.updateMany({ institutionId: oid(instBId) }, { $set: { createdAt: recent, updatedAt: recent } }),
    ]);

    const storedSheet = await AnswerSheetModel.findOne({ _id: s1!._id }).lean();
    assert.equal(storedSheet?.createdAt.toISOString(), recent.toISOString(), 'Seed createdAt must be preserved');
  });

  test('summary aggregation is accurate for period, tenant scope, and reference filters', async () => {
    const scope: AnalyticsScope = { institutionId: instAId, actorId: adminA.actorId, role: 'institution_admin' };
    const summary = await analyticsRepo.getSummary(scope, periodFilter);

    assert.equal(summary.scope.institutionId, instAId);
    assert.equal(summary.scope.teacherId, null);
    assert.equal(summary.academic.subjectCount, 2);
    assert.equal(summary.academic.exams.total, 2);
    assert.equal(summary.academic.questionPapers.total, 2);
    assert.equal(summary.academic.questionCount, 3);

    assert.equal(summary.answerSheetProcessing.total, 4);
    assert.deepEqual(summary.answerSheetProcessing.byStatus, { uploaded: 1, processing: 0, processed: 2, failed: 1 });
    assert.equal(summary.answerSheetProcessing.pending, 1);
    assert.equal(summary.answerSheetProcessing.successRate, 50);
    assert.equal(summary.answerSheetProcessing.failureRate, 25);
    assert.equal(summary.answerSheetProcessing.pendingRate, 25);

    assert.equal(summary.evaluations.total, 4);
    assert.deepEqual(summary.evaluations.byStatus, { pending: 1, processing: 0, completed: 2, failed: 1 });
    assert.equal(summary.evaluations.succeeded, 2);
    assert.equal(summary.evaluations.failed, 1);
    assert.equal(summary.evaluations.pendingRate, 25);

    assert.equal(summary.marks.resultCount, 2);
    assert.equal(summary.marks.totalMarksObtained, 25);
    assert.equal(summary.marks.totalMaxMarks, 30);
    assert.equal(summary.marks.averageMarksObtained, 12.5);
    assert.equal(summary.marks.averagePercentage, 85);
    assert.equal(summary.marks.averageSimilarityScore, 0.85);

    const mathSummary = await analyticsRepo.getSummary(scope, { ...periodFilter, subjectId: mathAId });
    assert.equal(mathSummary.academic.subjectCount, 1);
    assert.equal(mathSummary.academic.exams.total, 1);
    assert.equal(mathSummary.academic.questionPapers.total, 1);
    assert.equal(mathSummary.academic.questionCount, 2);
    assert.equal(mathSummary.answerSheetProcessing.total, 3);
    assert.equal(mathSummary.evaluations.total, 3);
    assert.equal(mathSummary.marks.resultCount, 1);
    assert.equal(mathSummary.marks.averagePercentage, 80);

    const unfiltered = await analyticsRepo.getSummary(scope, noFilter);
    assert.equal(unfiltered.answerSheetProcessing.total, 5);
    assert.equal(unfiltered.marks.resultCount, 3);
  });

  test('teacher scope aggregates only relevant exams and papers; teacher filter works on exam/paper/teacher stats', async () => {
    const teacherScope: AnalyticsScope = { institutionId: instAId, actorId: teacherA1Id, role: 'teacher' };
    const summary = await analyticsRepo.getSummary(teacherScope, periodFilter);
    assert.equal(summary.scope.teacherId, teacherA1Id);
    assert.equal(summary.academic.subjectCount, 1);
    assert.equal(summary.academic.exams.total, 1);
    assert.equal(summary.academic.questionPapers.total, 1);
    assert.equal(summary.academic.questionCount, 2);
    assert.equal(summary.answerSheetProcessing.total, 3);
    assert.equal(summary.evaluations.total, 3);
    assert.equal(summary.marks.resultCount, 1);
    assert.equal(summary.marks.totalMarksObtained, 16);

    const adminScope: AnalyticsScope = { institutionId: instAId, actorId: adminA.actorId, role: 'institution_admin' };
    const teacherFilter: AnalyticsFilter = { ...periodFilter, teacherId: teacherA1Id };
    const exams = await analyticsRepo.listExamStatistics(adminScope, teacherFilter, 1, 10);
    assert.equal(exams.pagination.total, 1);
    assert.equal(exams.items[0]!.examId, examA1Id);
    assert.equal(exams.items[0]!.questionPaperCount, 1);
    assert.equal(exams.items[0]!.questionCount, 2);
    assert.equal(exams.items[0]!.answerSheetProcessing.total, 3);
    assert.equal(exams.items[0]!.marks.resultCount, 1);

    const papers = await analyticsRepo.listQuestionPaperStatistics(adminScope, teacherFilter, 1, 10);
    assert.equal(papers.pagination.total, 1);
    assert.equal(papers.items[0]!.questionPaperId, paperA1Id);
    assert.equal(papers.items[0]!.questionCount, 2);
    assert.equal(papers.items[0]!.answerSheetProcessing.total, 3);
    assert.equal(papers.items[0]!.marks.resultCount, 1);

    const teachers = await analyticsRepo.listTeacherStatistics(adminScope, periodFilter, 1, 10);
    assert.equal(teachers.pagination.total, 2);
    assert.deepEqual(teachers.items.map((item) => item.teacherId), [teacherA1Id, teacherA2Id]);
    assert.equal(teachers.items[0]!.teacherName, 'Teacher A1');
    assert.equal(teachers.items[1]!.teacherEmail, 'teacher.a2@phase6c.test');
    assert.equal(teachers.items[0]!.marks.totalMarksObtained, 16);
    assert.equal(teachers.items[1]!.marks.totalMarksObtained, 9);

    const page2 = await analyticsRepo.listTeacherStatistics(adminScope, periodFilter, 2, 1);
    assert.equal(page2.pagination.totalPages, 2);
    assert.equal(page2.items.length, 1);
    assert.equal(page2.items[0]!.teacherId, teacherA2Id);
  });

  test('importQuestionPaper commits paper/questions atomically and enforces unique hash, marks, and tenant rules', async () => {
    const sha = 'a'.repeat(64);
    const baseInput = {
      examId: examA1Id,
      subjectId: mathAId,
      title: 'Imported Paper',
      maxMarks: 20,
      importSha256: sha,
      questions: [
        { text: 'Q1', marks: 10, expectedAnswer: 'A1', type: 'short_answer' as const },
        { text: 'Q2', marks: 10, expectedAnswer: null, type: 'short_answer' as const },
      ],
    };

    const created = await academicRepo.importQuestionPaper(adminA, baseInput);
    assert.equal(created.title, 'Imported Paper');
    assert.equal(created.questionCount, 2);
    assert.equal(created.totalQuestionMarks, 20);
    assert.equal('importSha256' in created, false);
    assert.equal(await academicRepo.hasImportedPaper(adminA, examA1Id, sha), true);
    assert.equal((await academicRepo.getExam(examA1Id, adminA))!.paperCount, 3);
    const importedQuestions = await academicRepo.listQuestions(created.id, adminA);
    assert.equal(importedQuestions.length, 2);
    assert.deepEqual(importedQuestions.map((q) => q.expectedAnswer), ['A1', null]);

    await assert.rejects(
      academicRepo.importQuestionPaper(adminA, { ...baseInput, title: 'Different Title' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'DUPLICATE_IMPORT',
    );
    assert.equal((await academicRepo.getExam(examA1Id, adminA))!.paperCount, 3);

    const concurrentSha = 'b'.repeat(64);
    const results = await Promise.allSettled([
      academicRepo.importQuestionPaper(adminA, { ...baseInput, title: 'Race A', importSha256: concurrentSha }),
      academicRepo.importQuestionPaper(adminA, { ...baseInput, title: 'Race B', importSha256: concurrentSha }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    assert.equal((await academicRepo.getExam(examA1Id, adminA))!.paperCount, 4);

    const concurrentQuestions = await QuestionModel.countDocuments({
      institutionId: oid(instAId),
      questionPaperId: { $in: await QuestionPaperModel.find({ title: { $in: ['Race A', 'Race B'] } }).select('_id') },
    });
    assert.equal(concurrentQuestions, 2);

    await assert.rejects(
      academicRepo.importQuestionPaper(adminA, {
        ...baseInput,
        title: 'Bad Marks',
        importSha256: 'c'.repeat(64),
        maxMarks: 25,
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 422 && err.code === 'MARKS_MISMATCH',
    );
    assert.equal(await QuestionPaperModel.countDocuments({ title: 'Bad Marks' }), 0);
    assert.equal((await academicRepo.getExam(examA1Id, adminA))!.paperCount, 4);

    await assert.rejects(
      academicRepo.importQuestionPaper(adminB, { ...baseInput, importSha256: 'd'.repeat(64) }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404 && err.code === 'RELATED_RESOURCE_NOT_FOUND',
    );
    assert.equal(await academicRepo.hasImportedPaper(adminB, examA1Id, 'd'.repeat(64)), false);
  });
}
