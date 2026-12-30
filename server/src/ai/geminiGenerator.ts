import {
  getBasePriceForTier,
  TierSchema,
  type Character,
  type ListGenerationResult,
} from '@bidverse/shared';
import crypto from 'node:crypto';
import { z } from 'zod';
import { isTopicBlocked } from './moderation.js';

const RawAiCharacterSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(180),
  rating: z.number().min(1).max(100),
  tier: TierSchema,
  emoji: z.string().trim().min(1).max(8).optional(),
});

const RawAiResponseSchema = z.array(RawAiCharacterSchema);

export interface GenerateCustomListOptions {
  topic: string;
  requiredCount: number;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchFn?: typeof fetch;
}

export type GeminiGeneratorOutcome =
  | {
      ok: true;
      result: ListGenerationResult;
    }
  | {
      ok: false;
      code:
        | 'TOPIC_BLOCKED'
        | 'API_KEY_MISSING'
        | 'AI_BUDGET_STOPPED'
        | 'AI_TIMEOUT'
        | 'AI_REQUEST_FAILED'
        | 'AI_INVALID_RESPONSE';
      error: string;
    };

// Daily free-tier budget tracker (resets at UTC midnight)
let budgetDay = new Date().toISOString().slice(0, 10);
let dailyRequestsUsed = 0;
let freeTierPaused = false;
let pausedReason = '';

function getDailyLimit(): number {
  const envVal = Number(process.env.AI_DAILY_LIMIT ?? 20);
  return Number.isFinite(envVal) && envVal > 0 ? Math.floor(envVal) : 20;
}

function syncBudgetDay(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    dailyRequestsUsed = 0;
    freeTierPaused = false;
    pausedReason = '';
  }
}

export function getAiBudgetStatus(): {
  day: string;
  used: number;
  limit: number;
  paused: boolean;
  reason: string;
} {
  syncBudgetDay();
  return {
    day: budgetDay,
    used: dailyRequestsUsed,
    limit: getDailyLimit(),
    paused: freeTierPaused,
    reason: pausedReason,
  };
}

export function resetAiBudgetForTests(): void {
  budgetDay = new Date().toISOString().slice(0, 10);
  dailyRequestsUsed = 0;
  freeTierPaused = false;
  pausedReason = '';
}

function buildPrompt(topic: string, count: number, excludeNames: string[]): string {
  const excludeClause =
    excludeNames.length > 0
      ? `Do NOT repeat any of these already-listed names: ${excludeNames.join(', ')}.`
      : '';
  return [
    `Generate a JSON array of up to ${count} real, accurate, distinct entries for the auction theme: "${topic}".`,
    `Each item MUST be an object with: "name" (string), "description" (concise respectful 1-line string under 80 chars), "rating" (integer 50-99), "tier" ("S" | "A" | "B" | "C"), "emoji" (1 emoji).`,
    `CRITICAL: Only include real, verifiable entries that genuinely belong to "${topic}". NEVER invent fake names or pad the list if fewer real entries exist.`,
    `Describe real people and deities respectfully.`,
    excludeClause,
    `Return ONLY a valid JSON array.`,
  ]
    .filter(Boolean)
    .join('\n');
}

function parseGeminiCandidates(payload: unknown): Character[] {
  const candidateText = (
    payload as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    }
  )?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!candidateText || typeof candidateText !== 'string') {
    throw new Error('Empty response text from Gemini');
  }

  // Strip optional markdown code fences if present
  const cleaned = candidateText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  const parsedJson: unknown = JSON.parse(cleaned);
  const validated = RawAiResponseSchema.parse(parsedJson);

  return validated.map((item) => {
    const rating = Math.round(item.rating);
    return {
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      name: item.name.trim(),
      description: item.description.trim(),
      rating,
      tier: item.tier,
      basePrice: getBasePriceForTier(item.tier),
      emoji: item.emoji?.trim() || '✨',
    };
  });
}

