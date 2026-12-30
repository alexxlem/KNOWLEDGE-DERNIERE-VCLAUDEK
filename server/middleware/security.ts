import type { NextFunction, Request, Response } from 'express';

const rateLimiterResetters: Array<() => void> = [];

export function clearSecurityCachesForTests(): void {
  for (const reset of rateLimiterResetters) {
    reset();
  }
}

function getRequestHost(req: Request): string {
  return String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
}

/**
 * Secondary CSRF protection for browser mutations (same-origin / custom header check).
 */
export function isSameOriginRequest(req: Request): boolean {
  const host = getRequestHost(req);
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return Boolean(host && originHost === host);
    } catch {
      return false;
    }
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      return Boolean(host && refHost === host);
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'KnowledgeUniverse';
}

export function isMutationMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
}

export function requireSameOriginMutations(req: Request, res: Response, next: NextFunction): void {
  if (isMutationMethod(req.method) && !isSameOriginRequest(req)) {
    res.status(403).json({
      error: 'Requête inter-origine refusée.',
      code: 'csrf_blocked',
    });
    return;
  }
  next();
}

export function getClientIp(req: Request): string {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local')
    .split(',')[0]
    .trim();
}

export function createRateLimiter(options: { windowMs: number; max: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  rateLimiterResetters.push(() => buckets.clear());

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (buckets.size > 500) {
      for (const [k, v] of buckets.entries()) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }

    const ip = getClientIp(req);
    const existing = buckets.get(ip);
    if (!existing || now > existing.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: 'Trop de tentatives. Veuillez patienter avant de réessayer.',
        code: 'rate_limited',
        hint: `Réessayez dans ${retrySec} seconde(s).`,
      });
      return;
    }

    existing.count++;
    next();
  };

  return Object.assign(middleware, {
    resetKey: (req: Request) => {
      buckets.delete(getClientIp(req));
    },
  });
}
