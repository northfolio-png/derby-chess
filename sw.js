// Keeps a copy of the game on the phone so it works offline. Change VERSION whenever any file changes.
// An update downloads in the background and takes over the next time the game is opened from closed.
// (Do not add skipWaiting: swapping files while a page is loading leaves it half drawn.)
const VERSION = 'derby-5';
const FILES = ['./', 'index.html', 'style.css', 'engine.js', 'pieces.js', 'app.js', 'worker.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('derby-') && k !== VERSION).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).catch(() => null).then(r => r || fetch(e.request)));
});
