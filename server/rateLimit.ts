import type { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  now?: () => number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

/**
 * In-memory per-IP fixed-window rate limiter.
 * Note: State is local to this Node.js process and is not shared across
 * horizontally scaled instances.
 */
export class InMemoryRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, RateLimitBucket>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RateLimitOptions) {
    this.windowMs = Math.max(1000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.now = options.now ?? (() => Date.now());

    const timer = setInterval(() => this.pruneExpired(), this.windowMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.cleanupTimer = timer;
  }

  check(key: string): RateLimitResult {
    const currentTime = this.now();
    const existing = this.buckets.get(key);

    if (!existing || currentTime >= existing.resetAt) {
      const resetAt = currentTime + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.maxRequests,
        remaining: Math.max(0, this.maxRequests - 1),
        resetAt,
        retryAfterSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    existing.count += 1;
    const allowed = existing.count <= this.maxRequests;
    const remaining = Math.max(0, this.maxRequests - existing.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - currentTime) / 1000));

    return {
      allowed,
      limit: this.maxRequests,
      remaining,
      resetAt: existing.resetAt,
      retryAfterSeconds,
    };
  }

  pruneExpired(): void {
    const currentTime = this.now();
    for (const [key, bucket] of this.buckets.entries()) {
      if (currentTime >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }

  dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.buckets.clear();
  }
}

export function resolveClientIp(req: Pick<Request, 'ip' | 'socket'>): string {
  // Express resolves req.ip using the configured `trust proxy` setting,
  // avoiding naive trust of unverified X-Forwarded-For headers.
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return ip.replace(/^::ffff:/, '');
}

export function createChatRateLimitMiddleware(options: RateLimitOptions) {
  const limiter = new InMemoryRateLimiter(options);

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const clientIp = resolveClientIp(req);
    const result = limiter.check(clientIp);

    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMIT_EXCEEDED',
        error: `Too many requests from this client. Please wait ${result.retryAfterSeconds} seconds before trying again.`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      return;
    }

    next();
  };

  return { middleware, limiter };
}
