import { CloudinaryStorageProvider } from './answer-sheets/cloudinary-storage.js';
import { createApp } from './app.js';
import { config } from './config/env.js';
import { closeDatabase, connectDatabase } from './db/mongoose.js';
import {
  EvaluationService,
  FastApiEvaluationClient,
  MongooseEvaluationRepository,
} from './evaluations/index.js';
import { logger } from './lib/logger.js';

async function startServer(): Promise<void> {
  await connectDatabase();
  const evaluationService = new EvaluationService(
    new MongooseEvaluationRepository(),
    new CloudinaryStorageProvider(),
    new FastApiEvaluationClient(),
  );
  const app = createApp({ evaluationService });
  const runRecovery = (): void => {
    void evaluationService.recoverInterruptedJobs().catch((error: unknown) => {
      const errorType = error instanceof Error ? error.name : 'UnknownError';
      logger.error({ errorType }, 'Failed to recover interrupted evaluation jobs');
    });
  };
  runRecovery();
  // Recover leases abandoned by crashed workers while other processes stay up.
  const recoveryTimer = setInterval(runRecovery, 60_000);
  recoveryTimer.unref();
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'Scorely Node API listening');
  });

  let shutdownPromise: Promise<void> | undefined;
  const shutdown = (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;

    clearInterval(recoveryTimer);
    logger.info({ signal }, 'Graceful shutdown started');
    shutdownPromise = new Promise((resolve) => {
      server.close((serverError) => {
        void closeDatabase()
          .then(() => {
            if (serverError) {
              logger.error({ errorType: serverError.name }, 'HTTP server close failed');
              process.exitCode = 1;
            } else {
              logger.info('MongoDB connection closed');
            }
          })
          .catch((error: unknown) => {
            const errorType = error instanceof Error ? error.name : 'UnknownError';
            logger.error({ errorType }, 'Database shutdown failed');
            process.exitCode = 1;
          })
          .finally(resolve);
      });
    });
    return shutdownPromise;
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  server.on('error', (error: Error) => {
    logger.error({ errorType: error.name }, 'HTTP server error');
    process.exitCode = 1;
    void closeDatabase().catch((closeError: unknown) => {
      const errorType = closeError instanceof Error ? closeError.name : 'UnknownError';
      logger.error({ errorType }, 'Database cleanup after HTTP server failure failed');
    });
  });
}

void startServer().catch(async (error: unknown) => {
  const errorType = error instanceof Error ? error.name : 'UnknownError';
  logger.fatal({ errorType }, 'Node API startup failed');
  try {
    await closeDatabase();
  } catch {
    logger.error('Database cleanup after startup failure failed');
  }
  process.exitCode = 1;
});
