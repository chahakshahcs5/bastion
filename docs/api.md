# BASTION API & WebSocket Reference

All REST endpoints are mounted under both `/api` and `/api/v1` (e.g., `/api/health` and `/api/v1/health`).

## Conventions

- **Content-Type**: `application/json` (request body limit: `256kb`).
- **Authentication**: `Authorization: Bearer <token>` header (opaque 64-character hex token returned by `/api/auth/register` and `/api/auth/login`, SHA-256 hashed at rest with a 14-day TTL).
- **Security Headers**: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Permissions-Policy: gamepad=*`, plus Helmet defaults and configurable `express-rate-limit` (default: 120 req/min per IP).
- **Error Format**:
  ```json
  { "ok": false, "error": "Human-readable message" }
  ```

---

## REST Endpoints

### Health & Lobby Discovery

#### `GET /api/health`
Checks live PostgreSQL connectivity (`SELECT 1`) and returns active multiplayer room count.
- **200 OK** (or **503 Service Unavailable** if DB unreachable):
  ```json
  {
    "ok": true,
    "db": "postgresql",
    "dbConnected": true,
    "ws": true,
    "activeRooms": 0,
    "timestamp": 1764650000000
  }
  ```

#### `GET /api/rooms`
Lists active public multiplayer rooms.
- **200 OK**:
  ```json
  {
    "ok": true,
    "rooms": [
      {
        "code": "K7P9M2",
        "mode": "coop",
        "worldId": "bastion_courtyard",
        "playerCount": 2,
        "maxPlayers": 8,
        "started": false
      }
    ]
  }
  ```

---

### Authentication

#### `POST /api/auth/register`
Creates a new operator account with a case-insensitive unique callsign and `scrypt`-hashed passcode.
- **Body**: `{ "callsign": "Apex_Wolf", "password": "secret1234" }`
  - `callsign`: 3–20 characters (`[A-Za-z0-9 _-]`)
  - `password`: 6–72 characters
- **201 Created**: `{ "ok": true, "user": { "id": "...", "callsign": "Apex_Wolf", "createdAt": 1764650000000 }, "token": "..." }`
- **400 Bad Request**: Validation error
- **409 Conflict**: Callsign already registered

#### `POST /api/auth/login`
Authenticates an existing operator and issues a fresh session token.
- **Body**: `{ "callsign": "Apex_Wolf", "password": "secret1234" }`
- **200 OK**: `{ "ok": true, "user": { ... }, "token": "..." }`
- **401 Unauthorized**: Invalid callsign or passcode

#### `GET /api/auth/me` *(Auth required)*
Validates the current Bearer token.
- **200 OK**: `{ "ok": true, "user": { "id": "...", "callsign": "Apex_Wolf", "createdAt": ... } }`
- **401 Unauthorized**

#### `POST /api/auth/logout`
Revokes the provided Bearer token (idempotent).
- **200 OK**: `{ "ok": true }`

---

### Cloud Save Sync

#### `GET /api/sync` *(Auth required)*
Fetches the authenticated user's cloud progression & career bundle.
- **200 OK**:
  ```json
  {
    "ok": true,
    "save": {
      "progression": { ... },
      "career": { ... },
      "updatedAt": 1764650000000
    }
  }
  ```
  (`save` is `null` if the user has not pushed a save yet.)

#### `PUT /api/sync` *(Auth required)*
Upserts progression and/or career snapshots into PostgreSQL `jsonb`. Omitting or passing `null` for either field preserves the previously stored value via SQL `COALESCE`.
- **Body**: `{ "progression": { ... }, "career": { ... } }` (each serialized JSON object capped at `180,000` bytes)
- **200 OK**: `{ "ok": true, "updatedAt": 1764650000000 }`
- **400 Bad Request**: Invalid or oversized payload

---

### Global Leaderboard

#### `GET /api/leaderboard`
Fetches top global scores ordered by `score DESC, recorded_at DESC`.
- **Query Params**:
  - `mode` (optional): one of the 13 `GameModeId` values (`elimination`, `survival`, `time_attack`, `gun_game`, `domination`, `defusal`, `extraction`, `gauntlet`, `escort`, `koth`, `infected`, `last_standing`, `boss_raid`)
  - `limit` (optional): integer `1..100` (default `50`)
- **200 OK**: `{ "ok": true, "entries": [ ... ] }`

#### `POST /api/leaderboard` *(Auth required)*
Submits a validated match result for the authenticated user.
- **Body**:
  ```json
  {
    "prestigeLevel": 2,
    "score": 18450,
    "kills": 48,
    "headshots": 24,
    "accuracyPercent": 64,
    "modeId": "survival",
    "worldId": "orbital_deck",
    "outcome": "victory"
  }
  ```
- **Validation**: `score` `0..2,000,000`, `kills` `0..5,000`, `0 <= headshots <= kills`, `accuracyPercent` `0..100`, `prestigeLevel` `0..50`, valid `modeId` & `worldId`.
- **201 Created**: `{ "ok": true, "entry": { ... } }`
- **400 / 401**

---

## WebSocket Gateway (`/ws`)

Real-time Co-op & PvP squad rooms (`MAX_PLAYERS_PER_ROOM = 8`) with server-side 30s ping/pong heartbeat cleanup.

### Client → Server Messages

| `type` | Payload Fields | Behavior |
| --- | --- | --- |
| `list_rooms` | — | Returns `rooms_list` with active public rooms |
| `create_room` | `callsign`, `mode` (`coop` \| `pvp`), `worldId`, `operatorId`, `weaponId` | Creates a 6-char room and broadcasts `room_state` |
| `join_room` | `code`, `callsign`, `operatorId`, `weaponId` | Joins room (idempotent rejoin) and broadcasts `room_state` |
| `leave_room` | — | Leaves room (migrates host or deletes empty room) |
| `toggle_ready` | `ready` (`boolean`) | Updates ready state and broadcasts `room_state` |
| `start_match` | — | Host-only; resets HP/alive and broadcasts `match_started` |
| `player_state` | `position`, `yaw`, `pitch`, `weaponId`, `operatorId`, `hp` | Clamps coords/angles and relays to squadmates |
| `player_fired` | `origin`, `dir`, `endPoint`, `weaponId` | Relays tracer/muzzle fire event to squadmates |
| `player_ping` | `position`, `kind`, `label`, `sender` | Relays tactical 3D ping marker to squadmates |
| `pvp_hit` | `targetId`, `damage`, `isHeadshot`, `weaponName` | Server-authoritative PvP damage/kill & respawn in `pvp` rooms |

### Server → Client Messages

- `welcome` (`playerId`, `rooms`)
- `rooms_list` (`rooms`)
- `room_state` (`room`)
- `match_started` (`room`)
- `player_state` (`player`)
- `player_fired` (`playerId`, `origin`, `dir`, `endPoint`, `weaponId`)
- `player_ping` (`playerId`, `position`, `kind`, `label`, `sender`)
- `pvp_hit` / `pvp_kill` (`attackerId`, `attackerCallsign`, `targetId`, `targetCallsign`, `damage`, `remainingHp`, `killed`, `isHeadshot`, `weaponName`, `room`)
- `left_room`
- `error` (`error`)
