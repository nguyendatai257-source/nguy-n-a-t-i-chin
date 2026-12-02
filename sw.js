/* TYS — service worker.
 *
 * App chạy hoàn toàn offline nên chiến lược là "cache trước, mạng sau":
 *   - shell (index.html, pwa.js, ảnh, icon…) -> cache SHELL
 *   - file phát âm trong audio/              -> cache AUDIO (giữ nguyên khi nâng cấp app)
 *
 * KHI SỬA APP: đổi SHELL_VERSION bên dưới (ví dụ '1' -> '2'). Nếu quên,
 * pwa.js vẫn có cơ chế tự dò bản mới mỗi ngày, nhưng đổi version vẫn là cách
 * chắc chắn nhất.
 * Chỉ đổi AUDIO_VERSION khi thay file trong thư mục audio/.
 */
const SHELL_VERSION = '33';
const AUDIO_VERSION = '1';

const SHELL_CACHE = `tys-shell-v${SHELL_VERSION}`;
const AUDIO_CACHE = `tys-audio-v${AUDIO_VERSION}`;

// Thiếu một trong các file này thì app coi như hỏng -> để lần cài đặt thất bại,
// service worker cũ vẫn tiếp tục phục vụ.
const CRITICAL = ['./index.html', './pwa.js', './auth.js', './notify.js'];
const OPTIONAL = [
  './mascot.js',
  './characters.json',
  './grammar.json',
  './dethi.json',
  './characters/hamster/sheet.png',
  './characters/meo/sheet.png',
  './characters/tho/sheet.png',
  './characters/gautruc/sheet.png',
  './characters/cao/sheet.png',
  './manifest.webmanifest',
  './audio-list.json',
  './apple-touch-icon.png',
  './img/grand.png',
  './img/daily.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-32.png',
  './icons/notif.png',
  './icons/badge.png',
];

/* Response đi qua redirect không dùng lại được cho điều hướng
 * (Chrome báo ERR_FAILED). Dựng lại một response "sạch" trước khi lưu. */
async function storable(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

async function precache(cache, url) {
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  await cache.put(url, await storable(res));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    for (const url of CRITICAL) await precache(cache, url); // lỗi -> install fail, có chủ ý
    await Promise.all(OPTIONAL.map(url =>
      precache(cache, url).catch(err => console.warn('[sw] bỏ qua', url, err))
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, AUDIO_CACHE]);
    for (const name of await caches.keys()) {
      if (name.startsWith('tys-') && !keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return; // YouTube, CDN… để trình duyệt tự lo

  // Video khung nổi: để trình duyệt tự lo. Safari xin từng đoạn bằng Range,
  // mà đi qua cache rồi trả nguyên bài 200 là video không chạy.
  if (url.pathname.includes('/float/')) return;

  if (url.pathname.includes('/audio/')) {
    event.respondWith(audio(req, url));
  } else if (req.mode === 'navigate') {
    event.respondWith(navigate(req));
  } else {
    event.respondWith(shell(req));
  }
});

/* Safari phát media bằng request có header Range. Response 206 không lưu cache
 * được, nên luôn lấy/giữ nguyên file đầy đủ rồi tự cắt đoạn trả về. */
async function audio(req, url) {
  const cache = await caches.open(AUDIO_CACHE);
  const key = url.origin + url.pathname;
  let res = await cache.match(key);

  if (!res) {
    try {
      const net = await fetch(key); // không kèm Range -> luôn là 200 đầy đủ
      if (net && net.ok) {
        const clean = await storable(net);
        await cache.put(key, clean.clone());
        res = clean;
      } else {
        return net;
      }
    } catch {
      return new Response('', { status: 504, statusText: 'Offline và chưa có trong cache' });
    }
  }

  const range = req.headers.get('range');
  return range ? partial(res, range) : res;
}

async function partial(res, range) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m) return res;
  const buf = await res.clone().arrayBuffer();
  const total = buf.byteLength;

  let start, end;
  if (m[1] === '') {
    const len = m[2] === '' ? total : parseInt(m[2], 10);
    start = Math.max(0, total - len);
    end = total - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? total - 1 : Math.min(parseInt(m[2], 10), total - 1);
  }
  if (!(start >= 0) || start >= total || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }

  const part = buf.slice(start, end + 1);
  return new Response(part, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Length': String(part.byteLength),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
    },
  });
}

async function navigate(req) {
  const cache = await caches.open(SHELL_CACHE);
  // Ưu tiên bản shell đã lưu: mọi địa chỉ (kể cả có ?k=…) đều mở được khi offline.
  const hit = (await cache.match('./index.html')) || (await cache.match(req, { ignoreSearch: true }));
  if (hit) return hit;
  try {
    const net = await fetch(req);
    if (net && net.ok) {
      const clean = await storable(net);
      await cache.put('./index.html', clean.clone()); // tự vá nếu lần cài đặt trước lỗi
      return clean;
    }
    return net;
  } catch {
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>VocaStudio</title>' +
      '<p style="font:16px system-ui;padding:24px">Chưa tải xong bản offline. Hãy mở lại khi có mạng một lần nữa.</p>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function shell(req) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') {
      const clean = await storable(res);
      await cache.put(req, clean.clone());
      return clean;
    }
    return res;
  } catch (err) {
    const fallback = await caches.match(req, { ignoreSearch: true });
    if (fallback) return fallback;
    throw err;
  }
}

/* ---------------------------------------------------------------- Thông báo */
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'TYS', {
    body: d.body || '',
    icon: './icons/notif.png',
    badge: './icons/badge.png',
    tag: 'tys-nhac-hoc',
    renotify: true,
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        if ('navigate' in c) await c.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
