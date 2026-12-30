import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueAccessToken, verifyAccessToken } from '../src/lib/jwt.js';


test('JWT infrastructure signs and verifies a subject with configured claims', async () => {
  const token = await issueAccessToken('user-test-id', { role: 'teacher' });
  const payload = await verifyAccessToken(token);

  assert.equal(payload.sub, 'user-test-id');
  assert.equal(payload.role, 'teacher');
  assert.equal(typeof payload.exp, 'number');
});

test('JWT verification rejects tampered tokens and missing subjects', async () => {
  const token = await issueAccessToken('user-test-id');
  await assert.rejects(verifyAccessToken(`${token}tampered`), /invalid or expired/i);
  await assert.rejects(issueAccessToken('   '), /subject/i);
});
