import { authOfflineMi, tokenAl } from '@/admin/ortak/api/authApi';
import { jsonYanitOku } from '@/araclar/jsonFetch';
import { BACKEND_YOK } from '@/yapilandirma/uygulama';

const API_URL = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');

export const LICENSE_INVALID_EVENT = 'gt-license-invalid';

export interface LicenseFeatures {
  maxUsers: number | null;
  minUsers: number | null;
  demo: {
    active: boolean;
    days: number | null;
    remainingDays: number | null;
  };
  security: {
    enabled: boolean;
    ipRestriction: boolean;
    allowedIps: string[];
    onlineVerification: boolean;
    verificationPeriodDays: number | null;
    macCheck: boolean;
    maxDevices: number | null;
  };
}

export interface LicenseUsage {
  activeStaffCount: number;
}

export interface PublicLicenseStatus {
  enabled: boolean;
  valid: boolean;
  reason: string;
  message: string;
  companyName: string | null;
  packageName: string | null;
  productName: string | null;
  domain: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  unlimited: boolean;
  checkedAt: string | null;
  graceMode: boolean;
  features?: LicenseFeatures;
}

export interface AdminLicenseInfo extends PublicLicenseStatus {
  expectedKey: string;
  usage?: LicenseUsage;
}

export interface LicenseInvalidPayload {
  code?: string;
  message?: string;
  details?: Partial<PublicLicenseStatus>;
}

const OFFLINE_PUBLIC_STATUS: PublicLicenseStatus = {
  enabled: false,
  valid: true,
  reason: 'DISABLED',
  message: 'Çevrimdışı geliştirme modunda lisans doğrulaması kapalı.',
  companyName: null,
  packageName: null,
  productName: null,
  domain: null,
  startsAt: null,
  expiresAt: null,
  unlimited: false,
  checkedAt: null,
  graceMode: false,
  features: {
    maxUsers: null,
    minUsers: null,
    demo: { active: false, days: null, remainingDays: null },
    security: {
      enabled: false,
      ipRestriction: false,
      allowedIps: [],
      onlineVerification: false,
      verificationPeriodDays: null,
      macCheck: false,
      maxDevices: null,
    },
  },
};

export function notifyLicenseInvalid(payload?: LicenseInvalidPayload) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LicenseInvalidPayload>(LICENSE_INVALID_EVENT, { detail: payload }));
}

export function checkLicenseInvalidResponse(yanit: Response, veri: unknown): boolean {
  if (yanit.status !== 403 || !veri || typeof veri !== 'object') {
    return false;
  }
  const obj = veri as LicenseInvalidPayload;
  if (obj.code === 'LICENSE_INVALID') {
    notifyLicenseInvalid(obj);
    return true;
  }
  return false;
}

export async function getPublicLicenseStatus(options?: {
  refresh?: boolean;
}): Promise<PublicLicenseStatus> {
  if (BACKEND_YOK) {
    return OFFLINE_PUBLIC_STATUS;
  }

  const query = options?.refresh ? '?refresh=1' : '';
  try {
    const yanit = await fetch(`${API_URL}/public/license${query}`);
    if (!import.meta.env.PROD && yanit.status === 404) {
      return OFFLINE_PUBLIC_STATUS;
    }
    const veri = await jsonYanitOku<PublicLicenseStatus & { mesaj?: string; message?: string }>(yanit);
    if (!yanit.ok) {
      throw new Error(veri.message ?? veri.mesaj ?? 'Lisans durumu alınamadı');
    }
    return veri;
  } catch (err) {
    if (!import.meta.env.PROD && err instanceof TypeError) {
      return OFFLINE_PUBLIC_STATUS;
    }
    throw err;
  }
}

export async function activateLicense(expectedKey: string): Promise<PublicLicenseStatus> {
  const yanit = await fetch(`${API_URL}/public/license/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedKey: expectedKey.trim() }),
  });

  const veri = await jsonYanitOku<PublicLicenseStatus & { message?: string; mesaj?: string }>(yanit);
  if (!yanit.ok) {
    throw new Error(veri.message ?? veri.mesaj ?? 'Lisans doğrulanamadı');
  }
  return veri;
}

export async function getAdminLicenseInfo(): Promise<AdminLicenseInfo> {
  if (BACKEND_YOK || (!import.meta.env.PROD && authOfflineMi())) {
    return { ...OFFLINE_PUBLIC_STATUS, expectedKey: '' };
  }

  const token = tokenAl();
  if (!token) throw new Error('Oturum bulunamadı');

  const yanit = await fetch(`${API_URL}/license/info`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const veri = await jsonYanitOku<AdminLicenseInfo & { message?: string; mesaj?: string }>(yanit);
  if (!yanit.ok) {
    checkLicenseInvalidResponse(yanit, veri);
    throw new Error(veri.message ?? veri.mesaj ?? 'Lisans bilgisi alınamadı');
  }
  return veri;
}

export async function updateAdminLicenseInfo(expectedKey: string): Promise<AdminLicenseInfo> {
  if (BACKEND_YOK || (!import.meta.env.PROD && authOfflineMi())) {
    throw new Error('Çevrimdışı geliştirme modunda lisans anahtarı güncellenemez.');
  }

  const token = tokenAl();
  if (!token) throw new Error('Oturum bulunamadı');

  const yanit = await fetch(`${API_URL}/license/info`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expectedKey: expectedKey.trim() }),
  });
  const veri = await jsonYanitOku<AdminLicenseInfo & { message?: string; mesaj?: string }>(yanit);
  if (!yanit.ok) {
    checkLicenseInvalidResponse(yanit, veri);
    throw new Error(veri.message ?? veri.mesaj ?? 'Lisans anahtarı doğrulanamadı');
  }
  return veri;
}
