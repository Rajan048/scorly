import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { config } from '../config/env.js';

const signingKey = new TextEncoder().encode(config.jwtSecret);

export type AccessTokenClaims = Omit<JWTPayload, 'sub' | 'iss' | 'aud' | 'iat' | 'nbf' | 'exp'>;

export class TokenVerificationError extends Error {
  constructor() {
    super('Token is invalid or expired');
    this.name = 'TokenVerificationError';
  }
}

export async function issueAccessToken(subject: string, claims: AccessTokenClaims = {}): Promise<string> {
  if (!subject.trim()) throw new TypeError('Token subject is required');

  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(subject)
    .setIssuer(config.jwtIssuer)
    .setAudience(config.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${config.jwtAccessTokenTtlSeconds}s`)
    .sign(signingKey);
}

export async function verifyAccessToken(token: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, signingKey, {
      algorithms: ['HS256'],
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    });
    if (typeof payload.sub !== 'string' || payload.sub.length === 0 || typeof payload.exp !== 'number') {
      throw new TokenVerificationError();
    }
    return payload;
  } catch {
    throw new TokenVerificationError();
  }
}
