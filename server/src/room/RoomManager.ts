import {
  BID_EXTENSION_MIN_MS,
  DEFAULT_MIN_PLAYERS,
  HOST_DROP_TIMEOUT_MS,
  IDLE_ROOM_TTL_MS,
  LOT_DURATION_MS,
  MAX_AI_GENERATIONS_PER_ROOM,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  calculatePoolSize,
  type Character,
  type ListGenerationResult,
  type RoomState,
  type ThemeId,
} from '@bidverse/shared';
import crypto from 'node:crypto';
import {
  generateCustomList,
  type GenerateCustomListOptions,
} from '../ai/geminiGenerator.js';
import { ActionQueue } from '../engine/ActionQueue.js';
import {
  applyGeneratedList,
  backInLot,
  checkHostDropFailover,
  closeCurrentLot,
  createRoom,
  disconnectPlayer,
  expireLotTimer,
  hostControl,
  joinRoom,
  paceAndShufflePool,
  passLot,
  placeBid,
  reconnectPlayer,
  rematch,
  restoreRedisSnapshot,
  selectTheme,
  serializeRedisSnapshot,
  setSquadSize,
  startAuction,
  updatePool,
  voteBestSquad,
  type EngineEvent,
  type EngineResult,
} from '../engine/AuctionEngine.js';
import { getBuiltInPack } from '../packs/packLoader.js';
import type { SnapshotStore } from '../storage/snapshotStore.js';
import { TimerManager } from './TimerManager.js';

export interface RoomManagerOptions {
  minPlayers?: number;
  lotDurationMs?: number;
  bidExtensionMinMs?: number;
  hostDropTimeoutMs?: number;
  idleRoomTtlMs?: number;
  snapshotStore?: SnapshotStore;
  onRoomEvent?: (roomCode: string, state: RoomState, events: EngineEvent[]) => void;
  onRoomExpired?: (roomCode: string) => void;
}

export class RoomManager {
  private rooms = new Map<string, RoomState>();
  private queue = new ActionQueue();
  private timers = new TimerManager();

  private readonly minPlayers: number;
  private readonly lotDurationMs: number;
  private readonly bidExtensionMinMs: number;
  private readonly hostDropTimeoutMs: number;
  private readonly idleRoomTtlMs: number;
  private readonly snapshotStore?: SnapshotStore;
  private readonly onRoomEvent?: (roomCode: string, state: RoomState, events: EngineEvent[]) => void;
  private readonly onRoomExpired?: (roomCode: string) => void;

  constructor(options: RoomManagerOptions = {}) {
    this.minPlayers = options.minPlayers ?? DEFAULT_MIN_PLAYERS;
    this.lotDurationMs = options.lotDurationMs ?? LOT_DURATION_MS;
    this.bidExtensionMinMs = options.bidExtensionMinMs ?? BID_EXTENSION_MIN_MS;
    this.hostDropTimeoutMs = options.hostDropTimeoutMs ?? HOST_DROP_TIMEOUT_MS;
    this.idleRoomTtlMs = options.idleRoomTtlMs ?? IDLE_ROOM_TTL_MS;
    this.snapshotStore = options.snapshotStore;
    this.onRoomEvent = options.onRoomEvent;
    this.onRoomExpired = options.onRoomExpired;
  }

  async restoreFromStore(): Promise<number> {
    if (!this.snapshotStore) return 0;
    const rawList = await this.snapshotStore.loadAll();
    const now = Date.now();
    let count = 0;
    for (const raw of rawList) {
      try {
        const restored = restoreRedisSnapshot(raw, now);
        this.rooms.set(restored.code, restored);
        this.resetIdleTimer(restored.code);
        count++;
      } catch {
        // Ignore corrupted snapshot
      }
    }
    return count;
  }

  getRoom(code: string): RoomState | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        const idx = crypto.randomInt(0, ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Unable to generate unique room code');
  }

  private resetIdleTimer(code: string): void {
    this.timers.scheduleIdleTimer(code, this.idleRoomTtlMs, () => {
      this.deleteRoom(code);
      this.onRoomExpired?.(code);
    });
  }

  deleteRoom(code: string): void {
    const normalized = code.toUpperCase();
    this.timers.clearRoom(normalized);
    this.queue.clear(normalized);
    this.rooms.delete(normalized);
    void this.snapshotStore?.delete(normalized);
  }

