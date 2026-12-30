import {
  BID_EXTENSION_MIN_MS,
  DEFAULT_MIN_PLAYERS,
  HOST_DROP_TIMEOUT_MS,
  LOT_DURATION_MS,
  MAX_PLAYERS,
  MIN_BID_INCREMENT,
  ROUND_2_BASE_PRICE,
  RoomStateSnapshotSchema,
  SQUAD_SIZE,
  STARTING_PURSE,
  THEMES,
  calculateBestSquadAward,
  calculateMaxAllowedBid,
  calculatePoolSize,
  calculateWinners,
  canPlayerActOnLot,
  getMinNextBid,
  shouldAutoCloseLot,
  type Character,
  type ListGenerationResult,
  type LotState,
  type Player,
  type PublicRoomSnapshot,
  type RoomState,
  type ThemeId,
} from '@bidverse/shared';
import crypto from 'node:crypto';

export type IdGenerator = () => string;
export type Rng = () => number;

const defaultIdGen: IdGenerator = () => crypto.randomUUID();
const defaultRng: Rng = () => Math.random();

const MAX_PROCESSED_REQUEST_IDS = 500;

export type EngineEvent =
  | { type: 'ROOM_UPDATED' }
  | { type: 'SESSION_TAKEN_OVER'; playerId: string; oldConnectionId: string; newConnectionId: string }
  | { type: 'HOST_CHANGED'; newHostId: string; reason: 'DISCONNECT_TIMEOUT' | 'KICKED' | 'LEFT' }
  | { type: 'LOT_STARTED'; lot: LotState }
  | { type: 'LOT_UPDATED'; lot: LotState }
  | {
      type: 'LOT_CLOSED';
      lotId: string;
      outcome: 'SOLD' | 'UNSOLD' | 'SKIPPED';
      winnerId?: string;
      amount?: number;
      character: Character;
    }
  | { type: 'LOT_RESTARTED'; lot: LotState; reason: 'HIGHEST_BIDDER_KICKED' }
  | { type: 'AUCTION_PAUSED'; pausedRemainingMs: number }
  | { type: 'AUCTION_RESUMED'; endsAt: number }
  | { type: 'AUCTION_FINISHED' };

export interface EngineResult {
  ok: boolean;
  state: RoomState;
  events: EngineEvent[];
  error?: string;
  errorCode?: string;
  data?: Record<string, unknown>;
}

function okResult(
  state: RoomState,
  events: EngineEvent[] = [],
  data?: Record<string, unknown>,
): EngineResult {
  return { ok: true, state, events, data };
}

function errResult(
  state: RoomState,
  error: string,
  errorCode = 'INVALID_ACTION',
  data?: Record<string, unknown>,
): EngineResult {
  return { ok: false, state, events: [], error, errorCode, data };
}

function cloneState(state: RoomState): RoomState {
  return structuredClone(state);
}

function createLot(
  character: Character,
  round: 1 | 2,
  lotIndex: number,
  totalLotsInRound: number,
  now: number,
  idGen: IdGenerator,
  lotDurationMs = LOT_DURATION_MS,
): LotState {
  const lotCharacter: Character =
    round === 2 ? { ...character, basePrice: ROUND_2_BASE_PRICE } : { ...character };
  return {
    lotId: idGen(),
    character: lotCharacter,
    round,
    lotIndex,
    totalLotsInRound,
    currentBid: 0,
    highestBidderId: null,
    passedPlayerIds: [],
    bids: [],
    endsAt: now + lotDurationMs,
    pausedRemainingMs: null,
    timerExpired: false,
  };
}

function recordProcessedRequestId(state: RoomState, requestId: string): void {
  state.processedRequestIds.push(requestId);
  if (state.processedRequestIds.length > MAX_PROCESSED_REQUEST_IDS) {
    state.processedRequestIds.shift();
  }
}

function areAllSquadsFull(players: readonly Player[], squadSize = SQUAD_SIZE): boolean {
  const bidders = players.filter((p) => !p.isControllerOnly);
  return bidders.length > 0 && bidders.every((p) => p.squad.length >= squadSize);
}

function shuffleArray<T>(items: readonly T[], rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Mixes all characters unpredictably across start, middle, and end so
 * S-tier (OP / OG) surprises can drop early, dominate the middle, or clutch at the end.
 */
export function paceAndShufflePool(
  characters: readonly Character[],
  rng: Rng = defaultRng,
): Character[] {
  if (characters.length <= 4) {
    return shuffleArray(characters, rng);
  }
  const sTier = shuffleArray(
    characters.filter((c) => c.tier === 'S'),
    rng,
  );
  const others = shuffleArray(
    characters.filter((c) => c.tier !== 'S'),
    rng,
  );

  // Split S-tier: ~15% early surprises, ~65% intense middle, ~20% late-game finishers
  const earlySCount = Math.min(sTier.length, Math.max(1, Math.floor(sTier.length * 0.15)));
  const lateSCount = Math.min(
    sTier.length - earlySCount,
    Math.max(1, Math.floor(sTier.length * 0.2)),
  );
  const earlyS = sTier.slice(0, earlySCount);
  const midS = sTier.slice(earlySCount, sTier.length - lateSCount);
  const lateS = sTier.slice(sTier.length - lateSCount);

  const frontCut = Math.floor(others.length * 0.25);
  const backCut = Math.floor(others.length * 0.75);

  const front = shuffleArray([...earlyS, ...others.slice(0, frontCut)], rng);
  const middle = shuffleArray([...midS, ...others.slice(frontCut, backCut)], rng);
  const back = shuffleArray([...lateS, ...others.slice(backCut)], rng);

  return [...front, ...middle, ...back];
}
function dedupeCharacters(characters: readonly Character[]): Character[] {
  const seen = new Set<string>();
  const result: Character[] = [];
  for (const ch of characters) {
    const key = ch.name.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ ...ch });
    }
  }
  return result;
}

