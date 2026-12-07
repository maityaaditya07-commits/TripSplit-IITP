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

interface BucketState {
  timestamps: number[];
  lastAllowedAt: number;
}

/**
 * In-memory sliding-window & cooldown guard for OTP abuse protection.
 * Complements Supabase Auth server-side SMS rate limits as defense-in-depth.
 */
export class MemoryRateLimiter {
  private readonly store = new Map<string, BucketState>();

  check(key: string, config: RateLimitConfig, nowMs: number = Date.now()): RateLimitResult {
    const existing = this.store.get(key) ?? { timestamps: [], lastAllowedAt: 0 };
    const windowStart = nowMs - config.windowMs;
    const recent = existing.timestamps.filter((ts) => ts > windowStart);

    if (config.cooldownMs && existing.lastAllowedAt > 0) {
      const elapsedSinceLast = nowMs - existing.lastAllowedAt;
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
      this.store.set(key, { timestamps: recent, lastAllowedAt: existing.lastAllowedAt });
      return {
        allowed: false,
        retryAfterSeconds,
        remaining: 0,
      };
    }

    const updated = [...recent, nowMs];
    this.store.set(key, { timestamps: updated, lastAllowedAt: nowMs });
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
