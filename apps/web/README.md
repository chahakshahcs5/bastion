# `@bastion/web`

Frontend 3D FPS application built with React 19, Three.js, Rapier3D WASM physics, Tailwind CSS v4, and Vite PWA.

## Scripts

```bash
pnpm --filter @bastion/web dev        # Start Vite dev server on :5173
pnpm --filter @bastion/web build      # Production build + service worker
pnpm --filter @bastion/web typecheck  # TypeScript check
pnpm --filter @bastion/web lint       # ESLint check
pnpm --filter @bastion/web test       # Run frontend unit & asset manifest tests
```

## Notes

- Static 3D `.glb` models, PBR textures, skyboxes, and audio assets live in `public/assets/`.
- In development, Vite proxies `/api` and `/ws` to `VITE_DEV_API_TARGET` (`http://localhost:3001`).
- In Docker/Nginx production (`nginx.conf`), Nginx serves `dist/` and proxies `/api/` and `/ws` to `api:3001`.
- For standalone static hosting, set `VITE_API_URL` and `VITE_WS_URL` at build time.
