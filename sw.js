// İSÇG Bildirim uygulamasının yardımcısı (service worker).
// Görevi: internet yokken de uygulamanın açılabilmesi için sayfayı, görselleri ve yazı tipini telefonda saklamak.
// - Sayfa her açılışta önce internetten istenir (güncel sürüm gelsin). İnternet yoksa ya da 5 saniyede
//   gelmezse telefonda saklanan son kopya açılır.
// - Görseller ve yazı tipi telefondaki kopyadan hemen açılır; internet varsa arkadan yenilenir.
// - Sunucuya giden bildirim ve gözlemler (Google'a giden POST istekleri) buraya hiç uğramaz.

const SAKLAMA_ADI = "iscg-bildirim-20";
const SAKLANACAKLAR = [
  "./",
  "manifest.webmanifest",
  "gorseller/logo.png",
  "gorseller/logo-koyu.png",
  "gorseller/tersane.jpg",
  "gorseller/simge-192.png",
  "gorseller/simge-512.png",
  "gorseller/simge-maskable.png",
  "gorseller/apple-touch-icon.png"
];
const YAZI_TIPI_ADRESLERI = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];
const SAYFA_BEKLEME_MS = 5000;

// Yüklenince: sayfa ve görseller saklanır (biri alınamazsa diğerleri yine saklanır)
self.addEventListener("install", function (olay) {
  olay.waitUntil(
    caches.open(SAKLAMA_ADI).then(function (saklama) {
      return Promise.all(SAKLANACAKLAR.map(function (adres) {
        return fetch(new Request(adres, { cache: "reload" }))
          .then(function (cevap) { if (cevap.ok) return saklama.put(adres, cevap); })
          .catch(function () { /* o an alınamadı: sonra alınır */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

// Yeni sürüm devreye girince eski sürümün sakladıkları silinir
self.addEventListener("activate", function (olay) {
  olay.waitUntil(
    caches.keys().then(function (adlar) {
      return Promise.all(adlar
        .filter(function (ad) { return ad.indexOf("iscg-bildirim-") === 0 && ad !== SAKLAMA_ADI; })
        .map(function (ad) { return caches.delete(ad); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (olay) {
  const istek = olay.request;
  if (istek.method !== "GET") return; // bildirim ve gözlem gönderimlerine dokunulmaz
  const adres = new URL(istek.url);
  if (YAZI_TIPI_ADRESLERI.indexOf(adres.origin) >= 0) {
    olay.respondWith(sakliVeTazele(olay, istek));
    return;
  }
  if (adres.origin !== self.location.origin) return;
  const kok = new URL("./", self.registration.scope).pathname;
  if (istek.mode === "navigate") {
    if (adres.pathname === kok || adres.pathname === kok + "index.html") olay.respondWith(onceInternet(istek));
    return;
  }
  olay.respondWith(sakliVeTazele(olay, istek));
});

// Sayfa: önce internetten; internet yoksa ya da geç kalırsa telefondaki kopya
function onceInternet(istek) {
  return caches.open(SAKLAMA_ADI).then(function (saklama) {
    const sakli = function () { return saklama.match("./"); };
    const internetten = fetch(istek.url, { cache: "no-cache", credentials: "same-origin" }).then(function (cevap) {
      if (cevap && cevap.ok && cevap.type === "basic") saklama.put("./", cevap.clone());
      return cevap;
    });
    return new Promise(function (tamam) {
      let verildi = false;
      const ver = function (cevap) {
        if (!verildi && cevap) {
          verildi = true;
          tamam(cevap);
        }
      };
      internetten.then(ver).catch(function () {
        sakli().then(function (kopya) { ver(kopya || Response.error()); });
      });
      setTimeout(function () { sakli().then(ver); }, SAYFA_BEKLEME_MS);
    });
  });
}

// Görseller ve yazı tipi: telefondaki kopya hemen verilir, internet varsa arkadan yenilenir
function sakliVeTazele(olay, istek) {
  return caches.open(SAKLAMA_ADI).then(function (saklama) {
    return saklama.match(istek).then(function (sakli) {
      const internetten = fetch(istek).then(function (cevap) {
        if (cevap && (cevap.ok || cevap.type === "opaque")) saklama.put(istek, cevap.clone());
        return cevap;
      });
      if (sakli) {
        olay.waitUntil(internetten.catch(function () { /* internet yok: kopya yeter */ }));
        return sakli;
      }
      return internetten;
    });
  });
}
