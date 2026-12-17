self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (k) {
        return Promise.all(k.map(function (n) { return caches.delete(n); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  const url = e.request.url;
  if (
    e.request.destination === 'audio' ||
    url.includes('saavncdn.com') ||
    url.includes('.mp4') ||
    url.includes('.m4a') ||
    e.request.headers.has('range')
  ) {
    return;
  }
  e.respondWith(
    fetch(e.request).catch(function () {
      return caches.match(e.request).then(function (cached) {
        return cached || Response.error();
      });
    })
  );
});
