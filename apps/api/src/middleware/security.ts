import cors from 'cors';
import type { Express, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

export interface SecurityOptions {
  corsOrigin: string;
  trustProxy?: boolean | number | string;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  authRateLimitMax?: number;
  enableRateLimit?: boolean;
}

export function configureSecurityMiddleware(app: Express, options: SecurityOptions): void {
  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ?? 1);

  const allowedOrigins = options.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.length === 0 || allowedOrigins.includes('*') ? true : allowedOrigins,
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
    const authLimiter = rateLimit({
      windowMs: options.rateLimitWindowMs,
      limit: options.authRateLimitMax ?? 20,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: {
        ok: false,
        error: 'Too many authentication attempts, please try again shortly.',
      },
    });
    app.use(
      ['/api/auth/login', '/api/auth/register', '/api/v1/auth/login', '/api/v1/auth/register'],
      authLimiter,
    );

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
