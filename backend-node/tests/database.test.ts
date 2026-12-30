import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, connectDatabase, isDatabaseReady, type MongooseAdapter } from '../src/db/mongoose.js';

function fakeAdapter(initialState = 0): MongooseAdapter & {
  state: number;
  connections: Array<{ uri: string; dbName: string }>;
  disconnects: number;
  ensureCalls: number;
  failWith?: Error;
} {
  const adapter: MongooseAdapter & {
    state: number;
    connections: Array<{ uri: string; dbName: string }>;
    disconnects: number;
    ensureCalls: number;
    failWith?: Error;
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
