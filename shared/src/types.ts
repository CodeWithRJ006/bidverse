export type Tier = 'S' | 'A' | 'B' | 'C';

export type ThemeId =
  | 'marvel'
  | 'dc'
  | 'gods-and-mythology'
  | 'indian-cricketers'
  | 'world-cricketers'
  | 'cartoons'
  | 'anime'
  | 'footballers'
  | 'custom';

export type RoomPhase = 'LOBBY' | 'PREVIEW' | 'AUCTION' | 'PAUSED' | 'RESULTS';

export interface Character {
  id: string;
  name: string;
  description: string;
  rating: number;
  tier: Tier;
  basePrice: number;
  emoji: string;
  imageUrl?: string;
}

export interface SquadMember extends Character {
  paidPrice: number;
  roundWon: 1 | 2 | 'AUTO_FILL';
}

export interface Player {
  id: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  isControllerOnly?: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  purse: number;
  squad: SquadMember[];
  votedForPlayerId: string | null;
}

export interface BidRecord {
  id: string;
  playerId: string;
  nickname: string;
  amount: number;
  timestamp: number;
}

export interface LotState {
  lotId: string;
  character: Character;
  round: 1 | 2;
  lotIndex: number;
  totalLotsInRound: number;
  currentBid: number;
  highestBidderId: string | null;
  passedPlayerIds: string[];
  bids: BidRecord[];
  endsAt: number;
  pausedRemainingMs: number | null;
  timerExpired?: boolean;
}

export interface RoomTheme {
  id: ThemeId;
  customTopic?: string;
  accentColor: string;
}

export type ListGenerationResult =
  | {
      status: 'OK';
      characters: Character[];
    }
  | {
      status: 'INSUFFICIENT_ENTRIES';
      foundCount: number;
      requiredCount: number;
      characters: Character[];
      message: string;
    };

export interface WinnerSummary {
  winners: Player[];
  totalRating: number;
  remainingPurse: number;
  isTie: boolean;
}

export interface BestSquadAward {
  winners: Player[];
  voteCount: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  avatar: string;
  text: string;
  timestamp: number;
}

export interface PublicRoomSnapshot {
  code: string;
  phase: RoomPhase;
  round: 1 | 2;
  minPlayers: number;
  squadSize: number;
  theme: RoomTheme;
  players: Player[];
  pool: Character[];
  poolCount?: number;
  roundQueue?: Character[];
  unsoldQueue?: Character[];
  unsoldCount: number;
  autoFillCount: number;
  currentLot: LotState | null;
  aiGenerationsUsed: number;
  stealthMode?: boolean;
  winnerSummary: WinnerSummary | null;
  bestSquadAward: BestSquadAward | null;
}

export interface RoomState {
  code: string;
  phase: RoomPhase;
  round: 1 | 2;
  minPlayers: number;
  squadSize: number;
  theme: RoomTheme;
  players: Player[];
  pool: Character[];
  roundQueue: Character[];
  unsoldQueue: Character[];
  autoFillPool: Character[];
  currentLot: LotState | null;
  totalLotsInCurrentRound: number;
  currentLotIndex: number;
  aiGenerationsUsed: number;
  stealthMode?: boolean;
  lastActivityAt: number;
  /** Private: maps playerId -> secret sessionToken. Never sent to clients. */
  sessionTokens: Record<string, string>;
  /** Private: maps playerId -> active connection/tab ID for tab takeover. */
  activeConnectionIds: Record<string, string>;
  /** Bounded set of processed requestIds for idempotency. */
  processedRequestIds: string[];
  winnerSummary: WinnerSummary | null;
  bestSquadAward: BestSquadAward | null;
}