export async function generateCustomList(
  options: GenerateCustomListOptions,
): Promise<GeminiGeneratorOutcome> {
  const mod = isTopicBlocked(options.topic);
  if (mod.blocked) {
    return {
      ok: false,
      code: 'TOPIC_BLOCKED',
      error: mod.reason ?? 'Topic is not allowed.',
    };
  }

  const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'API_KEY_MISSING',
      error:
        'Custom topic AI generation is not configured (missing GEMINI_API_KEY). Please choose a built-in pack or enter your list by hand.',
    };
  }

  syncBudgetDay();
  const dailyLimit = getDailyLimit();
  if (freeTierPaused || dailyRequestsUsed >= dailyLimit) {
    freeTierPaused = true;
    if (!pausedReason) {
      pausedReason = `Free-tier AI budget limit reached (${dailyRequestsUsed}/${dailyLimit} requests today). API paused to prevent paid charges.`;
    }
    return {
      ok: false,
      code: 'AI_BUDGET_STOPPED',
      error: `${pausedReason} Choose a built-in pack or click "Build List Manually".`,
    };
  }

  const model = (options.model ?? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite').trim();
  const timeoutMs = options.timeoutMs ?? 25_000;
  const maxRetries = options.maxRetries ?? 1;
  const fetchFn = options.fetchFn ?? fetch;

  const collected: Character[] = [];
  const seenNames = new Set<string>();

  let lastErrorCode: 'AI_TIMEOUT' | 'AI_REQUEST_FAILED' | 'AI_INVALID_RESPONSE' =
    'AI_INVALID_RESPONSE';
  let lastErrorMessage = 'Failed to generate list from Gemini.';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const needed = options.requiredCount - collected.length;
    if (needed <= 0) {
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      syncBudgetDay();
      if (freeTierPaused || dailyRequestsUsed >= getDailyLimit()) {
        freeTierPaused = true;
        pausedReason = `Free-tier AI budget limit reached (${dailyRequestsUsed}/${getDailyLimit()}). API paused to prevent paid charges.`;
        clearTimeout(timer);
        return { ok: false, code: 'AI_BUDGET_STOPPED', error: pausedReason };
      }
      dailyRequestsUsed += 1;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: buildPrompt(
                    options.topic,
                    needed,
                    Array.from(seenNames),
                  ),
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.4,
            maxOutputTokens: 2048,
          },
        }),
      });

      if (!response.ok) {
        if (response.status === 429 || response.status === 402 || response.status === 404) {
          freeTierPaused = true;
          pausedReason =
            response.status === 404
              ? 'Free-tier API returned 404 (quota/model over-usage) — API stopped to protect your free trial.'
              : 'Free-tier API quota reached (429/402) — API stopped until your free trial resets so you are never billed.';
          clearTimeout(timer);
          return {
            ok: false,
            code: 'AI_BUDGET_STOPPED',
            error: `${pausedReason} Please use a built-in pack or Build List Manually.`,
          };
        }
        lastErrorCode = 'AI_REQUEST_FAILED';
        if (response.status === 401 || response.status === 403) {
          lastErrorMessage =
            'Gemini API rejected the configured key. Please choose a built-in pack or enter a list by hand.';
          clearTimeout(timer);
          return { ok: false, code: lastErrorCode, error: lastErrorMessage };
        }
        lastErrorMessage = `Gemini API returned status ${response.status}. Please try again or use a built-in pack.`;
        continue;
      }

      const json = await response.json();
      const items = parseGeminiCandidates(json);

      let addedThisAttempt = 0;
      for (const item of items) {
        const key = item.name.toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          collected.push(item);
          addedThisAttempt++;
        }
      }

      // If we now have enough, we're done
      if (collected.length >= options.requiredCount) {
        clearTimeout(timer);
        return {
          ok: true,
          result: {
            status: 'OK',
            characters: collected.slice(0, options.requiredCount),
          },
        };
      }

      // If Gemini returned 0 new items even though we asked for more, no need to spin forever
      if (addedThisAttempt === 0 && attempt >= 1) {
        break;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastErrorCode = 'AI_TIMEOUT';
        lastErrorMessage =
          'Gemini request timed out. You can retry, choose a built-in pack, or type a list by hand.';
      } else {
        lastErrorCode = 'AI_INVALID_RESPONSE';
        lastErrorMessage =
          'Gemini returned an unreadable response. You can retry, choose a built-in pack, or type a list by hand.';
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Rule 9: If we found some real entries but fewer than required, report exact count without inventing names
  if (collected.length > 0 && collected.length < options.requiredCount) {
    return {
      ok: true,
      result: {
        status: 'INSUFFICIENT_ENTRIES',
        foundCount: collected.length,
        requiredCount: options.requiredCount,
        characters: collected,
        message: `Only found ${collected.length} real entries for "${options.topic}"; need ${options.requiredCount}. Add more by hand or change topic.`,
      },
    };
  }

  return {
    ok: false,
    code: lastErrorCode,
    error: lastErrorMessage,
  };
}
