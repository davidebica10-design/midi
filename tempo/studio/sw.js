// Cache di tempo studio per l'uso offline. Aggiorna VERSION a ogni rilascio e aggiungi qui i file nuovi.
const VERSION = 'tempo-studio-v13';
const SHELL = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/figma/punto.svg', 'icons/figma/croce.svg', 'icons/figma/fab-arancio.svg', 'icons/figma/fab-scuro.svg', 'icons/figma/linguetta.svg', 'fonts/ibm-plex-mono-latin-400-normal.woff2', 'fonts/ibm-plex-mono-latin-500-normal.woff2',
  'js/app.js', 'js/store.js', 'js/chat.js', 'js/share.js', 'js/hash.js', 'js/audio.js', 'js/ai.js', 'js/covers.js', 'js/copy.js', 'js/util.js', 'js/icons.js', 'js/plan.js', 'js/board.js', 'js/cards.js', 'js/people.js', 'js/layout.js', 'js/habits.js', 'js/orari.js', 'js/intake.js', '../js/parse.js', '../js/scheduler.js', '../js/learn.js', '../js/squircle.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('tempo-studio-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Rete prima (aggiornamenti subito), cache se offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