export function createRoom(params: {
  code: string;
  hostId: string;
  nickname: string;
  avatar: string;
  sessionToken: string;
  connectionId: string;
  controllerOnly?: boolean;
  minPlayers?: number;
  now: number;
}): RoomState {
  const host: Player = {
    id: params.hostId,
    nickname: params.nickname.trim(),
    avatar: params.avatar,
    isHost: true,
    isControllerOnly: Boolean(params.controllerOnly),
    connected: true,
    disconnectedAt: null,
    purse: params.controllerOnly ? 0 : STARTING_PURSE,
    squad: [],
    votedForPlayerId: null,
  };

  return {
    code: params.code,
    phase: 'LOBBY',
    round: 1,
    minPlayers: params.minPlayers ?? DEFAULT_MIN_PLAYERS,
    squadSize: SQUAD_SIZE,
    theme: {
      id: 'marvel',
      accentColor: THEMES.marvel.accentColor,
    },
    players: [host],
    pool: [],
    roundQueue: [],
    unsoldQueue: [],
    autoFillPool: [],
    currentLot: null,
    totalLotsInCurrentRound: 0,
    currentLotIndex: 0,
    aiGenerationsUsed: 0,
    stealthMode: false,
    lastActivityAt: params.now,
    sessionTokens: { [host.id]: params.sessionToken },
    activeConnectionIds: { [host.id]: params.connectionId },
    processedRequestIds: [],
    winnerSummary: null,
    bestSquadAward: null,
  };
}

export function joinRoom(
  prevState: RoomState,
  params: {
    playerId: string;
    nickname: string;
    avatar: string;
    sessionToken: string;
    connectionId: string;
    now: number;
  },
): EngineResult {
  const state = cloneState(prevState);

  // Check if sessionToken belongs to an existing player (tab takeover / reconnect)
  const existingEntry = Object.entries(state.sessionTokens).find(
    ([, token]) => token === params.sessionToken,
  );
  if (existingEntry) {
    const [existingPlayerId] = existingEntry;
    return reconnectPlayer(prevState, {
      sessionToken: params.sessionToken,
      connectionId: params.connectionId,
      now: params.now,
      expectedPlayerId: existingPlayerId,
    });
  }

  if (state.phase !== 'LOBBY' && state.phase !== 'PREVIEW') {
    return errResult(prevState, 'Auction has already started', 'AUCTION_IN_PROGRESS');
  }

  if (state.players.length >= MAX_PLAYERS) {
    return errResult(prevState, `Room is full (max ${MAX_PLAYERS} players)`, 'ROOM_FULL');
  }

  const normalizedNick = params.nickname.trim().toLowerCase();
  const duplicate = state.players.some(
    (p) => p.nickname.trim().toLowerCase() === normalizedNick,
  );
  if (duplicate) {
    return errResult(prevState, 'Nickname is already taken in this room', 'DUPLICATE_NICKNAME');
  }

  const player: Player = {
    id: params.playerId,
    nickname: params.nickname.trim(),
    avatar: params.avatar,
    isHost: false,
    connected: true,
    disconnectedAt: null,
    purse: STARTING_PURSE,
    squad: [],
    votedForPlayerId: null,
  };

  state.players.push(player);
  state.sessionTokens[player.id] = params.sessionToken;
  state.activeConnectionIds[player.id] = params.connectionId;
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'ROOM_UPDATED' }], { playerId: player.id });
}

/**
 * Rule 7: Same session in two tabs -> newest tab takes over and old one is told.
 */
export function reconnectPlayer(
  prevState: RoomState,
  params: {
    sessionToken: string;
    connectionId: string;
    now: number;
    expectedPlayerId?: string;
  },
): EngineResult {
  const state = cloneState(prevState);
  const entry = Object.entries(state.sessionTokens).find(
    ([, token]) => token === params.sessionToken,
  );
  if (!entry) {
    return errResult(prevState, 'Invalid session token for this room', 'INVALID_SESSION');
  }

  const [playerId] = entry;
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return errResult(prevState, 'Player no longer in room', 'PLAYER_NOT_FOUND');
  }

  const oldConnectionId = state.activeConnectionIds[playerId];
  const events: EngineEvent[] = [{ type: 'ROOM_UPDATED' }];

  if (oldConnectionId && oldConnectionId !== params.connectionId) {
    events.push({
      type: 'SESSION_TAKEN_OVER',
      playerId,
      oldConnectionId,
      newConnectionId: params.connectionId,
    });
  }

  state.activeConnectionIds[playerId] = params.connectionId;
  player.connected = true;
  player.disconnectedAt = null;
  state.lastActivityAt = params.now;

  return okResult(state, events, { playerId });
}

