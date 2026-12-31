const CACHE = "sudoku-pwa-v16";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./sudoku.js",
  "./generator-worker.js",
  "./photo.js",
  "./photo-grid.js",
  "./photo-ocr.js",
  "./validate-worker.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener("activate", event => {
  // アプリ本体の古いキャッシュだけを削除し、別管理の OCR データは残す。
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("sudoku-pwa-") && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // 画面遷移は保存済みの入口を返し、オフラインでもアプリを起動する。
  if (event.request.mode === "navigate") {
    event.respondWith(caches.match("./index.html").then(cached => cached || fetch(event.request)));
  } else {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
  }
});
