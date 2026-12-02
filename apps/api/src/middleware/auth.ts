import type { ServerAccountUser } from '@bastion/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthService } from '../services/auth.service.js';

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 16 && token.length <= 128 ? token : null;
}

export function getAuthUser(res: Response): ServerAccountUser {
  const user = res.locals.authUser as ServerAccountUser | undefined;
  if (!user) {
    throw new Error('Auth user missing on response locals');
  }
  return user;
}

export function createRequireAuth(
  authService: AuthService,
  unauthorizedMessage = 'Unauthorized',
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req.header('authorization'));
      const user = await authService.verifySession(token);
      if (!user) {
        res.status(401).json({ ok: false, error: unauthorizedMessage });
        return;
      }
      res.locals.authUser = user;
      res.locals.authToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}