export function disconnectPlayer(
  prevState: RoomState,
  params: { playerId: string; connectionId: string; now: number },
): EngineResult {
  const state = cloneState(prevState);
  const activeConn = state.activeConnectionIds[params.playerId];
  // Ignore disconnect from an old superseded tab
  if (activeConn && activeConn !== params.connectionId) {
    return okResult(prevState, []);
  }

  const player = state.players.find((p) => p.id === params.playerId);
  if (!player) {
    return okResult(prevState, []);
  }

  player.connected = false;
  player.disconnectedAt = params.now;
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

export function checkHostDropFailover(
  prevState: RoomState,
  now: number,
  hostDropTimeoutMs = HOST_DROP_TIMEOUT_MS,
): EngineResult {
  const host = prevState.players.find((p) => p.isHost);
  if (!host || host.connected || host.disconnectedAt === null) {
    return okResult(prevState, []);
  }
  if (now - host.disconnectedAt < hostDropTimeoutMs) {
    return okResult(prevState, []);
  }

  const nextHost = prevState.players.find((p) => p.id !== host.id && p.connected);
  if (!nextHost) {
    return okResult(prevState, []);
  }

  const state = cloneState(prevState);
  const stateHost = state.players.find((p) => p.id === host.id)!;
  const stateNext = state.players.find((p) => p.id === nextHost.id)!;
  stateHost.isHost = false;
  stateNext.isHost = true;
  state.lastActivityAt = now;

  return okResult(state, [
    { type: 'HOST_CHANGED', newHostId: stateNext.id, reason: 'DISCONNECT_TIMEOUT' },
    { type: 'ROOM_UPDATED' },
  ]);
}

export function setSquadSize(
  prevState: RoomState,
  params: { actorId: string; squadSize: number; now: number },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can change squad size', 'NOT_HOST');
  }
  if (prevState.phase !== 'LOBBY' && prevState.phase !== 'PREVIEW') {
    return errResult(prevState, 'Cannot change squad size after auction starts', 'INVALID_PHASE');
  }
  const size = Math.max(1, Math.min(15, Math.floor(params.squadSize)));
  const state = cloneState(prevState);
  state.squadSize = size;
  state.lastActivityAt = params.now;
  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

export function selectTheme(
  prevState: RoomState,
  params: { actorId: string; themeId: ThemeId; customTopic?: string; now: number },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can select a theme', 'NOT_HOST');
  }
  if (prevState.phase !== 'LOBBY' && prevState.phase !== 'PREVIEW') {
    return errResult(prevState, 'Cannot change theme after auction starts', 'INVALID_PHASE');
  }

  const state = cloneState(prevState);
  state.theme = {
    id: params.themeId,
    customTopic: params.themeId === 'custom' ? params.customTopic?.trim() : undefined,
    accentColor: THEMES[params.themeId].accentColor,
  };
  state.lastActivityAt = params.now;
  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

/**
 * Rule 9: Custom topics with too few real entries never invent names.
 * Tells the host how many were found and lets them add more or change topic.
 */
export function applyGeneratedList(
  prevState: RoomState,
  params: { actorId: string; result: ListGenerationResult; now: number },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can set the character list', 'NOT_HOST');
  }
  if (prevState.phase !== 'LOBBY' && prevState.phase !== 'PREVIEW') {
    return errResult(prevState, 'Cannot update list after auction starts', 'INVALID_PHASE');
  }

  const state = cloneState(prevState);
  state.lastActivityAt = params.now;

  if (params.result.status === 'INSUFFICIENT_ENTRIES') {
    state.pool = dedupeCharacters(params.result.characters);
    state.phase = 'PREVIEW';
    return errResult(state, params.result.message, 'INSUFFICIENT_ENTRIES', {
      foundCount: params.result.foundCount,
      requiredCount: params.result.requiredCount,
    });
  }

  state.pool = dedupeCharacters(params.result.characters);
  state.phase = 'PREVIEW';
  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

export function updatePool(
  prevState: RoomState,
  params: {
    actorId: string;
    update:
      | { action: 'remove'; characterId: string }
      | { action: 'add'; character: Character }
      | { action: 'rename'; characterId: string; name: string; description?: string }
      | { action: 'shuffle' }
      | { action: 'replaceAll'; characters: Character[] };
    now: number;
    rng?: Rng;
  },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can edit the list', 'NOT_HOST');
  }
  if (prevState.phase !== 'LOBBY' && prevState.phase !== 'PREVIEW') {
    return errResult(prevState, 'Cannot edit list after auction starts', 'INVALID_PHASE');
  }

  const state = cloneState(prevState);
  const { update } = params;

  switch (update.action) {
    case 'remove':
      state.pool = state.pool.filter((c) => c.id !== update.characterId);
      break;
    case 'add': {
      const exists = state.pool.some(
        (c) => c.name.trim().toLowerCase() === update.character.name.trim().toLowerCase(),
      );
      if (exists) {
        return errResult(prevState, 'Character already exists in the list', 'DUPLICATE_CHARACTER');
      }
      state.pool.push({ ...update.character });
      break;
    }
    case 'rename': {
      const target = state.pool.find((c) => c.id === update.characterId);
      if (!target) {
        return errResult(prevState, 'Character not found', 'NOT_FOUND');
      }
      target.name = update.name.trim();
      if (update.description !== undefined) {
        target.description = update.description.trim();
      }
      break;
    }
    case 'shuffle': {
      const rng = params.rng ?? defaultRng;
      for (let i = state.pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const temp = state.pool[i]!;
        state.pool[i] = state.pool[j]!;
        state.pool[j] = temp;
      }
      break;
    }
    case 'replaceAll':
      state.pool = dedupeCharacters(update.characters);
      if (state.phase === 'LOBBY') {
        state.phase = 'PREVIEW';
      }
      break;
  }

  state.lastActivityAt = params.now;
  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

/**
 * Rule 3: At start, recheck pool >= max(50, players * 7).
 * Top up from topUpCharacters if provided, or block Start with a clear reason.
 */
export function startAuction(
  prevState: RoomState,
  params: {
    actorId: string;
    now: number;
    topUpCharacters?: readonly Character[];
    idGen?: IdGenerator;
    lotDurationMs?: number;
  },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can start the auction', 'NOT_HOST');
  }
  if (prevState.phase !== 'LOBBY' && prevState.phase !== 'PREVIEW') {
    return errResult(prevState, 'Auction has already started', 'INVALID_PHASE');
  }
  const biddingPlayers = prevState.players.filter((p) => !p.isControllerOnly);
  if (biddingPlayers.length < prevState.minPlayers) {
    return errResult(
      prevState,
      `Need at least ${prevState.minPlayers} bidding players to start (currently ${biddingPlayers.length})`,
      'NOT_ENOUGH_PLAYERS',
    );
  }

  const state = cloneState(prevState);
  const rawRequired = calculatePoolSize(biddingPlayers.length, state.squadSize);
  const minNeededForSquads = Math.max(50, biddingPlayers.length * state.squadSize);
  const requiredPoolSize =
    state.squadSize > SQUAD_SIZE &&
    params.topUpCharacters &&
    params.topUpCharacters.length > 0 &&
    params.topUpCharacters.length < rawRequired
      ? Math.min(rawRequired, Math.max(minNeededForSquads, params.topUpCharacters.length))
      : rawRequired;

  if (state.pool.length < requiredPoolSize && params.topUpCharacters?.length) {
    const existingNames = new Set(state.pool.map((c) => c.name.trim().toLowerCase()));
    for (const candidate of params.topUpCharacters) {
      if (state.pool.length >= requiredPoolSize) {
        break;
      }
      const key = candidate.name.trim().toLowerCase();
      if (!existingNames.has(key)) {
        existingNames.add(key);
        state.pool.push({ ...candidate });
      }
    }
  }

  if (state.pool.length < requiredPoolSize) {
    return errResult(
      prevState,
      `Pool too small: needs at least ${requiredPoolSize} characters for ${state.players.length} players, currently has ${state.pool.length}`,
      'POOL_TOO_SMALL',
      { requiredPoolSize, currentPoolSize: state.pool.length },
    );
  }

  const idGen = params.idGen ?? defaultIdGen;
  state.phase = 'AUCTION';
  state.round = 1;
  state.roundQueue = paceAndShufflePool(state.pool);
  state.unsoldQueue = [];
  state.autoFillPool = [];
  state.totalLotsInCurrentRound = state.roundQueue.length;
  state.currentLotIndex = 0;

  const firstChar = state.roundQueue.shift()!;
  const firstLot = createLot(
    firstChar,
    1,
    0,
    state.totalLotsInCurrentRound,
    params.now,
    idGen,
    params.lotDurationMs,
  );
  state.currentLot = firstLot;
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'LOT_STARTED', lot: firstLot }, { type: 'ROOM_UPDATED' }]);
}

