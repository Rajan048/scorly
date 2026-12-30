import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongooseAcademicRepository } from '../src/academic/mongoose-repository.js';
import type { AcademicScope } from '../src/academic/types.js';
import { AppError } from '../src/middleware/app-error.js';
import { ExamModel } from '../src/models/exam.js';
import { InstitutionModel } from '../src/models/institution.js';
import { QuestionPaperModel } from '../src/models/question-paper.js';
import { QuestionModel } from '../src/models/question.js';
import { SubjectModel } from '../src/models/subject.js';

const testMongoUri = process.env.TEST_MONGODB_URI;
const hasReplicaUri = Boolean(testMongoUri);

function assertLocalTestUri(uri: string): void {
  const isLocal = uri.startsWith('mongodb://127.0.0.1:') || uri.startsWith('mongodb://localhost:');
  assert.ok(isLocal, 'Refusing to run integration tests against non-local MongoDB URI');
  assert.equal(uri.startsWith('mongodb+srv://'), false, 'Refusing to touch Atlas SRV URI');
}

if (!hasReplicaUri) {
  test('MongooseAcademicRepository replica-set integration tests skipped when TEST_MONGODB_URI is unset', { skip: 'TEST_MONGODB_URI not set' }, () => {});
} else {
  const uri = testMongoUri!;
  assertLocalTestUri(uri);

  const repository = new MongooseAcademicRepository();
  let instAId = '';
  let instBId = '';
  let adminA: AcademicScope;
  let adminB: AcademicScope;
  let teacherA1: AcademicScope;
  let teacherA2: AcademicScope;

  before(async () => {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      InstitutionModel.init(),
      SubjectModel.init(),
      ExamModel.init(),
      QuestionPaperModel.init(),
      QuestionModel.init(),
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
      QuestionModel.deleteMany({}),
      QuestionPaperModel.deleteMany({}),
      ExamModel.deleteMany({}),
      SubjectModel.deleteMany({}),
      InstitutionModel.deleteMany({}),
    ]);

    const creatorId = new Types.ObjectId();
    const [instA, instB] = await InstitutionModel.create([
      { name: 'Alpha Institute', slug: 'alpha-inst', createdBy: creatorId },
      { name: 'Beta Institute', slug: 'beta-inst', createdBy: creatorId },
    ]);
    instAId = instA!._id.toString();
    instBId = instB!._id.toString();

    adminA = { institutionId: instAId, actorId: new Types.ObjectId().toString(), role: 'institution_admin' };
    adminB = { institutionId: instBId, actorId: new Types.ObjectId().toString(), role: 'institution_admin' };
    teacherA1 = { institutionId: instAId, actorId: new Types.ObjectId().toString(), role: 'teacher' };
    teacherA2 = { institutionId: instAId, actorId: new Types.ObjectId().toString(), role: 'teacher' };
  });

  test('MongoDB unique indexes prevent duplicates within institution and allow across institutions', async () => {
    const subjA = await repository.createSubject(adminA, { name: 'Physics', code: 'PHY101' });
    assert.equal(subjA.institutionId, instAId);

    // Duplicate subject in same institution (case/whitespace variant) hits MongoDB unique index (11000 -> 409)
    await assert.rejects(
      repository.createSubject(adminA, { name: '  physics  ' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'DUPLICATE_RESOURCE',
    );

    // Same subject name in Institution B succeeds
    const subjB = await repository.createSubject(adminB, { name: 'Physics' });
    assert.equal(subjB.institutionId, instBId);

    // Duplicate institution slug hits MongoDB unique index
    await assert.rejects(
      repository.updateInstitution(instAId, { slug: 'beta-inst' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'DUPLICATE_RESOURCE',
    );
  });

  test('MongoDB transactions update counts atomically and roll back on duplicate or marks failures', async () => {
    const subj = await repository.createSubject(adminA, { name: 'Mathematics' });
    const exam = await repository.createExam(teacherA1, { subjectId: subj.id, name: 'Midterm' });

    const subjAfterExam = await repository.getSubject(subj.id, adminA);
    assert.equal(subjAfterExam?.examCount, 1);

    // Subject cannot be deleted while referenced by an exam
    assert.equal(await repository.deleteSubject(subj.id, adminA), 'referenced');

    const paper = await repository.createQuestionPaper(teacherA1, {
      examId: exam.id,
      subjectId: subj.id,
      title: 'Paper A',
      maxMarks: 10,
    });

    // Duplicate paper title in same exam hits MongoDB unique index and rolls back exam.paperCount
    await assert.rejects(
      repository.createQuestionPaper(teacherA1, {
        examId: exam.id,
        subjectId: subj.id,
        title: 'paper a',
        maxMarks: 10,
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'DUPLICATE_RESOURCE',
    );
    const examAfterDupPaper = await repository.getExam(exam.id, adminA);
    assert.equal(examAfterDupPaper?.paperCount, 1);

    // Create Q1 (3.33 marks)
    const q1 = await repository.createQuestion(paper.id, teacherA1, {
      text: 'Define derivative',
      type: 'short_answer',
      marks: 3.33,
      order: 1,
    });
    assert.equal(q1.marks, 3.33);

    // Duplicate order=1 triggers 11000 inside transaction AFTER paper update -> must roll back paper totals!
    await assert.rejects(
      repository.createQuestion(paper.id, teacherA1, {
        text: 'Duplicate order question',
        type: 'short_answer',
        marks: 2,
        order: 1,
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'DUPLICATE_RESOURCE',
    );

    const paperAfterRollback = await repository.getQuestionPaper(paper.id, teacherA1);
    assert.equal(paperAfterRollback?.totalQuestionMarks, 3.33);
    assert.equal(paperAfterRollback?.questionCount, 1);

    // Exceeding maxMarks fails and leaves totals unchanged
    await assert.rejects(
      repository.createQuestion(paper.id, teacherA1, {
        text: 'Too large',
        type: 'essay',
        marks: 7,
        order: 2,
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'QUESTION_MARKS_EXCEED_MAX',
    );
    assert.equal((await repository.getQuestionPaper(paper.id, teacherA1))?.totalQuestionMarks, 3.33);

    // Publishing before exact equality (3.33 != 10) fails
    await assert.rejects(
      repository.updateQuestionPaper(paper.id, teacherA1, { status: 'published' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'PAPER_MARKS_INCOMPLETE',
    );

    // Add Q2 (6.67 marks) -> 3.33 + 6.67 === 10.00 -> publish succeeds
    await repository.createQuestion(paper.id, teacherA1, {
      text: 'Select correct option',
      type: 'multiple_choice',
      marks: 6.67,
      options: ['A', 'B'],
      order: 2,
    });
    const published = await repository.updateQuestionPaper(paper.id, teacherA1, { status: 'published' });
    assert.equal(published?.status, 'published');
    assert.equal(published?.totalQuestionMarks, 10);

    // Admin unpublishes and deletes paper -> cascades questions and decrements exam.paperCount
    await repository.updateQuestionPaper(paper.id, adminA, { status: 'draft' });
    assert.equal(await repository.deleteQuestionPaper(paper.id, adminA), 'deleted');
    assert.equal(await QuestionModel.countDocuments({ questionPaperId: new Types.ObjectId(paper.id) }), 0);
    assert.equal((await repository.getExam(exam.id, adminA))?.paperCount, 0);

    // Delete exam -> decrements subject.examCount
    assert.equal(await repository.deleteExam(exam.id, adminA), 'deleted');
    assert.equal((await repository.getSubject(subj.id, adminA))?.examCount, 0);
  });

  test('real MongoDB queries enforce cross-institution isolation and teacher draft ownership', async () => {
    const subjA = await repository.createSubject(adminA, { name: 'Computer Science' });
    const examA = await repository.createExam(teacherA1, { subjectId: subjA.id, name: 'Draft Exam' });
    const paperA = await repository.createQuestionPaper(teacherA1, {
      examId: examA.id,
      subjectId: subjA.id,
      title: 'Draft Paper',
      maxMarks: 5,
    });
    const qA = await repository.createQuestion(paperA.id, teacherA1, {
      text: 'What is a stack?',
      type: 'short_answer',
      marks: 5,
      order: 1,
    });

    // Cross-institution queries from Institution B see nothing
    assert.equal((await repository.listSubjects(adminB)).length, 0);
    assert.equal(await repository.getSubject(subjA.id, adminB), null);
    assert.equal(await repository.updateSubject(subjA.id, adminB, { name: 'Hacked' }), null);
    assert.equal(await repository.deleteSubject(subjA.id, adminB), 'missing');

    assert.equal((await repository.listExams(adminB)).length, 0);
    assert.equal(await repository.getExam(examA.id, adminB), null);
    await assert.rejects(
      repository.createExam(adminB, { subjectId: subjA.id, name: 'Cross Exam' }),
      (err: unknown) => err instanceof AppError && err.code === 'RELATED_RESOURCE_NOT_FOUND',
    );

    assert.equal((await repository.listQuestionPapers(adminB)).length, 0);
    assert.equal(await repository.getQuestionPaper(paperA.id, adminB), null);
    assert.equal((await repository.listQuestions(paperA.id, adminB)).length, 0);
    assert.equal(await repository.getQuestion(paperA.id, qA.id, adminB), null);

    // Teacher A2 cannot access or modify Teacher A1's draft exam/paper/question
    assert.equal(await repository.getExam(examA.id, teacherA2), null);
    assert.equal(await repository.updateExam(examA.id, teacherA2, { name: 'IDOR' }), null);
    assert.equal(await repository.getQuestionPaper(paperA.id, teacherA2), null);
    assert.equal(await repository.updateQuestion(paperA.id, qA.id, teacherA2, { text: 'IDOR' }), null);

    // Publish paper -> Teacher A1 can read, but cannot modify or delete
    await repository.updateQuestionPaper(paperA.id, teacherA1, { status: 'published' });
    assert.equal((await repository.getQuestionPaper(paperA.id, teacherA1, false))?.status, 'published');
    assert.equal(await repository.getQuestionPaper(paperA.id, teacherA1, true), null);
    assert.equal(await repository.updateQuestionPaper(paperA.id, teacherA1, { status: 'draft' }), null);
    assert.equal(await repository.deleteQuestion(paperA.id, qA.id, teacherA1), 'missing');
  });
}
