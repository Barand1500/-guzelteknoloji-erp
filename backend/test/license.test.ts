import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { RequestHandler } from 'express';
import type { LisansAyarKaydi } from '../src/lib/ayarlar.js';
import type { LicenseConfig } from '../src/config.js';
import type { LicenseStorage } from '../src/lib/licenseService.js';

process.env.DATABASE_URL ??= 'mysql://test:test@127.0.0.1:3306/test';
process.env.JWT_SECRET ??= 'test-secret';

const { normalizeDomain, parseLicenseConfig, resolveLicenseEnabled } = await import('../src/config.js');
const { LicenseService } = await import('../src/lib/licenseService.js');
const { appOlustur } = await import('../src/app.js');

function createMemoryStorage(initial: LisansAyarKaydi | null = null): LicenseStorage & {
  getRaw(): LisansAyarKaydi | null;
} {
  let state: LisansAyarKaydi | null = initial ? structuredClone(initial) : null;
  return {
    async read() {
      return state ? structuredClone(state) : null;
    },
    async write(kayit) {
      state = structuredClone(kayit);
    },
    getRaw() {
      return state;
    },
  };
}

function baseConfig(overrides: Partial<LicenseConfig> = {}): LicenseConfig {
  return {
    enabled: true,
    apiUrl: 'https://lic.guzelteknoloji.com/api/erisim/paket-kontrol',
    apiKey: '',
    authEmail: '',
    authPassword: '',
    domain: 'erp.guzelteknoloji.com',
    productId: '',
    packageId: '',
    expectedKey: 'ENV-KEY-001',
    cacheTtlSeconds: 15,
    graceHours: 24,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('normalizeDomain ve resolveLicenseEnabled kurallari dogru calisir', () => {
  assert.equal(normalizeDomain('https://WWW.Erp.GuzelTeknoloji.com:8443/gt-admin?x=1'), 'erp.guzelteknoloji.com');
  assert.equal(normalizeDomain('http://localhost:5174/'), 'localhost');
  assert.equal(normalizeDomain(''), '');

  assert.equal(resolveLicenseEnabled({ NODE_ENV: 'production' }), true);
  assert.equal(resolveLicenseEnabled({ NODE_ENV: 'development' }), false);
  assert.equal(resolveLicenseEnabled({ NODE_ENV: 'test' }), false);
  assert.equal(resolveLicenseEnabled({ NODE_ENV: 'development', LICENSE_ENABLED: 'true' }), true);
  assert.equal(resolveLicenseEnabled({ NODE_ENV: 'production', LICENSE_ENABLED: 'false' }), false);

  const parsed = parseLicenseConfig({
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://www.musteri.example.com:3000/panel',
  });
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.domain, 'musteri.example.com');
  assert.equal(parsed.cacheTtlSeconds, 15);
  assert.equal(parsed.graceHours, 24);
  assert.equal(parsed.apiUrl, 'https://lic.guzelteknoloji.com/api/erisim/paket-kontrol');
});

test('Mod A: onceliklidir, JWT 20 saat onbellekler, 401 alirsa 1 kez yeniler', async () => {
  let loginCalls = 0;
  let listCalls = 0;
  let currentTime = Date.parse('2026-06-01T10:00:00.000Z');
  let force401Once = false;

  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/yetki/giris')) {
      loginCalls += 1;
      return jsonResponse({ basarili: true, token: `jwt-${loginCalls}` });
    }
    if (url.endsWith('/api/lisanslar')) {
      listCalls += 1;
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (force401Once && auth === 'Bearer jwt-1') {
        force401Once = false;
        return jsonResponse({ basarili: false, mesaj: 'Token suresi doldu' }, 401);
      }
      return jsonResponse({
        basarili: true,
        veri: [
          {
            id: 10,
            durum: 'aktif',
            domain: 'https://www.erp.guzelteknoloji.com',
            lisans_anahtari: 'KEY-MOD-A',
            urun_id: 5,
            paket_id: 12,
            baslangic_tarihi: '2026-01-01',
            bitis_tarihi: '2026-12-31',
            suresiz: 0,
            musteri: { unvan: 'Güzel Teknoloji A.Ş.' },
            urun: { id: 5, ad: 'GT ERP' },
            paket: { id: 12, ad: 'Kurumsal' },
          },
        ],
      });
    }
    throw new Error(`Beklenmeyen URL: ${url}`);
  };

  const storage = createMemoryStorage();
  const service = new LicenseService({
    config: baseConfig({
      authEmail: 'lisans@guzelteknoloji.com',
      authPassword: 'secret',
      apiKey: 'should-not-use-mod-b',
      productId: '5',
      packageId: '12',
      expectedKey: 'KEY-MOD-A',
    }),
    storage,
    fetchImpl: fetchMock,
    now: () => currentTime,
  });

  const first = await service.getStatus();
  assert.equal(first.valid, true);
  assert.equal(first.companyName, 'Güzel Teknoloji A.Ş.');
  assert.equal(first.productName, 'GT ERP');
  assert.equal(first.packageName, 'Kurumsal');
  assert.equal(loginCalls, 1);
  assert.equal(listCalls, 1);

  // 15 sn icinde cache'ten doner
  currentTime += 5_000;
  await service.getStatus();
  assert.equal(listCalls, 1);

  // 15 sn sonra tekrar /api/lisanslar cagirir, fakat JWT 20 saat cache'te oldugundan yeni login atmaz
  currentTime += 20_000;
  await service.getStatus();
  assert.equal(loginCalls, 1);
  assert.equal(listCalls, 2);

  // 401 donerse 1 kez yeniden login olup istegi tekrarlar
  force401Once = true;
  currentTime += 20_000;
  const refreshed = await service.getStatus();
  assert.equal(refreshed.valid, true);
  assert.equal(loginCalls, 2);
  assert.equal(listCalls, 4);
});

