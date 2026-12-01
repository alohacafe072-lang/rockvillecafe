// Minimale service worker: maakt de app installeerbaar op Android.
// Slaat bewust niets op, zodat iedereen altijd de nieuwste versie ziet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
