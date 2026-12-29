// Uso sem internet. Código do app: rede primeiro, cópia local se faltar rede, então atualizações chegam na hora.
// MediaPipe e modelo (22 MB, nunca mudam): cópia local primeiro. Ao trocar a versão deles, mude o nome MODEL.
const APP = 'cordas-app', MODEL = 'cordas-modelo-1.5.0';
const SHELL = ['./', 'app.js', 'audio.js', 'draw.js', 'hands.js', 'ks-worklet.js', 'music.js', 'settings.js', 'strings.js',
  'manifest.webmanifest', 'icons/icon-192.png'];
const VENDOR = ['vendor/vision_bundle.mjs', 'vendor/hand_landmarker.task', 'vendor/wasm/vision_wasm_internal.js', 'vendor/wasm/vision_wasm_internal.wasm'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('cordas-') && k !== APP && k !== MODEL) await caches.delete(k);
    await self.clients.claim();
  })());
});
// O app avisa depois de carregar o modelo: assim quem só abre a página não baixa 22 MB à toa.
self.addEventListener('message', (e) => {
  if (e.data !== 'guardar-modelo') return;
  e.waitUntil(caches.open(MODEL).then((c) => Promise.all(VENDOR.map(async (u) => (await c.match(u)) || c.add(u)))));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope) || e.request.headers.has('range')) return;
  const vendor = url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(vendor ? MODEL : APP);
    const saved = () => cache.match(e.request, { ignoreSearch: true });
    if (vendor) return (await saved()) ?? fetch(e.request);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(url.origin + url.pathname, res.clone()));
      return res;
    } catch (err) {
      const hit = await saved();
      if (hit) return hit;
      throw err;
    }
  })());
});
