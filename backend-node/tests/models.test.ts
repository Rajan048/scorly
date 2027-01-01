import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import { EvaluationJobModel } from '../src/models/evaluation-job.js';
import { InstitutionModel } from '../src/models/institution.js';
import { UserModel } from '../src/models/user.js';

const VALID_BCRYPT_HASH_SHAPE = `$2b$12$${'a'.repeat(53)}`;


test('Node auth collections are isolated and declare unique email/slug indexes', () => {
  assert.equal(UserModel.collection.name, 'node_users');
  assert.equal(InstitutionModel.collection.name, 'institutions');

  const userIndexes = UserModel.schema.indexes();
  assert.ok(userIndexes.some(([keys, options]) => keys.email === 1 && options.unique === true));
  const institutionIndexes = InstitutionModel.schema.indexes();
  assert.ok(institutionIndexes.some(([keys, options]) => keys.slug === 1 && options.unique === true));
});

test('institution-owned roles require an institutionId; platform super admins do not', async () => {
  const missingTenant = new UserModel({
    name: 'Institution Admin',
    email: 'admin@example.org',
    passwordHash: VALID_BCRYPT_HASH_SHAPE,
    role: 'institution_admin',
  });
  await assert.rejects(missingTenant.validate(), /institutionId/);

  const platformAdmin = new UserModel({
    name: 'Platform Admin',
    email: 'platform@example.org',
    passwordHash: VALID_BCRYPT_HASH_SHAPE,
    role: 'platform_super_admin',
  });
  await assert.doesNotReject(platformAdmin.validate());
});

test('User model rejects plaintext stored in passwordHash', async () => {
  const user = new UserModel({
    name: 'Platform Admin',
    email: 'platform@example.org',
    passwordHash: 'plaintext-password',
    role: 'platform_super_admin',
  });
  await assert.rejects(user.validate(), /passwordHash/);
});

test('platform super admins cannot be assigned an institution', async () => {
  const platformAdmin = new UserModel({
    name: 'Platform Admin',
    email: 'platform@example.org',
    passwordHash: VALID_BCRYPT_HASH_SHAPE,
    role: 'platform_super_admin',
    institutionId: '507f1f77bcf86cd799439011',
  });
  await assert.rejects(platformAdmin.validate(), /institutionId/);
});

test('institution slug model validation rejects malformed slugs', async () => {
  const institution = new InstitutionModel({
    name: 'Example School',
    slug: 'Bad Slug',
    createdBy: '507f1f77bcf86cd799439011',
  });
  await assert.rejects(institution.validate(), /slug/);
});

test('evaluation job idempotency is scoped by institution, teacher, and key with lease fields', () => {
  const indexes = EvaluationJobModel.schema.indexes();
  assert.ok(indexes.some(([keys, options]) =>
    keys.institutionId === 1
    && keys.teacherId === 1
    && keys.idempotencyKey === 1
    && options.unique === true,
  ));
  assert.equal(indexes.some(([keys, options]) =>
    keys.institutionId === 1
    && keys.idempotencyKey === 1
    && keys.teacherId === undefined
    && options.unique === true,
  ), false);
  assert.ok(indexes.some(([keys]) => keys.status === 1 && keys.leaseExpiresAt === 1));

  const job = new EvaluationJobModel({
    institutionId: '507f1f77bcf86cd799439011',
    answerSheetId: new Types.ObjectId(),
    examId: new Types.ObjectId(),
    questionPaperId: new Types.ObjectId(),
    teacherId: new Types.ObjectId(),
    idempotencyKey: 'key-1',
    leaseOwner: 'worker-a',
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });
  assert.equal(job.leaseOwner, 'worker-a');
  assert.ok(job.leaseExpiresAt instanceof Date);
});
