import { describe, expect, it } from 'vitest';
import {
  calculateBestSquadAward,
  calculateMaxAllowedBid,
  calculatePoolSize,
  calculateWinners,
  canPlayerActOnLot,
  getMinNextBid,
  getQuickBidOptions,
  shouldAutoCloseLot,
  type Character,
  type LotState,
  type Player,
  type SquadMember,
} from '@bidverse/shared';

function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    id: 'c1',
    name: 'Iron Man',
    description: 'Armored genius billionaire',
    rating: 95,
    tier: 'S',
    basePrice: 50,
    emoji: '🤖',
    ...overrides,
  };
}

function makeMember(rating: number, id = 'm1'): SquadMember {
  return {
    ...makeChar({ id, rating }),
    paidPrice: 50,
    roundWon: 1,
  };
}

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 'p1',
    nickname: 'Alice',
    avatar: '🦊',
    isHost: false,
    connected: true,
    disconnectedAt: null,
    purse: 1000,
    squad: [],
    votedForPlayerId: null,
    ...overrides,
  };
}

function makeLot(overrides: Partial<LotState> = {}): LotState {
  return {
    lotId: 'lot-1',
    character: makeChar(),
    round: 1,
    lotIndex: 0,
    totalLotsInRound: 50,
    currentBid: 0,
    highestBidderId: null,
    passedPlayerIds: [],
    bids: [],
    endsAt: 20_000,
    pausedRemainingMs: null,
    ...overrides,
  };
}

describe('Shared Auction Rules', () => {
  it('calculates pool size as max(50, players * 7)', () => {
    expect(calculatePoolSize(5)).toBe(50);
    expect(calculatePoolSize(7)).toBe(50);
    expect(calculatePoolSize(8)).toBe(56);
    expect(calculatePoolSize(10)).toBe(70);
  });

  it('calculates maxAllowedBid = purse - 10 * (slotsNeeded - 1)', () => {
    expect(calculateMaxAllowedBid(1000, 0)).toBe(960); // 1000 - 10*4
    expect(calculateMaxAllowedBid(1000, 1)).toBe(970); // 1000 - 10*3
    expect(calculateMaxAllowedBid(1000, 4)).toBe(1000); // 1000 - 10*0
    expect(calculateMaxAllowedBid(1000, 5)).toBe(0); // Squad full
    expect(calculateMaxAllowedBid(40, 0)).toBe(0); // 40 - 40 = 0
  });

  it('Rule 1: checks eligibility using maxAllowedBid (not purse), connected, and squad < 5', () => {
    // Player has purse 70 and 0 squad -> maxAllowedBid = 70 - 40 = 30.
    // Lot minNextBid = 50 (Tier S basePrice). Purse >= 50, but maxAllowedBid < 50!
    const player = makePlayer({ purse: 70, squad: [] });
    const lot = makeLot({ currentBid: 0, character: makeChar({ tier: 'S', basePrice: 50 }) });

    const res = canPlayerActOnLot(player, lot, 'AUCTION');
    expect(res.eligible).toBe(false);
    expect(res.maxAllowedBid).toBe(30);
    expect(res.minNextBid).toBe(50);

    // Disconnected player is ineligible
    const disconnected = makePlayer({ connected: false, purse: 1000 });
    expect(canPlayerActOnLot(disconnected, lot, 'AUCTION').eligible).toBe(false);

    // Full squad player is ineligible
    const fullSquad = makePlayer({
      squad: [makeMember(80, '1'), makeMember(80, '2'), makeMember(80, '3'), makeMember(80, '4'), makeMember(80, '5')],
    });
    expect(canPlayerActOnLot(fullSquad, lot, 'AUCTION').eligible).toBe(false);
  });

  it('Rule 2: provides "Open at base price" when currentBid is 0, and currentBid + step otherwise', () => {
    const player = makePlayer({ purse: 1000 });
    const openLot = makeLot({ currentBid: 0, character: makeChar({ basePrice: 50 }) });
    const openOptions = getQuickBidOptions(player, openLot, 'AUCTION');
    expect(openOptions).toHaveLength(1);
    expect(openOptions[0]).toMatchObject({
      type: 'OPEN_BASE',
      amount: 50,
      label: 'Open at 50 Cr',
      enabled: true,
    });

    const activeLot = makeLot({ currentBid: 100, highestBidderId: 'p2' });
    const stepOptions = getQuickBidOptions(player, activeLot, 'AUCTION');
    expect(stepOptions.map((o) => o.amount)).toEqual([105, 110, 125, 150]);
    expect(stepOptions.every((o) => o.enabled)).toBe(true);
    expect(getMinNextBid(activeLot)).toBe(105);
  });

  it('Rule 8: calculates winner by rating, then purse, and declares joint winners on exact tie', () => {
    const p1 = makePlayer({ id: 'p1', purse: 200, squad: [makeMember(90)] });
    const p2 = makePlayer({ id: 'p2', purse: 200, squad: [makeMember(90)] });
    const p3 = makePlayer({ id: 'p3', purse: 500, squad: [makeMember(80)] });

    const joint = calculateWinners([p1, p2, p3]);
    expect(joint?.isTie).toBe(true);
    expect(joint?.winners.map((w) => w.id)).toEqual(['p1', 'p2']);

    // Purse breaks tie
    p2.purse = 250;
    const single = calculateWinners([p1, p2, p3]);
    expect(single?.isTie).toBe(false);
    expect(single?.winners.map((w) => w.id)).toEqual(['p2']);
  });

  it('calculates Best Squad award and ignores self-votes', () => {
    const p1 = makePlayer({ id: 'p1', votedForPlayerId: 'p1' }); // self-vote ignored
    const p2 = makePlayer({ id: 'p2', votedForPlayerId: 'p3' });
    const p3 = makePlayer({ id: 'p3', votedForPlayerId: 'p2' });
    const p4 = makePlayer({ id: 'p4', votedForPlayerId: 'p3' });

    const award = calculateBestSquadAward([p1, p2, p3, p4]);
    expect(award?.voteCount).toBe(2);
    expect(award?.winners.map((w) => w.id)).toEqual(['p3']);
  });

  it('checks auto-close only when highest bidder exists and all other eligible players passed', () => {
    const p1 = makePlayer({ id: 'p1', purse: 1000 });
    const p2 = makePlayer({ id: 'p2', purse: 1000 });
    const p3 = makePlayer({ id: 'p3', purse: 40, squad: [] }); // maxAllowedBid = 0 < 55 -> ineligible

    const lot = makeLot({
      currentBid: 50,
      highestBidderId: 'p1',
      passedPlayerIds: ['p2'],
    });

    expect(shouldAutoCloseLot([p1, p2, p3], lot, 'AUCTION')).toBe(true);
    expect(shouldAutoCloseLot([p1, p2, p3], lot, 'PAUSED')).toBe(false);
  });
});
