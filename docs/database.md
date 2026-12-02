# BASTION Database Guide (PostgreSQL + Drizzle ORM)

BASTION uses **PostgreSQL** with **Drizzle ORM** (`drizzle-orm/node-postgres`) and SQL migrations stored in `apps/api/drizzle/`.

## Schema Overview

```mermaid
erDiagram
  users ||--o{ sessions : "has (cascade)"
  users ||--o| player_saves : "has (cascade)"
  users ||--o{ global_leaderboard : "posts (set null)"

  users {
    uuid id PK
    varchar callsign "unique lower(callsign)"
    text password_hash "scrypt 64B hex"
    text password_salt "16B hex"
    timestamptz created_at
  }

  sessions {
    varchar token_hash PK "SHA-256 hex"
    uuid user_id FK
    timestamptz expires_at
  }

  player_saves {
    uuid user_id PK
    jsonb progression
    jsonb career
    timestamptz updated_at
  }

  global_leaderboard {
    varchar id PK
    uuid user_id FK
    varchar callsign
    integer prestige_level
    integer score
    integer kills
    integer headshots
    integer accuracy_percent
    varchar mode_id
    varchar world_id
    varchar outcome
    timestamptz recorded_at
    boolean is_seeded
  }
```

### Indexes

- `users_callsign_lower_idx` — Unique functional B-tree index on `lower(callsign)` to enforce case-insensitive uniqueness without requiring `citext`.
- `idx_sessions_user` & `idx_sessions_expires_at` — Fast session lookup and expired-session pruning.
- `idx_leaderboard_score` — `(score DESC, recorded_at DESC)` for global top scores.
- `idx_leaderboard_mode` — `(mode_id, score DESC)` for per-mode leaderboard filtering.

---

## Managed Cloud Postgres & SSL (Aiven, Neon, RDS, Supabase)

`apps/api/src/db/index.ts` includes `buildPgPoolConfig()` to handle TLS cleanly across both local and managed PostgreSQL providers:

- If `DATABASE_URL` includes `sslmode=require` (e.g., Aiven Cloud PostgreSQL), TLS is enabled automatically with `rejectUnauthorized: false` unless overridden.
- For strict CA pinning, set `DATABASE_SSL_CA` to a PEM file path or inline PEM certificate and `DATABASE_SSL_REJECT_UNAUTHORIZED=true` (or use `sslmode=verify-full`).
- For local non-TLS Postgres (or `sslmode=disable`), plain TCP is used automatically.

Never commit `.env` or real connection strings into version control — `.env` is ignored in `.gitignore` and `.dockerignore`.

---

## Migrations & Seeding Commands

Run from the monorepo root:

```bash
# Generate new SQL migration files after editing apps/api/src/db/schema.ts
pnpm db:generate

# Apply pending migrations to DATABASE_URL
pnpm db:migrate

# Seed default global leaderboard entries (idempotent: only inserts when empty)
pnpm db:seed
```

In production (`AUTO_MIGRATE=true`, `AUTO_SEED=true` by default in `apps/api/src/config/env.ts`), the API server automatically runs migrations and seeds default leaderboard entries on boot before opening HTTP traffic.
