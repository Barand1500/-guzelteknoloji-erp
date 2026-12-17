import { createHash } from 'node:crypto';
import { config, normalizeDomain, type LicenseConfig } from '../config.js';
import {
  lisansAyariKaydet,
  lisansAyariOku,
  type LisansAyarKaydi,
  type LisansSonGecerliMeta,
} from './ayarlar.js';

export interface LicenseStatusSummary {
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
}

export interface AdminLicenseInfo extends LicenseStatusSummary {
  expectedKey: string;
}

export interface LicenseStorage {
  read(): Promise<LisansAyarKaydi | null>;
  write(kayit: LisansAyarKaydi): Promise<void>;
}

export interface LicenseServiceOptions {
  config: LicenseConfig;
  storage: LicenseStorage;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface VerifyAndSaveResult {
  valid: boolean;
  status: LicenseStatusSummary;
  info: AdminLicenseInfo;
}

const JWT_CACHE_MS = 20 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const GRACE_CACHE_TTL_MS = 5_000;
const GRACE_PERSIST_INTERVAL_MS = 15 * 60 * 1000;
export const ISTANBUL_TIMEZONE = 'Europe/Istanbul';

interface RemoteCheckOutcome {
  reachable: boolean;
  valid: boolean;
  reason: string;
  message: string;
  meta: LisansSonGecerliMeta;
}

class RemoteServerError extends Error {
  statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'RemoteServerError';
    this.statusCode = statusCode;
  }
}

function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function pickStr(obj: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!obj) return null;
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return null;
}

function isUnlimitedValue(val: unknown): boolean {
  return val === 1 || val === true || val === '1' || val === 'true';
}

const istanbulDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ISTANBUL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getIstanbulDateString(ms: number): string {
  const parts = istanbulDateFormatter.formatToParts(new Date(ms));
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${year}-${month}-${day}`;
}

export function toIstanbulDateString(raw: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    return Number.isNaN(ms) ? null : getIstanbulDateString(ms);
  }
  const localMatch = s.match(/^(\d{4}-\d{2}-\d{2})[T\s]/);
  if (localMatch?.[1]) {
    return localMatch[1];
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : getIstanbulDateString(ms);
}

function resolveOrigin(apiUrl: string): string {
  try {
    return new URL(apiUrl).origin;
  } catch {
    return 'https://lic.guzelteknoloji.com';
  }
}

function parseDomainList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\s;]+/)
    .map((d) => normalizeDomain(d))
    .filter(Boolean);
}

function parseOptionalId(raw: string): number | string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  return /^\d+$/.test(s) ? Number(s) : s;
}

function emptyMeta(domain: string | null): LisansSonGecerliMeta {
  return {
    companyName: null,
    packageName: null,
    productName: null,
    domain,
    startsAt: null,
    expiresAt: null,
    unlimited: false,
  };
}

function extractMeta(
  lic: Record<string, unknown> | null,
  customer: Record<string, unknown> | null,
  fallbackDomain: string | null
): LisansSonGecerliMeta {
  const productObj = asRecord(lic?.urun);
  const packageObj = asRecord(lic?.paket);
  const customerObj = customer ?? asRecord(lic?.musteri);

  const companyName =
    pickStr(customerObj, 'unvan', 'firma_adi', 'firmaAdi', 'ad_soyad', 'adSoyad', 'ad', 'isim') ??
    pickStr(lic, 'musteri_adi', 'musteriAdi', 'firma_adi', 'firmaAdi', 'unvan');
  const packageName =
    pickStr(packageObj, 'ad', 'adi', 'paket_adi', 'paketAdi', 'isim') ??
    pickStr(lic, 'paket_adi', 'paketAdi', 'paket_ad');
  const productName =
    pickStr(productObj, 'ad', 'adi', 'urun_adi', 'urunAdi', 'isim') ??
    pickStr(lic, 'urun_adi', 'urunAdi', 'urun_ad');
  const domain =
    normalizeDomain(pickStr(lic, 'domain', 'alan_adi', 'alanAdi')) ||
    normalizeDomain(pickStr(customerObj, 'domain', 'alan_adi', 'alanAdi')) ||
    fallbackDomain;
  const startsAt = pickStr(lic, 'baslangic_tarihi', 'baslangicTarihi', 'starts_at', 'startsAt');
  const unlimited = isUnlimitedValue(lic?.suresiz ?? lic?.unlimited);
  const expiresAt = unlimited
    ? null
    : pickStr(lic, 'bitis_tarihi', 'bitisTarihi', 'expires_at', 'expiresAt');

  return {
    companyName,
    packageName,
    productName,
    domain: domain || null,
    startsAt,
    expiresAt,
    unlimited,
  };
}

function normalizeStatus(raw: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[\s_]+/g, '-');
}

function evaluateRecordTiming(
  lic: Record<string, unknown>,
  nowMs: number
): { ok: true } | { ok: false; reason: string; message: string } {
  const status = normalizeStatus(pickStr(lic, 'durum', 'status'));
  if (status === 'durduruldu') {
    return {
      ok: false,
      reason: 'PAUSED',
      message: 'Lisansınız geçici olarak durdurulmuştur.',
    };
  }
  if (status === 'askida') {
    return {
      ok: false,
      reason: 'SUSPENDED',
      message: 'Lisansınız geçici olarak askıya alınmıştır.',
    };
  }
  if (status === 'iptal' || status === 'silindi' || status === 'iptal-edildi') {
    return {
      ok: false,
      reason: 'CANCELLED',
      message: 'Lisansınız iptal edilmiştir.',
    };
  }
  if (status === 'suresi-dolmus') {
    return {
      ok: false,
      reason: 'EXPIRED',
      message: 'Lisans süreniz dolmuştur. Devam etmek için lisansınızı yenileyin.',
    };
  }
  if (status && status !== 'aktif') {
    return {
      ok: false,
      reason: 'INACTIVE',
      message: 'Lisans aktif durumda değil.',
    };
  }

  const todayTr = getIstanbulDateString(nowMs);
  const startsAt = pickStr(lic, 'baslangic_tarihi', 'baslangicTarihi', 'starts_at', 'startsAt');
  const startTr = toIstanbulDateString(startsAt);
  if (startTr && startTr > todayTr) {
    return {
      ok: false,
      reason: 'NOT_STARTED',
      message: 'Lisans başlangıç tarihi henüz gelmedi.',
    };
  }

  const unlimited = isUnlimitedValue(lic.suresiz ?? lic.unlimited);
  if (!unlimited) {
    const expiresAt = pickStr(lic, 'bitis_tarihi', 'bitisTarihi', 'expires_at', 'expiresAt');
    const endTr = toIstanbulDateString(expiresAt);
    if (endTr && endTr < todayTr) {
      return {
        ok: false,
        reason: 'EXPIRED',
        message: 'Lisans süreniz dolmuştur. Devam etmek için lisansınızı yenileyin.',
      };
    }
  }

  return { ok: true };
}

const FAILURE_REASON_PRIORITY: Record<string, number> = {
  PAUSED: 1,
  SUSPENDED: 2,
  NOT_STARTED: 3,
  EXPIRED: 4,
  CANCELLED: 5,
  INACTIVE: 6,
};

export class LicenseService {
  private readonly cfg: LicenseConfig;
  private readonly storage: LicenseStorage;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  private cachedResult: LicenseStatusSummary | null = null;
  private cacheExpiresAt = 0;
  private inFlight: Promise<LicenseStatusSummary> | null = null;

  private jwtToken: string | null = null;
  private jwtExpiresAt = 0;

  private ramLastValid: {
    atMs: number;
    domain: string;
    keyHash: string;
    meta: LisansSonGecerliMeta;
  } | null = null;
  private lastGracePersistMs = 0;

  constructor(options: LicenseServiceOptions) {
    this.cfg = options.config;
    this.storage = options.storage;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
  }

  invalidateCache(): void {
    this.cachedResult = null;
    this.cacheExpiresAt = 0;
  }

  private async resolveExpectedKey(stored: LisansAyarKaydi | null): Promise<string> {
    const fromDb = typeof stored?.expectedKey === 'string' ? stored.expectedKey.trim() : '';
    if (fromDb) return fromDb;
    return this.cfg.expectedKey.trim();
  }

  private hasRemoteCredentials(): boolean {
    const hasModA = Boolean(this.cfg.authEmail && this.cfg.authPassword);
    const hasModB = Boolean(this.cfg.apiKey);
    return hasModA || hasModB;
  }

  private async fetchJsonWithTimeout(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
      const text = await res.text();
      let body: unknown = null;
      if (text.trim()) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      return { status: res.status, body };
    } catch (err) {
      throw new RemoteServerError(
        err instanceof Error ? err.message : 'Lisans sunucusuna erişilemedi'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async loginModeA(): Promise<string> {
    const nowMs = this.now();
    if (this.jwtToken && nowMs < this.jwtExpiresAt) {
      return this.jwtToken;
    }

    const origin = resolveOrigin(this.cfg.apiUrl);
    const { status, body } = await this.fetchJsonWithTimeout(`${origin}/api/yetki/giris`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eposta: this.cfg.authEmail,
        sifre: this.cfg.authPassword,
      }),
    });

    if (status >= 500) {
      throw new RemoteServerError(`Lisans sunucusu hata döndü (${status})`, status);
    }

    const data = asRecord(body);
    const token = pickStr(data, 'token');
    if (status < 200 || status >= 300 || data?.basarili !== true || !token) {
      const msg = pickStr(data, 'mesaj', 'message') ?? 'Lisans sunucusu oturum açma başarısız.';
      throw new Error(msg);
    }

    this.jwtToken = token;
    this.jwtExpiresAt = nowMs + JWT_CACHE_MS;
    return token;
  }

  private async checkModeA(expectedKey: string, domain: string): Promise<RemoteCheckOutcome> {
    const origin = resolveOrigin(this.cfg.apiUrl);
    let token = await this.loginModeA();

    let response = await this.fetchJsonWithTimeout(`${origin}/api/lisanslar`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (response.status === 401) {
      this.jwtToken = null;
      this.jwtExpiresAt = 0;
      token = await this.loginModeA();
      response = await this.fetchJsonWithTimeout(`${origin}/api/lisanslar`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
    }

    if (response.status >= 500) {
      throw new RemoteServerError(`Lisans sunucusu hata döndü (${response.status})`, response.status);
    }

    const data = asRecord(response.body);
    if (response.status < 200 || response.status >= 300 || data?.basarili !== true) {
      return {
        reachable: true,
        valid: false,
        reason: 'AUTH_FAILED',
        message: pickStr(data, 'mesaj', 'message') ?? 'Lisans listesi alınamadı.',
        meta: emptyMeta(domain),
      };
    }

    const list = Array.isArray(data.veri) ? data.veri : [];
    const nowMs = this.now();
    const expectedProductId = this.cfg.productId.trim();
    const expectedPackageId = this.cfg.packageId.trim();

    interface DomainMatchEntry {
      isKeyMatch: boolean;
      meta: LisansSonGecerliMeta;
      timing: { ok: true } | { ok: false; reason: string; message: string };
    }

    const domainMatches: DomainMatchEntry[] = [];

    for (const rawItem of list) {
      const rec = asRecord(rawItem);
      if (!rec) continue;

      const customer = asRecord(rec.musteri);
      const productObj = asRecord(rec.urun);
      const packageObj = asRecord(rec.paket);

      if (expectedProductId) {
        const recProductId = pickStr(rec, 'urun_id', 'urunId') ?? pickStr(productObj, 'id');
        if (recProductId !== expectedProductId) continue;
      }
      if (expectedPackageId) {
        const recPackageId = pickStr(rec, 'paket_id', 'paketId') ?? pickStr(packageObj, 'id');
        if (recPackageId !== expectedPackageId) continue;
      }

      const rawDomain =
        pickStr(rec, 'domain', 'alan_adi', 'alanAdi') ??
        pickStr(customer, 'domain', 'alan_adi', 'alanAdi');
      const recDomains = parseDomainList(rawDomain);
      if (!recDomains.includes(domain)) continue;

      const recKey = pickStr(rec, 'lisans_anahtari', 'lisansAnahtari', 'anahtar', 'key') ?? '';
      const meta = extractMeta(rec, customer, domain);
      const timing = evaluateRecordTiming(rec, nowMs);

      domainMatches.push({
        isKeyMatch: recKey === expectedKey,
        meta,
        timing,
      });
    }

    if (domainMatches.length === 0) {
      return {
        reachable: true,
        valid: false,
        reason: 'NO_ACTIVE_LICENSE',
        message: 'Bu alan adı için kayıtlı bir lisans bulunamadı.',
        meta: emptyMeta(domain),
      };
    }

    const keyMatches = domainMatches.filter((m) => m.isKeyMatch);
    if (keyMatches.length > 0) {
      const activeMatch = keyMatches.find((m) => m.timing.ok);
      if (activeMatch) {
        return {
          reachable: true,
          valid: true,
          reason: 'OK',
          message: 'Lisans geçerli.',
          meta: activeMatch.meta,
        };
      }

      const failedMatches = keyMatches
        .filter((m): m is DomainMatchEntry & { timing: { ok: false; reason: string; message: string } } => !m.timing.ok)
        .sort(
          (a, b) =>
            (FAILURE_REASON_PRIORITY[a.timing.reason] ?? 99) -
            (FAILURE_REASON_PRIORITY[b.timing.reason] ?? 99)
        );
      const chosen = failedMatches[0]!;
      return {
        reachable: true,
        valid: false,
        reason: chosen.timing.reason,
        message: chosen.timing.message,
        meta: chosen.meta,
      };
    }

    const preferredDomainMeta =
      domainMatches.find((m) => m.timing.ok)?.meta ?? domainMatches[0]!.meta;

    return {
      reachable: true,
      valid: false,
      reason: 'KEY_MISMATCH',
      message: 'Lisans anahtarı bu alan adı için kayıtlı lisansla eşleşmiyor.',
      meta: preferredDomainMeta,
    };
  }

  private async checkModeB(expectedKey: string, domain: string): Promise<RemoteCheckOutcome> {
    const payload: Record<string, unknown> = { domain };
    const urunId = parseOptionalId(this.cfg.productId);
    const paketId = parseOptionalId(this.cfg.packageId);
    if (urunId !== undefined) payload.urun_id = urunId;
    if (paketId !== undefined) payload.paket_id = paketId;

    const { status, body } = await this.fetchJsonWithTimeout(this.cfg.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.cfg.apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (status >= 500) {
      throw new RemoteServerError(`Lisans sunucusu hata döndü (${status})`, status);
    }

    const data = asRecord(body);
    if (status === 401 || status === 403) {
      return {
        reachable: true,
        valid: false,
        reason: 'API_KEY_INVALID',
        message: pickStr(data, 'mesaj', 'message') ?? 'Lisans API anahtarı geçersiz.',
        meta: emptyMeta(domain),
      };
    }

    const veri = asRecord(data?.veri);
    const musteri = asRecord(veri?.musteri);
    const lisans = asRecord(veri?.lisans);

    if (
      status < 200 ||
      status >= 300 ||
      data?.basarili !== true ||
      data?.erisim_var !== true ||
      !lisans
    ) {
      const meta = extractMeta(lisans, musteri, domain);
      if (lisans) {
        const timing = evaluateRecordTiming(lisans, this.now());
        if (!timing.ok) {
          return {
            reachable: true,
            valid: false,
            reason: timing.reason,
            message: timing.message,
            meta,
          };
        }
      }
      return {
        reachable: true,
        valid: false,
        reason: 'NO_ACTIVE_LICENSE',
        message: pickStr(data, 'mesaj', 'message') ?? 'Bu alan adı için geçerli lisans bulunamadı.',
        meta,
      };
    }

    const meta = extractMeta(lisans, musteri, domain);
    const timing = evaluateRecordTiming(lisans, this.now());
    if (!timing.ok) {
      return {
        reachable: true,
        valid: false,
        reason: timing.reason,
        message: timing.message,
        meta,
      };
    }

    const remoteKey = pickStr(lisans, 'lisans_anahtari', 'lisansAnahtari', 'anahtar', 'key') ?? '';
    if (remoteKey !== expectedKey) {
      return {
        reachable: true,
        valid: false,
        reason: 'KEY_MISMATCH',
        message: 'Lisans anahtarı eşleşmiyor.',
        meta,
      };
    }

    return {
      reachable: true,
      valid: true,
      reason: 'OK',
      message: 'Lisans geçerli.',
      meta,
    };
  }

  private async verifyRemote(expectedKey: string, domain: string): Promise<RemoteCheckOutcome> {
    if (this.cfg.authEmail && this.cfg.authPassword) {
      return this.checkModeA(expectedKey, domain);
    }
    if (this.cfg.apiKey) {
      return this.checkModeB(expectedKey, domain);
    }
    return {
      reachable: true,
      valid: false,
      reason: 'NOT_CONFIGURED',
      message: 'Lisans sunucusu bağlantı bilgileri yapılandırılmamış.',
      meta: emptyMeta(domain),
    };
  }

  private buildSummary(params: {
    enabled: boolean;
    valid: boolean;
    reason: string;
    message: string;
    meta: LisansSonGecerliMeta;
    checkedAt: string | null;
    graceMode: boolean;
  }): LicenseStatusSummary {
    return {
      enabled: params.enabled,
      valid: params.valid,
      reason: params.reason,
      message: params.message,
      companyName: params.meta.companyName,
      packageName: params.meta.packageName,
      productName: params.meta.productName,
      domain: params.meta.domain,
      startsAt: params.meta.startsAt,
      expiresAt: params.meta.expiresAt,
      unlimited: params.meta.unlimited,
      checkedAt: params.checkedAt,
      graceMode: params.graceMode,
    };
  }

  private metaFromStoredStatus(
    stored: LisansAyarKaydi,
    fallbackDomain: string
  ): LisansSonGecerliMeta {
    if (stored.lastValidMeta) return stored.lastValidMeta;
    const rawStatus = asRecord(stored.lastValidStatus);
    if (!rawStatus) return emptyMeta(fallbackDomain);
    return {
      companyName: pickStr(rawStatus, 'companyName'),
      packageName: pickStr(rawStatus, 'packageName'),
      productName: pickStr(rawStatus, 'productName'),
      domain: pickStr(rawStatus, 'domain') ?? fallbackDomain,
      startsAt: pickStr(rawStatus, 'startsAt'),
      expiresAt: pickStr(rawStatus, 'expiresAt'),
      unlimited: rawStatus.unlimited === true,
    };
  }

  private checkGraceFallback(
    stored: LisansAyarKaydi | null,
    expectedKey: string,
    domain: string,
    nowMs: number
  ): LicenseStatusSummary | null {
    if (this.cfg.graceHours <= 0) {
      return null;
    }

    const graceWindowMs = this.cfg.graceHours * 60 * 60 * 1000;
    const expectedKeyHash = hashKey(expectedKey);

    if (
      this.ramLastValid &&
      this.ramLastValid.domain === domain &&
      this.ramLastValid.keyHash === expectedKeyHash &&
      nowMs - this.ramLastValid.atMs <= graceWindowMs
    ) {
      return this.buildSummary({
        enabled: this.cfg.enabled,
        valid: true,
        reason: 'GRACE_MODE',
        message: 'Lisans sunucusuna geçici olarak ulaşılamadı; son geçerli lisans tolerans modunda kullanılıyor.',
        meta: this.ramLastValid.meta,
        checkedAt: new Date(nowMs).toISOString(),
        graceMode: true,
      });
    }

    if (!stored?.lastValidAt) {
      return null;
    }

    const lastValidMs = Date.parse(stored.lastValidAt);
    if (Number.isNaN(lastValidMs)) return null;
    if (nowMs - lastValidMs > graceWindowMs) return null;

    if (normalizeDomain(stored.lastValidDomain) !== domain) return null;
    if (stored.lastValidKeyHash !== expectedKeyHash) return null;

    const meta = this.metaFromStoredStatus(stored, domain);
    this.ramLastValid = {
      atMs: lastValidMs,
      domain,
      keyHash: expectedKeyHash,
      meta,
    };

    return this.buildSummary({
      enabled: this.cfg.enabled,
      valid: true,
      reason: 'GRACE_MODE',
      message: 'Lisans sunucusuna geçici olarak ulaşılamadı; son geçerli lisans tolerans modunda kullanılıyor.',
      meta,
      checkedAt: new Date(nowMs).toISOString(),
      graceMode: true,
    });
  }

  private async runStatusCheck(): Promise<LicenseStatusSummary> {
    const nowMs = this.now();
    const checkedAt = new Date(nowMs).toISOString();
    const domain = this.cfg.domain;
    const stored = await this.storage.read();
    const expectedKey = await this.resolveExpectedKey(stored);

    if (!this.cfg.enabled) {
      const meta = stored?.lastValidMeta ?? emptyMeta(domain || null);
      const summary = this.buildSummary({
        enabled: false,
        valid: true,
        reason: 'DISABLED',
        message: 'Lisans doğrulaması kapalı.',
        meta,
        checkedAt,
        graceMode: false,
      });
      this.cachedResult = summary;
      this.cacheExpiresAt = nowMs + this.cfg.cacheTtlSeconds * 1000;
      return summary;
    }

    if (!expectedKey) {
      const summary = this.buildSummary({
        enabled: true,
        valid: false,
        reason: 'MISSING_KEY',
        message: 'Lisans anahtarı tanımlı değil.',
        meta: emptyMeta(domain || null),
        checkedAt,
        graceMode: false,
      });
      this.cachedResult = summary;
      this.cacheExpiresAt = nowMs + this.cfg.cacheTtlSeconds * 1000;
      return summary;
    }

    if (!domain) {
      const summary = this.buildSummary({
        enabled: true,
        valid: false,
        reason: 'DOMAIN_MISSING',
        message: 'Lisanslı alan adı yapılandırılmamış.',
        meta: emptyMeta(null),
        checkedAt,
        graceMode: false,
      });
      this.cachedResult = summary;
      this.cacheExpiresAt = nowMs + this.cfg.cacheTtlSeconds * 1000;
      return summary;
    }

    try {
      const outcome = await this.verifyRemote(expectedKey, domain);
      const summary = this.buildSummary({
        enabled: true,
        valid: outcome.valid,
        reason: outcome.reason,
        message: outcome.message,
        meta: outcome.meta,
        checkedAt,
        graceMode: false,
      });

      if (outcome.valid) {
        const keyHash = hashKey(expectedKey);
        this.ramLastValid = {
          atMs: nowMs,
          domain,
          keyHash,
          meta: outcome.meta,
        };

        const storedLastValidMs = stored?.lastValidAt ? Date.parse(stored.lastValidAt) : NaN;
        const lastPersistedMs = Math.max(
          this.lastGracePersistMs,
          Number.isNaN(storedLastValidMs) ? 0 : storedLastValidMs
        );
        const shouldPersist =
          !stored?.lastValidAt ||
          normalizeDomain(stored.lastValidDomain) !== domain ||
          stored.lastValidKeyHash !== keyHash ||
          nowMs - lastPersistedMs >= GRACE_PERSIST_INTERVAL_MS;

        if (shouldPersist) {
          const nextRecord: LisansAyarKaydi = {
            ...(stored ?? {}),
            lastValidAt: checkedAt,
            lastValidDomain: domain,
            lastValidKeyHash: keyHash,
            lastValidMeta: outcome.meta,
            lastValidStatus: summary as unknown as Record<string, unknown>,
          };
          try {
            await this.storage.write(nextRecord);
            this.lastGracePersistMs = nowMs;
          } catch {
            // Periyodik tolerans yazimi basarisiz olsa da gecerli lisans yanitini dusurme
          }
        }
      }

      this.cachedResult = summary;
      this.cacheExpiresAt = nowMs + this.cfg.cacheTtlSeconds * 1000;
      return summary;
    } catch (err) {
      const isRemoteFailure = err instanceof RemoteServerError;
      if (isRemoteFailure) {
        const graceSummary = this.checkGraceFallback(stored, expectedKey, domain, nowMs);
        if (graceSummary) {
          this.cachedResult = graceSummary;
          this.cacheExpiresAt = nowMs + Math.min(this.cfg.cacheTtlSeconds * 1000, GRACE_CACHE_TTL_MS);
          return graceSummary;
        }
      }

      const summary = this.buildSummary({
        enabled: true,
        valid: false,
        reason: isRemoteFailure ? 'SERVER_UNREACHABLE' : 'AUTH_FAILED',
        message:
          err instanceof Error
            ? err.message
            : 'Lisans sunucusuna bağlanılamadı.',
        meta: emptyMeta(domain),
        checkedAt,
        graceMode: false,
      });
      this.cachedResult = summary;
      this.cacheExpiresAt = nowMs + Math.min(this.cfg.cacheTtlSeconds * 1000, GRACE_CACHE_TTL_MS);
      return summary;
    }
  }

  async getStatus(options?: { forceRefresh?: boolean }): Promise<LicenseStatusSummary> {
    const forceRefresh = options?.forceRefresh === true;
    const nowMs = this.now();

    if (!forceRefresh && this.cachedResult && nowMs < this.cacheExpiresAt) {
      return this.cachedResult;
    }

    if (this.inFlight && !forceRefresh) {
      return this.inFlight;
    }

    const promise = this.runStatusCheck().finally(() => {
      if (this.inFlight === promise) {
        this.inFlight = null;
      }
    });

    this.inFlight = promise;
    return promise;
  }

  async getAdminInfo(options?: { forceRefresh?: boolean }): Promise<AdminLicenseInfo> {
    const [status, stored] = await Promise.all([
      this.getStatus(options),
      this.storage.read(),
    ]);
    const expectedKey = await this.resolveExpectedKey(stored);
    return {
      ...status,
      expectedKey,
    };
  }

  async verifyAndSaveKey(rawKey: string): Promise<VerifyAndSaveResult> {
    const expectedKey = String(rawKey ?? '').trim();
    const nowMs = this.now();
    const checkedAt = new Date(nowMs).toISOString();
    const domain = this.cfg.domain;
    const stored = await this.storage.read();
    const currentKey = await this.resolveExpectedKey(stored);

    if (!expectedKey) {
      const status = this.buildSummary({
        enabled: this.cfg.enabled,
        valid: false,
        reason: 'MISSING_KEY',
        message: 'Lisans anahtarı zorunludur.',
        meta: emptyMeta(domain || null),
        checkedAt,
        graceMode: false,
      });
      return { valid: false, status, info: { ...status, expectedKey: currentKey } };
    }

    if (!domain) {
      const status = this.buildSummary({
        enabled: this.cfg.enabled,
        valid: false,
        reason: 'DOMAIN_MISSING',
        message: 'Lisanslı alan adı sunucuda yapılandırılmamış.',
        meta: emptyMeta(null),
        checkedAt,
        graceMode: false,
      });
      return { valid: false, status, info: { ...status, expectedKey: currentKey } };
    }

    if (!this.hasRemoteCredentials()) {
      const status = this.buildSummary({
        enabled: this.cfg.enabled,
        valid: false,
        reason: 'NOT_CONFIGURED',
        message: 'Lisans sunucusu kimlik bilgileri (.env) yapılandırılmamış.',
        meta: emptyMeta(domain),
        checkedAt,
        graceMode: false,
      });
      return { valid: false, status, info: { ...status, expectedKey: currentKey } };
    }

    try {
      const outcome = await this.verifyRemote(expectedKey, domain);
      if (!outcome.valid) {
        const status = this.buildSummary({
          enabled: this.cfg.enabled,
          valid: false,
          reason: outcome.reason,
          message: outcome.message,
          meta: outcome.meta,
          checkedAt,
          graceMode: false,
        });
        return { valid: false, status, info: { ...status, expectedKey: currentKey } };
      }

      const keyHash = hashKey(expectedKey);
      const status = this.buildSummary({
        enabled: this.cfg.enabled,
        valid: true,
        reason: 'OK',
        message: 'Lisans doğrulandı ve kaydedildi.',
        meta: outcome.meta,
        checkedAt,
        graceMode: false,
      });

      const nextRecord: LisansAyarKaydi = {
        ...(stored ?? {}),
        expectedKey,
        lastValidAt: checkedAt,
        lastValidDomain: domain,
        lastValidKeyHash: keyHash,
        lastValidMeta: outcome.meta,
        lastValidStatus: status as unknown as Record<string, unknown>,
      };
      await this.storage.write(nextRecord);

      this.ramLastValid = {
        atMs: nowMs,
        domain,
        keyHash,
        meta: outcome.meta,
      };
      this.lastGracePersistMs = nowMs;
      this.cachedResult = status;
      this.cacheExpiresAt = nowMs + this.cfg.cacheTtlSeconds * 1000;

      return {
        valid: true,
        status,
        info: { ...status, expectedKey },
      };
    } catch (err) {
      const status = this.buildSummary({
        enabled: this.cfg.enabled,
        valid: false,
        reason: err instanceof RemoteServerError ? 'SERVER_UNREACHABLE' : 'AUTH_FAILED',
        message:
          err instanceof Error
            ? err.message
            : 'Lisans sunucusuna bağlanılamadı.',
        meta: emptyMeta(domain),
        checkedAt,
        graceMode: false,
      });
      return { valid: false, status, info: { ...status, expectedKey: currentKey } };
    }
  }
}

export const licenseService = new LicenseService({
  config: config.license,
  storage: {
    read: lisansAyariOku,
    write: lisansAyariKaydet,
  },
});
