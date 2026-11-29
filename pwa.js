/* TYS — đăng ký service worker, tải trước âm thanh, tự dò bản mới.
 *
 * Mặc định: sau khi mở app 5 giây, nếu máy không bật "tiết kiệm dữ liệu",
 * 36 MB file phát âm sẽ được tải ngầm từng ít một. Xong lần đó là dùng offline
 * được hoàn toàn. Trên iPhone phải mở app từ icon ngoài màn hình chính và GIỮ
 * MÀN HÌNH SÁNG trong lúc tải — khoá máy là việc tải dừng giữa chừng.
 *
 * Điều khiển bằng tay (Console trình duyệt):
 *   VocaPWA.status()           // đã lưu được bao nhiêu file
 *   VocaPWA.prefetchAudio()    // tải ngay
 *   VocaPWA.disablePrefetch()  // tắt, chỉ lưu âm nào vừa nghe
 */
(() => {
  'use strict';

  const PREFETCH_FLAG = 'tys:prefetch';
  const UPDATE_FLAG = 'tys:last-update-check';
  const CONCURRENCY = 3;
  const DELAY_MS = 5000;
  const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;

  let running = false;

  const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };

  const cacheNamed = async prefix => {
    if (!('caches' in window)) return null;
    const name = (await caches.keys()).find(n => n.startsWith(prefix));
    return name ? caches.open(name) : null;
  };

  async function audioList() {
    const res = await fetch('./audio-list.json');
    if (!res.ok) throw new Error('không đọc được audio-list.json');
    return res.json();
  }

  /** Đếm thật trong cache, không tin cờ trong localStorage — iOS có thể dọn
   *  cache mà localStorage vẫn còn nguyên. */
  async function cachedCount() {
    const cache = await cacheNamed('tys-audio-');
    if (!cache) return 0;
    return (await cache.keys()).length;
  }

  async function status() {
    if (!('caches' in window)) return 'trình duyệt không hỗ trợ Cache API';
    const list = await audioList().catch(() => []);
    return { đã_lưu: await cachedCount(), tổng: list.length };
  }

  async function prefetchAudio({ force = false } = {}) {
    if (running) return 'đang chạy';
    running = true;
    try {
      const list = await audioList();
      if (!force && (await cachedCount()) >= list.length) return 'đã có sẵn';

      let done = 0, failed = 0, index = 0;
      const worker = async () => {
        while (index < list.length) {
          const url = list[index++];
          try {
            const res = await fetch(url);
            if (!res.ok) failed++;
            else await res.arrayBuffer(); // đọc hết body để kết nối được giải phóng
          } catch {
            failed++;
          }
          done++;
          if (done % 200 === 0 || done === list.length) {
            console.info(`[TYS] đã lưu offline ${done}/${list.length} file âm thanh`);
          }
          window.dispatchEvent(new CustomEvent('tys:audio-progress', {
            detail: { done, total: list.length, failed },
          }));
        }
      };

      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      console.info(`[TYS] tải trước xong: ${list.length - failed}/${list.length} file.`);
      return { total: list.length, failed };
    } finally {
      running = false;
    }
  }

  const disablePrefetch = () => { write(PREFETCH_FLAG, 'off'); return 'đã tắt tải trước'; };
  const enablePrefetch = () => { write(PREFETCH_FLAG, 'on'); return 'đã bật tải trước'; };

  /** Phòng khi người sửa app quên tăng SHELL_VERSION trong sw.js: mỗi ngày
   *  so ETag của index.html trên máy chủ với bản đang lưu, khác thì nạp lại. */
  async function refreshShell() {
    const last = Number(read(UPDATE_FLAG) || 0);
    if (Date.now() - last < UPDATE_EVERY_MS) return;
    write(UPDATE_FLAG, String(Date.now()));

    const cache = await cacheNamed('tys-shell-');
    if (!cache) return;
    const current = await cache.match('./index.html');
    if (!current) return;

    const stamp = r => r.headers.get('etag') || r.headers.get('last-modified') || '';
    try {
      const head = await fetch('./index.html', { method: 'HEAD', cache: 'no-cache' });
      if (!head.ok || !stamp(head) || stamp(head) === stamp(current)) return;
      const fresh = await fetch('./index.html', { cache: 'reload' });
      if (!fresh.ok) return;
      await cache.put('./index.html', fresh);
      console.info('[TYS] đã tải bản app mới — lần mở sau sẽ dùng bản này.');
    } catch { /* không có mạng, để lần sau */ }
  }

  window.VocaPWA = { prefetchAudio, status, disablePrefetch, enablePrefetch, refreshShell };

  if (!('serviceWorker' in navigator)) {
    console.info('[TYS] trình duyệt không hỗ trợ service worker — app vẫn chạy nhưng cần mạng.');
    return;
  }

  window.addEventListener('load', async () => {
    let reg;
    try {
      reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
    } catch (err) {
      console.warn('[TYS] không đăng ký được service worker:', err);
      return;
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        reg.update().catch(() => {});
        refreshShell();
      }
    });
    refreshShell();

    if (read(PREFETCH_FLAG) === 'off') return;
    if (navigator.connection && navigator.connection.saveData) {
      console.info('[TYS] máy đang tiết kiệm dữ liệu — bỏ qua tải trước. Gọi VocaPWA.prefetchAudio() nếu muốn.');
      return;
    }

    // Chỉ tải trước khi service worker đã điều khiển trang, nếu không
    // request sẽ ra thẳng mạng mà không được lưu lại.
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => {
        const done = () => resolve();
        navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
        setTimeout(done, 8000);
      });
    }
    if (!navigator.serviceWorker.controller) return;

    setTimeout(() => {
      prefetchAudio().catch(err => console.warn('[TYS] tải trước lỗi:', err));
    }, DELAY_MS);
  });
})();
