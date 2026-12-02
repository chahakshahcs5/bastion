import type { Request, Response } from 'express';
import { extractBearerToken, getAuthUser } from '../middleware/auth.js';
import type { AuthService } from '../services/auth.service.js';

export function createAuthController(authService: AuthService) {
  return {
    register: async (req: Request, res: Response): Promise<void> => {
      const body = (res.locals.validatedBody ?? req.body ?? {}) as {
        callsign?: unknown;
        password?: unknown;
      };
      const result = await authService.register(body.callsign, body.password);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, user: result.user, token: result.token });
    },

    login: async (req: Request, res: Response): Promise<void> => {
      const body = (res.locals.validatedBody ?? req.body ?? {}) as {
        callsign?: unknown;
        password?: unknown;
      };
      const result = await authService.login(body.callsign, body.password);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, user: result.user, token: result.token });
    },

    me: async (_req: Request, res: Response): Promise<void> => {
      const user = getAuthUser(res);
      res.json({ ok: true, user });
    },

    logout: async (req: Request, res: Response): Promise<void> => {
      const token = extractBearerToken(req.header('authorization'));
      if (token) {
        await authService.logout(token);
      }
      res.json({ ok: true });
    },
  };
}