export function placeBid(
  prevState: RoomState,
  params: {
    playerId: string;
    lotId: string;
    requestId: string;
    amount: number;
    now: number;
    idGen?: IdGenerator;
    lotDurationMs?: number;
    bidExtensionMinMs?: number;
  },
): EngineResult {
  // Rule 10: Reject bids while paused
  if (prevState.phase === 'PAUSED') {
    return errResult(prevState, 'Auction is paused', 'AUCTION_PAUSED');
  }
  if (prevState.phase !== 'AUCTION' || !prevState.currentLot) {
    return errResult(prevState, 'No active lot', 'NO_ACTIVE_LOT');
  }

  const lot = prevState.currentLot;
  if (params.lotId !== lot.lotId) {
    return errResult(prevState, 'Stale lot ID', 'STALE_LOT');
  }
  if (lot.timerExpired || params.now >= lot.endsAt) {
    return errResult(
      prevState,
      'Time is up! Waiting for host to Sell or Skip.',
      'TIMER_EXPIRED',
    );
  }

  if (prevState.processedRequestIds.includes(params.requestId)) {
    return errResult(prevState, 'Duplicate request ID', 'DUPLICATE_REQUEST');
  }

  const player = prevState.players.find((p) => p.id === params.playerId);
  if (!player) {
    return errResult(prevState, 'Player not found', 'PLAYER_NOT_FOUND');
  }

  // Rule 1: Eligibility check using maxAllowedBid, connected, squad < squadSize, not highest bidder
  const eligibility = canPlayerActOnLot(player, lot, prevState.phase, prevState.squadSize);
  if (!eligibility.eligible) {
    return errResult(prevState, eligibility.reason ?? 'Not eligible to bid', 'NOT_ELIGIBLE');
  }

  // Rule 2: First bid >= basePrice; subsequent bids >= currentBid + 5
  const minBid = getMinNextBid(lot);
  if (params.amount < minBid) {
    return errResult(
      prevState,
      `Bid must be at least ${minBid} Cr`,
      'BID_TOO_LOW',
    );
  }

  const maxAllowed = calculateMaxAllowedBid(player.purse, player.squad.length, prevState.squadSize);
  if (params.amount > maxAllowed) {
    return errResult(
      prevState,
      `Bid exceeds your max allowed bid of ${maxAllowed} Cr`,
      'EXCEEDS_MAX_BID',
    );
  }

  const state = cloneState(prevState);
  const stateLot = state.currentLot!;
  const idGen = params.idGen ?? defaultIdGen;

  stateLot.currentBid = params.amount;
  stateLot.highestBidderId = player.id;
  stateLot.bids.push({
    id: idGen(),
    playerId: player.id,
    nickname: player.nickname,
    amount: params.amount,
    timestamp: params.now,
  });

  // Timer extension: max(remaining, 10s)
  const extMs = params.bidExtensionMinMs ?? BID_EXTENSION_MIN_MS;
  stateLot.endsAt = Math.max(stateLot.endsAt, params.now + extMs);

  // Note: a new bid does NOT undo other players' passes for this lot.
  recordProcessedRequestId(state, params.requestId);
  state.lastActivityAt = params.now;

  // Check if all other eligible players had already passed
  if (shouldAutoCloseLot(state.players, stateLot, state.phase, state.squadSize)) {
    return closeCurrentLot(state, {
      now: params.now,
      idGen,
      reason: 'ALL_PASSED',
      lotDurationMs: params.lotDurationMs,
    });
  }

  return okResult(state, [{ type: 'LOT_UPDATED', lot: stateLot }]);
}

