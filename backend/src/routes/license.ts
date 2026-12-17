import { Router, type RequestHandler, type Response } from 'express';
import type { LicenseService } from '../lib/licenseService.js';
import { authZorunlu, type AuthRequest } from '../middleware/auth.js';
import { adminLisansErisimi, createActivateRateLimiter, extractClientIp } from '../middleware/license.js';

export function createPublicLicenseRouter(
  service: LicenseService,
  rateLimiter: RequestHandler = createActivateRateLimiter()
) {
  const router = Router();

  router.get('/', async (req, res: Response) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const status = await service.getStatus({
      forceRefresh,
      clientIp: extractClientIp(req),
    });
    return res.json(status);
  });

  router.post('/activate', rateLimiter, async (req, res: Response) => {
    const currentStatus = await service.getStatus();
    if (currentStatus.enabled && currentStatus.valid) {
      return res.status(409).json({
        code: 'LICENSE_ALREADY_ACTIVE',
        message:
          'Lisans zaten aktif. Lisans anahtarı yalnızca yönetici panelindeki Lisans sekmesinden değiştirilebilir.',
        details: currentStatus,
      });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const expectedKey = typeof body.expectedKey === 'string' ? body.expectedKey.trim() : '';

    if (!expectedKey) {
      return res.status(400).json({
        code: 'INVALID_INPUT',
        message: 'Lisans anahtarı zorunludur.',
      });
    }

    const result = await service.verifyAndSaveKey(expectedKey);
    if (!result.valid) {
      return res.status(400).json({
        code: 'LICENSE_ACTIVATION_FAILED',
        message: result.status.message,
        details: result.status,
      });
    }

    return res.json(result.status);
  });

  return router;
}

export function createAdminLicenseRouter(
  service: LicenseService,
  authMiddleware: RequestHandler = authZorunlu
) {
  const router = Router();
  router.use(authMiddleware, adminLisansErisimi);

  router.get('/info', async (req: AuthRequest, res: Response) => {
    const info = await service.getAdminInfo({ clientIp: extractClientIp(req) });
    return res.json(info);
  });

  router.put('/info', async (req: AuthRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const expectedKey = typeof body.expectedKey === 'string' ? body.expectedKey.trim() : '';

    if (!expectedKey) {
      return res.status(400).json({
        code: 'INVALID_INPUT',
        message: 'Lisans anahtarı zorunludur.',
      });
    }

    const result = await service.verifyAndSaveKey(expectedKey);
    if (!result.valid) {
      return res.status(400).json({
        code: 'LICENSE_VALIDATION_FAILED',
        message: result.status.message,
        details: result.status,
      });
    }

    return res.json(result.info);
  });

  return router;
}
