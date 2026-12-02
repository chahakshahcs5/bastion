# BASTION — Tactical Procedural 3D FPS

A tactical procedural 3D First & Third-Person Shooter built with **React 19**, **Three.js**, **Rapier3D**, **Express + WebSocket**, **Drizzle ORM**, and **PostgreSQL**, structured as a clean **pnpm + Turborepo** monorepo.

```mermaid
flowchart LR
  Web["apps/web<br/>React 19 · Three.js · Rapier3D · Vite PWA"]
  API["apps/api<br/>Express · ws Gateway · Drizzle ORM"]
  Shared["packages/shared<br/>Types · Mode/Arena Catalogs · Zod"]
  PG["PostgreSQL<br/>Users · Sessions · Cloud Saves · Global Leaderboard"]

  Web -->|"/api/* & /ws"| API
  API --> PG
  Web -.-> Shared
  API -.-> Shared
```

---

## Key Features

- **3D Tactical Combat Engine (`apps/web`)**:
  - 34 procedural & GLB-backed weapons with Gunsmith attachments (optics, muzzles, magazines, rails, camos)
  - 9 playable operators with active ultimates, 8 tactical throwables, 4 deployable gadgets, and scorestreaks
  - 8 distinct 3D biomes and 13 game modes (Elimination, Wave Survival, Gauntlet Roguelike, Escort, KOTH, Infected Horde, Time Attack, Gun Game, Domination, Bomb Defusal, Extraction Raid, Last Standing, Colossus Boss Raid)
  - Rapier3D WASM character physics, destructible cover, desktop keyboard/mouse, full Gamepad/Controller support, and mobile touch controls + PWA offline mode
- **Backend & Real-Time Multiplayer (`apps/api`)**:
  - Layered Express architecture (`routes -> controllers -> services -> repositories -> PostgreSQL`)
  - Scrypt password hashing, SHA-256 Bearer sessions, `jsonb` cloud save sync, and validated global leaderboards
  - Real-time WebSocket `/ws` Co-op & server-authoritative PvP rooms with 6-character room codes

---

## Monorepo Structure

```text
bastion/
├── apps/
│   ├── web/                # Vite + React 19 + Three.js + Rapier3D + Tailwind v4 PWA
│   └── api/                # Express + ws + Drizzle ORM + PostgreSQL API server
├── packages/
│   ├── shared/             # Shared domain types, constants, and Zod validation schemas
│   └── tsconfig/           # Shared TypeScript compiler presets
├── docs/                   # Architecture, API/WS, Database, and Deployment documentation
├── .github/workflows/      # GitHub Actions CI & GHCR Docker publishing pipelines
├── docker-compose.yml      # Full containerized stack (postgres + api + web nginx)
└── docker-compose.dev.yml  # Local PostgreSQL container for host development
```

---

## Documentation

- [Gameplay & Systems Guide](docs/gameplay.md) — 13 game modes, 8 arenas, 34 weapons, 9 operators, enemies, perks, and controls
- [Architecture Guide](docs/architecture.md) — Monorepo boundaries, backend layering, frontend systems, and data flow
- [API & WebSocket Reference](docs/api.md) — REST endpoints (`/api`, `/api/v1`) and `/ws` real-time room protocol
- [Database Guide](docs/database.md) — PostgreSQL schema, Drizzle migrations, seeding, and TLS/SSL setup
- [Deployment, Docker & CI/CD](docs/deployment.md) — Docker Compose, Nginx proxy, separate-origin hosting, and GitHub Actions
- Workspace READMEs: [`apps/web`](apps/web/README.md) · [`apps/api`](apps/api/README.md) · [`packages/shared`](packages/shared/README.md)

---

## Quick Start

### Prerequisites

- **Node.js** `>= 22`
- **pnpm** `>= 10`
- **PostgreSQL** `16/17` (via Docker `docker-compose.dev.yml` or a managed provider such as Aiven/Neon/RDS)

### 1. Install Dependencies & Configure Environment

```bash
cp .env.example .env
pnpm install
```

Set `DATABASE_URL` in `.env` (keep `.env` untracked — it is ignored by `.gitignore`).

If using local Docker PostgreSQL:

```bash
docker compose -f docker-compose.dev.yml up -d
```

### 2. Apply Migrations & Seed Leaderboard

```bash
pnpm db:migrate
pnpm db:seed
```

### 3. Run Development Servers

```bash
pnpm dev
```

- **Web App**: `http://localhost:5173` (proxies `/api` and `/ws` to `http://localhost:3001`)
- **API Server**: `http://localhost:3001` (`GET /api/health`)

---

## Running Full Stack via Docker

```bash
cp .env.example .env
docker compose up --build -d
```

- **Web (Nginx + SPA + Reverse Proxy)**: `http://localhost:8080`
- **API**: `http://localhost:3001`
- **PostgreSQL**: `localhost:5432`

---

## Workspace Commands

| Command                             | Description                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm dev`                          | Build `@bastion/shared` and start `@bastion/web` + `@bastion/api` in watch mode |
| `pnpm dev:web`                      | Start only the frontend Vite dev server                                         |
| `pnpm dev:api`                      | Start only the backend API + WebSocket server                                   |
| `pnpm build`                        | Build `@bastion/shared`, `@bastion/api`, and `@bastion/web`                     |
| `pnpm typecheck`                    | Run TypeScript typechecking across all workspaces                               |
| `pnpm lint`                         | Run ESLint across all workspaces                                                |
| `pnpm test`                         | Run unit and HTTP/WebSocket tests across `web` and `api`                        |
| `pnpm format` / `pnpm format:check` | Format or verify formatting with Prettier                                       |
| `pnpm db:generate`                  | Generate Drizzle SQL migrations from `apps/api/src/db/schema.ts`                |
| `pnpm db:migrate`                   | Apply pending Drizzle SQL migrations to PostgreSQL                              |
| `pnpm db:seed`                      | Seed default global leaderboard entries                                         |

---

## Environment Variables

See [`.env.example`](.env.example) for the full template:

| Variable                           | Default                                                            | Purpose                                                            |
| ---------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `NODE_ENV`                         | `development`                                                      | Runtime mode (`development` \| `test` \| `production`)             |
| `PORT`                             | `3001`                                                             | HTTP & WebSocket server port for `apps/api`                        |
| `HOST`                             | `0.0.0.0`                                                          | Bind address for `apps/api`                                        |
| `DATABASE_URL`                     | `postgresql://bastion:bastion_dev_password@localhost:5432/bastion` | PostgreSQL connection string                                       |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | auto (`false` for `sslmode=require`, `true` for `verify-full`)     | Optional TLS verification override                                 |
| `DATABASE_SSL_CA`                  | —                                                                  | Optional CA certificate path or inline PEM for Postgres TLS        |
| `CORS_ORIGIN`                      | `http://localhost:5173`                                            | Allowed origin(s) for `apps/api`                                   |
| `TRUST_PROXY`                      | `1`                                                                | Express `trust proxy` depth (`false`, `true`, integer, or CIDR/IP) |
| `AUTH_RATE_LIMIT_MAX`              | `20`                                                               | Max auth requests per IP per `RATE_LIMIT_WINDOW_MS`                |
| `VITE_API_URL`                     | `""` (same-origin `/api`)                                          | Optional standalone API base URL for `apps/web`                    |
| `VITE_WS_URL`                      | `""` (same-origin `/ws`)                                           | Optional standalone WebSocket URL for `apps/web`                   |
| `VITE_DEV_API_TARGET`              | `http://localhost:3001`                                            | Vite dev server proxy target                                       |
