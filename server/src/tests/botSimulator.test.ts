import {
  calculateMaxAllowedBid,
  canPlayerActOnLot,
  getMinNextBid,
  SQUAD_SIZE,
  type PublicRoomSnapshot,
} from '@bidverse/shared';
import crypto from 'node:crypto';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppServer, type AppServer } from '../server.js';

interface AckResponse<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  errorCode?: string;
  data?: T;
}

function emitAck<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown = {},
): Promise<AckResponse<T>> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: AckResponse<T>) => resolve(res));
  });
}

function connectSocket(url: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(err));
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Socket.IO Layer & 20-Game Bot Simulator', () => {
  let server: AppServer;
  let serverUrl: string;

  beforeAll(async () => {
    server = createAppServer({
      roomManager: {
        lotDurationMs: 120,
        bidExtensionMinMs: 60,
        hostDropTimeoutMs: 150,
      },
      rateLimits: {
        create: { windowMs: 60_000, maxRequests: 100 },
        join: { windowMs: 60_000, maxRequests: 500 },
        bid: { windowMs: 1_000, maxRequests: 50 },
        reaction: { windowMs: 5_000, maxRequests: 50 },
      },
    });
    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test server');
    }
    serverUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await server.close();
  });

  it('handles create, join, duplicate nickname rejection, host transfer on drop, and tab takeover', async () => {
    const s1 = await connectSocket(serverUrl);
    const s2 = await connectSocket(serverUrl);
    const s2Dup = await connectSocket(serverUrl);
    const s1NewTab = await connectSocket(serverUrl);

    const token1 = 'tok-host-1111111111111111';
    const token2 = 'tok-p2-22222222222222222';

    try {
      const createRes = await emitAck<{ code: string; playerId: string; snapshot: PublicRoomSnapshot }>(
        s1,
        'room:create',
        { nickname: 'HostBot', avatar: '🦊', sessionToken: token1 },
      );
      expect(createRes.ok).toBe(true);
      const code = createRes.data!.code;

      const joinRes = await emitAck<{ playerId: string }>(s2, 'room:join', {
        code,
        nickname: 'PlayerTwo',
        avatar: '🐯',
        sessionToken: token2,
      });
      expect(joinRes.ok).toBe(true);
      const p2Id = joinRes.data!.playerId;

      // Duplicate nickname rejected
      const dupNickRes = await emitAck(s2Dup, 'room:join', {
        code,
        nickname: 'playertwo',
        avatar: '🐼',
        sessionToken: 'tok-p3-33333333333333333',
      });
      expect(dupNickRes.ok).toBe(false);
      expect(dupNickRes.errorCode).toBe('DUPLICATE_NICKNAME');

      // Tab takeover on s1NewTab
      const takenOverPromise = new Promise<void>((resolve) => {
        s1.once('session:takenOver', () => resolve());
      });
      const takeoverRes = await emitAck(s1NewTab, 'room:reconnect', {
        code,
        sessionToken: token1,
      });
      expect(takeoverRes.ok).toBe(true);
      await takenOverPromise;

      // Host drop -> after 150ms, host transfers to PlayerTwo
      const hostChangedPromise = new Promise<string>((resolve) => {
        s2.once('host:changed', (payload: { newHostId: string }) => resolve(payload.newHostId));
      });
      s1NewTab.disconnect();
      const newHostId = await hostChangedPromise;
      expect(newHostId).toBe(p2Id);
    } finally {
      s1.disconnect();
      s2.disconnect();
      s2Dup.disconnect();
      s1NewTab.disconnect();
    }
  });

  it('enforces rate limits and rejects invalid payloads without crashing', async () => {
    const rateServer = createAppServer({
      rateLimits: {
        create: { windowMs: 60_000, maxRequests: 3 },
        join: { windowMs: 60_000, maxRequests: 10 },
        bid: { windowMs: 1_000, maxRequests: 2 },
        reaction: { windowMs: 5_000, maxRequests: 2 },
      },
    });
    await new Promise<void>((resolve) => rateServer.httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = rateServer.httpServer.address();
    const url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    const client = await connectSocket(url);

    try {
      // Invalid payload
      const badCreate = await emitAck(client, 'room:create', { nickname: 'A' }); // too short + missing fields
      expect(badCreate.ok).toBe(false);

      // Rate limit create (max 2)
      const r1 = await emitAck(client, 'room:create', {
        nickname: 'UserOne',
        avatar: '🦊',
        sessionToken: 'tok-rate-1111111111111111',
      });
      const r2 = await emitAck(client, 'room:create', {
        nickname: 'UserTwo',
        avatar: '🦊',
        sessionToken: 'tok-rate-2222222222222222',
      });
      const r3 = await emitAck(client, 'room:create', {
        nickname: 'UserThree',
        avatar: '🦊',
        sessionToken: 'tok-rate-3333333333333333',
      });
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r3.ok).toBe(false);
      expect(r3.errorCode).toBe('RATE_LIMITED');
    } finally {
      client.disconnect();
      await rateServer.close();
    }
  });

  async function runFullBotGame(botCount: 5 | 10, gameIndex: number): Promise<void> {
    interface Bot {
      index: number;
      nickname: string;
      token: string;
      playerId: string;
      socket: Socket;
      snapshot: PublicRoomSnapshot | null;
      reconnecting: boolean;
    }

    const bots: Bot[] = [];
    for (let i = 0; i < botCount; i++) {
      const socket = await connectSocket(serverUrl);
      bots.push({
        index: i,
        nickname: `Bot_${gameIndex}_${i}`,
        token: `bot-token-${gameIndex}-${i}-${crypto.randomUUID()}`,
        playerId: '',
        socket,
        snapshot: null,
        reconnecting: false,
      });
    }

    let latestSnapshot: PublicRoomSnapshot | null = null;
    let finished = false;
    let roomCode = '';

    const attachListeners = (bot: Bot) => {
      bot.socket.on('room:snapshot', (payload: { snapshot: PublicRoomSnapshot }) => {
        bot.snapshot = payload.snapshot;
        latestSnapshot = payload.snapshot;
        if (payload.snapshot.phase === 'RESULTS') {
          finished = true;
        }
      });
      bot.socket.on('lot:started', (payload: { lot: PublicRoomSnapshot['currentLot'] }) => {
        if (bot.snapshot) {
          bot.snapshot = { ...bot.snapshot, currentLot: payload.lot };
        }
        if (latestSnapshot) {
          latestSnapshot = { ...latestSnapshot, currentLot: payload.lot };
        }
      });
      bot.socket.on('lot:updated', (payload: { lot: PublicRoomSnapshot['currentLot'] }) => {
        if (bot.snapshot) {
          bot.snapshot = { ...bot.snapshot, currentLot: payload.lot };
        }
        if (latestSnapshot) {
          latestSnapshot = { ...latestSnapshot, currentLot: payload.lot };
        }
      });
      bot.socket.on('auction:finished', () => {
        finished = true;
      });
    };

    try {
      for (const bot of bots) {
        attachListeners(bot);
      }

      // Host creates room
      const host = bots[0]!;
      const createRes = await emitAck<{
        code: string;
        playerId: string;
        snapshot: PublicRoomSnapshot;
      }>(host.socket, 'room:create', {
        nickname: host.nickname,
        avatar: '🤖',
        sessionToken: host.token,
      });
      expect(createRes.ok).toBe(true);
      roomCode = createRes.data!.code;
      host.playerId = createRes.data!.playerId;
      host.snapshot = createRes.data!.snapshot;
      latestSnapshot = host.snapshot;

      // Other bots join
      for (let i = 1; i < bots.length; i++) {
        const bot = bots[i]!;
        const joinRes = await emitAck<{ playerId: string; snapshot: PublicRoomSnapshot }>(
          bot.socket,
          'room:join',
          {
            code: roomCode,
            nickname: bot.nickname,
            avatar: '🤖',
            sessionToken: bot.token,
          },
        );
        expect(joinRes.ok).toBe(true);
        bot.playerId = joinRes.data!.playerId;
        bot.snapshot = joinRes.data!.snapshot;
      }

      // Generate list & start auction
      const genRes = await emitAck(host.socket, 'room:generateList', {});
      expect(genRes.ok).toBe(true);

      const startRes = await emitAck(host.socket, 'room:startAuction', {});
      expect(startRes.ok).toBe(true);

      // Drive bots until auction finishes
      let ticks = 0;
      while (!finished && ticks < 500) {
        ticks++;
        await delay(25);

        // Pick a few bots to act each tick
        for (const bot of bots) {
          if (finished) break;
          if (bot.reconnecting || !bot.socket.connected) continue;

          // 3% chance to send an invalid message (never crashes server)
          if (Math.random() < 0.03) {
            void emitAck(bot.socket, 'auction:bid', {
              lotId: 'bad-lot',
              requestId: crypto.randomUUID(),
              amount: -50,
            });
          }

          // 2% chance for a non-host bot to disconnect and reconnect
          if (bot.index !== 0 && Math.random() < 0.02) {
            bot.reconnecting = true;
            bot.socket.disconnect();
            setTimeout(async () => {
              if (finished) {
                bot.reconnecting = false;
                return;
              }
              try {
                const newSock = await connectSocket(serverUrl);
                if (finished) {
                  newSock.disconnect();
                  return;
                }
                bot.socket = newSock;
                attachListeners(bot);
                const rec = await emitAck<{ snapshot: PublicRoomSnapshot }>(
                  newSock,
                  'room:reconnect',
                  { code: roomCode, sessionToken: bot.token },
                );
                if (rec.ok && rec.data?.snapshot) {
                  bot.snapshot = rec.data.snapshot;
                  latestSnapshot = rec.data.snapshot;
                }
              } catch {
                // Ignore if server closed as game ended
              } finally {
                bot.reconnecting = false;
              }
            }, 30);
            continue;
          }

          const snap = latestSnapshot;
          if (!snap || snap.phase !== 'AUCTION' || !snap.currentLot) continue;
          const me = snap.players.find((p) => p.id === bot.playerId);
          if (!me) continue;

          const lot = snap.currentLot;

          // If timer expired, host sells (if there is a highest bidder) or skips
          if (lot.timerExpired) {
            if (bot.index === 0) {
              if (lot.highestBidderId) {
                void emitAck(bot.socket, 'host:control', { action: 'sell' });
              } else {
                void emitAck(bot.socket, 'host:control', { action: 'skip' });
              }
            }
            continue;
          }

          const eligibility = canPlayerActOnLot(me, lot, snap.phase);
          if (!eligibility.eligible) continue;

          const minBid = getMinNextBid(lot);
          const maxBid = calculateMaxAllowedBid(me.purse, me.squad.length);

          if (Math.random() < 0.45 && maxBid >= minBid && lot.currentBid < 220) {
            const bidAmount = Math.min(maxBid, minBid + (Math.random() < 0.3 ? 5 : 0));
            void emitAck(bot.socket, 'auction:bid', {
              lotId: lot.lotId,
              requestId: crypto.randomUUID(),
              amount: bidAmount,
            });
          } else if (!lot.passedPlayerIds.includes(me.id)) {
            void emitAck(bot.socket, 'auction:pass', {
              lotId: lot.lotId,
              requestId: crypto.randomUUID(),
            });
          }
        }
      }

      // Wait briefly for final snapshot if needed
      if (!finished || latestSnapshot?.phase !== 'RESULTS') {
        await delay(100);
      }

      // Pull authoritative room state from RoomManager to verify all invariants
      const finalRoom = server.roomManager.getRoom(roomCode);
      expect(finalRoom).toBeDefined();
      expect(finalRoom!.phase).toBe('RESULTS');
      expect(finalRoom!.players).toHaveLength(botCount);

      const ownedCharacterIds = new Set<string>();
      for (const player of finalRoom!.players) {
        // Every player has exactly 5 characters
        expect(player.squad).toHaveLength(SQUAD_SIZE);
        // No purse is negative
        expect(player.purse).toBeGreaterThanOrEqual(0);
        // No character is owned twice
        for (const member of player.squad) {
          expect(ownedCharacterIds.has(member.id)).toBe(false);
          ownedCharacterIds.add(member.id);
        }
      }
    } finally {
      for (const bot of bots) {
        bot.socket.disconnect();
      }
      if (roomCode) {
        server.roomManager.deleteRoom(roomCode);
      }
    }
  }

  // Run 20 full games: 10 with 5 bots, 10 with 10 bots
  for (let game = 1; game <= 10; game++) {
    it(`completes 5-bot full game #${game} with all invariants satisfied`, async () => {
      await runFullBotGame(5, game);
    }, 30_000);
  }

  for (let game = 11; game <= 20; game++) {
    it(`completes 10-bot full game #${game} with all invariants satisfied`, async () => {
      await runFullBotGame(10, game);
    }, 45_000);
  }
});
