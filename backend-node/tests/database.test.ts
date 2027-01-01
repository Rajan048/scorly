import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NODE_MODELS,
  closeDatabase,
  connectDatabase,
  dropLegacyEvaluationJobIdempotencyIndex,
  isDatabaseReady,
  type MongooseAdapter,
} from '../src/db/mongoose.js';

function fakeAdapter(initialState = 0): MongooseAdapter & {
  state: number;
  connections: Array<{ uri: string; dbName: string }>;
  disconnects: number;
  ensureCalls: number;
  failWith?: Error;
  failEnsureIndexesWith?: Error;
} {
  const adapter: MongooseAdapter & {
    state: number;
    connections: Array<{ uri: string; dbName: string }>;
    disconnects: number;
    ensureCalls: number;
    failWith?: Error;
    failEnsureIndexesWith?: Error;
  } = {
    state: initialState,
    connections: [],
    disconnects: 0,
    ensureCalls: 0,
    async connect(uri, options) {
      adapter.connections.push({ uri, dbName: options.dbName });
      if (adapter.failWith) throw adapter.failWith;
      adapter.state = 1;
    },
    async disconnect() {
      adapter.disconnects += 1;
      adapter.state = 0;
    },
    async ensureIndexes() {
      adapter.ensureCalls += 1;
      if (adapter.failEnsureIndexesWith) throw adapter.failEnsureIndexesWith;
    },
    readyState() {
      return adapter.state;
    },
    state: initialState,
  };
  return adapter;
}

test('database connection selects configured DB and exposes readiness', async () => {
  const adapter = fakeAdapter();
  await connectDatabase({ mongoUri: 'mongodb://127.0.0.1:27017/scorely_test', mongoDbName: 'scorely_test' }, adapter);

  assert.deepEqual(adapter.connections, [{
    uri: 'mongodb://127.0.0.1:27017/scorely_test',
    dbName: 'scorely_test',
  }]);
  assert.equal(isDatabaseReady(adapter), true);
  assert.equal(adapter.ensureCalls, 1);

  await closeDatabase(adapter);
  assert.equal(adapter.disconnects, 1);
  assert.equal(isDatabaseReady(adapter), false);
});

test('already-connected Mongo adapter is not connected twice', async () => {
  const adapter = fakeAdapter(1);
  await connectDatabase({ mongoUri: 'mongodb://127.0.0.1:27017/scorely_test', mongoDbName: 'scorely_test' }, adapter);
  assert.equal(adapter.connections.length, 0);
  assert.equal(adapter.ensureCalls, 1);
});

test('failed database connection is cleaned up and the original error propagates', async () => {
  const adapter = fakeAdapter();
  const originalError = new Error('test-only mocked failure');
  adapter.failWith = originalError;

  await assert.rejects(
    connectDatabase({ mongoUri: 'mongodb://127.0.0.1:27017/scorely_test', mongoDbName: 'scorely_test' }, adapter),
    (error: unknown) => error === originalError,
  );
  assert.equal(adapter.disconnects, 1);
  assert.equal(isDatabaseReady(adapter), false);
});

test('closing an already-disconnected connection is a no-op', async () => {
  const adapter = fakeAdapter();
  await closeDatabase(adapter);
  assert.equal(adapter.disconnects, 0);
});

test('startup initializes indexes for all ten Node models and fails closed when initialization fails', async () => {
  const collections = NODE_MODELS.map((model) => model.collection.name).sort();
  assert.deepEqual(collections, [
    'institutions',
    'node_answer_sheets',
    'node_evaluation_jobs',
    'node_evaluation_results',
    'node_exams',
    'node_password_reset_otps',
    'node_question_papers',
    'node_questions',
    'node_subjects',
    'node_users',
  ]);

  const indexError = new Error('index build failed');
  const adapter = fakeAdapter();
  adapter.failEnsureIndexesWith = indexError;
  await assert.rejects(
    connectDatabase({ mongoUri: 'mongodb://127.0.0.1:27017/scorely_test', mongoDbName: 'scorely_test' }, adapter),
    (error: unknown) => error === indexError,
  );
  assert.equal(adapter.disconnects, 1);
  assert.equal(isDatabaseReady(adapter), false);

  const alreadyConnected = fakeAdapter(1);
  alreadyConnected.failEnsureIndexesWith = indexError;
  await assert.rejects(
    connectDatabase({ mongoUri: 'mongodb://127.0.0.1:27017/scorely_test', mongoDbName: 'scorely_test' }, alreadyConnected),
    (error: unknown) => error === indexError,
  );
  assert.equal(alreadyConnected.connections.length, 0);
  assert.equal(alreadyConnected.disconnects, 1);
});

test('legacy institution-only idempotency index is dropped only when its key pattern matches', async () => {
  const dropped: string[] = [];
  const legacyOnly = {
    async listIndexes() {
      return {
        async toArray() {
          return [
            { name: 'uniq_node_eval_job_idempotency', key: { institutionId: 1, idempotencyKey: 1 } },
            { name: 'uniq_node_eval_job_tenant_teacher_idempotency', key: { institutionId: 1, teacherId: 1, idempotencyKey: 1 } },
          ];
        },
      };
    },
    async dropIndex(name: string) {
      dropped.push(name);
    },
  };
  assert.equal(await dropLegacyEvaluationJobIdempotencyIndex(legacyOnly), true);
  assert.deepEqual(dropped, ['uniq_node_eval_job_idempotency']);

  const correctlyScopedWithLegacyName = {
    async listIndexes() {
      return {
        async toArray() {
          return [{ name: 'uniq_node_eval_job_idempotency', key: { institutionId: 1, teacherId: 1, idempotencyKey: 1 } }];
        },
      };
    },
    async dropIndex(name: string) {
      dropped.push(name);
    },
  };
  assert.equal(await dropLegacyEvaluationJobIdempotencyIndex(correctlyScopedWithLegacyName), false);
  assert.equal(dropped.length, 1);

  const missingCollection = {
    async listIndexes() {
      return { async toArray() { return []; } };
    },
    async dropIndex(_name: string) {
      throw Object.assign(new Error('index not found'), { code: 27 });
    },
  };
  assert.equal(await dropLegacyEvaluationJobIdempotencyIndex(missingCollection), false);
});
