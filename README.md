# BidVerse

Real-time online multiplayer squad auction game built with TypeScript, React, Vite, Tailwind CSS, Framer Motion, Express, and Socket.IO.

## Features

- **No Login Required**: Join with a nickname, avatar, and automatic `localStorage` session token for instant reconnects.
- **Server-Authoritative Engine**: Per-room FIFO `ActionQueue`, Zod validation on every socket payload, server-owned timers, and idempotent `(lotId, requestId)` bid handling.
- **8 Built-in Packs (80+ entries each)**: Marvel, DC, Gods & Mythology, Indian Cricketers, World Cricketers, Cartoons, Anime, and Footballers — works 100% offline with no API key.
- **Custom AI Topics**: Server-only Gemini API integration with strict JSON validation, deduplication, shortfall detection, topic moderation, and per-room quota limits.

## Local Setup

1. **Install dependencies** (Node.js LTS 20+ recommended):
   ```bash
   npm install
   ```
2. **Build shared, client, and server**:
   ```bash
   npm run build
   ```
3. **Run in production (single service serving client + sockets)**:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

4. **Run in development**:
   - Terminal 1 (server): `npx tsc -p server/tsconfig.json && node server/dist/index.js`
   - Terminal 2 (Vite client): `npm run dev`

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP & Socket.IO server port |
| `MIN_PLAYERS` | `5` | Minimum players required to start an auction |
| `GEMINI_API_KEY` | *(empty)* | Optional Google Gemini API key for custom topics (server-only) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model used for custom topic generation |
| `REDIS_URL` | *(empty)* | Optional Redis URL for room snapshot persistence |

## Testing & Verification

- Typecheck all workspaces:
  ```bash
  npm run typecheck
  ```
- Run Vitest unit tests + 20-game Socket.IO bot simulator:
  ```bash
  npm test
  ```

## Deployment

Deploy as a single Node.js web service (Render, Railway, Fly.io, Cloud Run):
- **Build command**: `npm install --include=dev && npm run build`
- **Start command**: `npm start`
- **Health check**: `GET /health`
