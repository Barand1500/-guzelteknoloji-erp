import 'dotenv/config';

function zorunlu(anahtar: string, varsayilan?: string): string {
  const deger = process.env[anahtar] ?? varsayilan;
  if (!deger) throw new Error(`Ortam degiskeni eksik: ${anahtar}`);
  return deger;
}

export interface LicenseConfig {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  authEmail: string;
  authPassword: string;
  domain: string;
  productId: string;
  packageId: string;
  expectedKey: string;
  cacheTtlSeconds: number;
  graceHours: number;
}

export function normalizeDomain(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.+$/, '');
}

export function resolveLicenseEnabled(env: NodeJS.ProcessEnv): boolean {
  const raw = env.LICENSE_ENABLED?.trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return env.NODE_ENV === 'production';
}

export function parseLicenseConfig(env: NodeJS.ProcessEnv): LicenseConfig {
  const ttlRaw = Number(env.LICENSE_CACHE_TTL_SECONDS);
  const cacheTtlSeconds = Number.isFinite(ttlRaw) && ttlRaw > 0 ? ttlRaw : 60;

  const graceRaw = Number(env.LICENSE_GRACE_HOURS);
  const graceHours = Number.isFinite(graceRaw) && graceRaw >= 0 ? graceRaw : 24;

  return {
    enabled: resolveLicenseEnabled(env),
    apiUrl: env.LICENSE_API_URL?.trim() || 'https://lic.guzelteknoloji.com/api/erisim/paket-kontrol',
    apiKey: env.LICENSE_API_KEY?.trim() || '',
    authEmail: env.LICENSE_AUTH_EMAIL?.trim() || '',
    authPassword: env.LICENSE_AUTH_PASSWORD ?? '',
    domain:
      normalizeDomain(env.LICENSE_DOMAIN) ||
      normalizeDomain(env.FRONTEND_URL) ||
      normalizeDomain(env.PUBLIC_URL),
    productId: env.LICENSE_PRODUCT_ID?.trim() || '',
    packageId: env.LICENSE_PACKAGE_ID?.trim() || '',
    expectedKey: env.LICENSE_EXPECTED_KEY?.trim() || '',
    cacheTtlSeconds,
    graceHours,
  };
}

export const config = {
  port: Number(process.env.PORT ?? 3007),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  dbTuru: 'erp' as const,
  databaseUrl: zorunlu('DATABASE_URL'),
  jwtSecret: zorunlu('JWT_SECRET', 'gelistirme-anahtari-degistirin'),
  jwtSureGun: Number(process.env.JWT_SURE_GUN ?? 7),
  corsOrigin: (process.env.CORS_ORIGIN ?? '*').split(',').map((o) => o.trim()),
  surum: '0.1.0',
  license: parseLicenseConfig(process.env),
};
