import type { Request, Response } from 'express';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';

export interface HealthDependencies {
  checkDbHealth: () => Promise<boolean>;
  roomManager: MultiplayerRoomManager;
}

export function createHealthController(deps: HealthDependencies) {
  return {
    getHealth: async (_req: Request, res: Response): Promise<void> => {
      const dbConnected = await deps.checkDbHealth();
      res.status(dbConnected ? 200 : 503).json({
        ok: dbConnected,
        db: 'postgresql',
        dbConnected,
        ws: true,
        activeRooms: deps.roomManager.getRoomCount(),
        timestamp: Date.now(),
      });
    },
  };
}
