import { z } from 'zod';
import { MAX_PLAYERS, ROOM_CODE_LENGTH, SQUAD_SIZE } from './constants.js';

export const TierSchema = z.enum(['S', 'A', 'B', 'C']);

export const ThemeIdSchema = z.enum([
  'marvel',
  'dc',
  'gods-and-mythology',
  'indian-cricketers',
  'world-cricketers',
  'cartoons',
  'anime',
  'footballers',
  'custom',
]);

export const RoomPhaseSchema = z.enum([
  'LOBBY',
  'PREVIEW',
  'AUCTION',
  'PAUSED',
  'RESULTS',
]);

export const NicknameSchema = z
  .string()
  .trim()
  .min(2, 'Nickname must be at least 2 characters')
  .max(20, 'Nickname must be at most 20 characters')
  .regex(/^[^<>]+$/, 'Nickname cannot contain < or >');

export const AvatarSchema = z.string().trim().min(1).max(16);

export const SessionTokenSchema = z.string().trim().min(16).max(128);

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH, `Room code must be ${ROOM_CODE_LENGTH} characters`)
  .regex(/^[A-HJ-NP-Z2-9]+$/, 'Invalid room code format');

export const CharacterSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(180),
  rating: z.number().int().min(1).max(100),
  tier: TierSchema,
  basePrice: z.number().int().min(10).max(50),
  emoji: z.string().trim().min(1).max(8),
  imageUrl: z.string().url().optional(),
});

export const SquadMemberSchema = CharacterSchema.extend({
  paidPrice: z.number().int().min(0),
  roundWon: z.union([z.literal(1), z.literal(2), z.literal('AUTO_FILL')]),
});

export const PlayerSchema = z.object({
  id: z.string().min(1),
  nickname: NicknameSchema,
  avatar: AvatarSchema,
  isHost: z.boolean(),
  isControllerOnly: z.boolean().optional(),
  connected: z.boolean(),
  disconnectedAt: z.number().nullable(),
  purse: z.number().int().min(0),
  squad: z.array(SquadMemberSchema).max(15),
  votedForPlayerId: z.string().nullable(),
});

export const BidRecordSchema = z.object({
  id: z.string().min(1),
  playerId: z.string().min(1),
  nickname: z.string().min(1),
  amount: z.number().int().positive(),
  timestamp: z.number(),
});

export const LotStateSchema = z.object({
  lotId: z.string().min(1),
  character: CharacterSchema,
  round: z.union([z.literal(1), z.literal(2)]),
  lotIndex: z.number().int().min(0),
  totalLotsInRound: z.number().int().min(1),
  currentBid: z.number().int().min(0),
  highestBidderId: z.string().nullable(),
  passedPlayerIds: z.array(z.string()),
  bids: z.array(BidRecordSchema),
  endsAt: z.number(),
  pausedRemainingMs: z.number().nullable(),
  timerExpired: z.boolean().optional(),
});

export const CreateRoomSchema = z.object({
  nickname: NicknameSchema,
  avatar: AvatarSchema,
  sessionToken: SessionTokenSchema,
  controllerOnly: z.boolean().optional(),
});

export const JoinRoomSchema = z.object({
  code: RoomCodeSchema,
  nickname: NicknameSchema,
  avatar: AvatarSchema,
  sessionToken: SessionTokenSchema,
});

export const ReconnectRoomSchema = z.object({
  code: RoomCodeSchema,
  sessionToken: SessionTokenSchema,
});

export const SelectThemeSchema = z.object({
  themeId: ThemeIdSchema,
  customTopic: z.string().trim().max(80).optional(),
});

export const UpdatePoolSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('remove'),
    characterId: z.string().min(1),
  }),
  z.object({
    action: z.literal('add'),
    character: CharacterSchema,
  }),
  z.object({
    action: z.literal('rename'),
    characterId: z.string().min(1),
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().min(1).max(180).optional(),
  }),
  z.object({
    action: z.literal('shuffle'),
  }),
  z.object({
    action: z.literal('replaceAll'),
    characters: z.array(CharacterSchema),
  }),
]);

export const BidSchema = z.object({
  lotId: z.string().min(1),
  requestId: z.string().min(1).max(128),
  amount: z.number().int().positive(),
});

export const PassSchema = z.object({
  lotId: z.string().min(1),
  requestId: z.string().min(1).max(128),
});

export const BackInSchema = z.object({
  lotId: z.string().min(1),
  requestId: z.string().min(1).max(128),
});

export const HostControlSchema = z.object({
  action: z.enum([
    'pause',
    'resume',
    'sell',
    'skip',
    'selectLot',
    'pushCharacter',
    'toggleStealth',
    'kick',
    'endGame',
  ]),
  targetPlayerId: z.string().min(1).optional(),
  characterId: z.string().min(1).optional(),
  character: CharacterSchema.optional(),
});

export const VoteBestSquadSchema = z.object({
  targetPlayerId: z.string().min(1),
});

export const ReactionSchema = z.object({
  emoji: z.string().trim().min(1).max(8),
});

export const ChatMessageSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(200, 'Message too long'),
});

export const SetSquadSizeSchema = z.object({
  squadSize: z.number().int().min(1).max(15),
});

export const RoomStateSnapshotSchema = z.object({
  code: RoomCodeSchema,
  phase: RoomPhaseSchema,
  round: z.union([z.literal(1), z.literal(2)]),
  minPlayers: z.number().int().min(1).max(MAX_PLAYERS),
  squadSize: z.number().int().min(1).max(15).default(SQUAD_SIZE),
  theme: z.object({
    id: ThemeIdSchema,
    customTopic: z.string().optional(),
    accentColor: z.string(),
  }),
  players: z.array(PlayerSchema).max(MAX_PLAYERS),
  pool: z.array(CharacterSchema),
  roundQueue: z.array(CharacterSchema),
  unsoldQueue: z.array(CharacterSchema),
  autoFillPool: z.array(CharacterSchema),
  currentLot: LotStateSchema.nullable(),
  totalLotsInCurrentRound: z.number().int().min(0),
  currentLotIndex: z.number().int().min(0),
  aiGenerationsUsed: z.number().int().min(0),
  stealthMode: z.boolean().optional(),
  lastActivityAt: z.number(),
  sessionTokens: z.record(z.string(), z.string()),
  activeConnectionIds: z.record(z.string(), z.string()),
  processedRequestIds: z.array(z.string()),
  winnerSummary: z
    .object({
      winners: z.array(PlayerSchema),
      totalRating: z.number(),
      remainingPurse: z.number(),
      isTie: z.boolean(),
    })
    .nullable(),
  bestSquadAward: z
    .object({
      winners: z.array(PlayerSchema),
      voteCount: z.number(),
    })
    .nullable(),
});
