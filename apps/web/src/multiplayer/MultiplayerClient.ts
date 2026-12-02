import type {
  LiveRoomState,
  MultiplayerMode,
  PublicRoomSummary,
  RemoteRoomPlayer,
  Vec3Tuple,
  WorldId,
} from '@bastion/shared';

export type { LiveRoomState, PublicRoomSummary, RemoteRoomPlayer };

function resolveWsUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' ? import.meta.env?.VITE_WS_URL?.trim() : '';
  if (configured) return configured;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export interface MultiplayerClientEvents {
  onConnectionChange?: (connected: boolean, playerId: string | null) => void;
  onRoomsList?: (rooms: PublicRoomSummary[]) => void;
  onRoomState?: (room: LiveRoomState | null) => void;
  onMatchStarted?: (room: LiveRoomState) => void;
  onRemotePlayerState?: (state: RemoteRoomPlayer) => void;
  onRemotePlayerFired?: (payload: { playerId: string; origin?: Vec3Tuple; dir?: Vec3Tuple }) => void;
  onRemotePlayerPing?: (payload: {
    playerId: string;
    position: Vec3Tuple;
    kind: 'hostile' | 'loot' | 'move';
    label: string;
    sender: string;
  }) => void;
  onPvpHit?: (payload: {
    attackerCallsign: string;
    targetId: string;
    targetCallsign: string;
    damage: number;
    remainingHp: number;
    killed: boolean;
    isHeadshot: boolean;
    weaponName: string;
  }) => void;
  onError?: (error: string) => void;
}

