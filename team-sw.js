// Service worker van de team-app.
// Slaat bewust niets op, zodat iedereen altijd de nieuwste versie ziet.
// Wel: pushmeldingen tonen en bij een tik de app openen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { m = { tekst: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.titel || 'Rockville team', {
    body: m.tekst || '',
    icon: '/team-icon-192.png',
    badge: '/team-icon-192.png',
    data: { url: m.url || '/team.html' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/team.html', self.location.origin).href;
  e.waitUntil((async () => {
    const vensters = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of vensters) {
      if (v.url.includes('/team.html')) { await v.focus(); try { await v.navigate(url); } catch (_) {} return; }
    }
    await self.clients.openWindow(url);
  })());
});