test('Mod A: suresi dolmus, pasif veya baslangici gelmemis lisansi reddeder, suresizi kabul eder', async () => {
  const currentTime = Date.parse('2026-06-01T10:00:00.000Z');
  let records: unknown[] = [];

  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/yetki/giris')) {
      return jsonResponse({ basarili: true, token: 'jwt-1' });
    }
    return jsonResponse({ basarili: true, veri: records });
  };

  const service = new LicenseService({
    config: baseConfig({
      authEmail: 'a@b.com',
      authPassword: 'p',
      expectedKey: 'K1',
    }),
    storage: createMemoryStorage(),
    fetchImpl: fetchMock,
    now: () => currentTime,
  });

  records = [
    {
      durum: 'pasif',
      domain: 'erp.guzelteknoloji.com',
      lisans_anahtari: 'K1',
      suresiz: 1,
    },
  ];
  assert.equal((await service.getStatus({ forceRefresh: true })).valid, false);

  records = [
    {
      durum: 'aktif',
      domain: 'erp.guzelteknoloji.com',
      lisans_anahtari: 'K1',
      baslangic_tarihi: '2026-07-01',
      suresiz: 1,
    },
  ];
  assert.equal((await service.getStatus({ forceRefresh: true })).reason, 'NOT_STARTED');

  records = [
    {
      durum: 'aktif',
      domain: 'erp.guzelteknoloji.com',
      lisans_anahtari: 'K1',
      baslangic_tarihi: '2025-01-01',
      bitis_tarihi: '2026-05-01',
      suresiz: 0,
    },
  ];
  assert.equal((await service.getStatus({ forceRefresh: true })).reason, 'EXPIRED');

  records = [
    {
      durum: 'aktif',
      domain: 'erp.guzelteknoloji.com',
      lisans_anahtari: 'K1',
      baslangic_tarihi: '2026-01-01',
      suresiz: 1,
    },
  ];
  const unlimitedRes = await service.getStatus({ forceRefresh: true });
  assert.equal(unlimitedRes.valid, true);
  assert.equal(unlimitedRes.unlimited, true);
});

