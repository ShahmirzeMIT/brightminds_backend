import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { corsOrigins } from './config/env';
import { logger } from './config/logger';
import { errorHandler, notFound } from './middleware/error-handler';
import { globalLimiter } from './middleware/rate-limiter';
import { apiRouter } from './routes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: corsOrigins, credentials: false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
  app.use(pinoHttp({ logger }));
  app.use(globalLimiter);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', apiRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
