/* TYS — bật/tắt thông báo nhắc học.
 *
 * Trên iPhone chỉ chạy khi app đã được Thêm vào MH chính (iOS 16.4 trở lên);
 * mở trong tab Safari thì iOS không cho đăng ký thông báo.
 */
(() => {
  'use strict';

  const VAPID_PUBLIC = 'BLUYuuNWmWHDzkxvuzmsnpyQBsO56xmhlMhWw2bCKkkx7FJVdnDRV70u24cQatptRlQHbyyhUkLZlntL0me8jTM';
  const KEY = 'vocastudio.syncKey';
  const HOUR_KEY = 'tys.nhacHoc.gio';

  const read = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } };
  // Máy chủ thông báo ở Netlify; giao diện có thể nằm nơi khác.
  const base = () => (location.hostname === 'tys-hoc-tu-vung.netlify.app' ? '' : 'https://tys-hoc-tu-vung.netlify.app');

  const api = async (body) => {
    const r = await fetch(base() + '/api/push', { method: 'POST', body: JSON.stringify({ ...body, key: read(KEY) }) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  };

  function keyBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  const standalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const iOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent);

  let btn;
  const paint = (on) => {
    if (!btn) return;
    btn.textContent = on ? '🔔' : '🔕';
    btn.title = on ? 'Đang bật nhắc học. Bấm để chỉnh.' : 'Bấm để bật nhắc học';
  };

  async function enable(hour) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('Trình duyệt này không hỗ trợ thông báo đẩy.');
    }
    if (iOS() && !standalone()) {
      throw new Error('Trên iPhone phải Thêm vào MH chính rồi mở app từ icon, mới bật được thông báo.');
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Bạn chưa cho phép hiện thông báo.');

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(VAPID_PUBLIC),
      });
    }
    await api({ action: 'subscribe', sub: sub.toJSON(), hour });
    write(HOUR_KEY, String(hour));
    paint(true);
  }

  async function disable() {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
    } catch { /* vẫn gỡ ở máy chủ */ }
    await api({ action: 'unsubscribe' });
    paint(false);
  }

  function open() {
    if (!read(KEY)) {
      toast('Hãy đăng nhập trước (nút ☁️ bên dưới), rồi bật nhắc học.', 'error');
      return;
    }
    const gio = Number(read(HOUR_KEY) || 20);
    const chon = Array.from({ length: 24 }, (_, h) =>
      `<option value="${h}"${h === gio ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('');

    const m = vmodal({
      title: 'Nhắc học hằng ngày', size: 'sm',
      body: `<div class="vstack" style="gap:14px">
        <div class="fs-sm">Mỗi ngày đúng giờ bạn chọn, nếu có từ đến hạn ôn thì con thú sẽ nhắc bạn.
          Không có từ nào đến hạn thì nó im lặng.</div>
        <label class="vstack" style="gap:4px">
          <span class="fs-sm muted">Giờ nhắc (giờ Việt Nam)</span>
          <select class="input" data-gio>${chon}</select>
        </label>
        <div data-msg class="fs-sm" style="min-height:20px;color:var(--bad)"></div>
        <button class="btn primary big" data-tys-on type="button">Bật nhắc học</button>
        <button class="btn" data-tys-try type="button">Gửi thử một thông báo</button>
        <button class="btn" data-tys-off type="button">Tắt nhắc học</button>
      </div>`,
    });

    const msg = m.el.querySelector('[data-msg]');
    const sel = m.el.querySelector('[data-gio]');

    m.el.querySelector('[data-tys-on]').onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; msg.style.color = 'var(--bad)'; msg.textContent = '';
      try {
        await enable(Number(sel.value));
        m.close();
        toast('Đã bật nhắc học lúc ' + String(sel.value).padStart(2, '0') + ':00.');
      } catch (err) {
        msg.textContent = err.message;
      } finally {
        b.disabled = false;
      }
    };

    m.el.querySelector('[data-tys-try]').onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; msg.style.color = 'var(--bad)'; msg.textContent = '';
      try {
        await api({ action: 'test' });
        msg.style.color = 'var(--ok)';
        msg.textContent = 'Đã gửi. Thông báo sẽ hiện trong vài giây.';
      } catch (err) {
        msg.textContent = err.message;
      } finally {
        b.disabled = false;
      }
    };

    m.el.querySelector('[data-tys-off]').onclick = async () => {
      try { await disable(); m.close(); toast('Đã tắt nhắc học.'); }
      catch (err) { msg.textContent = err.message; }
    };
  }

  function mount() {
    btn = document.createElement('button');
    btn.style.cssText =
      'position:fixed;right:12px;bottom:calc(60px + env(safe-area-inset-bottom));z-index:9000;' +
      'width:40px;height:40px;border-radius:50%;border:2px solid var(--border);background:var(--surface);' +
      'font-size:18px;line-height:1;cursor:pointer;box-shadow:var(--shadow)';
    btn.onclick = open;
    paint(false);
    document.body.appendChild(btn);

    if (read(KEY)) {
      api({ action: 'status' }).then(j => paint(j.on)).catch(() => {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
