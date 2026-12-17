import { FormEvent, Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  activateLicense,
  getPublicLicenseStatus,
  LICENSE_INVALID_EVENT,
  type LicenseInvalidPayload,
  type PublicLicenseStatus,
} from '@/admin/ortak/api/licenseApi';
import { tokenSil } from '@/admin/ortak/api/authApi';
import { offlineOturumTemizle } from '@/admin/ortak/api/offlineKullaniciDepo';
import { siteVarsayilanAyarlarOku } from '@/admin/baslat-menusu/sistem/ayarlar/varsayilanAyarlar';
import type { AdminTema } from '@/baglamlar/AdminTemaContext';
import { DonenMaviCerceve } from '@/admin/giris/DonenMaviCerceve';
import { GirisButon } from '@/admin/giris/GirisButon';
import '@/stiller/adminTema.css';

type GateTon = 'amber' | 'orange' | 'blue' | 'red' | 'slate';
type GateIkonTipi =
  | 'pause'
  | 'clock'
  | 'calendar-clock'
  | 'wifi-off'
  | 'shield-alert'
  | 'ban'
  | 'key';

interface GateAppearance {
  ton: GateTon;
  ikon: GateIkonTipi;
  baslik: string;
  rozet: string;
  varsayilanAciklama: string;
  anahtarFormuModu: 'acik' | 'gizli-gecilebilir' | 'yok';
  baslangicVurgusu?: boolean;
}

const TON_STILLERI: Record<
  GateTon,
  {
    ikonKutu: string;
    rozet: string;
    vurguKutu: string;
  }
> = {
  amber: {
    ikonKutu: 'border-amber-500/35 bg-amber-500/15 text-amber-500',
    rozet: 'border-amber-500/35 bg-amber-500/15 text-amber-500',
    vurguKutu: 'border-amber-500/30 bg-amber-500/10',
  },
  orange: {
    ikonKutu: 'border-orange-500/35 bg-orange-500/15 text-orange-500',
    rozet: 'border-orange-500/35 bg-orange-500/15 text-orange-500',
    vurguKutu: 'border-orange-500/30 bg-orange-500/10',
  },
  blue: {
    ikonKutu: 'border-sky-500/35 bg-sky-500/15 text-sky-500',
    rozet: 'border-sky-500/35 bg-sky-500/15 text-sky-500',
    vurguKutu: 'border-sky-500/30 bg-sky-500/10',
  },
  red: {
    ikonKutu: 'border-red-500/35 bg-red-500/15 text-red-500',
    rozet: 'border-red-500/35 bg-red-500/15 text-red-500',
    vurguKutu: 'border-red-500/30 bg-red-500/10',
  },
  slate: {
    ikonKutu: 'border-slate-500/35 bg-slate-500/15 text-slate-400',
    rozet: 'border-slate-500/35 bg-slate-500/15 text-slate-400',
    vurguKutu: 'border-slate-500/30 bg-slate-500/10',
  },
};

