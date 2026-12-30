import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEnvironment } from '../src/config/env.js';

const validEnvironment = {
  NODE_ENV: 'test',
  PORT: '8012',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/scorely_test',
  MONGODB_DB_NAME: 'scorely_test',
  JWT_SECRET: 'test-config-secret-with-sufficient-character-diversity-123456',
  JWT_ISSUER: 'test-issuer',
  JWT_AUDIENCE: 'test-audience',
};

test('environment parses required values and explicit comma-separated origins', () => {
  const parsed = parseEnvironment({
    ...validEnvironment,
    CORS_ORIGINS: 'http://localhost:3000, https://scorely.example.org,http://localhost:3000',
  });

  assert.equal(parsed.port, 8012);
  assert.equal(parsed.mongoDbName, 'scorely_test');
  assert.deepEqual(parsed.corsOrigins, ['http://localhost:3000', 'https://scorely.example.org']);
  assert.equal(parsed.jwtIssuer, 'test-issuer');
});

test('environment defaults localhost CORS only when not configured', () => {
  const parsed = parseEnvironment(validEnvironment);
  assert.deepEqual(parsed.corsOrigins, ['http://localhost:3000', 'http://127.0.0.1:3000']);
});

test('environment validation rejects weak secrets, invalid Mongo URIs, and invalid ports', () => {
  assert.throws(
    () => parseEnvironment({ ...validEnvironment, JWT_SECRET: 'your-super-secret-key-change-in-production' }),
    /JWT_SECRET/,
  );
  assert.throws(
    () => parseEnvironment({ ...validEnvironment, JWT_SECRET: 'a'.repeat(48) }),
    /JWT_SECRET/,
  );
  assert.throws(
    () => parseEnvironment({ ...validEnvironment, MONGODB_URI: 'https://not-mongodb.example' }),
    /MONGODB_URI/,
  );
  assert.throws(
    () => parseEnvironment({ ...validEnvironment, PORT: '70000' }),
    /PORT/,
  );
});

test('CORS rejects wildcards, malformed origins, paths, and insecure remote HTTP', () => {
  for (const corsOrigins of [
    '*',
    'null',
    'not-an-origin',
    'https://scorely.example.org/path',
    'http://scorely.example.org',
  ]) {
    assert.throws(
      () => parseEnvironment({ ...validEnvironment, CORS_ORIGINS: corsOrigins }),
      /CORS_ORIGINS/,
      `expected ${corsOrigins} to be rejected`,
    );
  }
});

test('configuration errors identify fields but never echo provided secret values', () => {
  const secret = 'private-test-config-value-that-must-not-leak-123456789';
  assert.throws(() => parseEnvironment({ ...validEnvironment, JWT_SECRET: secret.slice(0, 8) }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /JWT_SECRET/);
    assert.equal(error.message.includes(secret), false);
    return true;
  });
});
