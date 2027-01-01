import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { AuthService } from '../src/auth/auth-service.js';
import { OtpService } from '../src/auth/otp-service.js';
import { createApp } from '../src/app.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';
import { FakeEmailClient, MemoryOtpRepository } from './support/memory-otp-repository.js';

const password = 'StrongTest!Password2026';
const hash = `test-hash:${password}`;

function setup() {
  resetRateLimitsForTests();
  const repository = new MemoryAuthRepository();
  const otpService = new OtpService(
    new MemoryOtpRepository(),
    new FakeEmailClient(),
    undefined,
    async (fn) => fn(undefined),
  );
  const authService = new AuthService(repository, new FakePasswordService(), otpService, async (fn) => fn(undefined));
  const app = createApp({ isDatabaseReady: () => true, authService });
  return { repository, authService, app };
}

async function bearer(app: ReturnType<typeof createApp>, user: { email: string }): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ email: user.email, password });
  assert.equal(response.status, 200);
  return response.body.data.accessToken as string;
}

function seedScenario(repository: MemoryAuthRepository) {
  const institutionA = repository.seedInstitution('Alpha Academy', 'alpha-academy');
  const institutionB = repository.seedInstitution('Beta College', 'beta-college');
  const platformAdmin = repository.seedUser({
    name: 'Platform Admin', email: 'platform@example.org', passwordHash: hash,
    role: 'platform_super_admin', institutionId: null,
  });
  const adminA = repository.seedUser({
    name: 'Admin Alpha', email: 'admin.a@example.org', passwordHash: hash,
    role: 'institution_admin', institutionId: institutionA,
  });
  const adminB = repository.seedUser({
    name: 'Admin Beta', email: 'admin.b@example.org', passwordHash: hash,
    role: 'institution_admin', institutionId: institutionB,
  });
  const teacherA1 = repository.seedUser({
    name: 'Alice Teacher', email: 'alice.a@example.org', passwordHash: hash,
    role: 'teacher', institutionId: institutionA,
  });
  const teacherA2 = repository.seedUser({
    name: 'Bob Teacher', email: 'bob.a@example.org', passwordHash: hash,
    role: 'teacher', institutionId: institutionA,
  });
  const teacherB = repository.seedUser({
    name: 'Carol Teacher', email: 'carol.b@example.org', passwordHash: hash,
    role: 'teacher', institutionId: institutionB,
  });
  return { institutionA, institutionB, platformAdmin, adminA, adminB, teacherA1, teacherA2, teacherB };
}

function assertNoSecrets(body: unknown): void {
  const text = JSON.stringify(body);
  for (const forbidden of ['passwordHash', 'otpHash', 'INTERNAL_SERVICE_SECRET', 'JWT_SECRET', hash]) {
    assert.equal(text.includes(forbidden), false, `Response must not contain ${forbidden}`);
  }
}

test('institution teacher listing supports pagination, search and status filtering within tenant scope', async () => {
  const { repository, app } = setup();
  const { adminA, teacherA1, teacherA2, teacherB, platformAdmin } = seedScenario(repository);
  const adminToken = await bearer(app, adminA);
  const teacherToken = await bearer(app, teacherA1);
  const platformToken = await bearer(app, platformAdmin);

  const all = await request(app).get('/api/institution/teachers').set('Authorization', `Bearer ${adminToken}`);
  assert.equal(all.status, 200);
  assert.equal(all.body.data.pagination.total, 2);
  assert.deepEqual(all.body.data.teachers.map((item: { email: string }) => item.email).sort(), [
    'alice.a@example.org', 'bob.a@example.org',
  ]);
  assertNoSecrets(all.body);

  const firstPage = await request(app).get('/api/institution/teachers?page=1&pageSize=1')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.data.teachers.length, 1);
  assert.deepEqual(firstPage.body.data.pagination, { page: 1, pageSize: 1, total: 2, totalPages: 2 });

  const secondPage = await request(app).get('/api/institution/teachers?page=2&pageSize=1')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(secondPage.status, 200);
  assert.notEqual(secondPage.body.data.teachers[0].id, firstPage.body.data.teachers[0].id);

  const searched = await request(app).get('/api/institution/teachers?search=alice')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(searched.status, 200);
  assert.deepEqual(searched.body.data.teachers.map((item: { email: string }) => item.email), ['alice.a@example.org']);

  repository.users.get(teacherA2.id)!.status = 'disabled';
  const filtered = await request(app).get('/api/institution/teachers?status=disabled')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(filtered.status, 200);
  assert.deepEqual(filtered.body.data.teachers.map((item: { email: string }) => item.email), ['bob.a@example.org']);

  assert.equal((await request(app).get('/api/institution/teachers').set('Authorization', `Bearer ${teacherToken}`)).status, 403);
  assert.equal((await request(app).get('/api/institution/teachers').set('Authorization', `Bearer ${platformToken}`)).status, 403);
  assert.equal((await request(app).get('/api/institution/teachers')).status, 401);
  assert.equal(teacherB.email, 'carol.b@example.org');
});

