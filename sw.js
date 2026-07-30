/**
 * Service Worker بسيط: يخزّن ملفات اللعبة الثابتة (HTML/CSS/JS/أيقونات)
 * ليتيح فتح اللعبة وتشغيل أوضاع التدريب/الذكاء الاصطناعي/محلي حتى بدون إنترنت
 * بعد أول تحميل. أوضاع الأونلاين تبقى تحتاج اتصالًا فعليًا بالسيرفر بالطبع.
 */
const CACHE_NAME = 'turbo-clash-v2';
const ASSETS = [
  '/', '/index.html', '/manifest.json',
  '/style.css',
  '/app.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // لا نتدخل أبدًا في اتصالات Socket.io الحيّة
  if (url.pathname.startsWith('/socket.io/')) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp.ok && event.request.method === 'GET') {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
