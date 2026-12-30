import { MAX_AI_GENERATIONS_PER_ROOM } from '@bidverse/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { generateCustomList, resetAiBudgetForTests } from '../ai/geminiGenerator.js';
import { RoomManager } from '../room/RoomManager.js';

function makeGeminiSuccessResponse(items: Array<{ name: string; description: string; rating: number; tier: 'S' | 'A' | 'B' | 'C'; emoji?: string }>) {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(items) }],
          },
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Gemini List Generator & Room Safety', () => {
  beforeEach(() => {
    resetAiBudgetForTests();
  });
  it('returns friendly error when no API key is set', async () => {
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const res = await generateCustomList({
        topic: 'Chess Grandmasters',
        requiredCount: 50,
        apiKey: '',
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('API_KEY_MISSING');
      }
    } finally {
      if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    }
  });

  it('handles bad API key (401/403) gracefully without retrying forever or crashing', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), {
        status: 403,
      });
    };

    const res = await generateCustomList({
      topic: 'Formula 1 Drivers',
      requiredCount: 50,
      apiKey: 'bad-key',
      fetchFn: fakeFetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('AI_REQUEST_FAILED');
    }
    expect(calls).toBe(1);
  });

  it('retries on timeout and returns AI_TIMEOUT without crashing', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = (_url, init) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const res = await generateCustomList({
      topic: 'Jazz Legends',
      requiredCount: 50,
      apiKey: 'test-key',
      timeoutMs: 25,
      maxRetries: 2,
      fetchFn: fakeFetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('AI_TIMEOUT');
    }
    expect(calls).toBe(3); // 1 initial + 2 retries
  });

  it('retries on broken JSON and returns AI_INVALID_RESPONSE', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{not valid json!!!' }] } }],
        }),
        { status: 200 },
      );
    };

    const res = await generateCustomList({
      topic: 'Famous Scientists',
      requiredCount: 50,
      apiKey: 'test-key',
      maxRetries: 2,
      fetchFn: fakeFetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('AI_INVALID_RESPONSE');
    }
    expect(calls).toBe(3); // 1 initial + 2 retries
  });

  it('stops all AI calls immediately on 404/429 over-usage to protect free tier', async () => {
    let calls = 0;
    const fake404Fetch: typeof fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ error: { code: 404, message: 'Over-usage' } }), {
        status: 404,
      });
    };

    const first = await generateCustomList({
      topic: 'Chess Champions',
      requiredCount: 50,
      apiKey: 'test-key',
      fetchFn: fake404Fetch,
    });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.code).toBe('AI_BUDGET_STOPPED');
    }

    // Subsequent call must be blocked immediately without hitting fetch again
    const second = await generateCustomList({
      topic: 'Chess Champions',
      requiredCount: 50,
      apiKey: 'test-key',
      fetchFn: fake404Fetch,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe('AI_BUDGET_STOPPED');
    }
    expect(calls).toBe(1);
  });

  it('never invents names when too few real entries are returned and reports exact foundCount', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      return makeGeminiSuccessResponse([
        { name: 'Marie Curie', description: 'Pioneering physicist and chemist.', rating: 96, tier: 'S', emoji: '⚗️' },
        { name: 'Marie Curie', description: 'Duplicate entry to test dedup.', rating: 96, tier: 'S', emoji: '⚗️' },
        { name: 'Albert Einstein', description: 'Theoretical physicist of relativity.', rating: 98, tier: 'S', emoji: '🧠' },
        { name: 'Ada Lovelace', description: 'First computer programmer.', rating: 92, tier: 'S', emoji: '💻' },
      ]);
    };

    const res = await generateCustomList({
      topic: 'Niche Topic',
      requiredCount: 50,
      apiKey: 'test-key',
      maxRetries: 2,
      fetchFn: fakeFetch,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.result.status).toBe('INSUFFICIENT_ENTRIES');
      if (res.result.status === 'INSUFFICIENT_ENTRIES') {
        expect(res.result.foundCount).toBe(3);
        expect(res.result.requiredCount).toBe(50);
        expect(res.result.characters).toHaveLength(3);
      }
    }
    expect(calls).toBe(2); // Initial + 1 retry where 0 new items were added
  });

  it('blocks sexual or hateful topics immediately', async () => {
    const res = await generateCustomList({
      topic: 'nsfw pornography stars',
      requiredCount: 50,
      apiKey: 'test-key',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('TOPIC_BLOCKED');
    }
  });

  it('keeps room intact on AI failures and enforces per-room AI generation quota', async () => {
    const manager = new RoomManager({ minPlayers: 1 });
    const { state, playerId } = await manager.createRoom({
      nickname: 'Host',
      avatar: '🦊',
      sessionToken: 'tok-host-quota-1111111111',
      connectionId: 'c1',
    });

    await manager.selectTheme({
      code: state.code,
      actorId: playerId,
      themeId: 'custom',
      customTopic: 'Nobel Laureates',
    });

    // 1. Fail with missing key -> room still usable, host can switch to built-in pack
    const missingRes = await manager.generateList(
      { code: state.code, actorId: playerId },
      { apiKey: '' },
    );
    expect(missingRes.ok).toBe(false);
    expect(missingRes.errorCode).toBe('API_KEY_MISSING');
    expect(manager.getRoom(state.code)?.phase).toBe('LOBBY');

    // 2. Succeed 3 times (hits MAX_AI_GENERATIONS_PER_ROOM), 4th is blocked
    const fakeSuccessFetch: typeof fetch = async () =>
      makeGeminiSuccessResponse(
        Array.from({ length: 50 }, (_, i) => ({
          name: `Laureate ${i + 1}`,
          description: `Honored scientist #${i + 1}`,
          rating: 85,
          tier: 'A' as const,
        })),
      );

    for (let i = 0; i < MAX_AI_GENERATIONS_PER_ROOM; i++) {
      const okRes = await manager.generateList(
        { code: state.code, actorId: playerId },
        { apiKey: 'test-key', fetchFn: fakeSuccessFetch },
      );
      expect(okRes.ok).toBe(true);
    }

    const quotaRes = await manager.generateList(
      { code: state.code, actorId: playerId },
      { apiKey: 'test-key', fetchFn: fakeSuccessFetch },
    );
    expect(quotaRes.ok).toBe(false);
    expect(quotaRes.errorCode).toBe('AI_QUOTA_EXCEEDED');

    // Host can still switch to built-in pack and generate cleanly
    await manager.selectTheme({
      code: state.code,
      actorId: playerId,
      themeId: 'marvel',
    });
    const builtInRes = await manager.generateList({ code: state.code, actorId: playerId });
    expect(builtInRes.ok).toBe(true);
    expect(builtInRes.state.pool).toHaveLength(50);

    manager.shutdown();
  });
});
