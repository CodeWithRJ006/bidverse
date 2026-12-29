export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
}

/**
 * Sliding-window in-memory rate limiter keyed by (action + client/socket/player).
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, rule: RateLimitRule, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = now - rule.windowMs;
    const timestamps = this.hits.get(key) ?? [];
    const recent = timestamps.filter((t) => t > cutoff);

    if (recent.length >= rule.maxRequests) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        retryAfterMs: Math.max(0, oldest + rule.windowMs - now),
      };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  }

  clearKeyPrefix(prefix: string): void {
    for (const key of this.hits.keys()) {
      if (key.startsWith(prefix)) {
        this.hits.delete(key);
      }
    }
  }

  clearAll(): void {
    this.hits.clear();
  }
}
