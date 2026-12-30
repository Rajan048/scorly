import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import { test } from 'node:test';
import { MongooseAuthRepository } from '../src/auth/mongoose-auth-repository.js';
import { InstitutionModel } from '../src/models/institution.js';
import { UserModel } from '../src/models/user.js';


test('institution and first admin writes share one Mongoose transaction/session', async () => {
  const session = { testSession: true };
  const calls: Array<{ model: string; options: unknown }> = [];
  const institutionId = new Types.ObjectId();
  const adminId = new Types.ObjectId();
  const originalTransaction = mongoose.connection.transaction;
  const originalInstitutionCreate = InstitutionModel.create;
  const originalUserCreate = UserModel.create;

  Object.defineProperty(mongoose.connection, 'transaction', {
    configurable: true,
    writable: true,
    value: async (callback: (session: typeof session) => Promise<unknown>) => callback(session),
  });
  Object.defineProperty(InstitutionModel, 'create', {
    configurable: true,
    writable: true,
    value: async (_docs: unknown, options: { session: unknown }) => {
      calls.push({ model: 'institution', options });
      return [{
        _id: institutionId,
        name: 'Example School',
        slug: 'example-school',
        status: 'active',
        createdBy: new Types.ObjectId(),
      }];
    },
  });
  Object.defineProperty(UserModel, 'create', {
    configurable: true,
    writable: true,
    value: async (_docs: unknown, options: { session: unknown }) => {
      calls.push({ model: 'admin', options });
      return [{
        _id: adminId,
        name: 'Institution Admin',
        email: 'admin@example.org',
        role: 'institution_admin',
        institutionId,
        status: 'active',
        tokenVersion: 0,
      }];
    },
  });

  try {
    const result = await new MongooseAuthRepository().createInstitutionAndAdmin({
      name: 'Example School', slug: 'example-school', createdBy: new Types.ObjectId().toString(),
    }, {
      name: 'Institution Admin', email: 'admin@example.org', passwordHash: 'test-hash',
    });

    assert.equal(result.institutionId, institutionId.toString());
    assert.equal(result.admin.role, 'institution_admin');
    assert.equal(result.admin.institutionId, institutionId.toString());
    assert.deepEqual(calls.map((call) => call.model), ['institution', 'admin']);
    assert.equal(calls.every((call) => (call.options as { session: unknown }).session === session), true);
  } finally {
    Object.defineProperty(mongoose.connection, 'transaction', {
      configurable: true, writable: true, value: originalTransaction,
    });
    Object.defineProperty(InstitutionModel, 'create', {
      configurable: true, writable: true, value: originalInstitutionCreate,
    });
    Object.defineProperty(UserModel, 'create', {
      configurable: true, writable: true, value: originalUserCreate,
    });
  }
});
