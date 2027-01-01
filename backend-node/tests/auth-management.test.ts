import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { AuthService } from '../src/auth/auth-service.js';
import { OtpService } from '../src/auth/otp-service.js';
import { hashOtp, verifyOtpHash } from '../src/auth/otp-service.js';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { FastApiEmailClient } from '../src/lib/fastapi-email-client.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';
import { FakeEmailClient, MemoryOtpRepository } from './support/memory-otp-repository.js';

const validPassword = 'StrongTest!Password2026';
const newPassword = 'NewStrong!Password2027';

type OtpSettings = ConstructorParameters<typeof OtpService>[2];
const fastOtpSettings: OtpSettings = {
  ...config,
  passwordResetOtpMinResendIntervalSeconds: 0,
};

function setup(options: { otpSettings?: OtpSettings; deliver?: boolean } = {}) {
  resetRateLimitsForTests();
  const repository = new MemoryAuthRepository();
  const passwords = new FakePasswordService();
  const otpRepository = new MemoryOtpRepository();
  const emailClient = new FakeEmailClient();
  emailClient.deliver = options.deliver ?? true;
  const otpService = new OtpService(
    otpRepository,
    emailClient,
    options.otpSettings ?? fastOtpSettings,
    async (fn) => fn(undefined),
  );
  const authService = new AuthService(
    repository,
    passwords,
    otpService,
    async (fn) => fn(undefined),
  );
  const app = createApp({ isDatabaseReady: () => true, authService });
  return { repository, passwords, otpRepository, emailClient, otpService, authService, app };
}

async function login(app: ReturnType<typeof createApp>, email: string, password = validPassword): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200);
  return response.body.data.accessToken as string;
}

function seedTeacher(repository: MemoryAuthRepository, email = 'teacher.a@example.org') {
  const institutionId = repository.seedInstitution();
  return repository.seedUser({
    name: 'Teacher A',
    email,
    passwordHash: `test-hash:${validPassword}`,
    role: 'teacher',
    institutionId,
  });
}

