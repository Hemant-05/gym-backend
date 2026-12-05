import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './env.js';
import routes from './routes.js';
import { errorHandler } from './errors.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: false, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/v1/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please try again later.' } }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/v1', routes);
  app.use(errorHandler);
  return app;
}
