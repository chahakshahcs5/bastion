import type { Request, Response } from 'express';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';

export function createRoomsController(roomManager: MultiplayerRoomManager) {
  return {
    listPublicRooms: async (_req: Request, res: Response): Promise<void> => {
      res.json({ ok: true, rooms: roomManager.listPublicRooms() });
    },
  };
}