function resolveGateConfig(reason?: string | null): GateAppearance {
  switch (reason) {
    case 'PAUSED':
      return {
        ton: 'amber',
        ikon: 'pause',
        baslik: 'Lisans Durduruldu',
        rozet: 'Durduruldu',
        varsayilanAciklama: 'Lisansınız geçici olarak durdurulmuştur.',
        anahtarFormuModu: 'gizli-gecilebilir',
      };
    case 'SUSPENDED':
      return {
        ton: 'orange',
        ikon: 'clock',
        baslik: 'Lisans Askıya Alındı',
        rozet: 'Askıya Alındı',
        varsayilanAciklama: 'Lisansınız geçici olarak askıya alınmıştır.',
        anahtarFormuModu: 'gizli-gecilebilir',
      };
    case 'NOT_STARTED':
      return {
        ton: 'blue',
        ikon: 'calendar-clock',
        baslik: 'Lisans Henüz Başlamadı',
        rozet: 'Henüz Başlamadı',
        varsayilanAciklama: 'Lisans başlangıç tarihi henüz gelmedi.',
        anahtarFormuModu: 'yok',
        baslangicVurgusu: true,
      };
    case 'SERVER_UNREACHABLE':
      return {
        ton: 'red',
        ikon: 'wifi-off',
        baslik: 'Lisans Sunucusuna Ulaşılamıyor',
        rozet: 'Bağlantı Hatası',
        varsayilanAciklama: 'Lisans doğrulama sunucusuna şu anda erişilemiyor.',
        anahtarFormuModu: 'yok',
      };
    case 'SERVICE_DISABLED':
      return {
        ton: 'slate',
        ikon: 'shield-alert',
        baslik: 'Lisans Servisi Devre Dışı',
        rozet: 'Servis Kapalı',
        varsayilanAciklama: 'Lisans doğrulama servisi şu anda devre dışı.',
        anahtarFormuModu: 'yok',
      };
    case 'API_KEY_INVALID':
    case 'AUTH_FAILED':
      return {
        ton: 'red',
        ikon: 'shield-alert',
        baslik: 'Lisans Yetkilendirme Hatası',
        rozet: 'Yetki Hatası',
        varsayilanAciklama: 'Lisans sunucusu kimlik doğrulaması başarısız oldu.',
        anahtarFormuModu: 'yok',
      };
    case 'IP_NOT_ALLOWED':
      return {
        ton: 'red',
        ikon: 'shield-alert',
        baslik: 'IP Erişim Kısıtlaması',
        rozet: 'IP Kısıtlı',
        varsayilanAciklama: 'Bu IP adresinden erişime izin verilmiyor.',
        anahtarFormuModu: 'yok',
      };
    case 'EXPIRED':
      return {
        ton: 'red',
        ikon: 'clock',
        baslik: 'Lisans Süresi Doldu',
        rozet: 'Süresi Doldu',
        varsayilanAciklama: 'Lisans süreniz dolmuştur. Devam etmek için lisansınızı yenileyin.',
        anahtarFormuModu: 'acik',
      };
    case 'CANCELLED':
      return {
        ton: 'red',
        ikon: 'ban',
        baslik: 'Lisans İptal Edildi',
        rozet: 'İptal Edildi',
        varsayilanAciklama: 'Lisansınız iptal edilmiştir.',
        anahtarFormuModu: 'acik',
      };
    case 'KEY_MISMATCH':
      return {
        ton: 'red',
        ikon: 'key',
        baslik: 'Lisans Anahtarı Uyuşmuyor',
        rozet: 'Anahtar Hatası',
        varsayilanAciklama: 'Girilen lisans anahtarı bu alan adı için tanımlı lisansla eşleşmiyor.',
        anahtarFormuModu: 'acik',
      };
    case 'NOT_CONFIGURED':
      return {
        ton: 'orange',
        ikon: 'shield-alert',
        baslik: 'Lisans Yapılandırılmamış',
        rozet: 'Yapılandırma Eksik',
        varsayilanAciklama: 'Sunucu lisans ayarları henüz tamamlanmamış.',
        anahtarFormuModu: 'acik',
      };
    case 'NO_ACTIVE_LICENSE':
    case 'LICENSE_NOT_FOUND':
      return {
        ton: 'red',
        ikon: 'key',
        baslik: 'Aktif Lisans Bulunamadı',
        rozet: 'Lisans Yok',
        varsayilanAciklama: 'Bu alan adı için geçerli bir lisans kaydı bulunamadı.',
        anahtarFormuModu: 'acik',
      };
    default:
      return {
        ton: 'red',
        ikon: 'key',
        baslik: 'Lisans Doğrulama',
        rozet: 'Doğrulama Gerekli',
        varsayilanAciklama: 'Devam etmek için geçerli bir lisans anahtarı girin.',
        anahtarFormuModu: 'acik',
      };
  }
}

