import assert from 'node:assert/strict';
import express from 'express';
import { z } from 'zod';
import request from 'supertest';
import { test } from 'node:test';
import { sendSuccess } from '../src/lib/api-response.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestContextMiddleware } from '../src/middleware/request-context.js';
import { validateRequest } from '../src/middleware/validate-request.js';


test('request validation stores parsed data and strips unrecognized fields', async () => {
  const app = express();
  app.use(requestContextMiddleware);
  app.use(express.json());
  app.post('/validate', validateRequest({
    body: z.object({ email: z.email(), label: z.string().min(2) }),
  }), (_req, res) => {
    sendSuccess(res, res.locals.validated?.body);
  });
  app.use(errorHandler);

  const response = await request(app).post('/validate').send({
    email: 'teacher@example.org', label: 'OK', ignored: 'discarded',
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, { email: 'teacher@example.org', label: 'OK' });
});

test('validation errors return safe field metadata, not submitted values', async () => {
  const app = express();
  app.use(requestContextMiddleware);
  app.use(express.json());
  app.post('/validate', validateRequest({ body: z.object({ secret: z.string().min(20) }) }), (_req, res) => {
    sendSuccess(res, { accepted: true });
  });
  app.use(errorHandler);

  const submittedSecret = 'short';
  const response = await request(app).post('/validate').send({ secret: submittedSecret });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(JSON.stringify(response.body).includes(submittedSecret), false);
  assert.deepEqual(response.body.error.details[0], {
    source: 'body',
    path: 'secret',
    code: 'too_small',
  });
});

test('unexpected exceptions use a generic response and do not leak internal messages', async () => {
  const app = express();
  app.use(requestContextMiddleware);
  app.get('/fail', (_req, _res, next) => next(new Error('mongodb://private-credential@internal')));
  app.use(errorHandler);

  const response = await request(app).get('/fail');
  assert.equal(response.status, 500);
  assert.equal(response.body.error.code, 'INTERNAL_ERROR');
  assert.equal(JSON.stringify(response.body).includes('private-credential'), false);
});
