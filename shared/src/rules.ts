import {
  MIN_BID_INCREMENT,
  MIN_POOL_FLOOR,
  MIN_RESERVE_PER_SLOT,
  POOL_PER_PLAYER,
  QUICK_BID_STEPS,
  ROUND_2_BASE_PRICE,
  SQUAD_SIZE,
  TIER_BASE_PRICE,
} from './constants.js';
import type {
  BestSquadAward,
  LotState,
  Player,
  RoomPhase,
  Tier,
  WinnerSummary,
} from './types.js';

export function getBasePriceForTier(tier: Tier): number {
  return TIER_BASE_PRICE[tier];
}

export function calculatePoolSize(
  playerCount: number,
  squadSize = SQUAD_SIZE,
): number {
  return Math.max(MIN_POOL_FLOOR, playerCount * Math.max(POOL_PER_PLAYER, squadSize + 2));
}

/**
 * Maximum allowed bid = purse - 10 * (slots still needed - 1).
 * Guarantees every player can always finish `squadSize` characters.
 */
export function calculateMaxAllowedBid(
  purse: number,
  currentSquadSize: number,
  squadSize = SQUAD_SIZE,
): number {
  const slotsNeeded = squadSize - currentSquadSize;
  if (slotsNeeded <= 0) {
    return 0;
  }
  return Math.max(0, purse - MIN_RESERVE_PER_SLOT * (slotsNeeded - 1));
}

export function getMinNextBid(
  lot: Pick<LotState, 'currentBid' | 'character' | 'round'>,
): number {
  if (lot.currentBid === 0) {
    return lot.round === 2 ? ROUND_2_BASE_PRICE : lot.character.basePrice;
  }
  return lot.currentBid + MIN_BID_INCREMENT;
}

export interface EligibilityResult {
  eligible: boolean;
  reason?: string;
  maxAllowedBid: number;
  minNextBid: number;
}

/**
 * Rule 1 & Rule 10:
 * - Bids/passes are rejected while paused (or outside AUCTION phase).
 * - A player can act on a lot only if connected, squad < 5, not current highest bidder,
 *   and maxAllowedBid >= minNextBid (uses maxAllowedBid, NOT purse).
 */
export function canPlayerActOnLot(
  player: Pick<Player, 'id' | 'connected' | 'purse' | 'squad' | 'isControllerOnly'>,
  lot: Pick<LotState, 'currentBid' | 'character' | 'round' | 'highestBidderId' | 'timerExpired'>,
  phase: RoomPhase,
  squadSize = SQUAD_SIZE,
): EligibilityResult {
  const maxAllowedBid = calculateMaxAllowedBid(player.purse, player.squad.length, squadSize);
  const minNextBid = getMinNextBid(lot);

  if (player.isControllerOnly) {
    return {
      eligible: false,
      reason: 'Controller / Auctioneer mode — you manage the stage without bidding.',
      maxAllowedBid: 0,
      minNextBid,
    };
  }

  if (phase === 'PAUSED') {
    return {
      eligible: false,
      reason: 'Auction is paused',
      maxAllowedBid,
      minNextBid,
    };
  }

  if (phase !== 'AUCTION') {
    return {
      eligible: false,
      reason: 'Auction is not active',
      maxAllowedBid,
      minNextBid,
    };
  }

  if (lot.timerExpired) {
    return {
      eligible: false,
      reason: 'Time is up! Waiting for host to Sell or Skip.',
      maxAllowedBid,
      minNextBid,
    };
  }

  if (!player.connected) {
    return {
      eligible: false,
      reason: 'Player is disconnected',
      maxAllowedBid,
      minNextBid,
    };
  }

  if (player.squad.length >= squadSize) {
    return {
      eligible: false,
      reason: `Squad is already full (${squadSize}/${squadSize})`,
      maxAllowedBid,
      minNextBid,
    };
  }

  if (lot.highestBidderId === player.id) {
    return {
      eligible: false,
      reason: 'You are already the highest bidder',
      maxAllowedBid,
      minNextBid,
    };
  }

  if (maxAllowedBid < minNextBid) {
    return {
      eligible: false,
      reason: `Max allowed bid (${maxAllowedBid} Cr) is below minimum bid (${minNextBid} Cr)`,
      maxAllowedBid,
      minNextBid,
    };
  }

  return {
    eligible: true,
    maxAllowedBid,
    minNextBid,
  };
}

