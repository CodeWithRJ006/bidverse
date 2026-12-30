import { describe, expect, it } from 'vitest';
import {
  BID_EXTENSION_MIN_MS,
  LOT_DURATION_MS,
  SQUAD_SIZE,
  type Character,
  type RoomState,
} from '@bidverse/shared';
import { ActionQueue } from '../engine/ActionQueue.js';
import {
  applyGeneratedList,
  backInLot,
  checkHostDropFailover,
  closeCurrentLot,
  createRoom,
  disconnectPlayer,
  hostControl,
  joinRoom,
  paceAndShufflePool,
  passLot,
  placeBid,
  reconnectPlayer,
  rematch,
  restoreRedisSnapshot,
  serializeRedisSnapshot,
  startAuction,
  toPublicSnapshot,
  updatePool,
  voteBestSquad,
} from '../engine/AuctionEngine.js';

function makeChars(count: number, tier: 'S' | 'A' | 'B' | 'C' = 'C'): Character[] {
  const basePrice = tier === 'S' ? 50 : tier === 'A' ? 30 : tier === 'B' ? 20 : 10;
  return Array.from({ length: count }, (_, i) => ({
    id: `char-${i + 1}`,
    name: `Character ${i + 1}`,
    description: `Hero number ${i + 1}`,
    rating: 70 + (i % 30),
    tier,
    basePrice,
    emoji: '⭐',
  }));
}

let seq = 0;
const deterministicId = () => `id-${++seq}`;

function setupStartedRoom(playerCount = 5, poolCount = 50, now = 10_000): RoomState {
  let state = createRoom({
    code: 'ABCDEF',
    hostId: 'p1',
    nickname: 'Player1',
    avatar: '🦊',
    sessionToken: 'token-1-aaaaaaaaaaaaaaaa',
    connectionId: 'conn-1',
    minPlayers: 5,
    now,
  });

  for (let i = 2; i <= playerCount; i++) {
    const res = joinRoom(state, {
      playerId: `p${i}`,
      nickname: `Player${i}`,
      avatar: '🐯',
      sessionToken: `token-${i}-aaaaaaaaaaaaaaaa`,
      connectionId: `conn-${i}`,
      now,
    });
    expect(res.ok).toBe(true);
    state = res.state;
  }

  const genRes = applyGeneratedList(state, {
    actorId: 'p1',
    result: { status: 'OK', characters: makeChars(poolCount) },
    now,
  });
  expect(genRes.ok).toBe(true);
  state = genRes.state;

  const startRes = startAuction(state, {
    actorId: 'p1',
    now,
    idGen: deterministicId,
  });
  expect(startRes.ok).toBe(true);
  return startRes.state;
}

