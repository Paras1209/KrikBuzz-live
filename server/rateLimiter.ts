export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

/**
 * Sliding-window in-memory rate limiter.
 * Records every attempt (including blocked/rejected ones per T-M5-08).
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.hits.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldest = active[0];
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      this.hits.set(key, active);
      return { allowed: false, retryAfterMs };
    }

    active.push(now);
    this.hits.set(key, active);
    return { allowed: true, retryAfterMs: 0 };
  }
}
