import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { AuthService } from '../src/auth/auth-service.js';
import { issueAccessToken } from '../src/lib/jwt.js';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { resetRateLimitsForTests } from '../src/middleware/rate-limit.js';
import { FakePasswordService, MemoryAuthRepository } from './support/memory-auth-repository.js';

const validPassword = 'StrongTest!Password2026';

function setup() {
  resetRateLimitsForTests();
  const repository = new MemoryAuthRepository();
  const passwords = new FakePasswordService();
  const authService = new AuthService(repository, passwords);
  const app = createApp({ isDatabaseReady: () => true, authService });
  return { repository, app, authService };
}

async function login(app: ReturnType<typeof createApp>, email: string, password = validPassword) {
  return request(app).post('/api/auth/login').send({ email, password });
}

test('login returns a bearer token; /me derives role and institution from the database user', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const user = repository.seedUser({
    name: 'Teacher A',
    email: 'teacher.a@example.org',
    passwordHash: `test-hash:${validPassword}`,
    role: 'teacher',
    institutionId,
  });

  const loggedIn = await login(app, user.email);
  assert.equal(loggedIn.status, 200);
  assert.equal(loggedIn.body.data.tokenType, 'Bearer');
  assert.equal(loggedIn.body.data.user.role, 'teacher');
  assert.equal(loggedIn.body.data.user.institutionId, institutionId);
  assert.equal('passwordHash' in loggedIn.body.data.user, false);
  assert.equal('tokenVersion' in loggedIn.body.data.user, false);

  const me = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${loggedIn.body.data.accessToken}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.email, user.email);
  assert.equal(me.body.data.user.institutionId, institutionId);
});

test('suspended institutions cannot authenticate institution-owned users', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const user = repository.seedUser({
    name: 'Teacher A', email: 'teacher.a@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });
  repository.institutions.get(institutionId)!.status = 'suspended';

  const loginResponse = await login(app, user.email);
  assert.equal(loginResponse.status, 401);
  assert.equal(loginResponse.body.error.code, 'INVALID_CREDENTIALS');
  const token = await issueAccessToken(user.id, { ver: user.tokenVersion });
  const meResponse = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(meResponse.status, 401);
});

test('unknown users and wrong passwords return the same generic authentication error', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  repository.seedUser({
    name: 'Teacher A', email: 'known@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });

  const wrongPassword = await login(app, 'known@example.org', 'IncorrectPassword!');
  const missingUser = await login(app, 'missing@example.org', 'IncorrectPassword!');
  assert.equal(wrongPassword.status, 401);
  assert.equal(missingUser.status, 401);
  assert.deepEqual(wrongPassword.body.error, missingUser.body.error);
  assert.equal(wrongPassword.body.error.message, 'Invalid email or password');
});

test('missing, malformed, tampered, and expired tokens are rejected', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const user = repository.seedUser({
    name: 'Teacher A', email: 'teacher.a@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });

  assert.equal((await request(app).get('/api/auth/me')).status, 401);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-jwt')).status, 401);

  const valid = await issueAccessToken(user.id, { ver: user.tokenVersion });
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${valid}x`)).status, 401);

  const { SignJWT } = await import('jose');
  const expired = await new SignJWT({ ver: user.tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuer(config.jwtIssuer)
    .setAudience(config.jwtAudience)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(new TextEncoder().encode(config.jwtSecret));
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status, 401);
});

test('logout increments token version and invalidates the current and prior access tokens', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const user = repository.seedUser({
    name: 'Teacher A', email: 'teacher.a@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });
  const token = (await login(app, user.email)).body.data.accessToken as string;

  const logout = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
  assert.equal(logout.status, 200);
  assert.equal(logout.body.data.loggedOut, true);
  assert.equal(repository.users.get(user.id)?.tokenVersion, 1);
  assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status, 401);
});

test('caller-supplied role and institution claims never override database authorization', async () => {
  const { repository, app } = setup();
  const institutionA = repository.seedInstitution('A', 'institution-a');
  const institutionB = repository.seedInstitution('B', 'institution-b');
  const teacher = repository.seedUser({
    name: 'Teacher A', email: 'teacher.a@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId: institutionA,
  });
  const spoofedToken = await issueAccessToken(teacher.id, {
    ver: teacher.tokenVersion,
    role: 'platform_super_admin',
    institutionId: institutionB,
  });

  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${spoofedToken}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.role, 'teacher');
  assert.equal(me.body.data.user.institutionId, institutionA);
});

test('institution admin can register only a teacher in its own institution', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const admin = repository.seedUser({
    name: 'Institution Admin', email: 'admin@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin', institutionId,
  });
  const adminToken = (await login(app, admin.email)).body.data.accessToken as string;

  const created = await request(app).post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'New Teacher', email: 'new.teacher@example.org', password: validPassword });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.user.role, 'teacher');
  assert.equal(created.body.data.user.institutionId, institutionId);
  assert.equal(created.body.data.user.email, 'new.teacher@example.org');

  const injected = await request(app).post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Injected Role', email: 'injected@example.org', password: validPassword,
      role: 'platform_super_admin', institutionId: repository.seedInstitution('B', 'institution-b'),
    });
  assert.equal(injected.status, 400);
  assert.equal(repository.users.size, 2);
});

test('teacher cannot register users or access institution administration', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const teacher = repository.seedUser({
    name: 'Teacher', email: 'teacher@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });
  const token = (await login(app, teacher.email)).body.data.accessToken as string;

  const register = await request(app).post('/api/auth/register')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Another Teacher', email: 'another@example.org', password: validPassword });
  assert.equal(register.status, 403);

  const readUser = await request(app).get(`/api/institution/users/${teacher.id}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(readUser.status, 403);
});

test('cross-institution user lookup is constrained and returns indistinguishable 404', async () => {
  const { repository, app } = setup();
  const institutionA = repository.seedInstitution('A', 'institution-a');
  const institutionB = repository.seedInstitution('B', 'institution-b');
  const adminA = repository.seedUser({
    name: 'Admin A', email: 'admin.a@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin', institutionId: institutionA,
  });
  const teacherB = repository.seedUser({
    name: 'Teacher B', email: 'teacher.b@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId: institutionB,
  });
  const tokenA = (await login(app, adminA.email)).body.data.accessToken as string;

  const response = await request(app).get(`/api/institution/users/${teacherB.id}`)
    .set('Authorization', `Bearer ${tokenA}`)
    .set('X-Institution-ID', institutionB);
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'USER_NOT_FOUND');

  const platformAdmin = repository.seedUser({
    name: 'Platform Admin', email: 'platform@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'platform_super_admin', institutionId: null,
  });
  const platformToken = (await login(app, platformAdmin.email)).body.data.accessToken as string;
  const platformBypass = await request(app).get(`/api/institution/users/${teacherB.id}`)
    .set('Authorization', `Bearer ${platformToken}`)
    .set('X-Institution-ID', institutionB);
  assert.equal(platformBypass.status, 403);

  const { buildTenantUserFilter } = await import('../src/auth/mongoose-auth-repository.js');
  const mongoFilter = buildTenantUserFilter(teacherB.id, institutionA);
  assert.equal(String(mongoFilter._id), teacherB.id);
  assert.equal(String(mongoFilter.institutionId), institutionA);
  assert.deepEqual(mongoFilter.role.$in, ['institution_admin', 'teacher']);
});

test('only platform super admin can provision an institution and first institution admin', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution('Existing', 'existing');
  const platformAdmin = repository.seedUser({
    name: 'Platform Admin', email: 'platform@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'platform_super_admin', institutionId: null,
  });
  const teacher = repository.seedUser({
    name: 'Teacher', email: 'teacher@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });
  const platformToken = (await login(app, platformAdmin.email)).body.data.accessToken as string;
  const teacherToken = (await login(app, teacher.email)).body.data.accessToken as string;

  const denied = await request(app).post('/api/platform/institutions')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ institution: { name: 'New School', slug: 'new-school' }, admin: {
      name: 'New Admin', email: 'new.admin@example.org', password: validPassword,
    } });
  assert.equal(denied.status, 403);

  const created = await request(app).post('/api/platform/institutions')
    .set('Authorization', `Bearer ${platformToken}`)
    .send({ institution: { name: 'New School', slug: 'new-school' }, admin: {
      name: 'New Admin', email: 'new.admin@example.org', password: validPassword,
    } });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.admin.role, 'institution_admin');
  assert.equal(created.body.data.admin.institutionId, created.body.data.institutionId);
  assert.equal(created.body.data.admin.passwordHash, undefined);
});