describe('AuctionEngine & Rules', () => {
  it('enforces max bid = purse - 10 * (slotsNeeded - 1) and rejects over-max bids', () => {
    const state = setupStartedRoom(5, 50);
    const lot = state.currentLot!;
    // Player 2 has 1000 Cr and 0/5 squad -> maxAllowedBid = 960
    const tooHigh = placeBid(state, {
      playerId: 'p2',
      lotId: lot.lotId,
      requestId: 'req-1',
      amount: 965,
      now: 11_000,
    });
    expect(tooHigh.ok).toBe(false);
    expect(tooHigh.errorCode).toBe('EXCEEDS_MAX_BID');

    const exactMax = placeBid(state, {
      playerId: 'p2',
      lotId: lot.lotId,
      requestId: 'req-2',
      amount: 960,
      now: 11_000,
    });
    expect(exactMax.ok).toBe(true);
    // Since maxAllowedBid for all other players is also 960 (< 965 minNextBid),
    // no one else is eligible to outbid 960, so the lot auto-closes immediately!
    expect(exactMax.events).toContainEqual(
      expect.objectContaining({
        type: 'LOT_CLOSED',
        outcome: 'SOLD',
        winnerId: 'p2',
        amount: 960,
      }),
    );
    const p2 = exactMax.state.players.find((p) => p.id === 'p2')!;
    expect(p2.purse).toBe(40);
    expect(p2.squad).toHaveLength(1);
  });

  it('serializes simultaneous bids via ActionQueue so both cannot win', async () => {
    let state = setupStartedRoom(5, 50);
    const queue = new ActionQueue();
    const lotId = state.currentLot!.lotId;

    const results = await Promise.all([
      queue.enqueue(state.code, () => {
        const res = placeBid(state, {
          playerId: 'p2',
          lotId,
          requestId: 'sim-1',
          amount: 20,
          now: 11_000,
        });
        if (res.ok) state = res.state;
        return res;
      }),
      queue.enqueue(state.code, () => {
        const res = placeBid(state, {
          playerId: 'p3',
          lotId,
          requestId: 'sim-2',
          amount: 20, // same amount, now < currentBid + 5!
          now: 11_001,
        });
        if (res.ok) state = res.state;
        return res;
      }),
    ]);

    expect(results[0].ok).toBe(true);
    expect(results[1].ok).toBe(false);
    expect(results[1].errorCode).toBe('BID_TOO_LOW');
    expect(state.currentLot?.highestBidderId).toBe('p2');
  });

  it('rejects stale lotId and duplicate requestId', () => {
    const state = setupStartedRoom(5, 50);
    const lot = state.currentLot!;

    const stale = placeBid(state, {
      playerId: 'p2',
      lotId: 'wrong-lot-id',
      requestId: 'req-stale',
      amount: 10,
      now: 11_000,
    });
    expect(stale.ok).toBe(false);
    expect(stale.errorCode).toBe('STALE_LOT');

    const first = placeBid(state, {
      playerId: 'p2',
      lotId: lot.lotId,
      requestId: 'req-dup',
      amount: 10,
      now: 11_000,
    });
    expect(first.ok).toBe(true);

    const dup = placeBid(first.state, {
      playerId: 'p3',
      lotId: lot.lotId,
      requestId: 'req-dup',
      amount: 15,
      now: 11_100,
    });
    expect(dup.ok).toBe(false);
    expect(dup.errorCode).toBe('DUPLICATE_REQUEST');
  });

  it('extends timer to max(remaining, 10s) on valid bid', () => {
    const state = setupStartedRoom(5, 50, 10_000);
    const lot = state.currentLot!;
    expect(lot.endsAt).toBe(10_000 + LOT_DURATION_MS); // 30_000

    // Bid at 15_000 -> remaining is 15s (> 10s), endsAt stays 30_000
    const earlyBid = placeBid(state, {
      playerId: 'p2',
      lotId: lot.lotId,
      requestId: 'r1',
      amount: 10,
      now: 15_000,
    });
    expect(earlyBid.state.currentLot?.endsAt).toBe(30_000);

    // Bid at 27_000 -> remaining is 3s (< 10s), extends to 27_000 + 10_000 = 37_000
    const lateBid = placeBid(earlyBid.state, {
      playerId: 'p3',
      lotId: lot.lotId,
      requestId: 'r2',
      amount: 15,
      now: 27_000,
    });
    expect(lateBid.state.currentLot?.endsAt).toBe(27_000 + BID_EXTENSION_MIN_MS);
  });

  it('handles pass logic: auto-close when all other eligible pass, new bid preserves passes, Back in restores', () => {
    let state = setupStartedRoom(5, 50, 10_000);
    const lotId = state.currentLot!.lotId;

    // p2 bids 10
    state = placeBid(state, { playerId: 'p2', lotId, requestId: 'b1', amount: 10, now: 11_000 }).state;
    // p1, p3 pass
    state = passLot(state, { playerId: 'p1', lotId, requestId: 'p1-pass', now: 11_100 }).state;
    state = passLot(state, { playerId: 'p3', lotId, requestId: 'p3-pass', now: 11_200 }).state;
    // p4 bids 15 -> p1 and p3 remain passed!
    state = placeBid(state, { playerId: 'p4', lotId, requestId: 'b2', amount: 15, now: 11_300 }).state;
    expect(state.currentLot?.passedPlayerIds).toEqual(['p1', 'p3']);

    // p1 presses Back In
    state = backInLot(state, { playerId: 'p1', lotId, requestId: 'p1-back', now: 11_400 }).state;
    expect(state.currentLot?.passedPlayerIds).toEqual(['p3']);

    // Now p1, p2, p5 pass -> all eligible except highest bidder (p4) have passed -> lot closes immediately!
    state = passLot(state, { playerId: 'p1', lotId, requestId: 'p1-pass2', now: 11_500 }).state;
    state = passLot(state, { playerId: 'p2', lotId, requestId: 'p2-pass', now: 11_600 }).state;
    const finalPass = passLot(state, {
      playerId: 'p5',
      lotId,
      requestId: 'p5-pass',
      now: 11_700,
      idGen: deterministicId,
    });

    expect(finalPass.ok).toBe(true);
    expect(finalPass.events.some((e) => e.type === 'LOT_CLOSED' && e.outcome === 'SOLD' && e.winnerId === 'p4')).toBe(true);
    const p4 = finalPass.state.players.find((p) => p.id === 'p4')!;
    expect(p4.squad).toHaveLength(1);
    expect(p4.purse).toBe(985);
  });

  it('Rule 1: disconnected highest bidder still wins when timer ends', () => {
    let state = setupStartedRoom(5, 50, 10_000);
    const lotId = state.currentLot!.lotId;

    state = placeBid(state, { playerId: 'p2', lotId, requestId: 'b1', amount: 25, now: 11_000 }).state;
    state = disconnectPlayer(state, { playerId: 'p2', connectionId: 'conn-2', now: 12_000 }).state;
    expect(state.players.find((p) => p.id === 'p2')?.connected).toBe(false);

    const closed = closeCurrentLot(state, { now: 30_000, idGen: deterministicId, reason: 'TIMER' });
    expect(closed.ok).toBe(true);
    const p2 = closed.state.players.find((p) => p.id === 'p2')!;
    expect(p2.squad).toHaveLength(1);
    expect(p2.purse).toBe(975);
  });

  it('Rule 3: rechecks pool >= max(50, players * 7) at start, tops up or blocks with clear reason', () => {
    let state = createRoom({
      code: 'ABCDEF',
      hostId: 'p1',
      nickname: 'Player1',
      avatar: '🦊',
      sessionToken: 'token-1-aaaaaaaaaaaaaaaa',
      connectionId: 'conn-1',
      minPlayers: 5,
      now: 1000,
    });

    for (let i = 2; i <= 8; i++) {
      state = joinRoom(state, {
        playerId: `p${i}`,
        nickname: `Player${i}`,
        avatar: '🐯',
        sessionToken: `token-${i}-aaaaaaaaaaaaaaaa`,
        connectionId: `conn-${i}`,
        now: 1000,
      }).state;
    }

    // Generate 50 items (enough for 5 players, NOT enough for 8 players who need 56)
    state = applyGeneratedList(state, {
      actorId: 'p1',
      result: { status: 'OK', characters: makeChars(50) },
      now: 1000,
    }).state;

    // Host removes 2 items -> 48 items left
    state = updatePool(state, {
      actorId: 'p1',
      update: { action: 'remove', characterId: 'char-1' },
      now: 1000,
    }).state;
    state = updatePool(state, {
      actorId: 'p1',
      update: { action: 'remove', characterId: 'char-2' },
      now: 1000,
    }).state;

    // Without topUpCharacters, Start is blocked with clear reason
    const blocked = startAuction(state, { actorId: 'p1', now: 2000 });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe('POOL_TOO_SMALL');
    expect(blocked.error).toContain('56');
    expect(blocked.error).toContain('48');

    // With topUpCharacters, Start tops up to 56 and succeeds
    const extraChars = makeChars(65).slice(50); // 15 new unique characters
    const started = startAuction(state, {
      actorId: 'p1',
      now: 2000,
      topUpCharacters: extraChars,
      idGen: deterministicId,
    });
    expect(started.ok).toBe(true);
    expect(started.state.pool).toHaveLength(56);
  });

  it('Rule 4 & Unsold Round: unsold and skipped repeat at 10 Cr; host can sell, selectLot, and auto-fill never runs out', () => {
    // 10 players -> pool = 70, max total slots = 50 -> 20 surplus
    let state = setupStartedRoom(10, 70, 10_000);

    // Host skips first 5 lots -> they return to unsoldQueue to repeat
    for (let i = 0; i < 5; i++) {
      state = hostControl(state, {
        actorId: 'p1',
        action: 'skip',
        now: 10_000 + i,
        idGen: deterministicId,
      }).state;
    }
    expect(state.unsoldQueue).toHaveLength(5);

    // Host picks a specific character from the queue to put on stage
    const pickedChar = state.roundQueue[3]!;
    const selectRes = hostControl(state, {
      actorId: 'p1',
      action: 'selectLot',
      characterId: pickedChar.id,
      now: 11_000,
      idGen: deterministicId,
    });
    expect(selectRes.ok).toBe(true);
    expect(selectRes.state.currentLot?.character.id).toBe(pickedChar.id);
    state = selectRes.state;

    // p2 bids and host clicks 'sell'
    state = placeBid(state, {
      playerId: 'p2',
      lotId: state.currentLot!.lotId,
      requestId: 'sell-bid-1',
      amount: state.currentLot!.character.basePrice,
      now: 11_100,
    }).state;
    const sellRes = hostControl(state, {
      actorId: 'p1',
      action: 'sell',
      now: 11_200,
      idGen: deterministicId,
    });
    expect(sellRes.ok).toBe(true);
    expect(sellRes.state.players.find((p) => p.id === 'p2')?.squad).toHaveLength(1);
    state = sellRes.state;

    // Close remaining lots in Round 1 unsold
    while (state.round === 1) {
      state = closeCurrentLot(state, {
        now: 20_000,
        idGen: deterministicId,
        reason: 'TIMER',
      }).state;
    }

    // Should now be in Round 2 with repeating unsold/skipped characters at basePrice 10
    expect(state.round).toBe(2);
    expect(state.phase).toBe('AUCTION');
    expect(state.currentLot?.character.basePrice).toBe(10);

    // Host ends game -> auto-fill fills all remaining slots at 10 Cr each without running out
    const ended = hostControl(state, {
      actorId: 'p1',
      action: 'endGame',
      now: 40_000,
      idGen: deterministicId,
    });
    expect(ended.ok).toBe(true);
    expect(ended.state.phase).toBe('RESULTS');
    for (const p of ended.state.players) {
      expect(p.squad).toHaveLength(SQUAD_SIZE);
      expect(p.purse).toBeGreaterThanOrEqual(0);
    }
  });

  it('Rule 5: kick mid-auction restarts lot if kicked player was highest bidder, and returns their squad to autoFillPool', () => {
    let state = setupStartedRoom(5, 50, 10_000);

    // Let p2 win lot 1
    state = placeBid(state, {
      playerId: 'p2',
      lotId: state.currentLot!.lotId,
      requestId: 'win-1',
      amount: 50,
      now: 10_100,
    }).state;
    state = closeCurrentLot(state, { now: 30_000, idGen: deterministicId, reason: 'TIMER' }).state;
    expect(state.players.find((p) => p.id === 'p2')?.squad).toHaveLength(1);

    // On lot 2, p2 bids 30 and is highest bidder
    const lot2Id = state.currentLot!.lotId;
    state = placeBid(state, {
      playerId: 'p2',
      lotId: lot2Id,
      requestId: 'bid-2',
      amount: 30,
      now: 31_000,
    }).state;

    // Host kicks p2
    const kicked = hostControl(state, {
      actorId: 'p1',
      action: 'kick',
      targetPlayerId: 'p2',
      now: 32_000,
      idGen: deterministicId,
    });
    expect(kicked.ok).toBe(true);
    expect(kicked.events.some((e) => e.type === 'LOT_RESTARTED' && e.reason === 'HIGHEST_BIDDER_KICKED')).toBe(true);
    expect(kicked.state.players.find((p) => p.id === 'p2')).toBeUndefined();
    expect(kicked.state.autoFillPool).toHaveLength(1); // p2's won character returned
    expect(kicked.state.currentLot?.lotId).not.toBe(lot2Id);
    expect(kicked.state.currentLot?.currentBid).toBe(0);
    expect(kicked.state.currentLot?.highestBidderId).toBeNull();
  });

  it('Rule 6: Redis snapshot includes tokens, pool, unsoldQueue, currentLot, round; restores paused; public snapshot hides tokens', () => {
    let state = setupStartedRoom(5, 50, 10_000);
    // Close lot 1 unsold so unsoldQueue has 1 item
    state = closeCurrentLot(state, { now: 30_000, idGen: deterministicId, reason: 'TIMER' }).state;
    expect(state.unsoldQueue).toHaveLength(1);

    const publicSnap = toPublicSnapshot(state);
    expect('sessionTokens' in publicSnap).toBe(false);
    expect('activeConnectionIds' in publicSnap).toBe(false);

    const serialized = serializeRedisSnapshot(state);
    const restored = restoreRedisSnapshot(serialized, 35_000);

    expect(restored.phase).toBe('PAUSED');
    expect(restored.currentLot?.pausedRemainingMs).toBe(15_000); // 50_000 - 35_000
    expect(restored.sessionTokens['p1']).toBe('token-1-aaaaaaaaaaaaaaaa');
    expect(restored.unsoldQueue).toHaveLength(1);
    expect(restored.pool).toHaveLength(50);
    expect(restored.players.every((p) => !p.connected)).toBe(true);
  });

  it('Rule 7: same session in two tabs -> newest tab takes over and old tab disconnect does not mark offline', () => {
    let state = setupStartedRoom(5, 50, 10_000);

    const takeover = reconnectPlayer(state, {
      sessionToken: 'token-2-aaaaaaaaaaaaaaaa',
      connectionId: 'conn-2-new-tab',
      now: 11_000,
    });
    expect(takeover.ok).toBe(true);
    expect(takeover.events).toContainEqual({
      type: 'SESSION_TAKEN_OVER',
      playerId: 'p2',
      oldConnectionId: 'conn-2',
      newConnectionId: 'conn-2-new-tab',
    });
    state = takeover.state;

    // Old tab closes -> should NOT mark p2 disconnected
    const oldDisconnect = disconnectPlayer(state, {
      playerId: 'p2',
      connectionId: 'conn-2',
      now: 11_500,
    });
    expect(oldDisconnect.state.players.find((p) => p.id === 'p2')?.connected).toBe(true);
  });

  it('Rule 9: custom topic with too few real entries never invents names and reports foundCount', () => {
    const state = createRoom({
      code: 'ABCDEF',
      hostId: 'p1',
      nickname: 'Player1',
      avatar: '🦊',
      sessionToken: 'token-1-aaaaaaaaaaaaaaaa',
      connectionId: 'conn-1',
      now: 1000,
    });

    const partialChars = makeChars(12);
    const res = applyGeneratedList(state, {
      actorId: 'p1',
      result: {
        status: 'INSUFFICIENT_ENTRIES',
        foundCount: 12,
        requiredCount: 50,
        characters: partialChars,
        message: 'Only found 12 real entries; need 50. Add more or change topic.',
      },
      now: 1500,
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('INSUFFICIENT_ENTRIES');
    expect(res.data).toEqual({ foundCount: 12, requiredCount: 50 });
    expect(res.state.pool).toHaveLength(12); // Never padded with invented names
  });

  it('Rule 10: rejects bids, passes, and back-in while paused', () => {
    let state = setupStartedRoom(5, 50, 10_000);
    const lotId = state.currentLot!.lotId;

    state = hostControl(state, { actorId: 'p1', action: 'pause', now: 12_000 }).state;
    expect(state.phase).toBe('PAUSED');

    const bidRes = placeBid(state, {
      playerId: 'p2',
      lotId,
      requestId: 'paused-bid',
      amount: 10,
      now: 12_500,
    });
    expect(bidRes.ok).toBe(false);
    expect(bidRes.errorCode).toBe('AUCTION_PAUSED');

    const passRes = passLot(state, {
      playerId: 'p2',
      lotId,
      requestId: 'paused-pass',
      now: 12_600,
    });
    expect(passRes.ok).toBe(false);
    expect(passRes.errorCode).toBe('AUCTION_PAUSED');

    const backRes = backInLot(state, {
      playerId: 'p2',
      lotId,
      requestId: 'paused-back',
      now: 12_700,
    });
    expect(backRes.ok).toBe(false);
    expect(backRes.errorCode).toBe('AUCTION_PAUSED');

    // Resume works and restores remaining time
    const resumed = hostControl(state, { actorId: 'p1', action: 'resume', now: 20_000 });
    expect(resumed.ok).toBe(true);
    expect(resumed.state.phase).toBe('AUCTION');
    expect(resumed.state.currentLot?.endsAt).toBe(20_000 + 18_000);
  });

  it('ends auction immediately when all squads reach 5, supports voting, and rematch', () => {
    let state = setupStartedRoom(5, 50, 10_000);

    // Give each of the 5 players 5 characters by bidding 10 Cr each on 25 lots
    for (let lotIdx = 0; lotIdx < 25; lotIdx++) {
      const buyerIdx = (lotIdx % 5) + 1;
      const buyerId = `p${buyerIdx}`;
      const lotId = state.currentLot!.lotId;
      state = placeBid(state, {
        playerId: buyerId,
        lotId,
        requestId: `fill-${lotIdx}`,
        amount: 10,
        now: 10_000 + lotIdx * 100,
      }).state;
      state = closeCurrentLot(state, {
        now: 10_050 + lotIdx * 100,
        idGen: deterministicId,
        reason: 'TIMER',
      }).state;
    }

    expect(state.phase).toBe('RESULTS');
    expect(state.winnerSummary).not.toBeNull();

    // Vote for Best Squad (cannot vote for self)
    const selfVote = voteBestSquad(state, { playerId: 'p1', targetPlayerId: 'p1', now: 50_000 });
    expect(selfVote.ok).toBe(false);

    state = voteBestSquad(state, { playerId: 'p1', targetPlayerId: 'p2', now: 50_000 }).state;
    expect(state.bestSquadAward?.winners.map((w) => w.id)).toEqual(['p2']);

    // Host drop failover test (on a fresh room)
    let dropState = setupStartedRoom(5, 50, 10_000);
    dropState = disconnectPlayer(dropState, { playerId: 'p1', connectionId: 'conn-1', now: 12_000 }).state;
    const before30s = checkHostDropFailover(dropState, 41_999);
    expect(before30s.events).toHaveLength(0);
    const after30s = checkHostDropFailover(dropState, 42_000);
    expect(after30s.events.some((e) => e.type === 'HOST_CHANGED' && e.newHostId === 'p2')).toBe(true);

    // Rematch resets state
    const rematched = rematch(state, { actorId: 'p1', now: 60_000 });
    expect(rematched.ok).toBe(true);
    expect(rematched.state.phase).toBe('LOBBY');
    expect(rematched.state.players.every((p) => p.purse === 1000 && p.squad.length === 0)).toBe(true);
  });

  it('supports separate controllerOnly host mode (controls stage without bidding or squad)', () => {
    let state = createRoom({
      code: 'CTRL01',
      hostId: 'host-ctrl',
      nickname: 'Auctioneer',
      avatar: '🎙️',
      sessionToken: 'tok-ctrl-1111111111111111',
      connectionId: 'conn-ctrl',
      controllerOnly: true,
      minPlayers: 2,
      now: 10_000,
    });

    state = joinRoom(state, {
      playerId: 'b1',
      nickname: 'Bidder1',
      avatar: '🦊',
      sessionToken: 'tok-b1-11111111111111111',
      connectionId: 'conn-b1',
      now: 10_000,
    }).state;
    state = joinRoom(state, {
      playerId: 'b2',
      nickname: 'Bidder2',
      avatar: '🐯',
      sessionToken: 'tok-b2-11111111111111111',
      connectionId: 'conn-b2',
      now: 10_000,
    }).state;

    state = applyGeneratedList(state, {
      actorId: 'host-ctrl',
      result: { status: 'OK', characters: makeChars(50) },
      now: 10_000,
    }).state;

    state = startAuction(state, { actorId: 'host-ctrl', now: 10_000, idGen: deterministicId }).state;
    expect(state.phase).toBe('AUCTION');

    // Controller cannot bid
    const ctrlBid = placeBid(state, {
      playerId: 'host-ctrl',
      lotId: state.currentLot!.lotId,
      requestId: 'ctrl-bid',
      amount: 10,
      now: 10_100,
    });
    expect(ctrlBid.ok).toBe(false);

    // Bidder 1 bids, Controller sells, then ends game -> Bidders get 5, Controller stays 0
    state = placeBid(state, {
      playerId: 'b1',
      lotId: state.currentLot!.lotId,
      requestId: 'b1-bid',
      amount: 10,
      now: 10_200,
    }).state;
    state = hostControl(state, { actorId: 'host-ctrl', action: 'sell', now: 10_300, idGen: deterministicId }).state;
    state = hostControl(state, { actorId: 'host-ctrl', action: 'endGame', now: 10_400, idGen: deterministicId }).state;

    expect(state.phase).toBe('RESULTS');
    expect(state.players.find((p) => p.id === 'host-ctrl')?.squad).toHaveLength(0);
    expect(state.players.find((p) => p.id === 'b1')?.squad).toHaveLength(5);
    expect(state.players.find((p) => p.id === 'b2')?.squad).toHaveLength(5);
    expect(state.winnerSummary?.winners.every((w) => !w.isControllerOnly)).toBe(true);
  });

  it('paces S-tier OP characters across start/middle/end, hides queues from non-hosts, and toggles stealthMode', () => {
    const mixed = [
      ...makeChars(10, 'S'),
      ...makeChars(40, 'C').map((c, i) => ({ ...c, id: `c-${i}`, name: `C-Char ${i}` })),
    ];
    const paced = paceAndShufflePool(mixed);
    expect(paced).toHaveLength(50);
    // S-tier characters appear in early, middle, and late windows
    expect(paced.slice(0, 15).some((c) => c.tier === 'S')).toBe(true);
    expect(paced.slice(15, 38).some((c) => c.tier === 'S')).toBe(true);
    expect(paced.slice(38).some((c) => c.tier === 'S')).toBe(true);

    let state = setupStartedRoom(5, 50);
    const hostView = toPublicSnapshot(state, 'p1');
    const playerView = toPublicSnapshot(state, 'p2');
    expect(hostView.pool).toHaveLength(50);
    expect(hostView.roundQueue!.length).toBeGreaterThan(0);
    expect(playerView.pool).toHaveLength(0);
    expect(playerView.roundQueue).toHaveLength(0);
    expect(playerView.poolCount).toBe(50);

    state = hostControl(state, { actorId: 'p1', action: 'toggleStealth', now: 12_000 }).state;
    expect(toPublicSnapshot(state, 'p2').stealthMode).toBe(true);
  });
});
