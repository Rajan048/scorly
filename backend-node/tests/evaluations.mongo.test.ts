import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongooseAnswerSheetRepository } from '../src/answer-sheets/mongoose-repository.js';
import {
  LEGACY_EVALUATION_JOB_IDEMPOTENCY_INDEX,
  ensureModelIndexes,
} from '../src/db/mongoose.js';
import { MongooseEvaluationRepository } from '../src/evaluations/mongoose-repository.js';
import type { EvaluationContext, EvaluationScope } from '../src/evaluations/types.js';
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
const INTEGRATION_DB_NAME = 'scorely_node_phase6a_eval_test';

function assertLocalTestUri(uri: string): void {
  const isLocal = uri.startsWith('mongodb://127.0.0.1:') || uri.startsWith('mongodb://localhost:');
  assert.ok(isLocal, 'Refusing to run integration tests against non-local MongoDB URI');
  assert.equal(uri.startsWith('mongodb+srv://'), false, 'Refusing to touch Atlas SRV URI');
}

if (!testMongoUri) {
  test('Phase 6A Mongoose replica-set integration tests skipped when TEST_MONGODB_URI is unset', { skip: 'TEST_MONGODB_URI not set' }, () => {});
} else {
  assertLocalTestUri(testMongoUri);

  const sheetRepo = new MongooseAnswerSheetRepository();
  const evalRepo = new MongooseEvaluationRepository();
  let instAId = '';
  let instBId = '';
  let teacherA1Id = '';
  let teacherA2Id = '';
  let subjectId = '';
  let examId = '';
  let paperId = '';
  let questionId = '';
  let sheetA1Id = '';
  let sheetA2Id = '';
  let contextA1: EvaluationContext;
  let contextA2: EvaluationContext;

  before(async () => {
    await mongoose.connect(testMongoUri, { dbName: INTEGRATION_DB_NAME, serverSelectionTimeoutMS: 5000 });
    await ensureModelIndexes();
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
      { name: 'Alpha Institute', slug: 'alpha-inst-6a', createdBy: creatorId },
      { name: 'Beta Institute', slug: 'beta-inst-6a', createdBy: creatorId },
    ]);
    instAId = instA!._id.toString();
    instBId = instB!._id.toString();

    const hash = `$2b$12$${'a'.repeat(53)}`;
    const [teacherA1, teacherA2] = await UserModel.create([
      { name: 'Teacher A1', email: 'a1@phase6a.test', passwordHash: hash, role: 'teacher', institutionId: instA!._id },
      { name: 'Teacher A2', email: 'a2@phase6a.test', passwordHash: hash, role: 'teacher', institutionId: instA!._id },
    ]);
    teacherA1Id = teacherA1!._id.toString();
    teacherA2Id = teacherA2!._id.toString();

    const subject = await SubjectModel.create({
      institutionId: instA!._id,
      name: 'Physics',
      normalizedName: 'physics',
      createdBy: teacherA1!._id,
    });
    subjectId = subject._id.toString();
    const exam = await ExamModel.create({
      institutionId: instA!._id,
      subjectId: subject._id,
      name: 'Midterm',
      normalizedName: 'midterm',
      status: 'published',
      createdBy: teacherA1!._id,
    });
    examId = exam._id.toString();
    const paper = await QuestionPaperModel.create({
      institutionId: instA!._id,
      examId: exam._id,
      subjectId: subject._id,
      title: 'Paper A',
      normalizedTitle: 'paper a',
      maxMarks: 10,
      status: 'published',
      createdBy: teacherA1!._id,
    });
    paperId = paper._id.toString();
    const question = await QuestionModel.create({
      institutionId: instA!._id,
      questionPaperId: paper._id,
      text: 'Explain motion.',
      type: 'short_answer',
      marks: 10,
      expectedAnswer: 'Reference answer',
      order: 1,
      createdBy: teacherA1!._id,
    });
    questionId = question._id.toString();

    const makeSheet = async (teacherId: string, publicId: string, sha256: string): Promise<string> => {
      const sheet = await AnswerSheetModel.create({
        institutionId: instA!._id,
        examId: exam._id,
        questionPaperId: paper._id,
        subjectId: subject._id,
        teacherId: new Types.ObjectId(teacherId),
        studentName: `Student ${publicId}`,
        submissionStatus: 'uploaded',
        processingError: null,
        storage: {
          provider: 'cloudinary',
          publicId,
          assetId: null,
          resourceType: 'raw',
          format: 'pdf',
          bytes: 10,
          deliveryType: 'authenticated',
          originalFilename: 'sheet.pdf',
          safeFilename: 'sheet_1.pdf',
          mimeType: 'application/pdf',
          sha256,
        },
      });
      return sheet._id.toString();
    };
    sheetA1Id = await makeSheet(teacherA1Id, 'phase6a/sheet-a1', 'a'.repeat(64));
    sheetA2Id = await makeSheet(teacherA2Id, 'phase6a/sheet-a2', 'b'.repeat(64));

    contextA1 = {
      institutionId: instAId,
      answerSheetId: sheetA1Id,
      examId,
      questionPaperId: paperId,
      teacherId: teacherA1Id,
      studentName: 'Student a1',
      studentRoll: null,
      storage: { publicId: 'phase6a/sheet-a1', resourceType: 'raw', deliveryType: 'authenticated', format: 'pdf' },
      questions: [{ id: questionId, order: 1, text: 'Explain motion.', marks: 10, expectedAnswer: 'Reference answer' }],
    };
    contextA2 = { ...contextA1, answerSheetId: sheetA2Id, teacherId: teacherA2Id, storage: { ...contextA1.storage, publicId: 'phase6a/sheet-a2' } };
  });

  test('ensureModelIndexes creates teacher-scoped idempotency index and removes the legacy institution-only index', async () => {
    await EvaluationJobModel.collection.dropIndex('uniq_node_eval_job_tenant_teacher_idempotency');
    await EvaluationJobModel.collection.createIndex(
      { institutionId: 1, idempotencyKey: 1 },
      { unique: true, name: LEGACY_EVALUATION_JOB_IDEMPOTENCY_INDEX, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
    );

    await ensureModelIndexes();

    const indexes = await EvaluationJobModel.collection.indexes();
    assert.equal(indexes.some((index) => index.name === LEGACY_EVALUATION_JOB_IDEMPOTENCY_INDEX), false);
    assert.ok(indexes.some((index) =>
      index.name === 'uniq_node_eval_job_tenant_teacher_idempotency'
      && index.unique === true
      && index.key.institutionId === 1
      && index.key.teacherId === 1
      && index.key.idempotencyKey === 1,
    ));
  });

  test('idempotency keys are isolated per teacher and institution at the repository and index layers', async () => {
    const scopeA1: EvaluationScope = { institutionId: instAId, actorId: teacherA1Id, role: 'teacher' };
    const scopeA2: EvaluationScope = { institutionId: instAId, actorId: teacherA2Id, role: 'teacher' };
    const scopeB: EvaluationScope = { institutionId: instBId, actorId: teacherA2Id, role: 'institution_admin' };

    const first = await evalRepo.createOrReuseJob(scopeA1, contextA1, { idempotencyKey: 'shared-key', maxAttempts: 3 });
    const second = await evalRepo.createOrReuseJob(scopeA2, contextA2, { idempotencyKey: 'shared-key', maxAttempts: 3 });
    assert.equal(first.created, true);
    assert.equal(second.created, true);
    assert.notEqual(first.job.id, second.job.id);
    assert.equal(second.job.teacherId, teacherA2Id);

    const crossTenant = await evalRepo.createOrReuseJob(
      scopeB,
      { ...contextA2, institutionId: instBId, teacherId: teacherA2Id },
      { idempotencyKey: 'shared-key', maxAttempts: 3 },
    );
    assert.equal(crossTenant.created, true);
    assert.notEqual(crossTenant.job.id, first.job.id);
    assert.notEqual(crossTenant.job.id, second.job.id);

    await assert.rejects(
      EvaluationJobModel.create({
        institutionId: new Types.ObjectId(instAId),
        answerSheetId: new Types.ObjectId(),
        examId: new Types.ObjectId(examId),
        questionPaperId: new Types.ObjectId(paperId),
        teacherId: new Types.ObjectId(teacherA1Id),
        idempotencyKey: 'shared-key',
      }),
      (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000,
    );
  });

  test('claimJobForProcessing is atomic across workers and only recovers expired leases', async () => {
    const scope: EvaluationScope = { institutionId: instAId, actorId: teacherA1Id, role: 'teacher' };
    const { job } = await evalRepo.createOrReuseJob(scope, contextA1, { idempotencyKey: null, maxAttempts: 3 });

    const claims = await Promise.all([
      evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-A', leaseDurationMs: 60_000 }),
      evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-B', leaseDurationMs: 60_000 }),
    ]);
    const winners = claims.filter((claim) => claim !== null);
    assert.equal(winners.length, 1);
    assert.ok(winners[0]!.leaseOwner);
    assert.ok(winners[0]!.leaseExpiresAt instanceof Date);
    assert.equal((await AnswerSheetModel.findById(sheetA1Id))?.submissionStatus, 'processing');

    const loser = winners[0]!.leaseOwner === 'worker-A' ? 'worker-B' : 'worker-A';
    assert.equal(await evalRepo.claimJobForProcessing({
      jobId: job.id,
      allowProcessingRecovery: true,
      leaseOwner: loser,
      leaseDurationMs: 60_000,
    }), null);
    assert.equal((await evalRepo.listRecoverableJobs()).length, 0);

    await EvaluationJobModel.updateOne(
      { _id: job.id },
      { $set: { leaseExpiresAt: new Date(Date.now() - 1000) } },
    );
    assert.equal((await evalRepo.listRecoverableJobs()).length, 1);
    const recovered = await evalRepo.claimJobForProcessing({
      jobId: job.id,
      allowProcessingRecovery: true,
      leaseOwner: loser,
      leaseDurationMs: 60_000,
    });
    assert.equal(recovered?.leaseOwner, loser);
    assert.equal(recovered?.attemptCount, 2);
  });

  test('answer sheet deletion blocks processing jobs and removes dependent jobs and results', async () => {
    const scope: EvaluationScope = { institutionId: instAId, actorId: teacherA1Id, role: 'teacher' };
    const { job } = await evalRepo.createOrReuseJob(scope, contextA1, { idempotencyKey: null, maxAttempts: 3 });

    await assert.rejects(
      sheetRepo.delete(sheetA1Id, scope),
      (error: unknown) => error instanceof AppError && error.code === 'ANSWER_SHEET_PROCESSING',
    );

    await evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-A', leaseDurationMs: 60_000 });

    await assert.rejects(
      sheetRepo.delete(sheetA1Id, scope),
      (error: unknown) => error instanceof AppError && error.code === 'ANSWER_SHEET_PROCESSING',
    );
    assert.notEqual(await AnswerSheetModel.exists({ _id: sheetA1Id }), null);
    assert.notEqual(await EvaluationJobModel.exists({ _id: job.id }), null);

    await EvaluationJobModel.updateOne(
      { _id: job.id },
      { $set: { status: 'completed', leaseOwner: null, leaseExpiresAt: null } },
    );
    await evalRepo.completeJobAndPersistResult({
      jobId: job.id,
      context: contextA1,
      questionResults: [{ questionId: questionId, order: 1, maxMarks: 10, marksObtained: 8, similarityScore: 0.8, extractedAnswer: 'answer' }],
      totalMarksObtained: 8,
      maxTotalMarks: 10,
      attemptCount: 1,
      durationMs: 10,
      leaseOwner: null,
    });
    assert.equal(await EvaluationResultModel.countDocuments({ answerSheetId: sheetA1Id }), 1);

    const deleted = await sheetRepo.delete(sheetA1Id, scope);
    assert.equal(deleted?.id, sheetA1Id);
    assert.equal(await AnswerSheetModel.exists({ _id: sheetA1Id }), null);
    assert.equal(await EvaluationJobModel.countDocuments({ answerSheetId: sheetA1Id }), 0);
    assert.equal(await EvaluationResultModel.countDocuments({ answerSheetId: sheetA1Id }), 0);
  });

  test('retry persistence refreshes the existing result and rejects stale lease owners', async () => {
    const scope: EvaluationScope = { institutionId: instAId, actorId: teacherA1Id, role: 'teacher' };
    const { job } = await evalRepo.createOrReuseJob(scope, contextA1, { idempotencyKey: null, maxAttempts: 3 });
    const claim = (await evalRepo.claimJobForProcessing({ jobId: job.id, leaseOwner: 'worker-A', leaseDurationMs: 60_000 }))!;
    const base = {
      jobId: job.id,
      context: contextA1,
      questionResults: [{ questionId: questionId, order: 1, maxMarks: 10, marksObtained: 3, similarityScore: 0.3, extractedAnswer: 'partial' }],
      totalMarksObtained: 3,
      maxTotalMarks: 10,
      attemptCount: claim.attemptCount,
      durationMs: 10,
    };
    const firstResult = await evalRepo.completeJobAndPersistResult({ ...base, leaseOwner: 'worker-A' });

    await EvaluationJobModel.updateOne(
      { _id: job.id },
      { $set: { status: 'processing', completedAt: null, leaseExpiresAt: new Date(Date.now() - 1000) } },
    );
    const retryClaim = (await evalRepo.claimJobForProcessing({
      jobId: job.id,
      allowProcessingRecovery: true,
      leaseOwner: 'worker-B',
      leaseDurationMs: 60_000,
    }))!;
    assert.equal(retryClaim.attemptCount, 2);

    await assert.rejects(
      evalRepo.completeJobAndPersistResult({ ...base, attemptCount: 2, leaseOwner: 'worker-A' }),
      (error: unknown) => error instanceof AppError && error.code === 'EVALUATION_LEASE_LOST',
    );

    const refreshed = await evalRepo.completeJobAndPersistResult({
      jobId: job.id,
      context: contextA1,
      questionResults: [{ questionId: questionId, order: 1, maxMarks: 10, marksObtained: 9, similarityScore: 0.9, extractedAnswer: 'correct' }],
      totalMarksObtained: 9,
      maxTotalMarks: 10,
      attemptCount: retryClaim.attemptCount,
      durationMs: 25,
      leaseOwner: 'worker-B',
    });

    assert.equal(await EvaluationResultModel.countDocuments({ answerSheetId: sheetA1Id }), 1);
    assert.equal(refreshed.id, firstResult.id);
    assert.equal(refreshed.totalMarksObtained, 9);
    assert.equal(refreshed.processingMetadata.attemptCount, 2);
    assert.equal(refreshed.processingMetadata.durationMs, 25);
  });
}
