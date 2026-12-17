import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  getAdminLicenseInfo,
  updateAdminLicenseInfo,
  type AdminLicenseInfo,
} from '@/admin/ortak/api/licenseApi';
import { AdminPanelKarti, YukleniyorDurumu } from '@/admin/ortak/AdminBilesenleri';
import { FormAlani, formInputSinifi } from '@/formlar/FormAlani';
import { useAdminSayfaBildirimi } from '@/kancalar/useAdminSayfaBildirimi';

function tarihFormatla(raw: string | null, saatli = false): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return saatli
    ? d.toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : d.toLocaleDateString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
}

function kalanSureMetni(info: AdminLicenseInfo): string {
  if (info.unlimited) return 'Süresiz';
  if (!info.expiresAt) return '—';

  const endStr = /^\d{4}-\d{2}-\d{2}$/.test(info.expiresAt.trim())
    ? `${info.expiresAt.trim()}T23:59:59.999Z`
    : info.expiresAt;
  const endMs = Date.parse(endStr);
  const formattedDate = tarihFormatla(info.expiresAt);
  if (Number.isNaN(endMs)) return formattedDate;

  const diffDays = Math.ceil((endMs - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return `Süresi doldu (${formattedDate})`;
  }
  return `${diffDays} gün (${formattedDate})`;
}

function durumRozeti(info: AdminLicenseInfo): {
  etiket: string;
  sinif: string;
} {
  if (!info.enabled) {
    return {
      etiket: 'Kapalı',
      sinif: 'border-slate-500/30 bg-slate-500/15 text-slate-300',
    };
  }
  if (info.valid) {
    return {
      etiket: 'Çalışıyor',
      sinif: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400',
    };
  }
  return {
    etiket: 'Geçersiz',
    sinif: 'border-red-500/30 bg-red-500/15 text-red-400',
  };
}

export function SistemLisansSekme() {
  const { basariBildir, hataBildir } = useAdminSayfaBildirimi();
  const [info, setInfo] = useState<AdminLicenseInfo | null>(null);
  const [expectedKey, setExpectedKey] = useState('');
  const [yukleniyor, setYukleniyor] = useState(true);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [toast, setToast] = useState<{ tur: 'basari' | 'hata'; mesaj: string } | null>(null);

  const yukle = useCallback(async () => {
    setYukleniyor(true);
    try {
      const veri = await getAdminLicenseInfo();
      setInfo(veri);
      setExpectedKey(veri.expectedKey ?? '');
    } catch (err) {
      const mesaj = err instanceof Error ? err.message : 'Lisans bilgisi alınamadı';
      hataBildir(mesaj);
      setToast({ tur: 'hata', mesaj });
    } finally {
      setYukleniyor(false);
    }
  }, [hataBildir]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const key = expectedKey.trim();
    if (!key) {
      const mesaj = 'Lisans anahtarı zorunludur.';
      hataBildir(mesaj);
      setToast({ tur: 'hata', mesaj });
      return;
    }

    setKaydediliyor(true);
    try {
      const guncel = await updateAdminLicenseInfo(key);
      setInfo(guncel);
      setExpectedKey(guncel.expectedKey ?? key);
      const mesaj = guncel.message || 'Lisans doğrulandı ve kaydedildi.';
      basariBildir(mesaj);
      setToast({ tur: 'basari', mesaj });
    } catch (err) {
      const mesaj = err instanceof Error ? err.message : 'Lisans anahtarı doğrulanamadı';
      hataBildir(mesaj);
      setToast({ tur: 'hata', mesaj });
    } finally {
      setKaydediliyor(false);
    }
  }

  if (yukleniyor) {
    return <YukleniyorDurumu mesaj="Lisans bilgileri yükleniyor..." />;
  }

  const rozet = info ? durumRozeti(info) : null;
  const urunPaket = info
    ? [info.productName, info.packageName].filter(Boolean).join(' / ') || '—'
    : '—';

  const maxUsers = info?.features?.maxUsers ?? null;
  const activeStaffCount = info?.usage?.activeStaffCount ?? 0;
  const userLimitReached = maxUsers !== null && activeStaffCount >= maxUsers;
  const demoInfo = info?.features?.demo;
  const securityInfo = info?.features?.security;
  const securityRules: string[] = [];
  if (securityInfo?.enabled) {
    if (securityInfo.ipRestriction) {
      securityRules.push(
        securityInfo.allowedIps.length > 0
          ? `IP Kısıtlama (${securityInfo.allowedIps.join(', ')})`
          : 'IP Kısıtlama (IP tanımlı değil)'
      );
    }
    if (securityInfo.onlineVerification) {
      securityRules.push(
        securityInfo.verificationPeriodDays !== null
          ? `Online Doğrulama (${securityInfo.verificationPeriodDays} gün)`
          : 'Online Doğrulama'
      );
    }
    if (securityInfo.macCheck) securityRules.push('MAC Kontrolü');
    if (securityInfo.maxDevices !== null) securityRules.push(`Maks. ${securityInfo.maxDevices} Cihaz`);
  }

  return (
    <div className="space-y-5">
      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            toast.tur === 'basari'
              ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-400'
              : 'border-red-500/35 bg-red-500/12 text-red-400'
          }`}
        >
          {toast.mesaj}
        </div>
      )}

      {info && (
        <AdminPanelKarti
          baslik="Lisans Durumu"
          altBaslik={info.message}
          ustAksiyon={
            rozet && (
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${rozet.sinif}`}
                >
                  {rozet.etiket}
                </span>
                {info.graceMode && (
                  <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-400">
                    Tolerans Modu
                  </span>
                )}
              </div>
            )
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="ap-muted text-xs">Firma</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">{info.companyName || '—'}</p>
            </div>
            <div>
              <p className="ap-muted text-xs">Ürün / Paket</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">{urunPaket}</p>
            </div>
            <div>
              <p className="ap-muted text-xs">Lisanslı Alan Adı</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">{info.domain || '—'}</p>
            </div>
            <div>
              <p className="ap-muted text-xs">Başlangıç</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">{tarihFormatla(info.startsAt)}</p>
            </div>
            <div>
              <p className="ap-muted text-xs">Kalan Süre / Bitiş</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">{kalanSureMetni(info)}</p>
            </div>
            <div>
              <p className="ap-muted text-xs">Son Kontrol</p>
              <p className="ap-heading mt-0.5 text-sm font-medium">
                {tarihFormatla(info.checkedAt, true)}
              </p>
            </div>
            {maxUsers !== null && (
              <div>
                <p className="ap-muted text-xs">Kullanıcı Limiti</p>
                <p
                  className={`mt-0.5 text-sm font-medium ${
                    userLimitReached ? 'text-amber-400' : 'ap-heading'
                  }`}
                >
                  {activeStaffCount} / {maxUsers}
                </p>
              </div>
            )}
            {demoInfo?.active && (
              <div>
                <p className="ap-muted text-xs">Lisans Türü</p>
                <p className="ap-heading mt-0.5 text-sm font-medium">
                  Demo
                  {demoInfo.remainingDays !== null
                    ? ` (${demoInfo.remainingDays} gün kaldı)`
                    : demoInfo.days !== null
                      ? ` (${demoInfo.days} gün)`
                      : ''}
                </p>
              </div>
            )}
            {securityInfo?.enabled && (
              <div className="sm:col-span-2 lg:col-span-3">
                <p className="ap-muted text-xs">Güvenlik Politikası</p>
                <p className="ap-heading mt-0.5 text-sm font-medium">
                  {securityRules.length > 0 ? securityRules.join(' · ') : 'Aktif'}
                </p>
              </div>
            )}
          </div>
        </AdminPanelKarti>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <FormAlani
          etiket="Lisans Anahtarı"
          aciklama="Sunucudaki lisans anahtarını güncellemeden önce lic.guzelteknoloji.com üzerinden doğrular."
        >
          <input
            type="text"
            className={formInputSinifi}
            value={expectedKey}
            onChange={(e) => setExpectedKey(e.target.value)}
            placeholder="Lisans anahtarınızı girin"
            autoComplete="off"
          />
        </FormAlani>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={kaydediliyor}
            className="ap-btn-primary rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {kaydediliyor ? 'Doğrulanıyor...' : 'Kaydet ve Doğrula'}
          </button>
        </div>
      </form>
    </div>
  );
}
