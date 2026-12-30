import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';


test('liveness does not depend on MongoDB and returns the standard envelope', async () => {
  const app = createApp({ isDatabaseReady: () => false });
  const response = await request(app).get('/health');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    success: true,
    data: { status: 'ok' },
    requestId: response.headers['x-request-id'],
  });
  assert.ok(response.headers['x-request-id']);
  assert.equal(response.headers['x-powered-by'], undefined);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
});

test('readiness is 503 while disconnected and succeeds when connected', async () => {
  let connected = false;
  const app = createApp({ isDatabaseReady: () => connected });

  const notReady = await request(app).get('/ready');
  assert.equal(notReady.status, 503);
  assert.deepEqual(notReady.body, {
    success: false,
    error: { code: 'SERVICE_NOT_READY', message: 'Service is not ready' },
    requestId: notReady.headers['x-request-id'],
  });

  connected = true;
  const ready = await request(app).get('/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.body.data.status, 'ready');
});

test('unknown paths use the consistent 404 envelope', async () => {
  const response = await request(createApp({ isDatabaseReady: () => true })).get('/missing');
  assert.equal(response.status, 404);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'NOT_FOUND');
  assert.equal(response.body.requestId, response.headers['x-request-id']);
});

test('CORS reflects only explicitly configured origins', async () => {
  const app = createApp({ isDatabaseReady: () => true });
  const allowed = await request(app).get('/health').set('Origin', 'http://localhost:3000');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');

  const denied = await request(app).get('/health').set('Origin', 'https://unlisted.example.org');
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('invalid JSON receives a safe client error', async () => {
  const response = await request(createApp({ isDatabaseReady: () => true }))
    .post('/missing')
    .set('Content-Type', 'application/json')
    .send('{');

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'INVALID_JSON');
  assert.equal(response.body.error.message, 'Request body must contain valid JSON');
});
