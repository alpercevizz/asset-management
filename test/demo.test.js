/* ── Demo ziyaretçisi (DEMO_MODE) testleri ───────────────────────────────────
   Girişteki "Demoyu incele" düğmesi hesap gerektirmeden 'viewer' oturumu açar.
   Bu testler iki şeyi kanıtlar:
     1) Viewer HER ŞEYİ GÖREBİLİR ama HİÇBİR ŞEYİ DEĞİŞTİREMEZ — rol kontrolü
        olmayan bir yazma ucu kalmış olsa bile genel viewer koruması yakalar.
     2) Gerçek kurulumda (DEMO_MODE yok) demo girişi KAPALIDIR — herkese açık
        bir arka kapı olmadığının kanıtı.
   İZOLASYON: iki alt süreç + geçici SQLite. Gerçek envantere dokunmaz. */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const KOK = path.join(__dirname, '..');
const DEMO_PORT = 3131, GERCEK_PORT = 3132;
const sunucular = [];
const tmpler = [];

function istek(port, yol, { method = 'GET', body = null, cookie = '' } = {}) {
  return new Promise((cozumle, reddet) => {
    const veri = body === null ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: yol, method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(veri !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(veri) } : {}),
      },
    }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(d); } catch { /* boş/HTML */ }
        cozumle({ durum: res.statusCode, basliklar: res.headers, json });
      });
    });
    req.on('error', reddet);
    if (veri !== null) req.write(veri);
    req.end();
  });
}

