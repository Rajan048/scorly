import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { AuthService } from '../src/auth/auth-service.js';
import { MongooseAuthRepository } from '../src/auth/mongoose-auth-repository.js';
import { MongooseOtpRepository } from '../src/auth/mongoose-otp-repository.js';
import { OtpService, verifyOtpHash } from '../src/auth/otp-service.js';
import { BcryptPasswordService } from '../src/auth/password.js';
import { mongooseTransactionRunner } from '../src/auth/transaction.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { ensureModelIndexes } from '../src/db/mongoose.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { InstitutionModel } from '../src/models/institution.js';
import { PasswordResetOtpModel } from '../src/models/password-reset-otp.js';
import { UserModel } from '../src/models/user.js';
import { FakeEmailClient } from './support/memory-otp-repository.js';

const testMongoUri = process.env.TEST_MONGODB_URI;
const INTEGRATION_DB_NAME = 'scorely_node_phase6b_auth_test';
const password = 'StrongTest!Password2026';
const newPassword = 'NewStrong!Password2027';

function assertLocalTestUri(uri: string): void {
  const isLocal = uri.startsWith('mongodb://127.0.0.1:') || uri.startsWith('mongodb://localhost:');
  assert.ok(isLocal, 'Refusing to run integration tests against non-local MongoDB URI');
  assert.equal(uri.startsWith('mongodb+srv://'), false, 'Refusing to touch Atlas SRV URI');
}