export function passLot(
  prevState: RoomState,
  params: {
    playerId: string;
    lotId: string;
    requestId: string;
    now: number;
    idGen?: IdGenerator;
    lotDurationMs?: number;
  },
): EngineResult {
  // Rule 10: Reject passes while paused
  if (prevState.phase === 'PAUSED') {
    return errResult(prevState, 'Auction is paused', 'AUCTION_PAUSED');
  }
  if (prevState.phase !== 'AUCTION' || !prevState.currentLot) {
    return errResult(prevState, 'No active lot', 'NO_ACTIVE_LOT');
  }

  const lot = prevState.currentLot;
  if (params.lotId !== lot.lotId) {
    return errResult(prevState, 'Stale lot ID', 'STALE_LOT');
  }
  if (lot.timerExpired || params.now >= lot.endsAt) {
    return errResult(
      prevState,
      'Time is up! Waiting for host to Sell or Skip.',
      'TIMER_EXPIRED',
    );
  }
  if (prevState.processedRequestIds.includes(params.requestId)) {
    return errResult(prevState, 'Duplicate request ID', 'DUPLICATE_REQUEST');
  }

  const player = prevState.players.find((p) => p.id === params.playerId);
  if (!player) {
    return errResult(prevState, 'Player not found', 'PLAYER_NOT_FOUND');
  }

  const eligibility = canPlayerActOnLot(player, lot, prevState.phase, prevState.squadSize);
  if (!eligibility.eligible) {
    return errResult(prevState, eligibility.reason ?? 'Not eligible to pass', 'NOT_ELIGIBLE');
  }

  const state = cloneState(prevState);
  const stateLot = state.currentLot!;
  if (!stateLot.passedPlayerIds.includes(player.id)) {
    stateLot.passedPlayerIds.push(player.id);
  }
  recordProcessedRequestId(state, params.requestId);
  state.lastActivityAt = params.now;

  if (shouldAutoCloseLot(state.players, stateLot, state.phase, state.squadSize)) {
    return closeCurrentLot(state, {
      now: params.now,
      idGen: params.idGen,
      reason: 'ALL_PASSED',
      lotDurationMs: params.lotDurationMs,
    });
  }

  return okResult(state, [{ type: 'LOT_UPDATED', lot: stateLot }]);
}

export function expireLotTimer(
  prevState: RoomState,
  params: { lotId: string; now: number },
): EngineResult {
  if (prevState.phase !== 'AUCTION' || !prevState.currentLot) {
    return okResult(prevState, []);
  }
  if (prevState.currentLot.lotId !== params.lotId || prevState.currentLot.timerExpired) {
    return okResult(prevState, []);
  }
  const state = cloneState(prevState);
  state.currentLot!.timerExpired = true;
  state.currentLot!.endsAt = params.now;
  state.lastActivityAt = params.now;
  return okResult(state, [
    { type: 'LOT_UPDATED', lot: state.currentLot! },
    { type: 'ROOM_UPDATED' },
  ]);
}
export function backInLot(
  prevState: RoomState,
  params: {
    playerId: string;
    lotId: string;
    requestId: string;
    now: number;
  },
): EngineResult {
  if (prevState.phase === 'PAUSED') {
    return errResult(prevState, 'Auction is paused', 'AUCTION_PAUSED');
  }
  if (prevState.phase !== 'AUCTION' || !prevState.currentLot) {
    return errResult(prevState, 'No active lot', 'NO_ACTIVE_LOT');
  }

  const lot = prevState.currentLot;
  if (params.lotId !== lot.lotId) {
    return errResult(prevState, 'Stale lot ID', 'STALE_LOT');
  }
  if (lot.timerExpired || params.now >= lot.endsAt) {
    return errResult(
      prevState,
      'Time is up! Waiting for host to Sell or Skip.',
      'TIMER_EXPIRED',
    );
  }
  if (prevState.processedRequestIds.includes(params.requestId)) {
    return errResult(prevState, 'Duplicate request ID', 'DUPLICATE_REQUEST');
  }

  const player = prevState.players.find((p) => p.id === params.playerId);
  if (!player) {
    return errResult(prevState, 'Player not found', 'PLAYER_NOT_FOUND');
  }

  const eligibility = canPlayerActOnLot(player, lot, prevState.phase, prevState.squadSize);
  if (!eligibility.eligible) {
    return errResult(prevState, eligibility.reason ?? 'Not eligible', 'NOT_ELIGIBLE');
  }

  const state = cloneState(prevState);
  const stateLot = state.currentLot!;
  stateLot.passedPlayerIds = stateLot.passedPlayerIds.filter((id) => id !== player.id);
  recordProcessedRequestId(state, params.requestId);
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'LOT_UPDATED', lot: stateLot }]);
}

export function closeCurrentLot(
  prevState: RoomState,
  params: {
    now: number;
    idGen?: IdGenerator;
    rng?: Rng;
    reason?: 'TIMER' | 'ALL_PASSED' | 'SKIP';
    lotDurationMs?: number;
  },
): EngineResult {
  if (!prevState.currentLot) {
    return errResult(prevState, 'No active lot to close', 'NO_ACTIVE_LOT');
  }

  const state = cloneState(prevState);
  const lot = state.currentLot!;
  const idGen = params.idGen ?? defaultIdGen;
  const events: EngineEvent[] = [];

  if (params.reason === 'SKIP') {
    // Skipped characters return to unsoldQueue so they repeat and the controller can pick them
    state.unsoldQueue.push({ ...lot.character, basePrice: ROUND_2_BASE_PRICE });
    events.push({
      type: 'LOT_CLOSED',
      lotId: lot.lotId,
      outcome: 'SKIPPED',
      character: lot.character,
    });
  } else if (lot.highestBidderId) {
    // Rule 1: Disconnected highest bidder still wins if sold
    const winner = state.players.find((p) => p.id === lot.highestBidderId);
    if (winner) {
      winner.purse -= lot.currentBid;
      winner.squad.push({
        ...lot.character,
        paidPrice: lot.currentBid,
        roundWon: lot.round,
      });
      events.push({
        type: 'LOT_CLOSED',
        lotId: lot.lotId,
        outcome: 'SOLD',
        winnerId: winner.id,
        amount: lot.currentBid,
        character: lot.character,
      });
    }
  } else {
    state.unsoldQueue.push({ ...lot.character, basePrice: ROUND_2_BASE_PRICE });
    events.push({
      type: 'LOT_CLOSED',
      lotId: lot.lotId,
      outcome: 'UNSOLD',
      character: lot.character,
    });
  }

  state.currentLot = null;
  state.lastActivityAt = params.now;

  // Check if all squads are full
  if (areAllSquadsFull(state.players, state.squadSize)) {
    return finalizeAuction(state, params.now, events, params.rng);
  }

  // Advance to next lot in current round
  if (state.roundQueue.length > 0) {
    const nextChar = state.roundQueue.shift()!;
    state.currentLotIndex += 1;
    const nextLot = createLot(
      nextChar,
      state.round,
      state.currentLotIndex,
      state.totalLotsInCurrentRound,
      params.now,
      idGen,
      params.lotDurationMs,
    );
    state.currentLot = nextLot;
    events.push({ type: 'LOT_STARTED', lot: nextLot }, { type: 'ROOM_UPDATED' });
    return okResult(state, events);
  }

  // Repeat unsold characters as long as players still have open slots
  if (state.unsoldQueue.length > 0) {
    state.round = 2;
    state.roundQueue = state.unsoldQueue.map((c) => ({
      ...c,
      basePrice: ROUND_2_BASE_PRICE,
    }));
    state.unsoldQueue = [];
    state.totalLotsInCurrentRound = state.roundQueue.length;
    state.currentLotIndex = 0;

    const nextChar = state.roundQueue.shift()!;
    const nextLot = createLot(
      nextChar,
      2,
      0,
      state.totalLotsInCurrentRound,
      params.now,
      idGen,
      params.lotDurationMs,
    );
    state.currentLot = nextLot;
    events.push({ type: 'LOT_STARTED', lot: nextLot }, { type: 'ROOM_UPDATED' });
    return okResult(state, events);
  }

  // Both rounds done
  return finalizeAuction(state, params.now, events, params.rng);
}

