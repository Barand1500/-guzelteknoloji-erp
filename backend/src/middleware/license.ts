import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { normalizeIp, type LicenseService } from '../lib/licenseService.js';
import type { AuthRequest } from './auth.js';

const LISANS_ADMIN_ROLLER = new Set(['ADMIN', 'SUPER_ADMIN', 'YONETICI', 'AJANS_ADMIN']);

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawForwarded =
    typeof forwarded === 'string'
      ? forwarded
      : Array.isArray(forwarded)
        ? forwarded[0]
        : '';
  return normalizeIp(rawForwarded || req.ip || req.socket?.remoteAddress || '');
}

export function createLicenseGuard(service: LicenseService): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = await service.getStatus({ clientIp: extractClientIp(req) });
      if (status.enabled && !status.valid) {
        return res.status(403).json({
          code: 'LICENSE_INVALID',
          message: status.message,
          details: {
            enabled: status.enabled,
            valid: status.valid,
            reason: status.reason,
            message: status.message,
            companyName: status.companyName,
            packageName: status.packageName,
            productName: status.productName,
            domain: status.domain,
            startsAt: status.startsAt,
            expiresAt: status.expiresAt,
            unlimited: status.unlimited,
            checkedAt: status.checkedAt,
            graceMode: status.graceMode,
            features: status.features,
          },
        });
      }
      return next();
    } catch {
      return res.status(403).json({
        code: 'LICENSE_INVALID',
        message: 'Lisans doğrulaması sırasında hata oluştu.',
        details: {
          enabled: true,
          valid: false,
          reason: 'CHECK_FAILED',
          domain: null,
          checkedAt: new Date().toISOString(),
          graceMode: false,
        },
      });
    }
  };
}

export function adminLisansErisimi(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.mockOturum) {
    return next();
  }
  const roller = String(req.kullanici?.rol ?? '')
    .split(/[,;|]/)
    .map((r) => r.trim().toUpperCase())
    .filter(Boolean);

  if (roller.some((r) => LISANS_ADMIN_ROLLER.has(r))) {
    return next();
  }

  return res.status(403).json({ mesaj: 'Bu işlem için yönetici yetkisi gerekli.' });
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export function createActivateRateLimiter(
  maxAttempts = 10,
  windowMs = 10 * 60 * 1000,
  now: () => number = () => Date.now()
): RequestHandler {
  const attempts = new Map<string, RateLimitEntry>();

  return (req: Request, res: Response, next: NextFunction) => {
    const nowMs = now();

    for (const [key, entry] of attempts.entries()) {
      if (entry.resetAt <= nowMs) {
        attempts.delete(key);
      }
    }

    const clientIp = extractClientIp(req) || 'unknown';

    const existing = attempts.get(clientIp);
    if (!existing || existing.resetAt <= nowMs) {
      attempts.set(clientIp, { count: 1, resetAt: nowMs + windowMs });
      return next();
    }

    if (existing.count >= maxAttempts) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.',
      });
    }

    existing.count += 1;
    return next();
  };
}