  private syncTimersAndEmit(code: string, result: EngineResult): void {
    if (!result.ok) {
      return;
    }

    this.rooms.set(code, result.state);
    this.resetIdleTimer(code);
    void this.snapshotStore?.save(code, serializeRedisSnapshot(result.state));

    const state = result.state;

    // Sync lot timer
    if (
      state.phase === 'AUCTION' &&
      state.currentLot &&
      !state.currentLot.timerExpired
    ) {
      const delay = Math.max(0, state.currentLot.endsAt - Date.now());
      const lotId = state.currentLot.lotId;
      this.timers.scheduleLotTimer(code, delay, () => {
        void this.handleLotTimeout(code, lotId);
      });
    } else {
      this.timers.clearLotTimer(code);
    }

    // Sync host drop failover timer
    const host = state.players.find((p) => p.isHost);
    if (host && !host.connected && host.disconnectedAt !== null) {
      const hasConnectedOther = state.players.some((p) => p.id !== host.id && p.connected);
      if (hasConnectedOther) {
        const elapsed = Date.now() - host.disconnectedAt;
        const remaining = Math.max(0, this.hostDropTimeoutMs - elapsed);
        this.timers.scheduleHostDropTimer(code, remaining, () => {
          void this.handleHostDropTimeout(code);
        });
      }
    } else {
      this.timers.clearHostDropTimer(code);
    }

    if (result.events.length > 0) {
      this.onRoomEvent?.(code, state, result.events);
    }
  }