function GateIkon({ tip }: { tip: GateIkonTipi }) {
  const ortak = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-7 w-7',
    'aria-hidden': true,
  };

  switch (tip) {
    case 'pause':
      return (
        <svg {...ortak}>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M10 9v6M14 9v6" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...ortak}>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M12 7v5l3.5 2" />
        </svg>
      );
    case 'calendar-clock':
      return (
        <svg {...ortak}>
          <path d="M8 2.8v2.4M16 2.8v2.4M3.5 9.2h12.5" />
          <path d="M19.5 9.5V6.5a2 2 0 0 0-2-2h-12a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4.2" />
          <circle cx="16.5" cy="16.5" r="4.5" />
          <path d="M16.5 14.3v2.2l1.5 1" />
        </svg>
      );
    case 'wifi-off':
      return (
        <svg {...ortak}>
          <path d="M2.5 2.5l19 19" />
          <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
          <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
          <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
          <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
          <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
          <circle cx="12" cy="19.5" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'shield-alert':
      return (
        <svg {...ortak}>
          <path d="M12 3 4.5 6.2v5.4c0 4.5 3.1 8 7.5 9.4 4.4-1.4 7.5-4.9 7.5-9.4V6.2L12 3Z" />
          <path d="M12 8.5v4.5" />
          <circle cx="12" cy="16" r="0.7" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'ban':
      return (
        <svg {...ortak}>
          <circle cx="12" cy="12" r="9.5" />
          <path d="m5.5 5.5 13 13" />
        </svg>
      );
    case 'key':
    default:
      return (
        <svg {...ortak}>
          <circle cx="8" cy="15.5" r="4" />
          <path d="M11 12.5 19.5 4M16.5 7l2.5 2.5M14.2 9.3l2 2" />
        </svg>
      );
  }
}

function temaOku(): AdminTema {
  try {
    const kullaniciSecimi = localStorage.getItem('gt_admin_tema_secildi') === '1';
    const kayit = localStorage.getItem('gt_admin_tema');
    if (kullaniciSecimi && (kayit === 'acik' || kayit === 'koyu')) {
      return kayit;
    }
    return siteVarsayilanAyarlarOku().panelTema;
  } catch {
    return 'acik';
  }
}

function tarihFormatla(raw: string | null | undefined): string {
  if (!raw) return '—';
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [yil, ay, gun] = s.split('-');
    return `${gun}.${ay}.${yil}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function statusFromEventDetail(detail?: LicenseInvalidPayload): PublicLicenseStatus {
  const d = detail?.details;
  return {
    enabled: d?.enabled ?? true,
    valid: false,
    reason: d?.reason ?? 'LICENSE_INVALID',
    message:
      detail?.message ??
      d?.message ??
      'Lisans geçersiz veya süresi dolmuş. Lütfen durumu kontrol edin.',
    companyName: d?.companyName ?? null,
    packageName: d?.packageName ?? null,
    productName: d?.productName ?? null,
    domain: d?.domain ?? null,
    startsAt: d?.startsAt ?? null,
    expiresAt: d?.expiresAt ?? null,
    unlimited: d?.unlimited ?? false,
    checkedAt: d?.checkedAt ?? new Date().toISOString(),
    graceMode: d?.graceMode ?? false,
    features: d?.features,
  };
}

export function LicenseGate({ children }: { children: ReactNode }) {
  const [tema, setTema] = useState<AdminTema>(temaOku);
  const [checking, setChecking] = useState(true);
  const [rechecking, setRechecking] = useState(false);
  const [locked, setLocked] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<PublicLicenseStatus | null>(null);
  const [expectedKey, setExpectedKey] = useState('');
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [unlockVersion, setUnlockVersion] = useState(0);
  const [demoBannerDismissed, setDemoBannerDismissed] = useState(false);

  const syncFromStatus = useCallback((status: PublicLicenseStatus) => {
    setLicenseStatus(status);
    if (status.enabled && !status.valid) {
      setLocked(true);
      const cfg = resolveGateConfig(status.reason);
      setShowKeyForm(cfg.anahtarFormuModu === 'acik');
    } else {
      setLocked(false);
      setShowKeyForm(false);
      setError('');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    getPublicLicenseStatus()
      .then((status) => {
        if (cancelled) return;
        syncFromStatus(status);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : 'Lisans durumu doğrulanamadı.';
        syncFromStatus({
          enabled: true,
          valid: false,
          reason: err instanceof TypeError ? 'SERVER_UNREACHABLE' : 'SERVER_UNREACHABLE',
          message,
          companyName: null,
          packageName: null,
          productName: null,
          domain: null,
          startsAt: null,
          expiresAt: null,
          unlimited: false,
          checkedAt: new Date().toISOString(),
          graceMode: false,
        });
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [syncFromStatus]);

  useEffect(() => {
    function handleLicenseInvalid(event: Event) {
      const detail = (event as CustomEvent<LicenseInvalidPayload | undefined>).detail;
      setTema(temaOku());
      setChecking(false);
      setError('');
      syncFromStatus(statusFromEventDetail(detail));
    }

    window.addEventListener(LICENSE_INVALID_EVENT, handleLicenseInvalid);
    return () => window.removeEventListener(LICENSE_INVALID_EVENT, handleLicenseInvalid);
  }, [syncFromStatus]);

  async function handleRecheck() {
    setError('');
    setRechecking(true);
    try {
      const status = await getPublicLicenseStatus({ refresh: true });
      if (!status.enabled || status.valid) {
        setLocked(false);
        setLicenseStatus(status);
        setUnlockVersion((v) => v + 1);
        return;
      }
      syncFromStatus(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lisans durumu kontrol edilemedi.');
    } finally {
      setRechecking(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const key = expectedKey.trim();
    if (!key) {
      setError('Lisans anahtarı zorunludur.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const result = await activateLicense(key);
      if (!result.valid) {
        syncFromStatus(result);
        setError(result.message || 'Lisans doğrulanamadı.');
        return;
      }

      tokenSil();
      offlineOturumTemizle();
      if (typeof window !== 'undefined' && window.location.pathname !== '/gt-admin') {
        window.history.replaceState(null, '', '/gt-admin');
      }
      setExpectedKey('');
      setError('');
      setLicenseStatus(result);
      setLocked(false);
      setUnlockVersion((v) => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lisans doğrulanamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="admin-panel flex h-screen items-center justify-center" data-tema={tema}>
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--ap-accent)] border-t-transparent" />
          <span className="ap-muted text-sm">Lisans kontrol ediliyor...</span>
        </div>
      </div>
    );
  }

  if (locked) {
    const cfg = resolveGateConfig(licenseStatus?.reason);
    const tonStil = TON_STILLERI[cfg.ton];
    const urunPaket = [licenseStatus?.productName, licenseStatus?.packageName]
      .filter(Boolean)
      .join(' / ');
    const bilgiSatirlari: Array<{ etiket: string; deger: string; vurgulu?: boolean }> = [];

    if (licenseStatus?.companyName) {
      bilgiSatirlari.push({ etiket: 'Firma', deger: licenseStatus.companyName });
    }
    if (urunPaket) {
      bilgiSatirlari.push({ etiket: 'Ürün / Paket', deger: urunPaket });
    }
    if (licenseStatus?.domain) {
      bilgiSatirlari.push({ etiket: 'Alan Adı', deger: licenseStatus.domain });
    }
    if (licenseStatus?.startsAt) {
      bilgiSatirlari.push({
        etiket: 'Başlangıç Tarihi',
        deger: tarihFormatla(licenseStatus.startsAt),
        vurgulu: cfg.baslangicVurgusu,
      });
    }
    if (licenseStatus?.unlimited) {
      bilgiSatirlari.push({ etiket: 'Bitiş Tarihi', deger: 'Süresiz' });
    } else if (licenseStatus?.expiresAt) {
      bilgiSatirlari.push({
        etiket: 'Bitiş Tarihi',
        deger: tarihFormatla(licenseStatus.expiresAt),
      });
    }

    const anahtarFormuGoster =
      cfg.anahtarFormuModu === 'acik' ||
      (cfg.anahtarFormuModu === 'gizli-gecilebilir' && showKeyForm);

    const kontrolButonuGoster =
      cfg.anahtarFormuModu === 'gizli-gecilebilir' || cfg.anahtarFormuModu === 'yok';

    return (
      <div className="admin-panel erp-giris" data-tema={tema}>
        <div className="flex min-h-screen w-full items-center justify-center px-4 py-10">
          <DonenMaviCerceve className="erp-giris-kart-donen w-full max-w-md">
            <div className="erp-giris-kart ap-card w-full rounded-2xl border-0 p-6 shadow-xl sm:p-8">
              <div className="mb-5 flex flex-col items-center text-center">
                <div
                  className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border ${tonStil.ikonKutu}`}
                >
                  <GateIkon tip={cfg.ikon} />
                </div>

                <span
                  className={`mb-2 inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold ${tonStil.rozet}`}
                >
                  {cfg.rozet}
                </span>

                <h1 className="ap-heading text-xl font-bold">{cfg.baslik}</h1>
                <p className="ap-muted mt-1.5 text-sm leading-relaxed">
                  {licenseStatus?.message || cfg.varsayilanAciklama}
                </p>
              </div>

              {bilgiSatirlari.length > 0 && (
                <div
                  className={`mb-5 rounded-xl border p-3.5 text-left ${
                    cfg.baslangicVurgusu
                      ? tonStil.vurguKutu
                      : 'border-[var(--ap-border)] bg-[var(--ap-surface-2)]/40'
                  }`}
                >
                  <dl className="space-y-2 text-xs">
                    {bilgiSatirlari.map((satir) => (
                      <div
                        key={satir.etiket}
                        className="flex items-center justify-between gap-3"
                      >
                        <dt className="ap-muted shrink-0">{satir.etiket}</dt>
                        <dd
                          className={`truncate text-right font-semibold ${
                            satir.vurgulu ? 'text-sky-500' : 'ap-heading'
                          }`}
                          title={satir.deger}
                        >
                          {satir.deger}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {error && (
                <p className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-500">
                  {error}
                </p>
              )}

              {kontrolButonuGoster && (
                <GirisButon
                  type="button"
                  varyant="birincil"
                  yukleniyor={rechecking}
                  onClick={() => void handleRecheck()}
                  className="w-full"
                >
                  {rechecking ? 'Kontrol Ediliyor...' : 'Durumu Kontrol Et'}
                </GirisButon>
              )}

              {anahtarFormuGoster && (
                <form
                  onSubmit={handleSubmit}
                  className={`space-y-4 ${kontrolButonuGoster ? 'mt-4 border-t border-[var(--ap-border)] pt-4' : ''}`}
                >
                  <div>
                    <label
                      htmlFor="license-gate-key"
                      className="ap-muted mb-1 block text-xs font-medium uppercase tracking-wide"
                    >
                      Lisans Anahtarı *
                    </label>
                    <input
                      id="license-gate-key"
                      type="text"
                      value={expectedKey}
                      onChange={(e) => setExpectedKey(e.target.value)}
                      placeholder="Lisans anahtarınızı girin"
                      autoComplete="off"
                      autoFocus={!kontrolButonuGoster}
                      required
                      className="ap-input erp-giris-input w-full min-w-0 max-w-full rounded-lg px-3 py-2.5 text-sm outline-none"
                    />
                  </div>

                  <GirisButon
                    type="submit"
                    varyant={kontrolButonuGoster ? 'ikincil' : 'birincil'}
                    yukleniyor={submitting}
                    className="w-full"
                  >
                    {submitting ? 'Doğrulanıyor...' : 'Doğrula ve Aktif Et'}
                  </GirisButon>
                </form>
              )}

              {cfg.anahtarFormuModu === 'gizli-gecilebilir' && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setShowKeyForm((v) => !v);
                      setError('');
                    }}
                    className="ap-muted text-xs underline-offset-4 transition-colors hover:text-[var(--ap-heading)] hover:underline"
                  >
                    {showKeyForm ? 'Anahtar girişini gizle' : 'Farklı bir lisans anahtarı gir'}
                  </button>
                </div>
              )}
            </div>
          </DonenMaviCerceve>
        </div>
      </div>
    );
  }

  const demoBilgisi = licenseStatus?.features?.demo;
  const demoBandiGoster =
    Boolean(licenseStatus?.enabled && licenseStatus?.valid && demoBilgisi?.active === true) &&
    !demoBannerDismissed;

  if (demoBandiGoster) {
    const kalan = demoBilgisi?.remainingDays;
    const demoMetni =
      kalan === null || kalan === undefined
        ? 'Demo Lisans'
        : kalan <= 0
          ? 'Demo Lisans — Son gün'
          : `Demo Lisans — ${kalan} gün kaldı`;

    return (
      <Fragment key={unlockVersion}>
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/15 px-4 py-1.5 text-xs font-medium text-amber-600 dark:text-amber-300"
        >
          <span>{demoMetni}</span>
          <button
            type="button"
            onClick={() => setDemoBannerDismissed(true)}
            aria-label="Demo bildirimini kapat"
            className="rounded px-1.5 py-0.5 text-sm leading-none opacity-75 transition-opacity hover:opacity-100"
          >
            ×
          </button>
        </div>
        {children}
      </Fragment>
    );
  }

  return <Fragment key={unlockVersion}>{children}</Fragment>;
}
