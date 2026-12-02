import { authCredentialsSchema, loginCredentialsSchema } from '@bastion/shared';
import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createRequireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import type { AuthService } from '../services/auth.service.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const controller = createAuthController(authService);
  const requireAuth = createRequireAuth(authService);

  router.post(
    '/register',
    validateBody(authCredentialsSchema, 400),
    asyncHandler(controller.register),
  );
  router.post('/login', validateBody(loginCredentialsSchema, 401), asyncHandler(controller.login));
  router.get('/me', requireAuth, asyncHandler(controller.me));
  router.post('/logout', asyncHandler(controller.logout));

  return router;
}
