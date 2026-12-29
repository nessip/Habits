<?php
// Service worker. The version comes from file dates, so uploading new files refreshes the app on the phone by itself.
declare(strict_types=1);
header('Content-Type: text/javascript; charset=utf-8');
header('Cache-Control: no-cache');

$files = array_merge(['index.html', 'manifest.webmanifest', 'manifest.pl.webmanifest'], glob('css/*.css') ?: [], glob('js/*.js') ?: [], glob('fonts/*.woff2') ?: [], glob('img/*.png') ?: []);
$version = '';
foreach ($files as $file) {
    $version .= $file . filemtime($file) . filesize($file);
}
$files[0] = './';
?>
const CACHE = 'habits-<?= substr(md5($version), 0, 12) ?>';
const FILES = <?= json_encode($files, JSON_UNESCAPED_SLASHES) ?>;
const ROOT = new URL('./', self.location).pathname;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('habits-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.php')) return;
  const page = e.request.mode === 'navigate';
  if (page && url.pathname !== ROOT && url.pathname !== ROOT + 'index.html') return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(page ? './' : e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' })
    .then(list => list.length ? list[0].focus() : self.clients.openWindow('./#timer')));
});
