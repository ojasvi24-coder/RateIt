/**
 * Sliding-window rate limiter, in memory. Used on every community-review write, keyed by the
 * anonymous author and again by client address. It is per server instance (a serverless host
 * can run several), so it is a brake on bursts and scripts, not a hard global quota; the hard
 * guarantees are in storage: one review per product per author is a unique constraint, and a
 * review's text is length-capped and spam-checked before it is written.
 */

export interface LimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  check(key: string): LimitResult {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((at) => t - at < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + this.windowMs - t) / 1000)) };
    }
    recent.push(t);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.evict(t);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private evict(t: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((at) => t - at >= this.windowMs)) this.hits.delete(key);
    }
  }
}

/** 6 writes per 10 minutes per author, and 30 per hour per client address. */
export const authorWriteLimiter = new SlidingWindowLimiter(6, 10 * 60 * 1000);
export const addressWriteLimiter = new SlidingWindowLimiter(30, 60 * 60 * 1000);

/** Sign up and sign in: per address, plus per email for sign in so one account cannot be guessed at. */
export const signupLimiter = new SlidingWindowLimiter(5, 60 * 60 * 1000);
export const loginAddressLimiter = new SlidingWindowLimiter(20, 10 * 60 * 1000);
export const loginEmailLimiter = new SlidingWindowLimiter(6, 10 * 60 * 1000);

/** Broken-link reports: a handful per address per hour, and one per address per product per day. */
export const linkReportLimiter = new SlidingWindowLimiter(8, 60 * 60 * 1000);
export const linkReportPerProductLimiter = new SlidingWindowLimiter(1, 24 * 60 * 60 * 1000);

/** Review reports: a handful per address per hour, and one per address per review per day. */
export const reviewReportLimiter = new SlidingWindowLimiter(10, 60 * 60 * 1000);
export const reviewReportPerReviewLimiter = new SlidingWindowLimiter(1, 24 * 60 * 60 * 1000);
