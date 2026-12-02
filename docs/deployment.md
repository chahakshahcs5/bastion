# BASTION Deployment, Docker & CI/CD Guide

## Docker Stack

### 1. Local Development Database Only

Use `docker-compose.dev.yml` when running `pnpm dev` directly on your host machine against local PostgreSQL:

```bash
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

_(Alternatively, set `DATABASE_URL` in `.env` to a managed cloud PostgreSQL URL such as Aiven and skip `docker-compose.dev.yml`.)_

### 2. Full Production Container Stack

`docker-compose.yml` runs three services with healthchecks:

1. `postgres` (`postgres:17-alpine`) with persistent `bastion_pgdata` volume.
2. `api` (built from `apps/api/Dockerfile`) running on port `3001` (bound to `127.0.0.1`), waiting for `postgres` healthcheck, auto-running Drizzle migrations (`AUTO_SEED` configurable, defaults to `false` in production compose).
3. `web` (built from `apps/web/Dockerfile` with non-root `nginx` on internal port `8080`) serving the SPA on `WEB_PORT` (default `8080`) and reverse-proxying `/api/` and `/ws` to `http://api:3001`.

```bash
cp .env.example .env
docker compose up --build -d
```

Open `http://localhost:8080`.

### 3. Deploying `web` and `api` on Separate Origins

If you host `apps/web` on a static host/CDN (e.g., Vercel, Netlify, Cloudflare Pages) and `apps/api` on a container platform (e.g., Fly.io, Render, Cloud Run, ECS):

- **Backend (`apps/api`)**:
  - Set `NODE_ENV=production`
  - Set `DATABASE_URL` to your managed PostgreSQL connection string
  - Set `CORS_ORIGIN` to your web origin (comma-separated for multiple origins, e.g. `https://bastion.example.com`)
- **Frontend (`apps/web`)**:
  - Set build-time env vars `VITE_API_URL=https://api.example.com` and `VITE_WS_URL=wss://api.example.com/ws` before running `pnpm --filter @bastion/web build`.

---

## GitHub Actions CI/CD

### CI Workflow (`.github/workflows/ci.yml`)

Triggered on pushes and PRs to `main` / `master`:

- Spins up a `postgres:17-alpine` service container
- Installs dependencies with `pnpm install --frozen-lockfile`
- Runs `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `pnpm test`
- Executes `pnpm db:migrate`, `pnpm db:seed`, and `RUN_PG_TESTS=true pnpm --filter @bastion/api test` against live Postgres
- Verifies multi-stage Docker builds for both `apps/api/Dockerfile` and `apps/web/Dockerfile`

### Docker Publish Workflow (`.github/workflows/docker-publish.yml`)

Triggered on pushes to `main`, `v*` version tags, or manual dispatch:

- Builds and pushes multi-stage images to GitHub Container Registry:
  - `ghcr.io/<owner>/bastion-api`
  - `ghcr.io/<owner>/bastion-web`
