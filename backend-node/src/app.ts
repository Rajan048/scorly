import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { config } from './config/env.js';
import {
  AcademicService,
  MongooseAcademicRepository,
  createAcademicRouter,
} from './academic/index.js';
import {
  AnswerSheetService,
  CloudinaryStorageProvider,
  MongooseAnswerSheetRepository,
  createAnswerSheetRouter,
} from './answer-sheets/index.js';
import {
  EvaluationService,
  FastApiEvaluationClient,
  MongooseEvaluationRepository,
  createEvaluationRouter,
} from './evaluations/index.js';
import {
  AnalyticsService,
  MongooseAnalyticsRepository,
  createAnalyticsRouter,
} from './analytics/index.js';
import { AuthService } from './auth/auth-service.js';
import { createAuthRouter } from './auth/routes.js';
import { MongooseAuthRepository } from './auth/mongoose-auth-repository.js';
import { MongooseOtpRepository } from './auth/mongoose-otp-repository.js';
import { OtpService } from './auth/otp-service.js';
import { FastApiEmailClient, type InternalEmailClient } from './lib/fastapi-email-client.js';
import { createInstitutionRouter } from './institution/routes.js';
import { createPlatformRouter } from './platform/routes.js';
import { isDatabaseReady } from './db/mongoose.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundMiddleware } from './middleware/not-found.js';
import { requestContextMiddleware } from './middleware/request-context.js';
import { requestLogger } from './middleware/request-logger.js';
import {
  FastApiQuestionExtractionClient,
  QuestionPaperImportService,
  createQuestionPaperImportRouter,
} from './question-paper-import/index.js';
import { createHealthRouter } from './routes/index.js';

export interface AppDependencies {
  isDatabaseReady?: () => boolean;
  authService?: AuthService;
  otpService?: OtpService;
  emailClient?: InternalEmailClient;
  academicService?: AcademicService;
  answerSheetService?: AnswerSheetService;
  evaluationService?: EvaluationService;
  analyticsService?: AnalyticsService;
  questionPaperImportService?: QuestionPaperImportService;
  maxUploadFileSizeBytes?: number;
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const databaseReady = dependencies.isDatabaseReady ?? isDatabaseReady;
  const otpService = dependencies.otpService ?? new OtpService(
    new MongooseOtpRepository(),
    dependencies.emailClient ?? new FastApiEmailClient(),
  );
  const authService = dependencies.authService ?? new AuthService(
    new MongooseAuthRepository(),
    undefined,
    otpService,
  );
  const academicService = dependencies.academicService ?? new AcademicService(new MongooseAcademicRepository());
  const storageProvider = new CloudinaryStorageProvider();
  const answerSheetService = dependencies.answerSheetService ?? new AnswerSheetService(
    new MongooseAnswerSheetRepository(),
    storageProvider,
    dependencies.maxUploadFileSizeBytes,
  );
  const evaluationService = dependencies.evaluationService ?? new EvaluationService(
    new MongooseEvaluationRepository(),
    storageProvider,
    new FastApiEvaluationClient(),
  );
  const analyticsService = dependencies.analyticsService ?? new AnalyticsService(new MongooseAnalyticsRepository());
  const questionPaperImportService = dependencies.questionPaperImportService ?? new QuestionPaperImportService(
    new MongooseAcademicRepository(),
    new FastApiQuestionExtractionClient(),
    dependencies.maxUploadFileSizeBytes,
  );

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
  app.use('/api/institution', createInstitutionRouter(authService, academicService));
  app.use('/api/platform', createPlatformRouter(authService, academicService, answerSheetService, evaluationService));
  app.use('/api/analytics', createAnalyticsRouter(authService, analyticsService));
  app.use('/api/academic/question-papers/import', createQuestionPaperImportRouter(
    authService,
    questionPaperImportService,
    dependencies.maxUploadFileSizeBytes,
  ));
  app.use('/api/academic', createAcademicRouter(authService, academicService));
  app.use('/api/answer-sheets', createAnswerSheetRouter(authService, answerSheetService, dependencies.maxUploadFileSizeBytes));
  app.use('/api/evaluations', createEvaluationRouter(authService, evaluationService));
  app.use(notFoundMiddleware);
  app.use(errorHandler);

  return app;
}
