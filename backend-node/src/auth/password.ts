import { pbkdf2, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcrypt';
import type { PasswordService } from './types.js';

const BCRYPT_ROUNDS = 12;
const MAX_ACCEPTED_BCRYPT_ROUNDS = 16;
const MIN_PBKDF2_ROUNDS = 1_000;
const MAX_PBKDF2_ROUNDS = 1_000_000;
const pbkdf2Async = promisify(pbkdf2);

function decodePasslibBase64(value: string): Buffer {
  const base64 = value.replace(/\./g, '+');
  const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
  return Buffer.from(padded, 'base64');
}

async function verifyPasslibPbkdf2(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 5 || parts[1] !== 'pbkdf2-sha256') return false;

  const rounds = Number(parts[2]);
  if (!Number.isSafeInteger(rounds) || rounds < MIN_PBKDF2_ROUNDS || rounds > MAX_PBKDF2_ROUNDS) {
    return false;
  }

  try {
    const salt = decodePasslibBase64(parts[3] ?? '');
    const expected = decodePasslibBase64(parts[4] ?? '');
    if (salt.length < 8 || expected.length !== 32) return false;

    const actual = await pbkdf2Async(password, salt, rounds, expected.length, 'sha256') as Buffer;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export class BcryptPasswordService implements PasswordService {
  async hash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  async verify(password: string, passwordHash: string): Promise<boolean> {
    if (typeof passwordHash !== 'string') return false;

    if (/^\$2[aby]\$\d\d\$/.test(passwordHash)) {
      try {
        const rounds = bcrypt.getRounds(passwordHash);
        if (rounds < 4 || rounds > MAX_ACCEPTED_BCRYPT_ROUNDS) return false;
        return await bcrypt.compare(password, passwordHash);
      } catch {
        return false;
      }
    }

    if (passwordHash.startsWith('$pbkdf2-sha256$')) {
      return verifyPasslibPbkdf2(password, passwordHash);
    }

    return false;
  }

}

export const passwordPolicy = {
  minCharacters: 12,
  maxUtf8Bytes: 72,
};