async function sunucuBaslat(port, demo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `assetman-demo-${port}-`));
  tmpler.push(tmp);
  const s = spawn(process.execPath, [path.join(KOK, 'server.js')], {
    cwd: tmp,
    env: {
      ...process.env,
      PORT: String(port), NODE_ENV: 'test',
      DATABASE_URL: 'sqlite:' + path.join(tmp, 'd.db'),
      INVENTORY_PROVIDER: 'sql', AUTH_PROVIDER: 'local', AI_PROVIDER: 'none', FX_PROVIDER: 'static',
      WORM_REPO_DIR: path.join(tmp, 'worm'),
      SESSION_SECRET: 'demo-test-secret-en-az-otuziki-karakter-uzunn!',
      CHAIN_SECRET: 'demo-test-chain-secret-en-az-otuziki-karakter!',
      WORM_SECRET: 'demo-test-worm-secret-en-az-otuziki-karakterrr!',
      APP_PASSWORD: 'admin123', SUPPRESS_PASSWORD_LOG: '1', DISABLE_LOGIN_RATE_LIMIT: 'true',
      NOTIFY_ENABLED: 'false', SNMP_ENABLED: 'false',
      DEMO_MODE: demo ? 'true' : '',
      DEMO_AI_IP_LIMIT: '4',   // hız sınırı testi için düşük
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  sunucular.push(s);
  let log = '';
  s.stdout.on('data', (d) => { log += d; });
  s.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80; i++) {
    try { const r = await istek(port, '/api/health'); if (r.durum && r.durum < 500) return; } catch { /* bekle */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Sunucu (${port}) kalkmadı:\n` + log.slice(-1200));
}

let viewerCerez = '';

before(async () => {
  await Promise.all([sunucuBaslat(DEMO_PORT, true), sunucuBaslat(GERCEK_PORT, false)]);
  const r = await istek(DEMO_PORT, '/api/demo/login', { method: 'POST', body: {} });
  assert.equal(r.durum, 200, 'demo girişi açılmalı');
  viewerCerez = (r.basliklar['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
  assert.ok(viewerCerez, 'demo girişi oturum çerezi vermeli');
});

after(() => {
  sunucular.forEach((s) => { if (!s.killed) s.kill('SIGKILL'); });
  tmpler.forEach((t) => { try { fs.rmSync(t, { recursive: true, force: true }); } catch { /* Windows kilidi */ } });
});

test('DEMO: demo kurulumunda düğme açık, gerçek kurulumda kapalı', async () => {
  assert.deepEqual((await istek(DEMO_PORT, '/api/demo/info')).json, { enabled: true });
  assert.deepEqual((await istek(GERCEK_PORT, '/api/demo/info')).json, { enabled: false });
});

test('DEMO: gerçek kurulumda demo girişi 404 döner ve oturum VERMEZ (arka kapı yok)', async () => {
  const r = await istek(GERCEK_PORT, '/api/demo/login', { method: 'POST', body: {} });
  assert.equal(r.durum, 404);
  assert.equal(r.basliklar['set-cookie'], undefined, 'oturum çerezi verilmemeli');
});

/* İki test sunucusu BİLEREK aynı SESSION_SECRET'ı paylaşıyor: demo ile gerçek
   kurulumun ortak .env kullandığı en kötü durum. Demoda alınan viewer çerezi
   gerçek sitede veri okumaya yaramamalı. */
test('DEMO: demoda alınan viewer çerezi gerçek kurulumda GEÇERSİZ (ortak anahtar olsa bile)', async () => {
  for (const yol of ['/api/assets', '/api/me', '/api/stats']) {
    const r = await istek(GERCEK_PORT, yol, { cookie: viewerCerez });
    assert.equal(r.durum, 401, `${yol} gerçek kurulumda viewer çereziyle 401 dönmeli (durum ${r.durum})`);
  }
});

test('DEMO: viewer oturumu demo ziyaretçisi olarak tanınır', async () => {
  const r = await istek(DEMO_PORT, '/api/me', { cookie: viewerCerez });
  assert.equal(r.durum, 200);
  assert.equal(r.json.role, 'viewer');
  assert.equal(r.json.display, 'Demo Ziyaretçi');
});

test('DEMO: viewer verileri GÖREBİLİR', async () => {
  for (const yol of ['/api/assets', '/api/stats', '/api/licenses', '/api/lines', '/api/lifecycle/log']) {
    const r = await istek(DEMO_PORT, yol, { cookie: viewerCerez });
    assert.equal(r.durum, 200, `${yol} viewer'a açık olmalı (durum ${r.durum})`);
  }
});

test('DEMO: viewer HİÇBİR şeyi değiştiremez (rol kontrolü olmayan uçlar dahil)', async () => {
  const yazma = [
    ['POST', '/api/users', { username: 'sizma', password: 'Sizma.12345', role: 'admin' }],
    ['PUT', '/api/settings/thresholds', { LOW_RAM_GB: 1 }],
    ['POST', '/api/lines', { msisdn: '05320000000', operator: 'Turkcell' }],
    ['PUT', '/api/locations/geo', { location: 'İstanbul Genel Merkez', lat: 1, lon: 1 }],
    ['DELETE', '/api/locations/geo/x', null],
    ['POST', '/api/lifecycle/event', { serial_number: 'X', to_status: 'Kayıp' }],
    ['POST', '/api/register/bulk', { category: 'Telefon', count: 1 }],
  ];
  for (const [method, yol, body] of yazma) {
    const r = await istek(DEMO_PORT, yol, { method, body, cookie: viewerCerez });
    assert.equal(r.durum, 403, `${method} ${yol} viewer'a 403 dönmeli (durum ${r.durum})`);
    assert.equal(r.json && r.json.code, 'DEMO_READONLY', `${method} ${yol} demo salt-okuma koduyla reddedilmeli`);
  }
});

test('DEMO: veri değiştirmeyen POST\'lar viewer\'a açık (rapor yorumu, çıkış)', async () => {
  const yorum = await istek(DEMO_PORT, '/api/reports/ai-comment', { method: 'POST', body: {}, cookie: viewerCerez });
  assert.equal(yorum.durum, 200, 'rapor yorumu üretilebilmeli');
  const cikis = await istek(DEMO_PORT, '/api/logout', { method: 'POST', body: {}, cookie: viewerCerez });
  assert.equal(cikis.durum, 200);
});

test('DEMO: viewer koruması gerçek kullanıcıları ETKİLEMEZ (admin yazabilir)', async () => {
  const g = await istek(DEMO_PORT, '/api/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  const admin = (g.basliklar['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
  const r = await istek(DEMO_PORT, '/api/settings/thresholds', { method: 'PUT', body: { LOW_RAM_GB: 8 }, cookie: admin });
  assert.notEqual(r.durum, 403, 'admin demo kurulumunda da yazabilmeli');
});

// EN SONDA: AI kotasını tüketir (önceki testlerin AI çağrılarını etkilemesin)
test('DEMO: anonim AI kullanımı hız sınırına takılır', async () => {
  let sinir = false;
  for (let i = 0; i < 6 && !sinir; i++) {
    const r = await istek(DEMO_PORT, '/api/reports/ai-comment', { method: 'POST', body: {}, cookie: viewerCerez });
    if (r.durum === 429) { sinir = true; assert.equal(r.json.code, 'DEMO_AI_LIMIT'); }
    else assert.equal(r.durum, 200);
  }
  assert.ok(sinir, 'sınır aşıldığında 429 dönmeli');
});
