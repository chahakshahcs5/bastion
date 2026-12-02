# `@bastion/api`

Modular Express + WebSocket backend service backed by Drizzle ORM and PostgreSQL.

## Directory Layout

- `src/config/` — Zod-validated environment configuration
- `src/db/` — `pg` pool with managed SSL detection, Drizzle schema, migrations, and seeding
- `src/repositories/` — PostgreSQL data-access layer
- `src/services/` — Business logic (auth, cloud save sync, leaderboard, multiplayer rooms)
- `src/controllers/` & `src/routes/` — Express routers mounted on `/api` and `/api/v1`
- `src/ws/` — WebSocket multiplayer gateway (`/ws`)
- `src/middleware/` — Security headers, CORS, rate-limiting, Bearer auth, validation, error handler
- `tests/` — Unit, HTTP/WS route (`supertest`), and PostgreSQL integration tests

## Scripts

```bash
pnpm --filter @bastion/api dev         # Watch mode API + WS server (:3001)
pnpm --filter @bastion/api build       # Compile TypeScript to dist/
pnpm --filter @bastion/api start       # Run compiled dist/index.js
pnpm --filter @bastion/api db:generate # Generate Drizzle SQL migrations
pnpm --filter @bastion/api db:migrate  # Apply migrations to PostgreSQL
pnpm --filter @bastion/api db:seed     # Seed initial global leaderboard rows
pnpm --filter @bastion/api test        # Run API unit & route tests
```

Run live PostgreSQL integration tests:

```bash
RUN_PG_TESTS=true pnpm --filter @bastion/api test
```
