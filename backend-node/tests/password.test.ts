import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { BcryptPasswordService } from '../src/auth/password.js';

function passlibBase64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '.').replace(/=+$/g, '');
}

test('new passwords use bcrypt and never verify as plaintext', async () => {
  const passwords = new BcryptPasswordService();
  const hash = await passwords.hash('StrongTest!Password2026');
  assert.match(hash, /^\$2[aby]\$12\$/);
  assert.equal(await passwords.verify('StrongTest!Password2026', hash), true);
  assert.equal(await passwords.verify('wrong-password', hash), false);
  assert.equal(await passwords.verify('StrongTest!Password2026', 'StrongTest!Password2026'), false);
  assert.equal(await passwords.verify('anything', 'malformed-hash'), false);
});

test('Passlib PBKDF2-SHA256 legacy hashes remain verifiable without plaintext fallback', async () => {
  const passwords = new BcryptPasswordService();
  const password = 'LegacyPassword!2026';
  const salt = randomBytes(16);
  const rounds = 29_000;
  const checksum = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const passlibHash = `$pbkdf2-sha256$${rounds}$${passlibBase64(salt)}$${passlibBase64(checksum)}`;

  assert.equal(await passwords.verify(password, passlibHash), true);
  assert.equal(await passwords.verify('incorrect-password', passlibHash), false);
  assert.equal(await passwords.verify(password, 'plaintext'), false);
});

test('unreasonably expensive or malformed legacy hashes fail closed', async () => {
  const passwords = new BcryptPasswordService();
  assert.equal(await passwords.verify('password', '$pbkdf2-sha256$999999999$YWJjZA$YWJjZA'), false);
  assert.equal(await passwords.verify('password', '$2b$31$not-a-valid-hash'), false);
});