test('duplicate registration does not disclose existing account details', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const admin = repository.seedUser({
    name: 'Institution Admin', email: 'admin@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin', institutionId,
  });
  repository.seedUser({
    name: 'Existing Teacher', email: 'existing@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'teacher', institutionId,
  });
  const token = (await login(app, admin.email)).body.data.accessToken as string;

  const response = await request(app).post('/api/auth/register')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Duplicate User', email: ' Existing@EXAMPLE.org ', password: validPassword });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'REGISTRATION_FAILED');
  assert.equal(JSON.stringify(response.body).includes('existing@example.org'), false);
});

test('login brute-force limits apply across client IP and email', async () => {
  const { app } = setup();
  let response;
  for (let index = 0; index < 20; index += 1) {
    response = await login(app, `unknown-${index}@example.org`, 'WrongPassword!');
  }
  assert.equal(response?.status, 401);
  const limited = await login(app, 'another@example.org', 'WrongPassword!');
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('no unauthenticated or caller-selected platform super-admin registration exists', async () => {
  const { repository, app } = setup();
  const institutionId = repository.seedInstitution();
  const admin = repository.seedUser({
    name: 'Admin', email: 'admin@example.org', passwordHash: `test-hash:${validPassword}`,
    role: 'institution_admin', institutionId,
  });
  const token = (await login(app, admin.email)).body.data.accessToken as string;

  const unauthenticated = await request(app).post('/api/auth/register').send({
    name: 'Platform', email: 'platform@example.org', password: validPassword,
  });
  assert.equal(unauthenticated.status, 401);

  const attempted = await request(app).post('/api/auth/register').set('Authorization', `Bearer ${token}`).send({
    name: 'Platform', email: 'platform@example.org', password: validPassword, role: 'platform_super_admin',
  });
  assert.equal(attempted.status, 400);
  assert.equal(await repository.hasPlatformSuperAdmin(), false);
});