function finalizeAuction(
  state: RoomState,
  now: number,
  events: EngineEvent[],
  rng: Rng = defaultRng,
): EngineResult {
  // Move any remaining queued characters into autoFillPool
  if (state.currentLot) {
    state.autoFillPool.push({ ...state.currentLot.character });
    state.currentLot = null;
  }
  while (state.roundQueue.length > 0) {
    state.autoFillPool.push(state.roundQueue.shift()!);
  }
  while (state.unsoldQueue.length > 0) {
    state.autoFillPool.push(state.unsoldQueue.shift()!);
  }

  // Auto-fill any bidding player still short of 5 characters at 10 Cr each
  for (const player of state.players) {
    if (player.isControllerOnly) {
      continue;
    }
    while (player.squad.length < state.squadSize) {
      if (state.autoFillPool.length === 0) {
        return errResult(
          state,
          'Auto-fill pool unexpectedly exhausted',
          'AUTO_FILL_EXHAUSTED',
        );
      }
      const idx = Math.floor(rng() * state.autoFillPool.length);
      const [picked] = state.autoFillPool.splice(idx, 1);
      if (!picked) {
        break;
      }
      player.purse = Math.max(0, player.purse - ROUND_2_BASE_PRICE);
      player.squad.push({
        ...picked,
        paidPrice: ROUND_2_BASE_PRICE,
        roundWon: 'AUTO_FILL',
      });
    }
  }

  state.phase = 'RESULTS';
  state.winnerSummary = calculateWinners(state.players);
  state.bestSquadAward = calculateBestSquadAward(state.players);
  state.lastActivityAt = now;
  events.push({ type: 'AUCTION_FINISHED' }, { type: 'ROOM_UPDATED' });

  return okResult(state, events);
}

