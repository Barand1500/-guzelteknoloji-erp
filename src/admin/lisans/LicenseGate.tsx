import { FormEvent, Fragment, useEffect, useState, type ReactNode } from 'react';
import {
  activateLicense,
  getPublicLicenseStatus,
  LICENSE_INVALID_EVENT,
  type LicenseInvalidPayload,
  type PublicLicenseStatus,
} from '@/admin/ortak/api/licenseApi';
import { tokenSil } from '@/admin/ortak/api/authApi';
import { offlineOturumTemizle } from '@/admin/ortak/api/offlineKullaniciDepo';
import { DonenMaviCerceve } from '@/admin/giris/DonenMaviCerceve';
import { GirisButon } from '@/admin/giris/GirisButon';
import { GirisErpLogo } from '@/admin/giris/GirisErpLogo';
import '@/stiller/adminTema.css';

export function LicenseGate({ children }: { children: ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Devam etmek için geçerli bir lisans anahtarı girin.');
  const [expectedKey, setExpectedKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [unlockVersion, setUnlockVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;

    getPublicLicenseStatus()
      .then((status: PublicLicenseStatus) => {
        if (cancelled) return;
        if (status.enabled && !status.valid) {
          setLocked(true);
          setStatusMessage(status.message || 'Lisans doğrulaması başarısız.');
        } else {
          setLocked(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLocked(true);
        setStatusMessage(err instanceof Error ? err.message : 'Lisans durumu doğrulanamadı.');
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handleLicenseInvalid(event: Event) {
      const detail = (event as CustomEvent<LicenseInvalidPayload | undefined>).detail;
      setLocked(true);
      setChecking(false);
      setError('');
      if (detail?.message) {
        setStatusMessage(detail.message);
      } else {
        setStatusMessage('Lisans geçersiz veya süresi dolmuş. Lütfen lisans anahtarını doğrulayın.');
      }
    }

    window.addEventListener(LICENSE_INVALID_EVENT, handleLicenseInvalid);
    return () => window.removeEventListener(LICENSE_INVALID_EVENT, handleLicenseInvalid);
  }, []);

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
      <div className="admin-panel flex h-screen items-center justify-center" data-tema="acik">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--ap-accent)] border-t-transparent" />
          <span className="ap-muted text-sm">Lisans kontrol ediliyor...</span>
        </div>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="admin-panel erp-giris" data-tema="acik">
        <div className="flex min-h-screen w-full items-center justify-center px-4 py-10">
          <DonenMaviCerceve className="erp-giris-kart-donen w-full max-w-md">
            <div className="erp-giris-kart ap-card w-full rounded-2xl border-0 p-6 shadow-xl sm:p-8">
              <div className="mb-6 flex flex-col items-center text-center">
                <div className="mb-4 scale-90">
                  <GirisErpLogo />
                </div>
                <h1 className="ap-heading text-xl font-bold">Lisans Doğrulama</h1>
                <p className="ap-muted mt-1.5 text-sm">{statusMessage}</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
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
                    autoFocus
                    required
                    className="ap-input erp-giris-input w-full min-w-0 max-w-full rounded-lg px-3 py-2.5 text-sm outline-none"
                  />
                </div>

                {error && <p className="text-sm text-red-500">{error}</p>}

                <GirisButon
                  type="submit"
                  varyant="birincil"
                  yukleniyor={submitting}
                  className="w-full"
                >
                  {submitting ? 'Doğrulanıyor...' : 'Doğrula ve Aktif Et'}
                </GirisButon>
              </form>
            </div>
          </DonenMaviCerceve>
        </div>
      </div>
    );
  }

  return <Fragment key={unlockVersion}>{children}</Fragment>;
}