  private async handleLotTimeout(code: string, expectedLotId: string): Promise<void> {
    await this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room || room.phase !== 'AUCTION' || room.currentLot?.lotId !== expectedLotId) {
        return;
      }
      const res = expireLotTimer(room, {
        lotId: expectedLotId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
    });
  }

  private async handleHostDropTimeout(code: string): Promise<void> {
    await this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) {
        return;
      }
      const res = checkHostDropFailover(room, Date.now(), this.hostDropTimeoutMs);
      this.syncTimersAndEmit(code, res);
    });
  }

  async createRoom(params: {
    nickname: string;
    avatar: string;
    sessionToken: string;
    connectionId: string;
    controllerOnly?: boolean;
  }): Promise<{ state: RoomState; playerId: string }> {
    const code = this.generateUniqueCode();
    const hostId = crypto.randomUUID();

    return this.queue.enqueue(code, () => {
      const state = createRoom({
        code,
        hostId,
        nickname: params.nickname,
        avatar: params.avatar,
        sessionToken: params.sessionToken,
        connectionId: params.connectionId,
        controllerOnly: params.controllerOnly,
        minPlayers: this.minPlayers,
        now: Date.now(),
      });
      this.rooms.set(code, state);
      this.resetIdleTimer(code);
      void this.snapshotStore?.save(code, serializeRedisSnapshot(state));
      return { state, playerId: hostId };
    });
  }

  async joinRoom(params: {
    code: string;
    nickname: string;
    avatar: string;
    sessionToken: string;
    connectionId: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) {
        throw new Error('Room not found');
      }
      const res = joinRoom(room, {
        playerId: crypto.randomUUID(),
        nickname: params.nickname,
        avatar: params.avatar,
        sessionToken: params.sessionToken,
        connectionId: params.connectionId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async reconnect(params: {
    code: string;
    sessionToken: string;
    connectionId: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) {
        throw new Error('Room not found');
      }
      const res = reconnectPlayer(room, {
        sessionToken: params.sessionToken,
        connectionId: params.connectionId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async disconnect(params: {
    code: string;
    playerId: string;
    connectionId: string;
  }): Promise<void> {
    const code = params.code.toUpperCase();
    await this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) {
        return;
      }
      const res = disconnectPlayer(room, {
        playerId: params.playerId,
        connectionId: params.connectionId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
    });
  }

  async setSquadSize(params: {
    code: string;
    actorId: string;
    squadSize: number;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = setSquadSize(room, {
        actorId: params.actorId,
        squadSize: params.squadSize,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async selectTheme(params: {
    code: string;
    actorId: string;
    themeId: ThemeId;
    customTopic?: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = selectTheme(room, {
        actorId: params.actorId,
        themeId: params.themeId,
        customTopic: params.customTopic,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async generateList(
    params: { code: string; actorId: string; customTopic?: string },
    aiOverrides?: Partial<GenerateCustomListOptions>,
  ): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    // Read room snapshot to decide built-in vs custom AI call outside/inside lock cleanly
    const initialRoom = this.rooms.get(code);
    if (!initialRoom) throw new Error('Room not found');
    const actor = initialRoom.players.find((p) => p.id === params.actorId);
    if (!actor?.isHost) {
      return {
        ok: false,
        state: initialRoom,
        events: [],
        error: 'Only the host can generate the list',
        errorCode: 'NOT_HOST',
      };
    }

    if (initialRoom.theme.id === 'custom') {
      if (initialRoom.aiGenerationsUsed >= MAX_AI_GENERATIONS_PER_ROOM) {
        return {
          ok: false,
          state: initialRoom,
          events: [],
          error: `AI generation limit reached (${MAX_AI_GENERATIONS_PER_ROOM} per room). Please edit the list manually or choose a built-in pack.`,
          errorCode: 'AI_QUOTA_EXCEEDED',
        };
      }
      const topic = (params.customTopic ?? initialRoom.theme.customTopic ?? '').trim();
      const required = calculatePoolSize(initialRoom.players.length);
      const outcome = await generateCustomList({
        topic,
        requiredCount: required,
        ...aiOverrides,
      });

      return this.queue.enqueue(code, () => {
        const room = this.rooms.get(code);
        if (!room) throw new Error('Room not found');
        if (!outcome.ok) {
          return {
            ok: false,
            state: room,
            events: [],
            error: outcome.error,
            errorCode: outcome.code,
          };
        }
        const nextRoom = {
          ...room,
          theme: { ...room.theme, customTopic: topic },
          aiGenerationsUsed: room.aiGenerationsUsed + 1,
        };
        const res = applyGeneratedList(nextRoom, {
          actorId: params.actorId,
          result: outcome.result,
          now: Date.now(),
        });
        this.syncTimersAndEmit(code, res);
        return res;
      });
    }

    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const biddingCount = room.players.filter((p) => !p.isControllerOnly).length;
      const fullPack = paceAndShufflePool(getBuiltInPack(room.theme.id));
      const desired = calculatePoolSize(biddingCount, room.squadSize);
      const selected = fullPack.slice(0, Math.min(fullPack.length, desired));
      const minNeeded = Math.max(50, biddingCount * room.squadSize);
      const result: ListGenerationResult =
        selected.length >= minNeeded
          ? { status: 'OK', characters: selected }
          : {
              status: 'INSUFFICIENT_ENTRIES',
              foundCount: selected.length,
              requiredCount: minNeeded,
              characters: selected,
              message: `Only found ${selected.length} entries; need ${minNeeded}.`,
            };
      const res = applyGeneratedList(room, {
        actorId: params.actorId,
        result,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async updatePool(params: {
    code: string;
    actorId: string;
    update:
      | { action: 'remove'; characterId: string }
      | { action: 'add'; character: Character }
      | { action: 'rename'; characterId: string; name: string; description?: string }
      | { action: 'shuffle' }
      | { action: 'replaceAll'; characters: Character[] };
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = updatePool(room, {
        actorId: params.actorId,
        update: params.update,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async startAuction(params: { code: string; actorId: string }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const topUp = room.theme.id !== 'custom' ? getBuiltInPack(room.theme.id) : undefined;
      const res = startAuction(room, {
        actorId: params.actorId,
        now: Date.now(),
        topUpCharacters: topUp,
        lotDurationMs: this.lotDurationMs,
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async placeBid(params: {
    code: string;
    playerId: string;
    lotId: string;
    requestId: string;
    amount: number;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = placeBid(room, {
        playerId: params.playerId,
        lotId: params.lotId,
        requestId: params.requestId,
        amount: params.amount,
        now: Date.now(),
        lotDurationMs: this.lotDurationMs,
        bidExtensionMinMs: this.bidExtensionMinMs,
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async passLot(params: {
    code: string;
    playerId: string;
    lotId: string;
    requestId: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = passLot(room, {
        playerId: params.playerId,
        lotId: params.lotId,
        requestId: params.requestId,
        now: Date.now(),
        lotDurationMs: this.lotDurationMs,
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async backInLot(params: {
    code: string;
    playerId: string;
    lotId: string;
    requestId: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = backInLot(room, {
        playerId: params.playerId,
        lotId: params.lotId,
        requestId: params.requestId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async hostControl(params: {
    code: string;
    actorId: string;
    action:
      | 'pause'
      | 'resume'
      | 'sell'
      | 'skip'
      | 'selectLot'
      | 'pushCharacter'
      | 'toggleStealth'
      | 'kick'
      | 'endGame';
    targetPlayerId?: string;
    characterId?: string;
    character?: Character;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = hostControl(room, {
        actorId: params.actorId,
        action: params.action,
        targetPlayerId: params.targetPlayerId,
        characterId: params.characterId,
        character: params.character,
        now: Date.now(),
        lotDurationMs: this.lotDurationMs,
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async voteBestSquad(params: {
    code: string;
    playerId: string;
    targetPlayerId: string;
  }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = voteBestSquad(room, {
        playerId: params.playerId,
        targetPlayerId: params.targetPlayerId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  async rematch(params: { code: string; actorId: string }): Promise<EngineResult> {
    const code = params.code.toUpperCase();
    return this.queue.enqueue(code, () => {
      const room = this.rooms.get(code);
      if (!room) throw new Error('Room not found');
      const res = rematch(room, {
        actorId: params.actorId,
        now: Date.now(),
      });
      this.syncTimersAndEmit(code, res);
      return res;
    });
  }

  shutdown(): void {
    this.timers.clearAll();
    this.rooms.clear();
  }
}
