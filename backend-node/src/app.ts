import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { config } from './config/env.js';
import { AuthService } from './auth/auth-service.js';
import { createAuthRouter } from './auth/routes.js';
import { MongooseAuthRepository } from './auth/mongoose-auth-repository.js';
import { createInstitutionRouter } from './institution/routes.js';
import { createPlatformRouter } from './platform/routes.js';
import { isDatabaseReady } from './db/mongoose.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundMiddleware } from './middleware/not-found.js';
import { requestContextMiddleware } from './middleware/request-context.js';
import { requestLogger } from './middleware/request-logger.js';
import { createHealthRouter } from './routes/index.js';

export interface AppDependencies {
  isDatabaseReady?: () => boolean;
  authService?: AuthService;
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const databaseReady = dependencies.isDatabaseReady ?? isDatabaseReady;
  const authService = dependencies.authService ?? new AuthService(new MongooseAuthRepository());

  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(requestContextMiddleware);
  app.use(requestLogger);
  app.use(helmet());
  app.use(cors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-ID'],
    maxAge: 600,
  }));
  app.use(express.json({ limit: '1mb', strict: true }));

  app.use(createHealthRouter(databaseReady));
  app.use('/api/auth', createAuthRouter(authService));
  app.use('/api/institution', createInstitutionRouter(authService));
  app.use('/api/platform', createPlatformRouter(authService));
  app.use(notFoundMiddleware);
  app.use(errorHandler);

  return app;
}
