# BASTION Architecture Guide

This document explains the monorepo architecture, module boundaries, backend layering, real-time multiplayer protocol, and shared domain contracts across BASTION.

## High-Level System Overview

```mermaid
flowchart LR
  Browser["Web Browser / PWA<br/>React 19 + Three.js + Rapier3D"]
  ViteNginx["Dev: Vite Proxy (:5173)<br/>Prod: Nginx (:80 / :8080)"]
  API["apps/api<br/>Express 4 + ws Gateway (:3001)"]
  Shared["packages/shared<br/>Types, Mode/World Catalogs, Zod"]
  IDB["Browser Storage<br/>IndexedDB + LocalStorage"]
  PG["PostgreSQL<br/>users, sessions, player_saves, global_leaderboard"]

  Browser -->|Static Assets & Offline Cache| IDB
  Browser -->|HTTP /api/* & WS /ws| ViteNginx
  ViteNginx -->|Proxy /api & /ws| API
  API -->|Drizzle ORM| PG
  Browser -.->|Compile-time & runtime types| Shared
  API -.->|Validation & DTO contracts| Shared
```

## Monorepo Packages

| Workspace           | Package Name        | Responsibility                                                                                                                                       |
| ------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`          | `@bastion/web`      | 3D procedural shooter viewport, Three.js renderer, Rapier3D physics, Web Audio synth/buffers, offline IndexedDB career DB, PWA, and React HUD/modals |
| `apps/api`          | `@bastion/api`      | REST API (`/api`, `/api/v1`), WebSocket multiplayer room server (`/ws`), Drizzle ORM repositories, and database migrations/seeding                   |
| `packages/shared`   | `@bastion/shared`   | Single source of truth for game modes (13), worlds (8), progression/combat/multiplayer types, API DTOs, and Zod request schemas                      |
| `packages/tsconfig` | `@bastion/tsconfig` | Shared TypeScript compiler presets (`base.json`, `node.json`, `react.json`)                                                                          |

## Backend Layered Architecture (`apps/api`)

`apps/api` follows a strict top-down dependency flow so HTTP transport, business logic, and persistence remain decoupled and independently testable:

```text
HTTP Request / WS Frame
  ├── middleware/     (helmet, CORS, rate limiting, Bearer auth, Zod validation, error handling)
  ├── routes/         (Express router composition mounted under /api and /api/v1)
  ├── controllers/    (HTTP req/res extraction & status mapping)
  ├── services/       (AuthService, SyncService, LeaderboardService, MultiplayerRoomManager)
  ├── repositories/   (Repository interfaces + Drizzle PostgreSQL implementations)
  └── db/             (pg.Pool + Drizzle schema, programmatic migrator, idempotent seeder)
```

### Dependency Injection & Testability

- `createApp(deps)` in `apps/api/src/app.ts` builds the Express application without binding a network port or opening a database pool.
- Unit and HTTP/WebSocket tests run fast using in-memory repository implementations (`tests/helpers/inMemoryRepos.ts`) via `supertest` and `ws`.
- PostgreSQL integration tests (`tests/postgres.integration.test.ts`) exercise the exact same services with `Drizzle*Repository` implementations against a live PostgreSQL database when `RUN_PG_TESTS=true`.

## Frontend Architecture (`apps/web`)

- **Game Engine (`src/engine/`)**: Fixed-timestep simulation loop, combat resolver, match lifecycle, store service, and throttled HUD snapshot emitter feeding React UI.
- **3D Rendering & Physics (`src/rendering/`, `src/physics/`, `src/world/`, `src/vfx/`)**: Three.js scene management, PMREM lighting, procedural biome builders, Rapier3D WASM collision/raycasting, and pooled VFX.
- **Offline-First Persistence (`src/storage/LocalCareerDB.ts`)**: Local career profile, daily/weekly contracts, achievements, and local leaderboard persisted in IndexedDB (with `LocalStorage` fallback).
- **Optional Cloud Sync (`src/storage/ServerSyncClient.ts`)**: Holds Bearer session tokens strictly in JS module memory (never written to `localStorage`/`sessionStorage`). Syncs progression/career JSON snapshots and global leaderboard runs when authenticated.
- **Live Multiplayer (`src/multiplayer/MultiplayerClient.ts`)**: Connects to `/ws` for 6-character room codes, lobby ready checks, 15 Hz state updates, tactical pings, and server-authoritative PvP damage/kill attribution.