export function hostControl(
  prevState: RoomState,
  params: {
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
    now: number;
    idGen?: IdGenerator;
    rng?: Rng;
    lotDurationMs?: number;
  },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can perform this action', 'NOT_HOST');
  }

  const idGen = params.idGen ?? defaultIdGen;

  switch (params.action) {
    case 'pause': {
      if (prevState.phase !== 'AUCTION' || !prevState.currentLot) {
        return errResult(prevState, 'Auction is not running', 'INVALID_PHASE');
      }
      const state = cloneState(prevState);
      const remaining = Math.max(0, state.currentLot!.endsAt - params.now);
      state.phase = 'PAUSED';
      state.currentLot!.pausedRemainingMs = remaining;
      state.lastActivityAt = params.now;
      return okResult(state, [{ type: 'AUCTION_PAUSED', pausedRemainingMs: remaining }]);
    }

    case 'resume': {
      if (prevState.phase !== 'PAUSED' || !prevState.currentLot) {
        return errResult(prevState, 'Auction is not paused', 'INVALID_PHASE');
      }
      const state = cloneState(prevState);
      const remaining = state.currentLot!.pausedRemainingMs ?? LOT_DURATION_MS;
      const endsAt = params.now + remaining;
      state.phase = 'AUCTION';
      state.currentLot!.endsAt = endsAt;
      state.currentLot!.pausedRemainingMs = null;
      state.lastActivityAt = params.now;
      return okResult(state, [{ type: 'AUCTION_RESUMED', endsAt }]);
    }

    case 'sell': {
      if (prevState.phase !== 'AUCTION' && prevState.phase !== 'PAUSED') {
        return errResult(prevState, 'Auction is not active', 'INVALID_PHASE');
      }
      if (!prevState.currentLot) {
        return errResult(prevState, 'No active lot to sell', 'NO_ACTIVE_LOT');
      }
      if (!prevState.currentLot.highestBidderId) {
        return errResult(
          prevState,
          'No bids placed yet — use Skip to mark unsold',
          'NO_HIGHEST_BIDDER',
        );
      }
      const state = cloneState(prevState);
      state.phase = 'AUCTION';
      return closeCurrentLot(state, {
        now: params.now,
        idGen,
        rng: params.rng,
        reason: 'TIMER',
        lotDurationMs: params.lotDurationMs,
      });
    }

    case 'selectLot': {
      if (prevState.phase !== 'AUCTION' && prevState.phase !== 'PAUSED') {
        return errResult(prevState, 'Auction is not active', 'INVALID_PHASE');
      }
      if (!params.characterId) {
        return errResult(prevState, 'Character ID is required', 'MISSING_CHARACTER');
      }
      if (prevState.currentLot?.highestBidderId) {
        return errResult(
          prevState,
          'Current lot already has a bid — Sell or Skip it first',
          'LOT_HAS_BID',
        );
      }
      const state = cloneState(prevState);
      let picked: Character | undefined;
      const rqIdx = state.roundQueue.findIndex((c) => c.id === params.characterId);
      if (rqIdx !== -1) {
        picked = state.roundQueue.splice(rqIdx, 1)[0];
      } else {
        const uqIdx = state.unsoldQueue.findIndex((c) => c.id === params.characterId);
        if (uqIdx !== -1) {
          picked = state.unsoldQueue.splice(uqIdx, 1)[0];
        }
      }
      if (!picked) {
        return errResult(prevState, 'Character is not in the remaining queue', 'NOT_FOUND');
      }
      if (state.currentLot) {
        state.unsoldQueue.push({
          ...state.currentLot.character,
          basePrice: ROUND_2_BASE_PRICE,
        });
      }
      const nextLot = createLot(
        picked,
        state.round,
        state.currentLotIndex,
        state.totalLotsInCurrentRound,
        params.now,
        idGen,
        params.lotDurationMs,
      );
      state.phase = 'AUCTION';
      state.currentLot = nextLot;
      state.lastActivityAt = params.now;
      return okResult(state, [
        { type: 'LOT_STARTED', lot: nextLot },
        { type: 'ROOM_UPDATED' },
      ]);
    }

    case 'pushCharacter': {
      if (prevState.phase !== 'AUCTION' && prevState.phase !== 'PAUSED') {
        return errResult(prevState, 'Auction is not active', 'INVALID_PHASE');
      }
      if (!params.character) {
        return errResult(prevState, 'Character details are required', 'MISSING_CHARACTER');
      }
      if (prevState.currentLot?.highestBidderId) {
        return errResult(
          prevState,
          'Current lot already has a bid — Sell or Skip it first',
          'LOT_HAS_BID',
        );
      }
      const state = cloneState(prevState);
      if (state.currentLot) {
        state.unsoldQueue.push({
          ...state.currentLot.character,
          basePrice: ROUND_2_BASE_PRICE,
        });
      }
      state.pool.push({ ...params.character });
      const nextLot = createLot(
        params.character,
        state.round,
        state.currentLotIndex,
        state.totalLotsInCurrentRound,
        params.now,
        idGen,
        params.lotDurationMs,
      );
      state.phase = 'AUCTION';
      state.currentLot = nextLot;
      state.lastActivityAt = params.now;
      return okResult(state, [
        { type: 'LOT_STARTED', lot: nextLot },
        { type: 'ROOM_UPDATED' },
      ]);
    }

    case 'toggleStealth': {
      const state = cloneState(prevState);
      state.stealthMode = !Boolean(state.stealthMode);
      state.lastActivityAt = params.now;
      return okResult(state, [{ type: 'ROOM_UPDATED' }]);
    }

    case 'skip': {
      if (prevState.phase !== 'AUCTION' && prevState.phase !== 'PAUSED') {
        return errResult(prevState, 'No active lot to skip', 'INVALID_PHASE');
      }
      const state = cloneState(prevState);
      // If paused when skipped, keep paused? Or resume? Usually skipping resumes or advances;
      // if it was paused, keep phase as AUCTION for the new lot or preserve? Let's keep AUCTION if it was AUCTION; if PAUSED, set next lot pausedRemainingMs.
      const wasPaused = state.phase === 'PAUSED';
      const res = closeCurrentLot(state, {
        now: params.now,
        idGen,
        rng: params.rng,
        reason: 'SKIP',
        lotDurationMs: params.lotDurationMs,
      });
      if (res.ok && wasPaused && res.state.currentLot && res.state.phase !== 'RESULTS') {
        res.state.phase = 'PAUSED';
        res.state.currentLot.pausedRemainingMs = LOT_DURATION_MS;
      }
      return res;
    }

    case 'kick': {
      if (!params.targetPlayerId) {
        return errResult(prevState, 'Target player ID is required', 'MISSING_TARGET');
      }
      if (params.targetPlayerId === params.actorId) {
        return errResult(prevState, 'Host cannot kick themselves', 'CANNOT_KICK_SELF');
      }
      const target = prevState.players.find((p) => p.id === params.targetPlayerId);
      if (!target) {
        return errResult(prevState, 'Player not found', 'PLAYER_NOT_FOUND');
      }

      const state = cloneState(prevState);
      const kickedIndex = state.players.findIndex((p) => p.id === params.targetPlayerId);
      const [kickedPlayer] = state.players.splice(kickedIndex, 1);
      delete state.sessionTokens[params.targetPlayerId];
      delete state.activeConnectionIds[params.targetPlayerId];

      // Rule 5: Kicked player's squad returns to the auto-fill pool
      if (kickedPlayer) {
        for (const member of kickedPlayer.squad) {
          state.autoFillPool.push({
            id: member.id,
            name: member.name,
            description: member.description,
            rating: member.rating,
            tier: member.tier,
            basePrice: member.basePrice,
            emoji: member.emoji,
          });
        }
      }

      state.lastActivityAt = params.now;
      const events: EngineEvent[] = [{ type: 'ROOM_UPDATED' }];

      // Rule 5: If kicked player was highest bidder, restart that lot
      if (
        (state.phase === 'AUCTION' || state.phase === 'PAUSED') &&
        state.currentLot
      ) {
        if (state.currentLot.highestBidderId === params.targetPlayerId) {
          const restarted = createLot(
            state.currentLot.character,
            state.currentLot.round,
            state.currentLot.lotIndex,
            state.currentLot.totalLotsInRound,
            params.now,
            idGen,
            params.lotDurationMs,
          );
          if (state.phase === 'PAUSED') {
            restarted.pausedRemainingMs = LOT_DURATION_MS;
          }
          state.currentLot = restarted;
          events.push({
            type: 'LOT_RESTARTED',
            lot: restarted,
            reason: 'HIGHEST_BIDDER_KICKED',
          });
          return okResult(state, events);
        }

        // Remove kicked player from passedPlayerIds
        state.currentLot.passedPlayerIds = state.currentLot.passedPlayerIds.filter(
          (id) => id !== params.targetPlayerId,
        );

        if (areAllSquadsFull(state.players, state.squadSize)) {
          return finalizeAuction(state, params.now, events, params.rng);
        }

        if (shouldAutoCloseLot(state.players, state.currentLot, state.phase, state.squadSize)) {
          const closeRes = closeCurrentLot(state, {
            now: params.now,
            idGen,
            rng: params.rng,
            reason: 'ALL_PASSED',
          });
          return {
            ...closeRes,
            events: [...events, ...closeRes.events],
          };
        }
      }

      return okResult(state, events);
    }

    case 'endGame': {
      if (prevState.phase !== 'AUCTION' && prevState.phase !== 'PAUSED') {
        return errResult(prevState, 'Auction is not active', 'INVALID_PHASE');
      }
      const state = cloneState(prevState);
      return finalizeAuction(state, params.now, [], params.rng);
    }
  }
}

