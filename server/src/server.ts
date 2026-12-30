import type { ThemeId } from '@bidverse/shared';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { getAiBudgetStatus } from './ai/geminiGenerator.js';
import { resolveCharacterImage } from './images/imageResolver.js';
import { RoomManager, type RoomManagerOptions } from './room/RoomManager.js';
import { RateLimiter } from './socket/rateLimiter.js';
import {
  DEFAULT_RATE_LIMITS,
  broadcastRoomEvents,
  registerSocketHandlers,
  type RateLimitConfig,
} from './socket/registerHandlers.js';

export interface AppServerOptions {
  roomManager?: Omit<RoomManagerOptions, 'onRoomEvent'>;
  rateLimits?: RateLimitConfig;
  corsOrigin?: string | string[];
}

export interface AppServer {
  app: express.Express;
  httpServer: http.Server;
  io: Server;
  roomManager: RoomManager;
  rateLimiter: RateLimiter;
  close: () => Promise<void>;
}

export function createAppServer(options: AppServerOptions = {}): AppServer {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: options.corsOrigin ?? '*',
      methods: ['GET', 'POST'],
    },
  });

  const rateLimiter = new RateLimiter();
  const roomManager = new RoomManager({
    ...options.roomManager,
    onRoomEvent: (code, state, events) => {
      broadcastRoomEvents(io, code, state, events);
    },
  });

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      uptime: process.uptime(),
      rooms: roomManager.getRoomCount(),
      aiBudget: getAiBudgetStatus(),
    });
  });

  app.get('/api/character-image', async (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const theme = typeof req.query.theme === 'string' ? (req.query.theme as ThemeId) : undefined;
    if (!name) {
      res.status(400).end();
      return;
    }
    const url = await resolveCharacterImage(name, theme);
    if (!url) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.redirect(302, url);
  });

  registerSocketHandlers(io, roomManager, rateLimiter, options.rateLimits ?? DEFAULT_RATE_LIMITS);

  // Serve built client in production / single-service mode
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io') || req.path === '/health') {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const close = async () => {
    roomManager.shutdown();
    rateLimiter.clearAll();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    if (httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  };

  return { app, httpServer, io, roomManager, rateLimiter, close };
}
