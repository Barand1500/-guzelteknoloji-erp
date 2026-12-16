import { authOfflineMi, tokenAl } from '@/admin/ortak/api/authApi';
import { checkLicenseInvalidResponse } from '@/admin/ortak/api/licenseApi';
import { jsonYanitOku } from '@/araclar/jsonFetch';
import { BACKEND_YOK } from '@/yapilandirma/uygulama';
import { offlineAdminYanit } from './offlineAdminYanit';
import { offlinePanelDeposuTemizle } from './offlinePanelDepo';

const API_URL = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');

function adminApiHataMesaji(path: string, status: number, mesaj: string, detay: string): string {
  const yol = path.startsWith('/') ? path : `/${path}`;
  if (status === 404 && /endpoint bulunamadi/i.test(mesaj)) {
    return `Endpoint bulunamadi (${yol}). Sunucuda ./deploy.sh calistirin.`;
  }
  return detay ? `${mesaj} (${detay})` : mesaj;
}

export function adminHeaders(json = true): HeadersInit {
  const token = tokenAl();
  if (!token) throw new Error('Oturum bulunamadi');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

export async function adminJsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  // Uretimde yalnizca VITE_BACKEND_YOK=true mock acilir; authOfflineMi prod'da kapali
  const offlineMock =
    BACKEND_YOK || (!import.meta.env.PROD && authOfflineMi());
  if (offlineMock) {
    if (import.meta.env.PROD) {
      throw new Error(
        'Panel offline modda calisiyor (mock). Sunucuda ./deploy.sh calistirin ve tarayicida Ctrl+Shift+R yapin.'
      );
    }
    const method = init?.method ?? 'GET';
    return offlineAdminYanit(path, method, init?.body) as T;
  }

  offlinePanelDeposuTemizle();

  const yanit = await fetch(`${API_URL}/admin${path}`, init);
  const veri = await jsonYanitOku<{
    mesaj?: string;
    message?: string;
    code?: string;
    hatalar?: Record<string, string[] | undefined>;
  }>(yanit);
  if (!yanit.ok) {
    checkLicenseInvalidResponse(yanit, veri);
    const hatalar = veri.hatalar as Record<string, string[] | undefined> | undefined;
    const detay = hatalar
      ? Object.entries(hatalar)
          .flatMap(([alan, liste]) => (liste ?? []).map((m) => `${alan}: ${m}`))
          .join(' · ')
      : '';
    const mesaj = veri.message ?? veri.mesaj ?? 'Islem basarisiz';
    throw new Error(adminApiHataMesaji(path, yanit.status, mesaj, detay));
  }
  return veri as T;
}
