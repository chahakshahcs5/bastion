import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  LogOut,
  Play,
  RefreshCw,
  Shield,
  Swords,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { WORLDS_CATALOG } from '../data/WorldsCatalog';
import type {
  LiveRoomState,
  MultiplayerClient,
  PublicRoomSummary,
} from '../multiplayer/MultiplayerClient';
import { MAX_PLAYERS_PER_ROOM, type MultiplayerMode, type WorldId } from '@bastion/shared';

interface MultiplayerLobbyModalProps {
  client: MultiplayerClient;
  callsign: string;
  operatorId: string;
  weaponId: string;
  defaultWorldId: WorldId;
  onLaunchMatch: (room: LiveRoomState) => void;
  onClose: () => void;
}

export function MultiplayerLobbyModal({
  client,
  callsign,
  operatorId,
  weaponId,
  defaultWorldId,
  onLaunchMatch,
  onClose,
}: MultiplayerLobbyModalProps) {
  const [connected, setConnected] = useState(client.isConnected());
  const [playerId, setPlayerId] = useState<string | null>(client.playerId);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>(client.publicRooms);
  const [room, setRoom] = useState<LiveRoomState | null>(client.currentRoom);
  const [createMode, setCreateMode] = useState<MultiplayerMode>('coop');
  const [createWorld, setCreateWorld] = useState<WorldId>(
    defaultWorldId === 'target_range' ? 'bastion_courtyard' : defaultWorldId,
  );
  const [joinCode, setJoinCode] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const unsub = client.subscribe({
      onConnectionChange: (isConn, pid) => {
        setConnected(isConn);
        setPlayerId(pid);
      },
      onRoomsList: (list) => setRooms(list),
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        setStatusError(null);
      },
      onMatchStarted: (startedRoom) => {
        onLaunchMatch(startedRoom);
      },
      onSessionExpired: () => {
        setRoom(null);
        setStatusError('Multiplayer session expired after disconnect');
      },
      onError: (err) => setStatusError(err),
    });

    client.connect();
    if (client.isConnected()) {
      client.requestRoomsList();
    }

    return () => {
      unsub();
    };
  }, [client, onLaunchMatch]);

  const combatWorlds = WORLDS_CATALOG.filter((w) => w.id !== 'target_range');
  const isHost = Boolean(room && playerId && room.hostId === playerId);
  const myEntry = room?.players.find((p) => p.id === playerId) ?? null;

  const handleCopyCode = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-zinc-950/85 p-3 sm:p-6 select-none overflow-y-auto"
      data-testid="multiplayer-lobby-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-4xl bg-zinc-950 border border-zinc-700/90 flex flex-col max-h-[90vh] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/60">
          <div className="flex items-center gap-3">
            <Users className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-display text-xl font-bold uppercase tracking-wider text-zinc-50 leading-none">
                Live Multiplayer Ops
              </h2>
              <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400 mt-1">
                Real-Time WebSocket Co-op & PvP Squad Rooms
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`flex items-center gap-1.5 px-2.5 py-1 border font-mono text-[10px] font-bold uppercase ${
                connected
                  ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                  : 'bg-amber-950/80 border-amber-500/60 text-amber-300'
              }`}
              data-testid="mp-connection-badge"
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? 'Server Live' : 'Connecting...'}
            </span>
            <button
              type="button"
              onClick={onClose}
              data-testid="mp-close-btn"
              className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              aria-label="Close Multiplayer Lobby"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {statusError && (
            <div className="px-3.5 py-2 bg-red-950/85 border border-red-500/70 font-mono text-xs text-red-200">
              {statusError}
            </div>
          )}

          {room ? (
            /* ACTIVE ROOM LOBBY */
            <div className="space-y-4" data-testid="mp-active-room">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-zinc-900/90 border border-sky-500/50">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
                    Active Squad Room Code
                  </div>
                  <div className="flex items-center gap-2.5 mt-1">
                    <span
                      className="font-mono text-3xl font-bold tracking-[0.22em] text-amber-400"
                      data-testid="mp-room-code"
                    >
                      {room.code}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="flex items-center gap-1 px-2 py-1 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 font-mono text-[10px] uppercase text-zinc-200 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                  <div className="px-3 py-1.5 bg-zinc-950 border border-zinc-700">
                    <span className="text-zinc-500 mr-1.5">MODE</span>
                    <span
                      className={
                        room.mode === 'pvp'
                          ? 'text-red-400 font-bold'
                          : 'text-emerald-400 font-bold'
                      }
                    >
                      {room.mode === 'pvp' ? 'PVP SKIRMISH' : 'CO-OP SQUAD'}
                    </span>
                  </div>
                  <div className="px-3 py-1.5 bg-zinc-950 border border-zinc-700">
                    <span className="text-zinc-500 mr-1.5">ARENA</span>
                    <span className="text-zinc-100 font-bold">
                      {WORLDS_CATALOG.find((w) => w.id === room.worldId)?.name ?? room.worldId}
                    </span>
                  </div>
                </div>
              </div>

              {/* Player Roster */}
              <div className="border border-zinc-800 bg-zinc-900/50">
                <div className="px-3.5 py-2 border-b border-zinc-800 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                  <span>
                    Squad Roster ({room.players.length} / {MAX_PLAYERS_PER_ROOM})
                  </span>
                  <span>Share room code to invite squadmates</span>
                </div>
                <div className="divide-y divide-zinc-800/80" data-testid="mp-roster">
                  {room.players.map((p) => (
                    <div
                      key={p.id}
                      className="px-3.5 py-2.5 flex items-center justify-between font-mono text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-zinc-100 font-bold">{p.callsign}</span>
                        {p.id === room.hostId && (
                          <span className="px-1.5 py-0.5 bg-amber-500/20 border border-amber-500/50 text-[9px] text-amber-300 font-bold uppercase">
                            Host
                          </span>
                        )}
                        {p.id === playerId && (
                          <span className="px-1.5 py-0.5 bg-sky-500/20 border border-sky-500/50 text-[9px] text-sky-300 uppercase">
                            You
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-zinc-400 uppercase text-[10px]">{p.operatorId}</span>
                        <span
                          className={`flex items-center gap-1 text-[11px] font-bold uppercase ${
                            p.ready ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {p.ready ? 'Ready' : 'Standby'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => client.leaveRoom()}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 font-mono text-xs uppercase text-zinc-300 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Leave Room
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => client.toggleReady(!(myEntry?.ready ?? false))}
                    className={`px-4 py-2 border font-mono text-xs font-bold uppercase cursor-pointer ${
                      myEntry?.ready
                        ? 'bg-emerald-950/90 border-emerald-400 text-emerald-300'
                        : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-600 text-zinc-200'
                    }`}
                  >
                    {myEntry?.ready ? 'Ready ✓' : 'Toggle Ready'}
                  </button>

                  {room.started && (
                    <button
                      type="button"
                      onClick={() => onLaunchMatch(room)}
                      data-testid="mp-rejoin-match-btn"
                      className="flex items-center gap-2 px-5 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold uppercase tracking-wider cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Rejoin Match
                    </button>
                  )}

                  {isHost && !room.started && (
                    <button
                      type="button"
                      onClick={() => client.startMatch()}
                      data-testid="mp-start-match-btn"
                      className="flex items-center gap-2 px-5 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold uppercase tracking-wider cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Deploy Squad
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* ROOM BROWSER & CREATE/JOIN */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Create Room Panel */}
              <div className="p-4 bg-zinc-900/75 border border-zinc-800 space-y-4">
                <div className="font-mono text-xs font-bold uppercase tracking-wider text-amber-400">
                  Host New Squad Room
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase text-zinc-400">Match Format</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreateMode('coop')}
                      className={`flex items-center justify-center gap-1.5 py-2 border font-mono text-xs font-bold uppercase cursor-pointer ${
                        createMode === 'coop'
                          ? 'bg-emerald-950/85 border-emerald-400 text-emerald-300'
                          : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Shield className="w-3.5 h-3.5" />
                      Co-op Squad
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateMode('pvp')}
                      className={`flex items-center justify-center gap-1.5 py-2 border font-mono text-xs font-bold uppercase cursor-pointer ${
                        createMode === 'pvp'
                          ? 'bg-red-950/85 border-red-400 text-red-300'
                          : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Swords className="w-3.5 h-3.5" />
                      PvP Skirmish
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase text-zinc-400">
                    Deployment Arena
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                    {combatWorlds.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setCreateWorld(w.id)}
                        className={`px-2.5 py-1.5 text-left border font-mono text-[11px] truncate cursor-pointer ${
                          createWorld === w.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        {w.name}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!connected}
                  onClick={() =>
                    client.createRoom(callsign, createMode, createWorld, operatorId, weaponId)
                  }
                  data-testid="mp-create-room-btn"
                  className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-zinc-950 font-display font-bold uppercase tracking-wider cursor-pointer"
                >
                  Create {createMode === 'coop' ? 'Co-op' : 'PvP'} Room
                </button>
              </div>

              {/* Join Room Panel */}
              <div className="p-4 bg-zinc-900/75 border border-zinc-800 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-sky-400">
                      Join Active Room
                    </span>
                    <button
                      type="button"
                      onClick={() => client.requestRoomsList()}
                      className="flex items-center gap-1 px-2 py-0.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 font-mono text-[10px] uppercase text-zinc-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="6-CHAR CODE"
                      data-testid="mp-join-code-input"
                      className="flex-1 px-3 py-2 bg-zinc-950 border border-zinc-700 font-mono text-sm uppercase tracking-widest text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      disabled={!connected || joinCode.trim().length < 4}
                      onClick={() => client.joinRoom(joinCode, callsign, operatorId, weaponId)}
                      data-testid="mp-join-code-btn"
                      className="px-4 py-2 bg-sky-500 hover:bg-sky-400 disabled:opacity-45 text-zinc-950 font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      Join
                    </button>
                  </div>

                  {/* Public Room Browser */}
                  <div className="space-y-1.5 pt-2">
                    <div className="font-mono text-[10px] uppercase text-zinc-400">
                      Open Public Rooms ({rooms.length})
                    </div>
                    {rooms.length === 0 ? (
                      <div className="p-4 bg-zinc-950/70 border border-zinc-800 font-mono text-[11px] text-zinc-500 text-center">
                        No open rooms yet — host a Co-op or PvP room to start!
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto">
                        {rooms.map((r) => (
                          <div
                            key={r.code}
                            className="px-3 py-2 bg-zinc-950 border border-zinc-800 flex items-center justify-between font-mono text-xs"
                          >
                            <div>
                              <span className="text-amber-400 font-bold mr-2">{r.code}</span>
                              <span
                                className={r.mode === 'pvp' ? 'text-red-400' : 'text-emerald-400'}
                              >
                                {r.mode.toUpperCase()}
                              </span>
                              {r.started && (
                                <span className="ml-2 px-1 py-0.5 bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[9px] uppercase">
                                  LIVE
                                </span>
                              )}
                              <div className="text-[10px] text-zinc-500">
                                {WORLDS_CATALOG.find((w) => w.id === r.worldId)?.name ?? r.worldId}{' '}
                                · {r.playerCount}/{r.maxPlayers}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                client.joinRoom(r.code, callsign, operatorId, weaponId)
                              }
                              className="px-2.5 py-1 bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-300 text-[10px] font-bold uppercase cursor-pointer"
                            >
                              {r.started ? 'Join Live' : 'Join'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="font-mono text-[10px] text-zinc-500 border-t border-zinc-800 pt-2.5">
                  Operator Callsign: <span className="text-zinc-200 font-bold">{callsign}</span> ·
                  Synced via WebSocket /ws
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
