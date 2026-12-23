// Guarda o app no celular para abrir mesmo sem internet.
// Estratégia: tenta a rede (até 3 s) e, se falhar ou demorar, usa a cópia guardada.
const CACHE = 'gastos-v1';
const ARQUIVOS = ['./', 'index.html', 'app.js', 'boot.js', 'vendor/fb.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const rede = fetch(r).then(res => { if (res.ok) cache.put(r, res.clone()); return res; });
    const guardado = await cache.match(r, { ignoreSearch: true });
    if (!guardado) return rede;
    return Promise.race([
      rede.catch(() => guardado),
      new Promise(ok => setTimeout(() => ok(guardado), 3000)),
    ]);
  })());
});
