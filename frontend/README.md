# Nexus frontend

## Run Locally

**Prerequisites:**  Node.js 22.18+

1. Install dependencies once at the repository root:
   `npm install`
2. Run the app from `frontend/`:
   `npm run dev`

With a migrated loopback `DATABASE_URL` ending in `_test`, an unused loopback `REDIS_URL` database, and `livekit-server` on PATH, run from the repo root with `LIVEKIT_E2E=1 HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/webrtc-late.spec.ts`.
