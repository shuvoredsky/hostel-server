import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { Request } from 'express';

/**
 * Per-IP rate limiter for Smart Search (public endpoint).
 * 25 requests per 15 minutes per IP to protect free-tier LLM quota.
 */
export const smartSearchRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many smart search requests. Please try again shortly.',
  },
});

/**
 * Per-IP guard for listing copy endpoint (applied before auth).
 */
export const listingCopyIpRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many AI copy requests from this IP. Please try again later.',
  },
});

/**
 * Strict per-user rate limiter for Owner Listing Copy Generator.
 * 10 requests per hour per authenticated owner.
 */
export const listingCopyUserRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const userId = (req as { user?: { userId?: string } }).user?.userId;
    if (userId) return `user:${userId}`;
    return ipKeyGenerator(req.ip || 'unknown');
  },
  message: {
    success: false,
    message: 'You have reached the hourly limit (10) for AI listing copy generation. Please try again later.',
  },
});
