export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  cooldownMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

/**
 * Clean adapter interface so a distributed Redis/Upstash backend can replace
 * the process-local limiter without modifying service-layer callers.
 */
export interface RateLimiterAdapter {
  check(
    key: string,
    config: RateLimitConfig,
    nowMs?: number
  ): RateLimitResult | Promise<RateLimitResult>;
  reset(key: string): void | Promise<void>;
}

interface BucketState {
  timestamps: number[];
  lastAllowedAt: number;
  expiresAtMs: number;
}

/**
 * Bounded in-memory sliding-window & cooldown guard for OTP abuse protection.
 *
 * Serverless limitation: process-local Map state is not shared across concurrent
 * serverless workers (e.g. Vercel lambdas). Supabase Auth's built-in SMS rate limits
 * remain the primary enforcement layer, and `RateLimiterAdapter` allows swapping in
 * Redis/Upstash for multi-instance deployments.
 */
export class MemoryRateLimiter implements RateLimiterAdapter {
  private readonly store = new Map<string, BucketState>();
  private readonly maxEntries: number;

  constructor(options: { maxEntries?: number } = {}) {
    this.maxEntries = Math.max(10, options.maxEntries ?? 5000);
  }

  get size(): number {
    return this.store.size;
  }

  private pruneExpired(nowMs: number): void {
    for (const [k, bucket] of this.store.entries()) {
      if (bucket.expiresAtMs <= nowMs) {
        this.store.delete(k);
      }
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  check(key: string, config: RateLimitConfig, nowMs: number = Date.now()): RateLimitResult {
    const existing = this.store.get(key);
    if (!existing && this.store.size >= this.maxEntries) {
      this.pruneExpired(nowMs);
    }

    const bucket = existing ?? { timestamps: [], lastAllowedAt: 0, expiresAtMs: 0 };
    const windowStart = nowMs - config.windowMs;
    const recent = bucket.timestamps.filter((ts) => ts > windowStart);
    const retentionMs = Math.max(config.windowMs, config.cooldownMs ?? 0);

    if (config.cooldownMs && bucket.lastAllowedAt > 0) {
      const elapsedSinceLast = nowMs - bucket.lastAllowedAt;
      if (elapsedSinceLast < config.cooldownMs) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((config.cooldownMs - elapsedSinceLast) / 1000)
        );
        return {
          allowed: false,
          retryAfterSeconds,
          remaining: Math.max(0, config.maxRequests - recent.length),
        };
      }
    }

    if (recent.length >= config.maxRequests) {
      const oldestInWindow = recent[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + config.windowMs - nowMs) / 1000)
      );
      this.store.delete(key);
      this.store.set(key, {
        timestamps: recent,
        lastAllowedAt: bucket.lastAllowedAt,
        expiresAtMs: nowMs + retentionMs,
      });
      return {
        allowed: false,
        retryAfterSeconds,
        remaining: 0,
      };
    }

    const updated = [...recent, nowMs];
    this.store.delete(key);
    this.store.set(key, {
      timestamps: updated,
      lastAllowedAt: nowMs,
      expiresAtMs: nowMs + retentionMs,
    });
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, config.maxRequests - updated.length),
    };
  }

  reset(key: string): void {
    this.store.delete(key);
  }
}

export const otpSendLimiter = new MemoryRateLimiter();
export const otpVerifyLimiter = new MemoryRateLimiter();

export const OTP_SEND_LIMIT: RateLimitConfig = {
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  cooldownMs: 60 * 1000,
};

export const OTP_VERIFY_LIMIT: RateLimitConfig = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 5,
};
