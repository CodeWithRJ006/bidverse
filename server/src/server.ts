import type { ThemeId } from '@bidverse/shared';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { getAiBudgetStatus } from './ai/geminiGenerator.js';
import { AnalyticsTracker } from './analytics/AnalyticsTracker.js';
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
  analytics: AnalyticsTracker;
  close: () => Promise<void>;
}

export function createAppServer(options: AppServerOptions = {}): AppServer {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    maxHttpBufferSize: 1e5,
    cors: {
      origin: options.corsOrigin ?? '*',
      methods: ['GET', 'POST'],
    },
  });

  const analytics = new AnalyticsTracker();
  const rateLimiter = new RateLimiter();
  const roomManager = new RoomManager({
    ...options.roomManager,
    onRoomEvent: (code, state, events) => {
      if (events.some((e) => e.type === 'AUCTION_FINISHED')) {
        analytics.recordMatchCompleted();
      }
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

  app.get('/api/analytics', (req, res) => {
    const expectedKey = (process.env.ADMIN_STATS_KEY ?? '').trim();
    if (!expectedKey) {
      res.status(503).json({ ok: false, error: 'Admin stats key not configured' });
      return;
    }
    const provided =
      (typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : '') ||
      (typeof req.query.key === 'string' ? req.query.key : '');
    const expectedBuf = Buffer.from(expectedKey);
    const providedBuf = Buffer.from(provided.trim());
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      res.status(401).json({ ok: false, error: 'Unauthorized' });
      return;
    }
    res.json(analytics.getSnapshot(roomManager.getRoomCount()));
  });

  app.post('/api/analytics/visit', (req, res) => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ??
      req.ip ??
      'anon';
    const limit = rateLimiter.check(`visit:${ip}`, { windowMs: 60_000, maxRequests: 20 });
    if (!limit.allowed) {
      res.status(429).json({ ok: false });
      return;
    }
    analytics.recordVisit(ip);
    res.json({ ok: true });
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
    res.redirect(302, `/api/img-proxy?url=${encodeURIComponent(url)}`);
  });

  const ALLOWED_IMAGE_HOSTS = new Set([
    'static.wikia.nocookie.net',
    'upload.wikimedia.org',
    'thumb.wikimedia.org',
    's4.anilist.co',
  ]);

  app.get('/api/img-proxy', async (req, res) => {
    const ip = req.ip ?? 'anon';
    const limit = rateLimiter.check(`img:${ip}`, { windowMs: 60_000, maxRequests: 180 });
    if (!limit.allowed) {
      res.status(429).end();
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).end();
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname)) {
        res.status(403).end();
        return;
      }
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BidVerse/1.0)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  registerSocketHandlers(
    io,
    roomManager,
    rateLimiter,
    options.rateLimits ?? DEFAULT_RATE_LIMITS,
    analytics,
  );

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

  // Express global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Express error:', err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: 'Internal server error' });
    }
  });

  const close = async () => {
    roomManager.shutdown();
    rateLimiter.clearAll();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    if (httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  };

  return { app, httpServer, io, roomManager, rateLimiter, analytics, close };
}