test('Mod B: x-api-key ve expectedKey karsilastirmasi ile dogrular, DB expectedKey onceliklidir', async () => {
  let capturedHeaders: Record<string, string> | undefined;
  let capturedBody: Record<string, unknown> | undefined;

  const fetchMock: typeof fetch = async (_input, init) => {
    capturedHeaders = init?.headers as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return jsonResponse({
      basarili: true,
      erisim_var: true,
      veri: {
        musteri: { firma_adi: 'Deneme Ltd.' },
        lisans: {
          durum: 'aktif',
          lisans_anahtari: 'DB-KEY-999',
          baslangic_tarihi: '2026-01-01',
          bitis_tarihi: '2027-01-01',
          suresiz: 0,
          urun: { ad: 'ERP' },
          paket: { ad: 'Pro' },
        },
      },
    });
  };

  const storage = createMemoryStorage({ expectedKey: 'DB-KEY-999' });
  const service = new LicenseService({
    config: baseConfig({
      apiKey: 'secret-api-key',
      productId: '3',
      packageId: '7',
      expectedKey: 'ENV-KEY-OLD',
    }),
    storage,
    fetchImpl: fetchMock,
    now: () => Date.parse('2026-06-01T10:00:00.000Z'),
  });

  const status = await service.getStatus();
  assert.equal(status.valid, true);
  assert.equal(status.companyName, 'Deneme Ltd.');
  assert.equal(capturedHeaders?.['x-api-key'], 'secret-api-key');
  assert.deepEqual(capturedBody, {
    domain: 'erp.guzelteknoloji.com',
    urun_id: 3,
    paket_id: 7,
  });

  // DB'deki anahtar farkliysa KEY_MISMATCH verir
  await storage.write({ expectedKey: 'YANLIS-KEY' });
  const mismatch = await service.getStatus({ forceRefresh: true });
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.reason, 'KEY_MISMATCH');
});

test('Grace mode: gecici sunucu cokmesinde 24 saat tolerans verir, acik redde vermez', async () => {
  let currentTime = Date.parse('2026-06-01T10:00:00.000Z');
  let mode: 'ok' | 'network_fail' | 'explicit_deny' = 'ok';

  const fetchMock: typeof fetch = async () => {
    if (mode === 'network_fail') {
      throw new Error('ECONNREFUSED');
    }
    if (mode === 'explicit_deny') {
      return jsonResponse({ basarili: true, erisim_var: false, mesaj: 'Lisans askida' });
    }
    return jsonResponse({
      basarili: true,
      erisim_var: true,
      veri: {
        musteri: { unvan: 'Grace Firma' },
        lisans: {
          durum: 'aktif',
          lisans_anahtari: 'GRACE-KEY',
          suresiz: 1,
        },
      },
    });
  };

  const storage = createMemoryStorage();
  const service = new LicenseService({
    config: baseConfig({
      apiKey: 'api-key',
      expectedKey: 'GRACE-KEY',
      cacheTtlSeconds: 15,
      graceHours: 24,
    }),
    storage,
    fetchImpl: fetchMock,
    now: () => currentTime,
  });

  const ok = await service.getStatus();
  assert.equal(ok.valid, true);
  assert.equal(ok.graceMode, false);

  // 1 saat sonra sunucu coker -> graceMode true
  mode = 'network_fail';
  currentTime += 60 * 60 * 1000;
  const inGrace = await service.getStatus({ forceRefresh: true });
  assert.equal(inGrace.valid, true);
  assert.equal(inGrace.graceMode, true);
  assert.equal(inGrace.companyName, 'Grace Firma');

  // 25 saat sonra -> tolerans suresi dolmus, valid false
  currentTime += 24 * 60 * 60 * 1000;
  const expiredGrace = await service.getStatus({ forceRefresh: true });
  assert.equal(expiredGrace.valid, false);
  assert.equal(expiredGrace.graceMode, false);

  // Taze basarili kontrol ardindan acik red -> grace mode kesinlikle devreye girmez
  mode = 'ok';
  await service.getStatus({ forceRefresh: true });
  mode = 'explicit_deny';
  currentTime += 20_000;
  const denied = await service.getStatus({ forceRefresh: true });
  assert.equal(denied.valid, false);
  assert.equal(denied.graceMode, false);
});

