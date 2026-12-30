import type { Request, RequestHandler, Response } from 'express';
import { AppError } from './app-error.js';

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export interface RateLimitRule {
  namespace: string;
  limit: number;
  windowMs: number;
  key: (req: Request, res: Response) => string;
}

export function rateLimit(...rules: RateLimitRule[]): RequestHandler {
  return (req, res, next) => {
    const now = Date.now();
    const pending: Array<{ key: string; timestamps: number[]; rule: RateLimitRule }> = [];

    for (const rule of rules) {
      const key = `${rule.namespace}:${rule.key(req, res)}`;
      const timestamps = (buckets.get(key)?.timestamps ?? []).filter((time) => time > now - rule.windowMs);
      if (timestamps.length >= rule.limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((timestamps[0]! + rule.windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests; try again later'));
        return;
      }
      pending.push({ key, timestamps, rule });
    }

    // Consume every configured bucket only after all limits pass.
    for (const item of pending) {
      item.timestamps.push(now);
      buckets.set(item.key, { timestamps: item.timestamps });
    }
    pruneExpiredBuckets(now);
    next();
  };
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}

function pruneExpiredBuckets(now: number): void {
  if (buckets.size <= 10_000) return;
  for (const [key, bucket] of buckets) {
    if (bucket.timestamps.length === 0 || bucket.timestamps[bucket.timestamps.length - 1]! <= now - 60 * 60 * 1000) {
      buckets.delete(key);
    }
  }
}