if (!testMongoUri) {
  test('Phase 6B Mongoose replica-set integration tests skipped when TEST_MONGODB_URI is unset', { skip: 'TEST_MONGODB_URI not set' }, () => {});
} else {
  assertLocalTestUri(testMongoUri);

  let instAId = '';
  let instBId = '';
  let platformId = '';
  let adminAId = '';
  let teacherA1Id = '';
  let teacherA2Id = '';
  let teacherBId = '';
  let emailClient: FakeEmailClient;

  async function bearer(email: string): Promise<string> {
    const response = await request(app).post('/api/auth/login').send({ email, password });
    assert.equal(response.status, 200, `Login failed for ${email}: ${response.text}`);
    return response.body.data.accessToken as string;
  }

  let app: ReturnType<typeof createApp>;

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
    resetRateLimitsForTests();
    await Promise.all([
      PasswordResetOtpModel.deleteMany({}),
      UserModel.deleteMany({}),
      InstitutionModel.deleteMany({}),
    ]);

    const [instA, instB] = await InstitutionModel.create([
      { name: 'Alpha Academy', slug: 'alpha-academy-6b', createdBy: new Types.ObjectId() },
      { name: 'Beta College', slug: 'beta-college-6b', createdBy: new Types.ObjectId() },
    ]);
    instAId = instA!._id.toString();
    instBId = instB!._id.toString();

    const passwordHash = await new BcryptPasswordService().hash(password);
    const [platform, adminA, teacherA1, teacherA2, teacherB] = await UserModel.create([
      { name: 'Platform Admin', email: 'platform@phase6b.test', passwordHash, role: 'platform_super_admin' },
      { name: 'Admin Alpha', email: 'admin.a@phase6b.test', passwordHash, role: 'institution_admin', institutionId: instA!._id },
      { name: 'Alice Teacher', email: 'alice.a@phase6b.test', passwordHash, role: 'teacher', institutionId: instA!._id },
      { name: 'Bob Teacher', email: 'bob.a@phase6b.test', passwordHash, role: 'teacher', institutionId: instA!._id },
      { name: 'Carol Teacher', email: 'carol.b@phase6b.test', passwordHash, role: 'teacher', institutionId: instB!._id },
    ]);
    platformId = platform!._id.toString();
    adminAId = adminA!._id.toString();
    teacherA1Id = teacherA1!._id.toString();
    teacherA2Id = teacherA2!._id.toString();
    teacherBId = teacherB!._id.toString();

    emailClient = new FakeEmailClient();
    const otpService = new OtpService(
      new MongooseOtpRepository(),
      emailClient,
      { ...config, passwordResetOtpMinResendIntervalSeconds: 0 },
      mongooseTransactionRunner,
    );
    const authService = new AuthService(
      new MongooseAuthRepository(),
      new BcryptPasswordService(),
      otpService,
      mongooseTransactionRunner,
    );
    app = createApp({ isDatabaseReady: () => true, authService });
  });

  test('OTP collection enforces TTL and partial unique active-code indexes', async () => {
    const indexes = await PasswordResetOtpModel.collection.indexes();
    const partialUnique = indexes.find((index) => index.name === 'uniq_active_node_otp_email_purpose');
    assert.ok(partialUnique);
    assert.equal(partialUnique.unique, true);
    assert.deepEqual(partialUnique.partialFilterExpression, { used: 0 });

    const ttl = indexes.find((index) => index.name === 'ttl_node_otp_expires_at');
    assert.ok(ttl);
    assert.equal(ttl.expireAfterSeconds, 0);
  });

  test('forgot-password, verify-otp and reset-password work end-to-end with hashed single-use OTPs', async () => {
    const token = await bearer('alice.a@phase6b.test');
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'alice.a@phase6b.test' });
    assert.equal(forgot.status, 200);
    assert.equal(emailClient.sent.length, 1);
    const otp = emailClient.sent[0]!.otp;

    const stored = await PasswordResetOtpModel.findOne({ email: 'alice.a@phase6b.test' }).select('+otpHash');
    assert.ok(stored);
    assert.notEqual(stored!.otpHash, otp);
    assert.equal(stored!.otpHash.includes(otp), false);
    assert.equal(verifyOtpHash(otp, stored!.otpHash), true);

    const verified = await request(app).post('/api/auth/verify-otp').send({ email: 'alice.a@phase6b.test', otp });
    assert.equal(verified.status, 200);

    const reset = await request(app).post('/api/auth/reset-password')
      .send({ email: 'alice.a@phase6b.test', otp, newPassword });
    assert.equal(reset.status, 200);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'alice.a@phase6b.test', password })).status, 401);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'alice.a@phase6b.test', password: newPassword })).status, 200);

    const replay = await request(app).post('/api/auth/reset-password')
      .send({ email: 'alice.a@phase6b.test', otp, newPassword });
    assert.equal(replay.status, 400);
    assert.equal(replay.body.error.code, 'INVALID_OR_EXPIRED_OTP');
  });

  test('OTP expiry, attempt limits, resend invalidation and delivery failure are enforced', async () => {
    const email = 'alice.a@phase6b.test';
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email })).status, 200);
    const firstOtp = emailClient.sent[0]!.otp;

    // Resend invalidates the previous active code.
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email })).status, 200);
    const secondOtp = emailClient.sent[1]!.otp;
    assert.notEqual(secondOtp, firstOtp);
    assert.equal((await request(app).post('/api/auth/verify-otp').send({ email, otp: firstOtp })).status, 400);
    assert.equal((await request(app).post('/api/auth/verify-otp').send({ email, otp: secondOtp })).status, 200);

    // Expired code is rejected.
    await PasswordResetOtpModel.updateMany({ email, used: 0 }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await request(app).post('/api/auth/reset-password').send({ email, otp: secondOtp, newPassword })).status, 400);

    // Delivery failure invalidates the code issued for the failed send.
    emailClient.deliver = false;
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email })).status, 200);
    assert.equal(await PasswordResetOtpModel.countDocuments({ email, used: 0 }), 0);
    emailClient.deliver = true;

    // Five wrong attempts lock the active OTP.
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email })).status, 200);
    const activeOtp = emailClient.sent[emailClient.sent.length - 1]!.otp;
    const wrongOtp = activeOtp === '000000' ? '111111' : '000000';
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await request(app).post('/api/auth/verify-otp').send({ email, otp: wrongOtp })).status, 400);
    }
    assert.equal((await request(app).post('/api/auth/reset-password').send({ email, otp: activeOtp, newPassword })).status, 400);
  });

  test('concurrent password resets with the same OTP allow exactly one winner', async () => {
    const email = 'alice.a@phase6b.test';
    assert.equal((await request(app).post('/api/auth/forgot-password').send({ email })).status, 200);
    const otp = emailClient.sent[0]!.otp;

    const [first, second] = await Promise.all([
      request(app).post('/api/auth/reset-password').send({ email, otp, newPassword }),
      request(app).post('/api/auth/reset-password').send({ email, otp, newPassword: 'Second!Password2027' }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 400]);
    assert.equal(await UserModel.findById(teacherA1Id).then((user) => user?.tokenVersion), 1);
    assert.equal(await PasswordResetOtpModel.countDocuments({ email, used: 0 }), 0);
  });

  test('change-password atomically updates the hash and invalidates tokens', async () => {
    const token = await bearer('alice.a@phase6b.test');
    assert.equal((await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Wrong!Password123', newPassword })).status, 400);
    assert.equal((await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: password, newPassword })).status, 200);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'alice.a@phase6b.test', password: newPassword })).status, 200);
  });

  test('institution and platform management enforce tenant isolation and transactional session revocation', async () => {
    const adminToken = await bearer('admin.a@phase6b.test');
    const teacherToken = await bearer('alice.a@phase6b.test');
    const platformToken = await bearer('platform@phase6b.test');

    const teachers = await request(app).get('/api/institution/teachers?page=1&pageSize=1')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(teachers.status, 200);
    assert.equal(teachers.body.data.pagination.total, 2);
    assert.equal(teachers.body.data.teachers.length, 1);
    assert.equal(JSON.stringify(teachers.body).includes('passwordHash'), false);

    const search = await request(app).get('/api/institution/teachers?search=bob')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(search.status, 200);
    assert.deepEqual(search.body.data.teachers.map((item: { id: string }) => item.id), [teacherA2Id]);

    const crossTenant = await request(app).patch(`/api/institution/users/${teacherBId}/status`)
      .set('Authorization', `Bearer ${adminToken}`).send({ status: 'disabled' });
    assert.equal(crossTenant.status, 404);

    const disabled = await request(app).patch(`/api/institution/users/${teacherA1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`).send({ status: 'disabled' });
    assert.equal(disabled.status, 200);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${teacherToken}`)).status, 401);

    const suspended = await request(app).patch(`/api/platform/institutions/${instAId}/status`)
      .set('Authorization', `Bearer ${platformToken}`).send({ status: 'suspended' });
    assert.equal(suspended.status, 200);
    assert.equal(suspended.body.data.institution.status, 'suspended');
    assert.equal(await UserModel.findById(adminAId).then((user) => user?.tokenVersion), 1);
    assert.equal(await UserModel.findById(teacherA2Id).then((user) => user?.tokenVersion), 1);
    assert.equal(await UserModel.findById(teacherBId).then((user) => user?.tokenVersion), 0);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${adminToken}`)).status, 401);

    const platformUsers = await request(app).get(`/api/platform/users?institutionId=${instAId}&role=teacher&status=disabled`)
      .set('Authorization', `Bearer ${platformToken}`);
    assert.equal(platformUsers.status, 200);
    assert.deepEqual(platformUsers.body.data.users.map((item: { id: string }) => item.id), [teacherA1Id]);
    assert.equal(platformId.length, 24);
  });
}
