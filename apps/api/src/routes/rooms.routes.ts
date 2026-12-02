import { Router } from 'express';
import { createRoomsController } from '../controllers/rooms.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';

export function createRoomsRouter(roomManager: MultiplayerRoomManager): Router {
  const router = Router();
  const controller = createRoomsController(roomManager);

  router.get('/', asyncHandler(controller.listPublicRooms));

  return router;
}