export function voteBestSquad(
  prevState: RoomState,
  params: { playerId: string; targetPlayerId: string; now: number },
): EngineResult {
  if (prevState.phase !== 'RESULTS') {
    return errResult(prevState, 'Voting is only open in results phase', 'INVALID_PHASE');
  }
  if (params.playerId === params.targetPlayerId) {
    return errResult(prevState, 'You cannot vote for your own squad', 'SELF_VOTE_FORBIDDEN');
  }

  const voter = prevState.players.find((p) => p.id === params.playerId);
  const target = prevState.players.find((p) => p.id === params.targetPlayerId);
  if (!voter || !target) {
    return errResult(prevState, 'Player not found', 'PLAYER_NOT_FOUND');
  }

  const state = cloneState(prevState);
  const stateVoter = state.players.find((p) => p.id === params.playerId)!;
  stateVoter.votedForPlayerId = params.targetPlayerId;
  state.bestSquadAward = calculateBestSquadAward(state.players);
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

export function rematch(
  prevState: RoomState,
  params: { actorId: string; now: number },
): EngineResult {
  const actor = prevState.players.find((p) => p.id === params.actorId);
  if (!actor?.isHost) {
    return errResult(prevState, 'Only the host can start a rematch', 'NOT_HOST');
  }
  if (prevState.phase !== 'RESULTS') {
    return errResult(prevState, 'Rematch is only available after results', 'INVALID_PHASE');
  }

  const state = cloneState(prevState);
  state.phase = 'LOBBY';
  state.round = 1;
  state.roundQueue = [];
  state.unsoldQueue = [];
  state.autoFillPool = [];
  state.currentLot = null;
  state.totalLotsInCurrentRound = 0;
  state.currentLotIndex = 0;
  state.processedRequestIds = [];
  state.winnerSummary = null;
  state.bestSquadAward = null;
  for (const player of state.players) {
    player.purse = player.isControllerOnly ? 0 : STARTING_PURSE;
    player.squad = [];
    player.votedForPlayerId = null;
  }
  state.lastActivityAt = params.now;

  return okResult(state, [{ type: 'ROOM_UPDATED' }]);
}

/**
 * Rule 6: Never send session tokens (or private connection maps) to clients.
 * Also hides upcoming pool/queues from non-host players so they never know what comes next.
 */
export function toPublicSnapshot(state: RoomState, viewerPlayerId?: string): PublicRoomSnapshot {
  const viewer = viewerPlayerId
    ? state.players.find((p) => p.id === viewerPlayerId)
    : undefined;
  const canSeeQueues = viewer ? viewer.isHost : true;

  return {
    code: state.code,
    phase: state.phase,
    round: state.round,
    minPlayers: state.minPlayers,
    squadSize: state.squadSize ?? SQUAD_SIZE,
    theme: { ...state.theme },
    players: state.players.map((p) => ({
      ...p,
      squad: p.squad.map((s) => ({ ...s })),
    })),
    pool: canSeeQueues ? state.pool.map((c) => ({ ...c })) : [],
    poolCount: state.pool.length,
    roundQueue: canSeeQueues ? state.roundQueue.map((c) => ({ ...c })) : [],
    unsoldQueue: canSeeQueues ? state.unsoldQueue.map((c) => ({ ...c })) : [],
    unsoldCount: state.unsoldQueue.length,
    autoFillCount: state.autoFillPool.length,
    currentLot: state.currentLot ? structuredClone(state.currentLot) : null,
    aiGenerationsUsed: state.aiGenerationsUsed,
    stealthMode: Boolean(state.stealthMode),
    winnerSummary: state.winnerSummary ? structuredClone(state.winnerSummary) : null,
    bestSquadAward: state.bestSquadAward ? structuredClone(state.bestSquadAward) : null,
  };
}

/**
 * Rule 6: Redis snapshots include session tokens, pool order, unsold queue,
 * current lot and round, and restore in PAUSED state if mid-auction.
 */
export function serializeRedisSnapshot(state: RoomState): string {
  return JSON.stringify(state);
}

export function restoreRedisSnapshot(rawJson: string, now: number): RoomState {
  const parsed = RoomStateSnapshotSchema.parse(JSON.parse(rawJson));
  const state: RoomState = structuredClone(parsed);

  // Mark all players disconnected until they reconnect
  for (const player of state.players) {
    player.connected = false;
    player.disconnectedAt = now;
  }

  // Restore mid-auction rooms in PAUSED state
  if (state.phase === 'AUCTION' && state.currentLot) {
    state.phase = 'PAUSED';
    if (state.currentLot.pausedRemainingMs === null) {
      state.currentLot.pausedRemainingMs = Math.max(
        1000,
        state.currentLot.endsAt - now,
      );
    }
  }

  return state;
}
