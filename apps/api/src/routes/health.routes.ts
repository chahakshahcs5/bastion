import { Router } from 'express';
import {
  createHealthController,
  type HealthDependencies,
} from '../controllers/health.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function createHealthRouter(deps: HealthDependencies): Router {
  const router = Router();
  const controller = createHealthController(deps);

  router.get('/', asyncHandler(controller.getHealth));

  return router;
}