/**
 * Real-time WebSocket client connected to the server's `/ws` MultiplayerRoomManager.
 * Handles room creation, join/leave, ready toggles, match launches, throttled 15Hz
 * position/orientation sync, and authoritative PvP damage messages.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connected = false;
  public playerId: string | null = null;
  public currentRoom: LiveRoomState | null = null;
  public publicRooms: PublicRoomSummary[] = [];
  private subscribers = new Set<MultiplayerClientEvents>();
  private legacyListener: MultiplayerClientEvents | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldStayConnected = false;
  private lastStateSentMs = 0;

  public subscribe(listeners: MultiplayerClientEvents): () => void {
    this.subscribers.add(listeners);
    return () => {
      this.subscribers.delete(listeners);
    };
  }

  public setListeners(listeners: MultiplayerClientEvents): void {
    if (this.legacyListener) {
      this.subscribers.delete(this.legacyListener);
    }
    this.legacyListener = listeners;
    this.subscribers.add(listeners);
  }

  private emit<K extends keyof MultiplayerClientEvents>(
    event: K,
    ...args: Parameters<NonNullable<MultiplayerClientEvents[K]>>
  ): void {
    for (const sub of this.subscribers) {
      const fn = sub[event] as ((...a: unknown[]) => void) | undefined;
      if (fn) fn(...args);
    }
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public connect(): void {
    if (typeof window === 'undefined') return;
    this.shouldStayConnected = true;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const url = resolveWsUrl();

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.emit('onConnectionChange', true, this.playerId);
        this.requestRoomsList();
      };

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleMessage(msg);
      };

      ws.onclose = () => {
        this.connected = false;
        this.ws = null;
        this.emit('onConnectionChange', false, this.playerId);
        if (this.shouldStayConnected) {
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.connect(), 2500);
        }
      };

      ws.onerror = () => {
        // Error handled via onclose reconnect
      };
    } catch {
      this.connected = false;
    }
  }

  public disconnect(): void {
    this.shouldStayConnected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.connected = false;
    this.currentRoom = null;
    this.emit('onConnectionChange', false, null);
    this.emit('onRoomState', null);
  }

  private send(msg: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = typeof msg.type === 'string' ? msg.type : '';
    if (type === 'welcome') {
      this.playerId = typeof msg.playerId === 'string' ? msg.playerId : null;
      this.publicRooms = Array.isArray(msg.rooms) ? (msg.rooms as PublicRoomSummary[]) : [];
      this.emit('onConnectionChange', true, this.playerId);
      this.emit('onRoomsList', this.publicRooms);
      return;
    }
    if (type === 'rooms_list') {
      this.publicRooms = Array.isArray(msg.rooms) ? (msg.rooms as PublicRoomSummary[]) : [];
      this.emit('onRoomsList', this.publicRooms);
      return;
    }
    if (type === 'room_state') {
      const room = (msg.room as LiveRoomState | null) ?? null;
      this.currentRoom = room;
      this.emit('onRoomState', room);
      return;
    }
    if (type === 'match_started') {
      const room = msg.room as LiveRoomState | undefined;
      if (room) {
        this.currentRoom = room;
        this.emit('onRoomState', room);
        this.emit('onMatchStarted', room);
      }
      return;
    }
    if (type === 'player_state') {
      const st = (msg.player ?? msg.state) as RemoteRoomPlayer | undefined;
      if (st && st.id !== this.playerId) {
        if (this.currentRoom) {
          const idx = this.currentRoom.players.findIndex((p) => p.id === st.id);
          if (idx >= 0) this.currentRoom.players[idx] = st;
        }
        this.emit('onRemotePlayerState', st);
      }
      return;
    }
    if (type === 'player_fired') {
      this.emit('onRemotePlayerFired', {
        playerId: String(msg.playerId ?? ''),
        origin: msg.origin as Vec3Tuple | undefined,
        dir: msg.dir as Vec3Tuple | undefined,
      });
      return;
    }
    if (type === 'player_ping' && msg.position) {
      this.emit('onRemotePlayerPing', {
        playerId: String(msg.playerId ?? ''),
        position: msg.position as Vec3Tuple,
        kind: msg.kind === 'hostile' || msg.kind === 'loot' ? msg.kind : 'move',
        label: String(msg.label ?? 'PING'),
        sender: String(msg.sender ?? 'ALLY'),
      });
      return;
    }
    if (type === 'pvp_hit' || type === 'pvp_kill') {
      if (msg.room) {
        this.currentRoom = msg.room as LiveRoomState;
        this.emit('onRoomState', this.currentRoom);
      }
      this.emit('onPvpHit', {
        attackerCallsign: String(msg.attackerCallsign ?? 'Rival'),
        targetId: String(msg.targetId ?? ''),
        targetCallsign: String(msg.targetCallsign ?? 'Operative'),
        damage: Number(msg.damage ?? 0),
        remainingHp: Number(msg.remainingHp ?? 100),
        killed: Boolean(msg.killed),
        isHeadshot: Boolean(msg.isHeadshot),
        weaponName: String(msg.weaponName ?? 'Rifle'),
      });
      return;
    }
    if (type === 'error') {
      this.emit('onError', String(msg.error ?? 'Multiplayer error'));
    }
  }

  public requestRoomsList(): void {
    this.send({ type: 'list_rooms' });
  }

  public createRoom(
    callsign: string,
    mode: MultiplayerMode,
    worldId: WorldId,
    operatorId: string,
    weaponId: string,
  ): void {
    this.send({ type: 'create_room', callsign, mode, worldId, operatorId, weaponId });
  }

  public joinRoom(
    code: string,
    callsign: string,
    operatorId: string,
    weaponId: string,
  ): void {
    this.send({ type: 'join_room', code: code.trim().toUpperCase(), callsign, operatorId, weaponId });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
    this.currentRoom = null;
    this.emit('onRoomState', null);
  }

  public toggleReady(ready: boolean): void {
    this.send({ type: 'toggle_ready', ready });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public sendPlayerStateThrottled(payload: {
    position: Vec3Tuple;
    yaw: number;
    pitch: number;
    weaponId: string;
    operatorId: string;
    hp: number;
  }): void {
    if (!this.currentRoom || !this.connected) return;
    const now = performance.now();
    if (now - this.lastStateSentMs < 66) return; // ~15Hz sync
    this.lastStateSentMs = now;
    this.send({ type: 'player_state', ...payload });
  }

  public sendPlayerFired(origin: Vec3Tuple, dir: Vec3Tuple): void {
    if (!this.currentRoom || !this.connected) return;
    this.send({ type: 'player_fired', origin, dir });
  }

  public sendPlayerPing(
    position: Vec3Tuple,
    kind: 'hostile' | 'loot' | 'move',
    label: string,
    sender: string,
  ): void {
    if (!this.currentRoom || !this.connected) return;
    this.send({ type: 'player_ping', position, kind, label, sender });
  }

  public sendPvpHit(targetId: string, damage: number, isHeadshot: boolean, weaponName: string): void {
    if (!this.currentRoom || this.currentRoom.mode !== 'pvp' || !this.connected) return;
    this.send({ type: 'pvp_hit', targetId, damage, isHeadshot, weaponName });
  }
}
