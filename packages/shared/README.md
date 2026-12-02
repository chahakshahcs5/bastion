# `@bastion/shared`

Shared domain types, mode/world catalogs, multiplayer message contracts, and Zod validation schemas consumed by both `@bastion/web` and `@bastion/api`.

## Exports

- `GAME_MODE_IDS` (13 modes), `WORLD_IDS` (8 arenas), `MAX_PLAYERS_PER_ROOM`, `MAX_SAVE_PAYLOAD_BYTES`
- Combat, world, progression, multiplayer, and API DTO types
- `sanitizeCallsign` and Zod validation schemas (`authCredentialsSchema`, `loginCredentialsSchema`, `syncSaveSchema`, `submitLeaderboardSchema`)