export interface QuickBidOption {
  type: 'OPEN_BASE' | 'STEP';
  step?: number;
  amount: number;
  label: string;
  enabled: boolean;
  reason?: string;
}

/**
 * Rule 2:
 * First bid must be at least basePrice.
 * With no bid yet, provide an "Open at base price" option.
 * With an active bid, quick buttons mean currentBid + step (+5, +10, +25, +50).
 */
export function getQuickBidOptions(
  player: Pick<Player, 'id' | 'connected' | 'purse' | 'squad' | 'isControllerOnly'>,
  lot: Pick<LotState, 'currentBid' | 'character' | 'round' | 'highestBidderId' | 'timerExpired'>,
  phase: RoomPhase,
  squadSize = SQUAD_SIZE,
): QuickBidOption[] {
  const eligibility = canPlayerActOnLot(player, lot, phase, squadSize);

  if (lot.currentBid === 0) {
    const baseAmount = eligibility.minNextBid;
    return [
      {
        type: 'OPEN_BASE',
        amount: baseAmount,
        label: `Open at ${baseAmount} Cr`,
        enabled: eligibility.eligible,
        reason: eligibility.reason,
      },
    ];
  }

  return QUICK_BID_STEPS.map((step) => {
    const amount = lot.currentBid + step;
    if (!eligibility.eligible) {
      return {
        type: 'STEP' as const,
        step,
        amount,
        label: `+${step}`,
        enabled: false,
        reason: eligibility.reason,
      };
    }
    if (amount > eligibility.maxAllowedBid) {
      return {
        type: 'STEP' as const,
        step,
        amount,
        label: `+${step}`,
        enabled: false,
        reason: `Exceeds max allowed bid (${eligibility.maxAllowedBid} Cr)`,
      };
    }
    return {
      type: 'STEP' as const,
      step,
      amount,
      label: `+${step}`,
      enabled: true,
    };
  });
}

/**
 * Returns true if there is a highest bidder and every other player eligible
 * to act on this lot has passed.
 */
export function shouldAutoCloseLot(
  players: readonly Player[],
  lot: LotState,
  phase: RoomPhase,
  squadSize = SQUAD_SIZE,
): boolean {
  if (phase !== 'AUCTION') {
    return false;
  }
  if (!lot.highestBidderId) {
    return false;
  }

  const passedSet = new Set(lot.passedPlayerIds);
  for (const player of players) {
    if (player.id === lot.highestBidderId) {
      continue;
    }
    const { eligible } = canPlayerActOnLot(player, lot, phase, squadSize);
    if (eligible && !passedSet.has(player.id)) {
      return false;
    }
  }

  return true;
}

export function getSquadTotalRating(player: Pick<Player, 'squad'>): number {
  return player.squad.reduce((sum, member) => sum + member.rating, 0);
}

/**
 * Rule 8:
 * Winner: highest total squad rating; tie goes to most money left.
 * If rating and money are both tied, declare joint winners.
 */
export function calculateWinners(players: readonly Player[]): WinnerSummary | null {
  const contenders = players.filter((p) => !p.isControllerOnly);
  if (contenders.length === 0) {
    return null;
  }

  let bestRating = -1;
  for (const p of contenders) {
    const rating = getSquadTotalRating(p);
    if (rating > bestRating) {
      bestRating = rating;
    }
  }

  const topRated = contenders.filter((p) => getSquadTotalRating(p) === bestRating);
  let bestPurse = -1;
  for (const p of topRated) {
    if (p.purse > bestPurse) {
      bestPurse = p.purse;
    }
  }

  const winners = topRated.filter((p) => p.purse === bestPurse);
  return {
    winners,
    totalRating: bestRating,
    remainingPurse: bestPurse,
    isTie: winners.length > 1,
  };
}

export function calculateBestSquadAward(
  players: readonly Player[],
): BestSquadAward | null {
  const validIds = new Set(players.filter((p) => !p.isControllerOnly).map((p) => p.id));
  const counts = new Map<string, number>();

  for (const voter of players) {
    const targetId = voter.votedForPlayerId;
    if (!targetId || targetId === voter.id || !validIds.has(targetId)) {
      continue;
    }
    counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }

  if (counts.size === 0) {
    return null;
  }

  let maxVotes = 0;
  for (const count of counts.values()) {
    if (count > maxVotes) {
      maxVotes = count;
    }
  }

  const winners = players.filter((p) => (counts.get(p.id) ?? 0) === maxVotes);
  return {
    winners,
    voteCount: maxVotes,
  };
}
