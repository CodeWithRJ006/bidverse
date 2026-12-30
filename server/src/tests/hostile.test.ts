import { type PublicRoomSnapshot } from '@bidverse/shared';
import crypto from 'node:crypto';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer, type AppServer } from '../server.js';
import { MemorySnapshotStore } from '../storage/snapshotStore.js';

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

async function startTestServer(
  options: Parameters<typeof createAppServer>[0] = {},
): Promise<{ server: AppServer; url: string }> {
  const server = createAppServer({
    rateLimits: {
      create: { windowMs: 60_000, maxRequests: 100 },
      join: { windowMs: 60_000, maxRequests: 500 },
      bid: { windowMs: 1_000, maxRequests: 50 },
      reaction: { windowMs: 5_000, maxRequests: 50 },
    },
    ...options,
  });
  await new Promise<void>((resolve) => {
    server.httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { server, url: `http://127.0.0.1:${port}` };
}

describe('Hostile Tester Scenarios', () => {
  const serversToClose: AppServer[] = [];
  const socketsToClose: Socket[] = [];

  afterEach(async () => {
    for (const s of socketsToClose.splice(0)) s.disconnect();
    for (const srv of serversToClose.splice(0)) await srv.close();
  });

  it('1. Double-clicking bid: rejects duplicate requestId and same-amount concurrent bids', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 5_000 },
    });
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    const s2 = await connectSocket(url);
    socketsToClose.push(s1, s2);

    const cRes = await emitAck<{ code: string; snapshot: PublicRoomSnapshot }>(s1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: 'tok-dbl-1111111111111111',
    });
    const code = cRes.data!.code;
    await emitAck(s2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: 'tok-dbl-2222222222222222',
    });
    await emitAck(s1, 'room:generateList', {});
    await emitAck(s1, 'room:startAuction', {});

    const lot = server.roomManager.getRoom(code)!.currentLot!;
    const reqId = crypto.randomUUID();
    const bidAmount = lot.character.basePrice;

    // Double click with exact same requestId
    const [r1, r2] = await Promise.all([
      emitAck(s2, 'auction:bid', { lotId: lot.lotId, requestId: reqId, amount: bidAmount }),
      emitAck(s2, 'auction:bid', { lotId: lot.lotId, requestId: reqId, amount: bidAmount }),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(false);
    expect(r2.errorCode).toBe('DUPLICATE_REQUEST');
    expect(server.roomManager.getRoom(code)!.currentLot!.bids).toHaveLength(1);
  });

  it('2. Bidding at 0 seconds: rejects late bid after lot expires without crashing or double-awarding', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 80, bidExtensionMinMs: 50 },
    });
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    const s2 = await connectSocket(url);
    socketsToClose.push(s1, s2);

    const cRes = await emitAck<{ code: string }>(s1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: 'tok-zero-1111111111111111',
    });
    const code = cRes.data!.code;
    await emitAck(s2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: 'tok-zero-2222222222222222',
    });
    await emitAck(s1, 'room:generateList', {});
    await emitAck(s1, 'room:startAuction', {});

    const expiredLotId = server.roomManager.getRoom(code)!.currentLot!.lotId;
    await delay(140); // Wait past 80ms lot duration so lot 1 closes

    const lateBid = await emitAck(s2, 'auction:bid', {
      lotId: expiredLotId,
      requestId: crypto.randomUUID(),
      amount: 50,
    });
    expect(lateBid.ok).toBe(false);
    expect(lateBid.errorCode).toBe('TIMER_EXPIRED');
    expect(server.roomManager.getRoom(code)!.currentLot!.lotId).toBe(expiredLotId);
    expect(server.roomManager.getRoom(code)!.currentLot!.timerExpired).toBe(true);
  });

  it('3. Refreshing mid-lot: restores player, purse, squad, and currentLot via room:reconnect', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 5_000 },
    });
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    const s2 = await connectSocket(url);
    socketsToClose.push(s1, s2);

    const token2 = 'tok-ref-2222222222222222';
    const cRes = await emitAck<{ code: string }>(s1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: 'tok-ref-1111111111111111',
    });
    const code = cRes.data!.code;
    await emitAck(s2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: token2,
    });
    await emitAck(s1, 'room:generateList', {});
    await emitAck(s1, 'room:startAuction', {});

    const lot = server.roomManager.getRoom(code)!.currentLot!;
    await emitAck(s2, 'auction:bid', {
      lotId: lot.lotId,
      requestId: crypto.randomUUID(),
      amount: lot.character.basePrice,
    });

    // Simulate browser refresh (disconnect + new socket + room:reconnect)
    s2.disconnect();
    await delay(30);
    const s2Refreshed = await connectSocket(url);
    socketsToClose.push(s2Refreshed);

    const rec = await emitAck<{ playerId: string; snapshot: PublicRoomSnapshot }>(
      s2Refreshed,
      'room:reconnect',
      { code, sessionToken: token2 },
    );
    expect(rec.ok).toBe(true);
    expect(rec.data!.snapshot.currentLot?.lotId).toBe(lot.lotId);
    expect(rec.data!.snapshot.currentLot?.currentBid).toBe(lot.character.basePrice);
    const p2 = rec.data!.snapshot.players.find((p) => p.id === rec.data!.playerId)!;
    expect(p2.connected).toBe(true);
    expect(p2.purse).toBe(1000);
  });

  it('4. Host leaving: transfers host after timeout and new host can control auction', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 5_000, hostDropTimeoutMs: 100 },
    });
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    const s2 = await connectSocket(url);
    socketsToClose.push(s1, s2);

    const cRes = await emitAck<{ code: string }>(s1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: 'tok-host-1111111111111111',
    });
    const code = cRes.data!.code;
    const jRes = await emitAck<{ playerId: string }>(s2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: 'tok-host-2222222222222222',
    });
    await emitAck(s1, 'room:generateList', {});
    await emitAck(s1, 'room:startAuction', {});

    const hostChanged = new Promise<string>((resolve) => {
      s2.once('host:changed', (p: { newHostId: string }) => resolve(p.newHostId));
    });
    s1.disconnect();
    const newHostId = await hostChanged;
    expect(newHostId).toBe(jRes.data!.playerId);

    const pauseRes = await emitAck(s2, 'host:control', { action: 'pause' });
    expect(pauseRes.ok).toBe(true);
    expect(server.roomManager.getRoom(code)!.phase).toBe('PAUSED');
  });

  it('5. 11th player joining: rejected with ROOM_FULL', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 5 },
    });
    serversToClose.push(server);

    const host = await connectSocket(url);
    socketsToClose.push(host);
    const cRes = await emitAck<{ code: string }>(host, 'room:create', {
      nickname: 'P1',
      avatar: '🦊',
      sessionToken: 'tok-11-11111111111111111',
    });
    const code = cRes.data!.code;

    for (let i = 2; i <= 10; i++) {
      const s = await connectSocket(url);
      socketsToClose.push(s);
      const j = await emitAck(s, 'room:join', {
        code,
        nickname: `P${i}`,
        avatar: '🐯',
        sessionToken: `tok-11-${i}-1111111111111111`,
      });
      expect(j.ok).toBe(true);
    }

    const s11 = await connectSocket(url);
    socketsToClose.push(s11);
    const j11 = await emitAck(s11, 'room:join', {
      code,
      nickname: 'P11',
      avatar: '🦁',
      sessionToken: 'tok-11-11-111111111111111',
    });
    expect(j11.ok).toBe(false);
    expect(j11.errorCode).toBe('ROOM_FULL');
  });

  it('6. Late join: rejected with AUCTION_IN_PROGRESS after auction starts', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 5_000 },
    });
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    const s2 = await connectSocket(url);
    const late = await connectSocket(url);
    socketsToClose.push(s1, s2, late);

    const cRes = await emitAck<{ code: string }>(s1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: 'tok-late-1111111111111111',
    });
    const code = cRes.data!.code;
    await emitAck(s2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: 'tok-late-2222222222222222',
    });
    await emitAck(s1, 'room:generateList', {});
    await emitAck(s1, 'room:startAuction', {});

    const lateJoin = await emitAck(late, 'room:join', {
      code,
      nickname: 'LateComer',
      avatar: '🐼',
      sessionToken: 'tok-late-3333333333333333',
    });
    expect(lateJoin.ok).toBe(false);
    expect(lateJoin.errorCode).toBe('AUCTION_IN_PROGRESS');
  });

  it('7. Huge or script-injection names: rejected cleanly by Zod schema', async () => {
    const { server, url } = await startTestServer();
    serversToClose.push(server);

    const s1 = await connectSocket(url);
    socketsToClose.push(s1);

    const hugeName = 'A'.repeat(500);
    const hugeRes = await emitAck(s1, 'room:create', {
      nickname: hugeName,
      avatar: '🦊',
      sessionToken: 'tok-inj-1111111111111111',
    });
    expect(hugeRes.ok).toBe(false);

    const xssRes = await emitAck(s1, 'room:create', {
      nickname: '<script>x</script>',
      avatar: '🦊',
      sessionToken: 'tok-inj-2222222222222222',
    });
    expect(xssRes.ok).toBe(false);

    const imgRes = await emitAck(s1, 'room:create', {
      nickname: '<img onerror=alert>',
      avatar: '🦊',
      sessionToken: 'tok-inj-3333333333333333',
    });
    expect(imgRes.ok).toBe(false);
  });

  it('8. Two tabs for one player: newest tab takes over and old tab is notified', async () => {
    const { server, url } = await startTestServer({
      roomManager: { minPlayers: 2 },
    });
    serversToClose.push(server);

    const tab1 = await connectSocket(url);
    const tab2 = await connectSocket(url);
    socketsToClose.push(tab1, tab2);

    const token = 'tok-tab-1111111111111111';
    const cRes = await emitAck<{ code: string; playerId: string }>(tab1, 'room:create', {
      nickname: 'TabUser',
      avatar: '🦊',
      sessionToken: token,
    });
    const code = cRes.data!.code;

    const takenOver = new Promise<void>((resolve) => {
      tab1.once('session:takenOver', () => resolve());
    });
    const rec = await emitAck(tab2, 'room:reconnect', { code, sessionToken: token });
    expect(rec.ok).toBe(true);
    await takenOver;

    // Closing old tab does not mark player offline
    tab1.disconnect();
    await delay(30);
    expect(server.roomManager.getRoom(code)!.players[0]!.connected).toBe(true);
  });

  it('9. Server restart mid-game: restores room paused from SnapshotStore, players reconnect & resume', async () => {
    const sharedStore = new MemorySnapshotStore();
    const { server: s1Server, url: url1 } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 10_000, snapshotStore: sharedStore },
    });

    const p1 = await connectSocket(url1);
    const p2 = await connectSocket(url1);
    const tok1 = 'tok-rst-1111111111111111';
    const tok2 = 'tok-rst-2222222222222222';

    const cRes = await emitAck<{ code: string }>(p1, 'room:create', {
      nickname: 'HostOne',
      avatar: '🦊',
      sessionToken: tok1,
    });
    const code = cRes.data!.code;
    await emitAck(p2, 'room:join', {
      code,
      nickname: 'PlayerTwo',
      avatar: '🐯',
      sessionToken: tok2,
    });
    await emitAck(p1, 'room:generateList', {});
    await emitAck(p1, 'room:startAuction', {});

    const lot = s1Server.roomManager.getRoom(code)!.currentLot!;
    await emitAck(p2, 'auction:bid', {
      lotId: lot.lotId,
      requestId: crypto.randomUUID(),
      amount: lot.character.basePrice,
    });
    await delay(30);

    // Crash / restart server 1
    p1.disconnect();
    p2.disconnect();
    await s1Server.close();

    // Boot server 2 with same SnapshotStore
    const { server: s2Server, url: url2 } = await startTestServer({
      roomManager: { minPlayers: 2, lotDurationMs: 10_000, snapshotStore: sharedStore },
    });
    serversToClose.push(s2Server);
    const restoredCount = await s2Server.roomManager.restoreFromStore();
    expect(restoredCount).toBe(1);

    const restoredRoom = s2Server.roomManager.getRoom(code)!;
    expect(restoredRoom.phase).toBe('PAUSED');
    expect(restoredRoom.currentLot?.lotId).toBe(lot.lotId);
    expect(restoredRoom.currentLot?.currentBid).toBe(lot.character.basePrice);

    // Both players reconnect to server 2 and host resumes
    const p1New = await connectSocket(url2);
    const p2New = await connectSocket(url2);
    socketsToClose.push(p1New, p2New);

    const r1 = await emitAck<{ snapshot: PublicRoomSnapshot }>(p1New, 'room:reconnect', {
      code,
      sessionToken: tok1,
    });
    const r2 = await emitAck<{ snapshot: PublicRoomSnapshot }>(p2New, 'room:reconnect', {
      code,
      sessionToken: tok2,
    });
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);

    const resumeRes = await emitAck(p1New, 'host:control', { action: 'resume' });
    expect(resumeRes.ok).toBe(true);
    expect(s2Server.roomManager.getRoom(code)!.phase).toBe('AUCTION');
  });

  it('10. Admin analytics endpoint requires ADMIN_STATS_KEY and sets security headers', async () => {
    const prevKey = process.env.ADMIN_STATS_KEY;
    process.env.ADMIN_STATS_KEY = 'super-secret-admin-key-123';
    try {
      const { server, url } = await startTestServer();
      serversToClose.push(server);

      const unauth = await fetch(`${url}/api/analytics`);
      expect(unauth.status).toBe(401);
      expect(unauth.headers.get('x-content-type-options')).toBe('nosniff');
      expect(unauth.headers.get('x-frame-options')).toBe('DENY');
      expect(unauth.headers.get('x-powered-by')).toBeNull();

      const wrong = await fetch(`${url}/api/analytics`, {
        headers: { 'x-admin-key': 'wrong-key' },
      });
      expect(wrong.status).toBe(401);

      const ok = await fetch(`${url}/api/analytics`, {
        headers: { 'x-admin-key': 'super-secret-admin-key-123' },
      });
      expect(ok.status).toBe(200);
      const data = (await ok.json()) as { totalVisits: number; totalPlayHours: number };
      expect(typeof data.totalVisits).toBe('number');
      expect(typeof data.totalPlayHours).toBe('number');
    } finally {
      if (prevKey === undefined) delete process.env.ADMIN_STATS_KEY;
      else process.env.ADMIN_STATS_KEY = prevKey;
    }
  });
});
