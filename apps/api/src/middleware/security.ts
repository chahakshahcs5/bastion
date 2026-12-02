import cors from 'cors';
import type { Express, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

export interface SecurityOptions {
  corsOrigin: string;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  enableRateLimit?: boolean;
}

export function configureSecurityMiddleware(app: Express, options: SecurityOptions): void {
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = options.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin:
        allowedOrigins.length === 0 || allowedOrigins.includes('*')
          ? true
          : allowedOrigins,
      credentials: false,
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'gamepad=*');
    next();
  });

  const noStoreHeaders: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  };
  app.use('/api', noStoreHeaders);

  if (options.enableRateLimit !== false) {
    app.use(
      '/api',
      rateLimit({
        windowMs: options.rateLimitWindowMs,
        limit: options.rateLimitMax,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { ok: false, error: 'Too many requests, please try again shortly.' },
      }),
    );
  }
}
