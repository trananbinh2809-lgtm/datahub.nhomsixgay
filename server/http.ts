import crypto from 'node:crypto';
import type express from 'express';
import type { AuthedRequest } from './auth.ts';

export const PLACEHOLDER_EMAIL_DOMAIN = '@datahub.local';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function placeholders(count: number, start = 1): string {
  return Array.from({ length: count }, (_, i) => `$${start + i}`).join(',');
}

export function asyncHandler(
  fn: (req: AuthedRequest, res: express.Response, next: express.NextFunction) => Promise<void>,
): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}

export function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isPlaceholderEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(PLACEHOLDER_EMAIL_DOMAIN);
}

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email);
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

export function hashChangeCode(userId: number, code: string): string {
  return crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');
}

export function idsFromBody(req: AuthedRequest): number[] {
  const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
  return Array.from(
    new Set(raw.map((v: unknown) => Number(v)).filter((v: number) => Number.isFinite(v) && v > 0)),
  );
}

export function securityHeaders(req: express.Request, res: express.Response, next: express.NextFunction): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production' && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function checkCookieOrigin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const host = (req.headers.host || '').toLowerCase();
  if (!host) {
    next();
    return;
  }
  const candidate = origin || referer;
  if (!candidate) {
    next();
    return;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.host.toLowerCase() !== host) {
      res.status(403).json({ error: 'Yêu cầu không cùng nguồn gốc hợp lệ.' });
      return;
    }
  } catch {
    res.status(403).json({ error: 'Nguồn gốc yêu cầu không hợp lệ.' });
    return;
  }
  next();
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message: string;
  keyFn?: (req: express.Request) => string;
}

// shortcut: in-memory per-process limiter, switch to Redis store if running >1 server instance.
export function createRateLimiter(options: RateLimitOptions): express.RequestHandler & { reset: () => void } {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits.entries()) {
      if (v.resetAt <= now) hits.delete(k);
    }
  }, Math.max(options.windowMs, 60_000));
  sweep.unref();

  const middleware = ((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = options.keyFn ? options.keyFn(req) : req.ip || 'unknown';
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    current.count += 1;
    if (current.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: options.message });
      return;
    }
    next();
  }) as express.RequestHandler & { reset: () => void };

  middleware.reset = () => hits.clear();
  return middleware;
}
