/* eslint-disable */
// 谷仓 PWA service worker
// 策略：
//   - 构建产物（/assets/**）缓存优先（文件名带 hash，可放心长缓存）
//   - HTML 文档网络优先，失败回退离线页
//   - API / uploads 尋终网络优先，不缓存（数据实时性）
//   - 预缓存 manifest + 图标
const CACHE = 'goods-manager-v2';
const PRECACHE = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png', '/offline.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    Promise.all([
      caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
      self.clients.claim(),
    ]),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // 同源静态资源：缓存优先（仅缓存 2xx 响应，避免把反代报错页存进缓存）
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })),
    );
    return;
  }

  // HTML 文档：网络优先，离线回退（绝不返回 null/undefined，避免 Safari 报 Returned response is null）
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    e.respondWith(
      fetch(request).catch(() =>
        caches.match('/offline.html')
          .then((r) => r || caches.match('/'))
          .then((r) => r || new Response(
            '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接失败</title><body style="font-family:sans-serif;text-align:center;padding:48px;background:#fff0f4;color:#d94675"><h1>无法连接到服务器</h1><p>请检查网络或反向代理配置后重试。</p><button onclick="location.reload()">重试</button></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          )),
      ),
    );
    return;
  }

  // API / uploads / 外链：直通网络，不拦截
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
});
