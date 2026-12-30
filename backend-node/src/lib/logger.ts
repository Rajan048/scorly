import pino from 'pino';
import { config } from '../config/env.js';

export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers.x-api-key',
      'headers.authorization',
      'headers.cookie',
      'headers.x-api-key',
    ],
    censor: '[REDACTED]',
  },
  serializers: {
    err: (error: Error) => ({ name: error.name }),
  },
});
