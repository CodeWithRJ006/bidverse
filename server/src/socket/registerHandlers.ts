import {
  BackInSchema,
  BidSchema,
  ChatMessageSchema,
  CreateRoomSchema,
  HostControlSchema,
  JoinRoomSchema,
  PassSchema,
  ReactionSchema,
  ReconnectRoomSchema,
  SelectThemeSchema,
  SetSquadSizeSchema,
  UpdatePoolSchema,
  VoteBestSquadSchema,
  type RoomState,
} from '@bidverse/shared';
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { z } from 'zod';
import type { AnalyticsTracker } from '../analytics/AnalyticsTracker.js';
import { toPublicSnapshot, type EngineEvent } from '../engine/AuctionEngine.js';
import type { RoomManager } from '../room/RoomManager.js';
import { RateLimiter, type RateLimitRule } from './rateLimiter.js';

export type AckFn = (res: { ok: boolean; error?: string; errorCode?: string; data?: unknown }) => void;

export interface RateLimitConfig {
  create: RateLimitRule;
  join: RateLimitRule;
  bid: RateLimitRule;
  reaction: RateLimitRule;
}

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  create: { windowMs: 60_000, maxRequests: 10 },
  join: { windowMs: 60_000, maxRequests: 30 },
  bid: { windowMs: 1_000, maxRequests: 10 },
  reaction: { windowMs: 5_000, maxRequests: 10 },
};

function safeAck(ack: unknown, payload: { ok: boolean; error?: string; errorCode?: string; data?: unknown }): void {
  if (typeof ack === 'function') {
    (ack as AckFn)(payload);
  }
}

function parsePayload<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? 'Invalid payload';
    throw new Error(msg);
  }
  return result.data;
}

export function broadcastRoomEvents(
  io: Server,
  roomCode: string,
  state: RoomState,
  events: EngineEvent[],
): void {
  const serverTime = Date.now();
  const snapshot = toPublicSnapshot(state);

  for (const event of events) {
    switch (event.type) {
      case 'SESSION_TAKEN_OVER': {
        const oldSocket = io.sockets.sockets.get(event.oldConnectionId);
        if (oldSocket) {
          oldSocket.emit('session:takenOver', {
            message: 'Session opened in a newer tab',
          });
          void oldSocket.leave(roomCode);
          oldSocket.data.roomCode = undefined;
          oldSocket.data.playerId = undefined;
        }
        break;
      }
      case 'HOST_CHANGED':
        io.to(roomCode).emit('host:changed', {
          newHostId: event.newHostId,
          reason: event.reason,
        });
        break;
      case 'LOT_STARTED':
        io.to(roomCode).emit('lot:started', { lot: event.lot, serverTime });
        break;
      case 'LOT_UPDATED':
        io.to(roomCode).emit('lot:updated', { lot: event.lot, serverTime });
        break;
      case 'LOT_CLOSED':
        io.to(roomCode).emit('lot:closed', {
          lotId: event.lotId,
          outcome: event.outcome,
          winnerId: event.winnerId,
          amount: event.amount,
          character: event.character,
          serverTime,
        });
        break;
      case 'LOT_RESTARTED':
        io.to(roomCode).emit('lot:restarted', {
          lot: event.lot,
          reason: event.reason,
          serverTime,
        });
        break;
      case 'AUCTION_PAUSED':
        io.to(roomCode).emit('auction:paused', {
          pausedRemainingMs: event.pausedRemainingMs,
        });
        break;
      case 'AUCTION_RESUMED':
        io.to(roomCode).emit('auction:resumed', {
          endsAt: event.endsAt,
          serverTime,
        });
        break;
      case 'AUCTION_FINISHED':
        io.to(roomCode).emit('auction:finished', { serverTime });
        break;
      case 'ROOM_UPDATED': {
        const roomSockets = io.sockets.adapter.rooms.get(roomCode);
        if (roomSockets) {
          for (const socketId of roomSockets) {
            const targetSocket = io.sockets.sockets.get(socketId);
            if (!targetSocket) continue;
            const viewerId = targetSocket.data.playerId as string | undefined;
            targetSocket.emit('room:snapshot', {
              snapshot: toPublicSnapshot(state, viewerId),
              serverTime,
            });
          }
        }
        break;
      }
    }
  }
}