test('HTTP rotalari: koruma, activate, rate limit ve admin role kontrolu', async () => {
  const storage = createMemoryStorage();
  const service = new LicenseService({
    config: baseConfig({
      apiKey: 'api-key',
      expectedKey: 'YANLIS-KEY',
    }),
    storage,
    fetchImpl: async () =>
      jsonResponse({
        basarili: true,
        erisim_var: true,
        veri: {
          musteri: { unvan: 'HTTP Test Firma' },
          lisans: {
            durum: 'aktif',
            lisans_anahtari: 'DOGRU-KEY',
            suresiz: 1,
          },
        },
      }),
  });

  const mockAuth: RequestHandler = (req, res, next) => {
    const authReq = req as unknown as { kullanici?: { id: number; rol: string } };
    const roleHeader = req.headers['x-test-role'];
    if (!roleHeader) {
      return res.status(401).json({ mesaj: 'Oturum gerekli' });
    }
    authReq.kullanici = { id: 1, rol: String(roleHeader) };
    return next();
  };

  const app = appOlustur({ licenseService: service, authMiddleware: mockAuth });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Healthcheck ve /public/license her zaman acik
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);

    const pubRes = await fetch(`${base}/api/public/license`);
    assert.equal(pubRes.status, 200);
    const pubBody = (await pubRes.json()) as Record<string, unknown>;
    assert.equal(pubBody.valid, false);
    assert.equal('expectedKey' in pubBody, false);
    assert.equal('apiKey' in pubBody, false);

    // Korumali uc lisans gecersizken 403 LICENSE_INVALID doner
    const blockedRes = await fetch(`${base}/api/admin/sistem-ayarlari`);
    assert.equal(blockedRes.status, 403);
    const blockedBody = (await blockedRes.json()) as { code?: string; details?: unknown };
    assert.equal(blockedBody.code, 'LICENSE_INVALID');
    assert.ok(blockedBody.details);

    // Gecersiz aktivasyon kaydetmez
    const badAct = await fetch(`${base}/api/public/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedKey: 'HATALI' }),
    });
    assert.equal(badAct.status, 400);
    assert.equal(storage.getRaw(), null);

    // Gecerli aktivasyon kaydeder ve korumali uclari acar
    const goodAct = await fetch(`${base}/api/public/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedKey: 'DOGRU-KEY' }),
    });
    assert.equal(goodAct.status, 200);
    const goodActBody = (await goodAct.json()) as { valid: boolean };
    assert.equal(goodActBody.valid, true);
    assert.equal(storage.getRaw()?.expectedKey, 'DOGRU-KEY');

    // Admin /license/info yetki kontrolleri
    const noAuth = await fetch(`${base}/api/license/info`);
    assert.equal(noAuth.status, 401);

    const editorRes = await fetch(`${base}/api/license/info`, {
      headers: { 'x-test-role': 'EDITOR' },
    });
    assert.equal(editorRes.status, 403);

    const adminRes = await fetch(`${base}/api/license/info`, {
      headers: { 'x-test-role': 'YONETICI' },
    });
    assert.equal(adminRes.status, 200);
    const adminBody = (await adminRes.json()) as Record<string, unknown>;
    assert.equal(adminBody.expectedKey, 'DOGRU-KEY');
    assert.equal('apiKey' in adminBody, false);

    // PUT /api/license/info gecersiz anahtari kaydetmez
    const badPut = await fetch(`${base}/api/license/info`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'SUPER_ADMIN' },
      body: JSON.stringify({ expectedKey: 'BOZUK-KEY' }),
    });
    assert.equal(badPut.status, 400);
    assert.equal(storage.getRaw()?.expectedKey, 'DOGRU-KEY');

    // Rate limit: ilk 2 deneme yapildi (badAct + goodAct), 8 deneme daha 200/400 doner, 11. deneme 429 doner
    for (let i = 0; i < 8; i += 1) {
      const r = await fetch(`${base}/api/public/license/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedKey: 'HATALI' }),
      });
      assert.notEqual(r.status, 429);
    }
    const rateLimited = await fetch(`${base}/api/public/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedKey: 'DOGRU-KEY' }),
    });
    assert.equal(rateLimited.status, 429);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
