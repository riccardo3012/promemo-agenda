/* Service worker: rende l'agenda disponibile offline dopo il primo caricamento */
const PREFIX = 'agenda-appuntamenti-';
const VERSION = PREFIX + 'v1.1.0';
const FONTS = PREFIX + 'fonts';
const SHELL = ['./', 'index.html', 'app.js', 'parser.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  // cache: 'reload' evita di copiare file vecchi dalla cache HTTP del browser
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
// Vengono eliminate solo le cache di questa app (prefisso PREFIX, più i due nomi della v1.0.0):
// le cache di altre app sulla stessa origine restano intatte.
const LEGACY = ['agenda-v1.0.0', 'agenda-fonts'];
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith(PREFIX) && k !== VERSION && k !== FONTS) || LEGACY.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Font di Google: copia in cache al primo uso
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const res = await fetch(req); if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }
      catch { return new Response('', { status: 503 }); }
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('.apk')) return; // l'app Android si scarica sempre dalla rete, mai dalla cache
  // Pagina: rete se disponibile (per avere gli aggiornamenti), altrimenti cache.
  // Si salva in cache SOLO una pagina valida (risposta 200 dello stesso sito, non reindirizzata):
  // una pagina di errore del server (404, 500, portale Wi-Fi…) non sostituisce mai quella funzionante.
  const fromCache = () => caches.open(VERSION).then(c => c.match('index.html')).then(r => r || caches.match('index.html')).then(r => r || caches.match('./'));
  const good = res => res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(async res => {
      if (good(res) && (res.headers.get('content-type') || '').includes('text/html')) {
        // anche con stato 200 si salva solo se è davvero la pagina dell'app (non una pagina di manutenzione)
        const copy = res.clone();
        e.waitUntil(copy.text().then(html => html.includes('<meta name="app-id" content="agenda-appuntamenti">')
          ? caches.open(VERSION).then(c => c.put('index.html', new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))) : null));
        return res;
      }
      if (res.ok) return res;
      return (await fromCache()) || res; // errore del server: meglio la copia funzionante
    }).catch(() => fromCache().then(r => r || new Response('Agenda non disponibile offline: apri l’app una volta con Internet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))));
    return;
  }
  // Altri file: cache, poi rete (in cache solo risposte valide)
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    if (good(res)) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(req, copy))); }
    return res;
  })));
});
// Tocco sulla notifica: riapre l'app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./#oggi');
  }));
});