test('institution admin can disable/enable teachers and revoke sessions only within its own institution', async () => {
  const { repository, app } = setup();
  const { adminA, teacherA1, teacherA2, adminB, teacherB, platformAdmin } = seedScenario(repository);
  const adminToken = await bearer(app, adminA);
  const teacherToken = await bearer(app, teacherA1);

  const disabled = await request(app).patch(`/api/institution/users/${teacherA1.id}/status`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'disabled' });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.data.user.status, 'disabled');
  assert.equal(repository.users.get(teacherA1.id)?.tokenVersion, 1);
  assertNoSecrets(disabled.body);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${teacherToken}`)).status, 401);
  assert.equal((await request(app).post('/api/auth/login').send({ email: teacherA1.email, password })).status, 401);

  const enabled = await request(app).patch(`/api/institution/users/${teacherA1.id}/status`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'active' });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.data.user.status, 'active');
  assert.equal(repository.users.get(teacherA1.id)?.tokenVersion, 2);
  assert.ok(await bearer(app, teacherA1));

  const currentTeacherToken = await bearer(app, teacherA1);
  const revoked = await request(app).post(`/api/institution/users/${teacherA1.id}/revoke-sessions`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.data.revoked, true);
  assert.equal(repository.users.get(teacherA1.id)?.tokenVersion, 3);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${currentTeacherToken}`)).status, 401);

  // Tenant isolation: cross-institution teacher, other admin, and platform admin are invisible.
  for (const target of [teacherB, adminB, platformAdmin]) {
    const statusAttempt = await request(app).patch(`/api/institution/users/${target.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'disabled' });
    assert.equal(statusAttempt.status, 404);
    const revokeAttempt = await request(app).post(`/api/institution/users/${target.id}/revoke-sessions`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(revokeAttempt.status, 404);
  }
  // Self-targeting is forbidden.
  assert.equal((await request(app).patch(`/api/institution/users/${adminA.id}/status`)
    .set('Authorization', `Bearer ${adminToken}`).send({ status: 'disabled' })).status, 400);
  assert.equal((await request(app).post(`/api/institution/users/${adminA.id}/revoke-sessions`)
    .set('Authorization', `Bearer ${adminToken}`)).status, 400);

  assert.equal((await request(app).patch(`/api/institution/users/${teacherA2.id}/status`)
    .set('Authorization', `Bearer ${adminToken}`).send({ status: 'deleted' })).status, 400);
  assert.equal((await request(app).patch('/api/institution/users/not-an-id/status')
    .set('Authorization', `Bearer ${adminToken}`).send({ status: 'active' })).status, 400);
});

test('platform institution listing and suspension revoke all tokens for that institution only', async () => {
  const { repository, app } = setup();
  const { institutionA, institutionB, platformAdmin, adminA, teacherA1, adminB, teacherB } = seedScenario(repository);
  const platformToken = await bearer(app, platformAdmin);
  const adminAToken = await bearer(app, adminA);
  const teacherAToken = await bearer(app, teacherA1);
  const adminBToken = await bearer(app, adminB);
  const teacherBToken = await bearer(app, teacherB);

  const listed = await request(app).get('/api/platform/institutions').set('Authorization', `Bearer ${platformToken}`);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.pagination.total, 2);
  assertNoSecrets(listed.body);

  const searched = await request(app).get('/api/platform/institutions?search=alpha')
    .set('Authorization', `Bearer ${platformToken}`);
  assert.equal(searched.status, 200);
  assert.deepEqual(searched.body.data.institutions.map((item: { id: string }) => item.id), [institutionA]);

  const suspended = await request(app).patch(`/api/platform/institutions/${institutionA}/status`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ status: 'suspended' });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.data.institution.status, 'suspended');
  assertNoSecrets(suspended.body);
  assert.equal(repository.users.get(adminA.id)?.tokenVersion, 1);
  assert.equal(repository.users.get(teacherA1.id)?.tokenVersion, 1);
  assert.equal(repository.users.get(adminB.id)?.tokenVersion, 0);
  assert.equal(repository.users.get(teacherB.id)?.tokenVersion, 0);
  for (const token of [adminAToken, teacherAToken]) {
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);
  }
  for (const token of [adminBToken, teacherBToken]) {
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 200);
  }
  assert.equal((await request(app).post('/api/auth/login').send({ email: teacherA1.email, password })).status, 401);

  const reactivated = await request(app).patch(`/api/platform/institutions/${institutionA}/status`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ status: 'active' });
  assert.equal(reactivated.status, 200);
  assert.equal(reactivated.body.data.institution.status, 'active');
  assert.ok(await bearer(app, teacherA1));

  assert.equal((await request(app).get('/api/platform/institutions?status=suspended')
    .set('Authorization', `Bearer ${platformToken}`)).status, 200);
  assert.equal((await request(app).get('/api/platform/institutions?page=0')
    .set('Authorization', `Bearer ${platformToken}`)).status, 400);
  assert.equal((await request(app).get('/api/platform/institutions?pageSize=101')
    .set('Authorization', `Bearer ${platformToken}`)).status, 400);
  assert.equal((await request(app).get('/api/platform/institutions?unknown=1')
    .set('Authorization', `Bearer ${platformToken}`)).status, 400);
  const activeAdminToken = await bearer(app, adminA);
  assert.equal((await request(app).patch(`/api/platform/institutions/${institutionB}/status`)
    .set('Authorization', `Bearer ${activeAdminToken}`).send({ status: 'suspended' })).status, 403);
});

test('platform user listing, status updates and session revocation enforce RBAC and invalidates tokens', async () => {
  const { repository, app } = setup();
  const { institutionA, platformAdmin, adminA, teacherA1, teacherA2 } = seedScenario(repository);
  const platformToken = await bearer(app, platformAdmin);
  const disabledTeacherToken = await bearer(app, teacherA1);
  const teacherToken = await bearer(app, teacherA2);
  const adminToken = await bearer(app, adminA);

  const all = await request(app).get('/api/platform/users?page=1&pageSize=2')
    .set('Authorization', `Bearer ${platformToken}`);
  assert.equal(all.status, 200);
  assert.equal(all.body.data.users.length, 2);
  assert.equal(all.body.data.pagination.total, 6);
  assert.equal(all.body.data.pagination.totalPages, 3);
  assertNoSecrets(all.body);

  const filtered = await request(app).get(
    `/api/platform/users?institutionId=${institutionA}&role=teacher&status=active&search=alice`,
  ).set('Authorization', `Bearer ${platformToken}`);
  assert.equal(filtered.status, 200);
  assert.deepEqual(filtered.body.data.users.map((item: { email: string }) => item.email), ['alice.a@example.org']);

  const disabled = await request(app).patch(`/api/platform/users/${teacherA1.id}/status`)
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ status: 'disabled' });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.data.user.status, 'disabled');
  assert.equal(repository.users.get(teacherA1.id)?.tokenVersion, 1);
  assertNoSecrets(disabled.body);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${disabledTeacherToken}`)).status, 401);

  const revoked = await request(app).post(`/api/platform/users/${teacherA2.id}/revoke-sessions`)
    .set('Authorization', `Bearer ${platformToken}`);
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.data.revoked, true);
  assert.equal(repository.users.get(teacherA2.id)?.tokenVersion, 1);

  assert.equal((await request(app).patch(`/api/platform/users/${platformAdmin.id}/status`)
    .set('Authorization', `Bearer ${platformToken}`).send({ status: 'disabled' })).status, 400);
  assert.equal((await request(app).post(`/api/platform/users/${platformAdmin.id}/revoke-sessions`)
    .set('Authorization', `Bearer ${platformToken}`)).status, 400);
  assert.equal((await request(app).get('/api/platform/users')
    .set('Authorization', `Bearer ${adminToken}`)).status, 403);
  const freshTeacherToken = await bearer(app, teacherA2);
  assert.equal((await request(app).get('/api/platform/users')
    .set('Authorization', `Bearer ${freshTeacherToken}`)).status, 403);
  assert.equal((await request(app).get('/api/platform/users')).status, 401);
  assert.equal((await request(app).patch(`/api/platform/users/${teacherA2.id}/status`)
    .set('Authorization', `Bearer ${platformToken}`).send({ status: 'invalid' })).status, 400);
  assert.equal((await request(app).get('/api/platform/users?institutionId=bad')
    .set('Authorization', `Bearer ${platformToken}`)).status, 400);
});