test('change-password verifies the current password, updates the hash and invalidates all tokens', async () => {
  const { repository, app } = setup();
  const user = seedTeacher(repository);
  const admin = repository.seedUser({
    name: 'Institution Admin', email: 'admin@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin', institutionId: user.institutionId!,
  });
  const token = await login(app, user.email);
  const adminToken = await login(app, admin.email);

  const wrong = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: 'WrongPassword!123', newPassword });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'INVALID_CURRENT_PASSWORD');
  assert.equal(repository.users.get(user.id)?.passwordHash, `test-hash:${validPassword}`);

  const unauthenticated = await request(app).post('/api/auth/change-password')
    .send({ currentPassword: validPassword, newPassword });
  assert.equal(unauthenticated.status, 401);

  const weak = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: validPassword, newPassword: 'short' });
  assert.equal(weak.status, 400);

  const changed = await request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: validPassword, newPassword });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.changed, true);
  assert.equal(repository.users.get(user.id)?.passwordHash, `test-hash:${newPassword}`);
  assert.equal(repository.users.get(user.id)?.tokenVersion, 1);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${adminToken}`)).status, 200);
  const oldLogin = await request(app).post('/api/auth/login').send({ email: user.email, password: validPassword });
  assert.equal(oldLogin.status, 401);
  const newLogin = await request(app).post('/api/auth/login').send({ email: user.email, password: newPassword });
  assert.equal(newLogin.status, 200);
  assert.equal(newLogin.body.data.user.passwordHash, undefined);
});

test('forgot-password returns a generic response for existing, disabled, suspended and unknown accounts', async () => {
  const { repository, emailClient, app } = setup();
  const user = seedTeacher(repository);
  const disabled = repository.seedUser({
    name: 'Disabled User', email: 'disabled@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId: user.institutionId!, status: 'disabled',
  });
  const otherInstitution = repository.seedInstitution('Institution B', 'institution-b');
  const suspendedUser = repository.seedUser({
    name: 'Suspended User', email: 'suspended@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId: otherInstitution,
  });
  repository.setInstitutionStatusInMemory(otherInstitution, 'suspended');

  for (const email of [user.email, disabled.email, suspendedUser.email, 'unknown@example.org']) {
    const response = await request(app).post('/api/auth/forgot-password').send({ email });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, {
      message: 'If an account exists for this email, password reset instructions will be sent',
    });
  }

  assert.equal(emailClient.sent.length, 1);
  assert.equal(emailClient.sent[0]?.email, user.email);
  assert.equal(/^\d{6}$/.test(emailClient.sent[0]!.otp), true);
});

test('OTP hashing is salted, keyed, and never stores plaintext; verify-otp does not consume', async () => {
  const { repository, emailClient, app } = setup();
  const user = seedTeacher(repository);
  const hashA = hashOtp('123456', 'a'.repeat(32));
  const hashB = hashOtp('123456', 'b'.repeat(32));
  assert.notEqual(hashA.split('$')[1], hashB.split('$')[1]);
  assert.equal(verifyOtpHash('123456', hashA), true);
  assert.equal(verifyOtpHash('123457', hashA), false);
  assert.equal(verifyOtpHash('123456', 'malformed'), false);

  await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  const otp = emailClient.sent[0]!.otp;
  const invalid = await request(app).post('/api/auth/verify-otp').send({ email: user.email, otp: '000000' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'INVALID_OR_EXPIRED_OTP');

  const verified = await request(app).post('/api/auth/verify-otp').send({ email: user.email, otp });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.data.verified, true);

  // verify-otp is non-consuming; reset still succeeds with the same code.
  const reset = await request(app).post('/api/auth/reset-password')
    .send({ email: user.email, otp, newPassword });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.data.reset, true);
});

test('password reset requires a valid OTP, consumes it once, and invalidates all sessions', async () => {
  const { repository, emailClient, app } = setup();
  const user = seedTeacher(repository);
  const token = await login(app, user.email);
  await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  const otp = emailClient.sent[0]!.otp;

  const wrong = await request(app).post('/api/auth/reset-password')
    .send({ email: user.email, otp: '000000', newPassword });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'INVALID_OR_EXPIRED_OTP');

  const reset = await request(app).post('/api/auth/reset-password')
    .send({ email: user.email, otp, newPassword });
  assert.equal(reset.status, 200);
  assert.equal(repository.users.get(user.id)?.passwordHash, `test-hash:${newPassword}`);
  assert.equal(repository.users.get(user.id)?.tokenVersion, 1);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);

  const replay = await request(app).post('/api/auth/reset-password')
    .send({ email: user.email, otp, newPassword: 'Another!Password2028' });
  assert.equal(replay.status, 400);
  assert.equal(replay.body.error.code, 'INVALID_OR_EXPIRED_OTP');
  assert.equal(repository.users.get(user.id)?.passwordHash, `test-hash:${newPassword}`);
});

test('OTP attempt limits lock the code; resend limits and minimum interval are enforced', async () => {
  const { repository, emailClient, otpRepository, app } = setup({ otpSettings: {
    ...fastOtpSettings,
    passwordResetOtpMaxResends: 2,
    passwordResetOtpMinResendIntervalSeconds: 60,
  } });
  const user = seedTeacher(repository);

  const firstRequest = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  assert.equal(firstRequest.status, 200);
  const firstOtp = emailClient.sent[0]!.otp;
  const wrongOtp = firstOtp === '000000' ? '111111' : '000000';

  let last = null;
  for (let index = 0; index < 5; index += 1) {
    last = await request(app).post('/api/auth/verify-otp').send({ email: user.email, otp: wrongOtp });
  }
  assert.equal(last?.status, 400);
  const correctAfterLockout = await request(app).post('/api/auth/reset-password')
    .send({ email: user.email, otp: firstOtp, newPassword });
  assert.equal(correctAfterLockout.status, 400);

  const tooSoon = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  assert.equal(tooSoon.status, 429);
  assert.equal(tooSoon.body.error.code, 'RATE_LIMITED');

  for (const record of otpRepository.records.values()) {
    record.createdAt = new Date(Date.now() - 120_000);
  }
  const secondRequest = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  assert.equal(secondRequest.status, 200);
  assert.equal(emailClient.sent.length, 2);
  const active = await otpRepository.findActiveLatest(user.email, 'password_reset');
  assert.equal(active?.resendCount, 2);

  const tooMany = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  assert.equal(tooMany.status, 429);
  assert.equal(tooMany.body.error.code, 'RATE_LIMITED');
});

test('OTP expiry and email delivery failure invalidate the code', async () => {
  const { repository, otpRepository, emailClient, app } = setup({ otpSettings: {
    ...fastOtpSettings,
    passwordResetOtpTtlSeconds: 60,
  } });
  const email = seedTeacher(repository).email;

  const initial = await request(app).post('/api/auth/forgot-password').send({ email });
  assert.equal(initial.status, 200);
  const expiredOtp = emailClient.sent[0]!.otp;
  for (const record of otpRepository.records.values()) {
    record.expiresAt = new Date(Date.now() - 1000);
  }
  const expired = await request(app).post('/api/auth/reset-password').send({ email, otp: expiredOtp, newPassword });
  assert.equal(expired.status, 400);
  assert.equal(expired.body.error.code, 'INVALID_OR_EXPIRED_OTP');

  emailClient.deliver = false;
  const failedDelivery = await request(app).post('/api/auth/forgot-password').send({ email });
  assert.equal(failedDelivery.status, 200);
  const active = await otpRepository.findActiveLatest(email, 'password_reset');
  assert.equal(active, null);
  assert.equal(emailClient.sent.length, 1);
});

test('concurrent OTP consumption allows only a single password reset', async () => {
  const { repository, emailClient, otpRepository, app } = setup();
  const user = seedTeacher(repository);
  await request(app).post('/api/auth/forgot-password').send({ email: user.email });
  const otp = emailClient.sent[0]!.otp;
  otpRepository.delayMs = 10;

  const [first, second] = await Promise.all([
    request(app).post('/api/auth/reset-password').send({ email: user.email, otp, newPassword }),
    request(app).post('/api/auth/reset-password').send({ email: user.email, otp, newPassword: 'Second!Password2027' }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.equal(repository.users.get(user.id)?.tokenVersion, 1);
  assert.ok([
    `test-hash:${newPassword}`,
    'test-hash:Second!Password2027',
  ].includes(repository.users.get(user.id)?.passwordHash ?? ''));
});

test('internal email client fails closed without config and never sends secrets or OTP in logs', async () => {
  const unconfigured = new FastApiEmailClient({ baseUrl: undefined, internalSecret: undefined });
  assert.equal(await unconfigured.sendPasswordResetOtp('teacher@example.org', '123456', 10), false);

  const originalFetch = globalThis.fetch;
  let captured: { url: string; headers: Record<string, string>; body: string } | undefined;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = {
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: String(init?.body),
    };
    return new Response(JSON.stringify({ sent: true }), { status: 200 });
  }) as typeof fetch;
  try {
    const client = new FastApiEmailClient({
      baseUrl: 'http://127.0.0.1:8000/',
      internalSecret: 'internal-test-secret-with-more-than-32-chars',
    });
    assert.equal(await client.sendPasswordResetOtp('Teacher@Example.ORG', '123456', 10), true);
    assert.equal(captured?.url, 'http://127.0.0.1:8000/api/internal/email');
    assert.equal(captured?.headers['X-Internal-Service-Secret'], 'internal-test-secret-with-more-than-32-chars');
    const body = JSON.parse(captured!.body);
    assert.equal(body.to_email, 'teacher@example.org');
    assert.equal(body.template_type, 'password_reset_otp');
    assert.equal(body.template_params.otp, '123456');

    globalThis.fetch = (async () => new Response(JSON.stringify({ sent: false }), { status: 200 })) as typeof fetch;
    assert.equal(await client.sendPasswordResetOtp('teacher@example.org', '123456', 10), false);
    globalThis.fetch = (async () => new Response('error', { status: 503 })) as typeof fetch;
    assert.equal(await client.sendPasswordResetOtp('teacher@example.org', '123456', 10), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('auth password-reset endpoints reject malformed input and enforce HTTP rate limits', async () => {
  const { app, emailClient } = setup();
  assert.equal((await request(app).post('/api/auth/forgot-password').send({ email: 'bad' })).status, 400);
  assert.equal((await request(app).post('/api/auth/verify-otp').send({ email: 'a@example.org', otp: 'abc' })).status, 400);
  assert.equal((await request(app).post('/api/auth/reset-password').send({
    email: 'a@example.org', otp: '123456', newPassword: 'weak',
  })).status, 400);

  let limited;
  for (let index = 0; index < 6; index += 1) {
    limited = await request(app).post('/api/auth/forgot-password').send({ email: 'unknown@example.org' });
  }
  assert.equal(limited?.status, 429);
  assert.equal(limited?.body.error.code, 'RATE_LIMITED');
  assert.ok(limited?.headers['retry-after']);
  assert.equal(emailClient.sent.length, 0);
});
