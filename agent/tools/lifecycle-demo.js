/* ═══ DEMO YAŞAM DÖNGÜSÜ GEÇMİŞİ ════════════════════════════════════════════
   Demo kurulumunun (DEMO_MODE) Yaşam Döngüsü & Audit Log ekranı boş kalıyordu:
   eski tohum dosyası (data/lifecycle-log.json) git/docker dışında tutuluyor,
   ayrıca demodaki cihazlarla eşleşmeyen hostname'ler ve bilerek kırılmış
   zincir örnekleri içeriyordu.

   Bu modül olayları DEMODAKİ GERÇEK CİHAZLARDAN üretir ve tutarlı tutar:
   - her cihazın son olayı mevcut durumuyla örtüşür (depodaki cihaz "Depoya
     Kaldırıldı", kullanımdaki cihaz "Aktif - Zimmetlendi") → sahte çelişki yok;
   - onay gerektiren geçişler onaylı kaydedilir → sahte ihlal yok;
   - zincir sunucunun KENDİ CHAIN_SECRET'ı ile kurulur (seedFromJson → recordEvent).
   Deterministiktir: aynı cihaz listesi her açılışta aynı geçmişi verir. */

const GUN = 24 * 60 * 60 * 1000;

const ONAYLAYAN = {
  bt: 'Ahmet Şahin (BT Müdürü)',
  ik: 'Zeynep Korkmaz (İK Sorumlusu)',
  dep: 'Murat Demir (Departman Yöneticisi)',
};

function demoYasamDongusuOlaylari(assets, simdi = Date.now()) {
  const liste = (assets || []).filter((a) => a && a.hostname).slice().sort((a, b) => Number(a.id) - Number(b.id));
  const olaylar = [];
  const ekle = (a, gunOnce, to_status, note, ek = {}) => olaylar.push({
    asset_id: a.id, hostname: a.hostname, serial_number: a.serial_number || null,
    to_status, note, actor: ek.actor || 'admin',
    approver: ek.approver || null, approval_status: ek.approver ? 'approved' : 'n/a',
    timestamp: new Date(simdi - gunOnce * GUN).toISOString(),
  });

  liste.forEach((a, i) => {
    // Alımlar son ~14 aya yayılır; her cihaz farklı günde
    const alim = 420 - i * 9;
    const marka = [a.brand, a.model].filter(Boolean).join(' ');
    ekle(a, alim, 'Satın Alındı', marka ? `Tedarik: ${marka}` : 'Tedarik kaydı');

    const durum = String(a.status || '').toLowerCase();
    if (durum === 'depoda') {
      ekle(a, alim - 3, 'Depoya Kaldırıldı', `Stok/yedek — ${a.location || 'depo'}`,
        { actor: 'mehmet.yilmaz', approver: ONAYLAYAN.bt });
      return;
    }
    ekle(a, alim - 2, 'Aktif - Zimmetlendi',
      a.username ? `Zimmet: ${a.username}` : `Altyapı — ${a.location || 'sistem odası'}`,
      { actor: 'mehmet.yilmaz' });
  });

  // Gerçekçi ara olaylar: birkaç cihaza bakım, devir ve taşıma (onaylı, tutarlı)
  const kullanimda = liste.filter((a) => String(a.status || '').toLowerCase() !== 'depoda' && a.username);
  const sec = (n) => kullanimda[n % Math.max(kullanimda.length, 1)];
  if (kullanimda.length >= 3) {
    const bakim = sec(2);
    ekle(bakim, 60, 'Bakımda', 'Servis: batarya değişimi', { actor: 'mehmet.yilmaz' });
    ekle(bakim, 52, 'Aktif - Zimmetlendi', `Servisten döndü — zimmet: ${bakim.username}`, { actor: 'mehmet.yilmaz' });

    const devir = sec(5);
    ekle(devir, 35, 'Zimmet Değişikliği', `Departman içi devir — yeni zimmet: ${devir.username}`,
      { actor: 'mehmet.yilmaz', approver: ONAYLAYAN.ik });

    const tasima = sec(8);
    ekle(tasima, 20, 'Lokasyon Değişikliği', `Taşındı: ${tasima.location || 'yeni lokasyon'}`,
      { actor: 'mehmet.yilmaz', approver: ONAYLAYAN.dep });
    ekle(tasima, 19, 'Aktif - Zimmetlendi', `Yeni lokasyonda teslim — zimmet: ${tasima.username}`, { actor: 'mehmet.yilmaz' });
  }

  // Zincir kronolojik kurulur
  return olaylar.sort((x, y) => x.timestamp.localeCompare(y.timestamp));
}

module.exports = { demoYasamDongusuOlaylari };