export function registerSocketHandlers(
  io: Server,
  roomManager: RoomManager,
  rateLimiter: RateLimiter,
  rateLimits: RateLimitConfig = DEFAULT_RATE_LIMITS,
  analytics?: AnalyticsTracker,
): void {
  io.on('connection', (socket: Socket) => {
    const clientIp = socket.handshake.address || socket.id;
    analytics?.recordSocketConnected(socket.id);

    const withHandler = <T>(
      schema: z.ZodType<T> | null,
      fn: (data: T) => Promise<void> | void,
    ) => {
      return async (rawPayload: unknown, ack?: unknown) => {
        try {
          const parsed = schema ? parsePayload(schema, rawPayload) : (rawPayload as T);
          await fn(parsed);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unexpected server error';
          safeAck(ack, { ok: false, error: message, errorCode: 'BAD_REQUEST' });
        }
      };
    };

    const requireRoomContext = (): { code: string; playerId: string } => {
      const code = socket.data.roomCode as string | undefined;
      const playerId = socket.data.playerId as string | undefined;
      if (!code || !playerId) {
        throw new Error('You are not in a room');
      }
      return { code, playerId };
    };

    socket.on('room:create', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const limit = rateLimiter.check(`create:${clientIp}`, rateLimits.create);
        if (!limit.allowed) {
          safeAck(ack, {
            ok: false,
            error: 'Too many rooms created. Please wait a moment.',
            errorCode: 'RATE_LIMITED',
          });
          return;
        }

        const data = parsePayload(CreateRoomSchema, rawPayload);
        const { state, playerId } = await roomManager.createRoom({
          nickname: data.nickname,
          avatar: data.avatar,
          sessionToken: data.sessionToken,
          connectionId: socket.id,
          controllerOnly: data.controllerOnly,
        });

        socket.data.roomCode = state.code;
        socket.data.playerId = playerId;
        await socket.join(state.code);
        analytics?.recordRoomCreated();

        const snapshot = toPublicSnapshot(state, playerId);
        safeAck(ack, {
          ok: true,
          data: {
            code: state.code,
            playerId,
            snapshot,
            serverTime: Date.now(),
          },
        });
      } catch (err) {
        safeAck(ack, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to create room',
        });
      }
    });

    socket.on('room:join', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const limit = rateLimiter.check(`join:${clientIp}`, rateLimits.join);
        if (!limit.allowed) {
          safeAck(ack, {
            ok: false,
            error: 'Too many join attempts. Please wait a moment.',
            errorCode: 'RATE_LIMITED',
          });
          return;
        }

        const data = parsePayload(JoinRoomSchema, rawPayload);
        const res = await roomManager.joinRoom({
          code: data.code,
          nickname: data.nickname,
          avatar: data.avatar,
          sessionToken: data.sessionToken,
          connectionId: socket.id,
        });

        if (!res.ok) {
          safeAck(ack, { ok: false, error: res.error, errorCode: res.errorCode });
          return;
        }

        const playerId = res.data?.playerId as string;
        socket.data.roomCode = res.state.code;
        socket.data.playerId = playerId;
        await socket.join(res.state.code);

        safeAck(ack, {
          ok: true,
          data: {
            code: res.state.code,
            playerId,
            snapshot: toPublicSnapshot(res.state, playerId),
            serverTime: Date.now(),
          },
        });
      } catch (err) {
        safeAck(ack, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to join room',
        });
      }
    });

    socket.on('room:reconnect', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const limit = rateLimiter.check(`join:${clientIp}`, rateLimits.join);
        if (!limit.allowed) {
          safeAck(ack, {
            ok: false,
            error: 'Too many reconnect attempts. Please wait a moment.',
            errorCode: 'RATE_LIMITED',
          });
          return;
        }

        const data = parsePayload(ReconnectRoomSchema, rawPayload);
        const res = await roomManager.reconnect({
          code: data.code,
          sessionToken: data.sessionToken,
          connectionId: socket.id,
        });

        if (!res.ok) {
          safeAck(ack, { ok: false, error: res.error, errorCode: res.errorCode });
          return;
        }

        const playerId = res.data?.playerId as string;
        socket.data.roomCode = res.state.code;
        socket.data.playerId = playerId;
        await socket.join(res.state.code);

        safeAck(ack, {
          ok: true,
          data: {
            code: res.state.code,
            playerId,
            snapshot: toPublicSnapshot(res.state, playerId),
            serverTime: Date.now(),
          },
        });
      } catch (err) {
        safeAck(ack, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to reconnect',
        });
      }
    });

    socket.on('room:setSquadSize', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(SetSquadSizeSchema, rawPayload);
        const res = await roomManager.setSquadSize({
          code,
          actorId: playerId,
          squadSize: data.squadSize,
        });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Failed to set squad size' });
      }
    });

    socket.on('room:selectTheme', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(SelectThemeSchema, rawPayload);
        const res = await roomManager.selectTheme({
          code,
          actorId: playerId,
          themeId: data.themeId,
          customTopic: data.customTopic,
        });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Failed to select theme' });
      }
    });

    socket.on('room:generateList', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const customTopic =
          rawPayload && typeof rawPayload === 'object' && 'customTopic' in rawPayload
            ? String((rawPayload as { customTopic?: unknown }).customTopic ?? '')
            : undefined;
        const res = await roomManager.generateList({ code, actorId: playerId, customTopic });
        safeAck(
          ack,
          res.ok
            ? { ok: true, data: { snapshot: toPublicSnapshot(res.state, playerId) } }
            : { ok: false, error: res.error, errorCode: res.errorCode, data: res.data },
        );
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Failed to generate list' });
      }
    });

    socket.on('room:updatePool', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(UpdatePoolSchema, rawPayload);
        const res = await roomManager.updatePool({ code, actorId: playerId, update: data });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Failed to update pool' });
      }
    });

    socket.on('room:startAuction', async (_rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const res = await roomManager.startAuction({ code, actorId: playerId });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Failed to start auction' });
      }
    });

    socket.on('auction:bid', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const limit = rateLimiter.check(`bid:${playerId}`, rateLimits.bid);
        if (!limit.allowed) {
          safeAck(ack, {
            ok: false,
            error: 'Slow down! Too many bids per second.',
            errorCode: 'RATE_LIMITED',
          });
          return;
        }
        const data = parsePayload(BidSchema, rawPayload);
        const res = await roomManager.placeBid({
          code,
          playerId,
          lotId: data.lotId,
          requestId: data.requestId,
          amount: data.amount,
        });
        if (res.ok) {
          analytics?.recordBidPlaced();
        }
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Invalid bid' });
      }
    });

    socket.on('auction:pass', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(PassSchema, rawPayload);
        const res = await roomManager.passLot({
          code,
          playerId,
          lotId: data.lotId,
          requestId: data.requestId,
        });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Invalid pass' });
      }
    });

    socket.on('auction:backIn', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(BackInSchema, rawPayload);
        const res = await roomManager.backInLot({
          code,
          playerId,
          lotId: data.lotId,
          requestId: data.requestId,
        });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Invalid back-in' });
      }
    });

    socket.on('host:control', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(HostControlSchema, rawPayload);
        const res = await roomManager.hostControl({
          code,
          actorId: playerId,
          action: data.action,
          targetPlayerId: data.targetPlayerId,
          characterId: data.characterId,
          character: data.character,
        });
        if (res.ok && data.action === 'kick' && data.targetPlayerId) {
          // Disconnect/remove kicked player's socket from room
          for (const [, s] of io.sockets.sockets) {
            if (s.data.roomCode === code && s.data.playerId === data.targetPlayerId) {
              s.emit('player:kicked', { message: 'You were removed by the host' });
              void s.leave(code);
              s.data.roomCode = undefined;
              s.data.playerId = undefined;
            }
          }
        }
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Host control failed' });
      }
    });

    socket.on('results:voteBestSquad', async (rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const data = parsePayload(VoteBestSquadSchema, rawPayload);
        const res = await roomManager.voteBestSquad({
          code,
          playerId,
          targetPlayerId: data.targetPlayerId,
        });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Vote failed' });
      }
    });

    socket.on('room:rematch', async (_rawPayload: unknown, ack?: unknown) => {
      try {
        const { code, playerId } = requireRoomContext();
        const res = await roomManager.rematch({ code, actorId: playerId });
        safeAck(ack, res.ok ? { ok: true } : { ok: false, error: res.error, errorCode: res.errorCode });
      } catch (err) {
        safeAck(ack, { ok: false, error: err instanceof Error ? err.message : 'Rematch failed' });
      }
    });

    socket.on(
      'chat:send',
      withHandler(ChatMessageSchema, (data) => {
        const { code, playerId } = requireRoomContext();
        const limit = rateLimiter.check(`chat:${playerId}`, {
          windowMs: 5_000,
          maxRequests: 15,
        });
        if (!limit.allowed) {
          throw new Error('Chat rate limit exceeded');
        }
        const room = roomManager.getRoom(code);
        const player = room?.players.find((p) => p.id === playerId);
        if (!player) throw new Error('Player not found');
        analytics?.recordChatMessage();
        io.to(code).emit('chat:broadcast', {
          id: crypto.randomUUID(),
          playerId,
          nickname: player.nickname,
          avatar: player.avatar,
          text: data.text,
          timestamp: Date.now(),
        });
      }),
    );

    socket.on(
      'reaction:send',
      withHandler(ReactionSchema, (data) => {
        const { code, playerId } = requireRoomContext();
        const limit = rateLimiter.check(`reaction:${playerId}`, rateLimits.reaction);
        if (!limit.allowed) {
          throw new Error('Reaction rate limit exceeded');
        }
        const room = roomManager.getRoom(code);
        const player = room?.players.find((p) => p.id === playerId);
        if (!player) throw new Error('Player not found');
        io.to(code).emit('reaction:broadcast', {
          playerId,
          nickname: player.nickname,
          emoji: data.emoji,
        });
      }),
    );

    socket.on('disconnect', () => {
      analytics?.recordSocketDisconnected(socket.id);
      const code = socket.data.roomCode as string | undefined;
      const playerId = socket.data.playerId as string | undefined;
      if (code && playerId) {
        void roomManager.disconnect({ code, playerId, connectionId: socket.id });
      }
    });
  });
}
