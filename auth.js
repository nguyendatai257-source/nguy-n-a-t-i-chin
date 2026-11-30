/* TYS — màn hình đăng nhập cho đồng bộ.
 *
 * App vốn đồng bộ bằng một "mã bí mật" lưu ở localStorage. Ở đây mã đó chính
 * là token đăng nhập, nên toàn bộ logic đẩy/kéo dữ liệu có sẵn chạy nguyên,
 * chỉ thay cách lấy mã: thay vì sinh ngẫu nhiên rồi quét QR, giờ là email và
 * mật khẩu như mọi web khác.
 */
(() => {
  'use strict';

  const KEY = 'vocastudio.syncKey';
  const MAIL = 'tys.email';

  const read = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };
  const drop = k => { try { localStorage.removeItem(k); } catch { /* bỏ qua */ } };

  async function api(body) {
    // Máy chủ tài khoản ở Netlify; giao diện có thể nằm nơi khác.
    const base = location.hostname === 'tys-hoc-tu-vung.netlify.app' ? '' : 'https://tys-hoc-tu-vung.netlify.app';
    const r = await fetch(base + '/api/auth', { method: 'POST', body: JSON.stringify(body) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  }

  function form() {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="vstack" style="gap:14px">
        <div class="seg" role="tablist" style="align-self:center">
          <button class="opt on" data-tab="login" type="button">Đăng nhập</button>
          <button class="opt" data-tab="register" type="button">Tạo tài khoản</button>
        </div>
        <label class="vstack" style="gap:4px">
          <span class="fs-sm muted">Email</span>
          <input class="input" type="email" data-f="email" autocomplete="email" inputmode="email"
                 autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ban@email.com" />
        </label>
        <label class="vstack" style="gap:4px">
          <span class="fs-sm muted">Mật khẩu</span>
          <input class="input" type="password" data-f="password" autocomplete="current-password" placeholder="ít nhất 6 ký tự" />
        </label>
        <div data-msg class="fs-sm" style="min-height:20px;color:var(--bad)"></div>
        <button class="btn primary big" data-tys-submit type="button">Đăng nhập</button>
        <div class="fs-xs muted" style="text-align:center">
          Dữ liệu học của bạn được đồng bộ riêng theo tài khoản này.<br>
          Máy nào đăng nhập cũng có đủ từ vựng và tiến độ.
        </div>
      </div>`;
    return wrap;
  }

  function open() {
    const body = form();
    const m = vmodal({ title: 'Đồng bộ giữa các máy', size: 'sm', body: body.innerHTML });
    const el = m.el;
    const $f = n => el.querySelector(`[data-f="${n}"]`);
    const msg = el.querySelector('[data-msg]');
    const go = el.querySelector('[data-tys-submit]');
    let mode = 'login';

    el.querySelectorAll('[data-tab]').forEach(b => {
      b.onclick = () => {
        mode = b.dataset.tab;
        el.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
        go.textContent = mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản';
        $f('password').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
        msg.textContent = '';
      };
    });

    const submit = async () => {
      msg.style.color = 'var(--bad)';
      msg.textContent = '';
      go.disabled = true;
      const old = go.textContent;
      go.textContent = 'Đang xử lý…';
      try {
        const email = $f('email').value.replace(/\s+/g, '').toLowerCase();
        $f('email').value = email;
        const j = await api({ action: mode, email, password: $f('password').value });
        write(KEY, j.token);
        write(MAIL, j.email);
        msg.style.color = 'var(--ok)';
        msg.textContent = 'Xong. Đang lấy dữ liệu…';
        m.close();
        await Sync.pull(true);
        Sync.status('☁️', 'Đã đồng bộ · ' + j.email);
      } catch (e) {
        msg.textContent = e.message;
      } finally {
        go.disabled = false;
        go.textContent = old;
      }
    };

    go.onclick = submit;
    el.querySelectorAll('input').forEach(i => {
      i.onkeydown = e => { if (e.key === 'Enter') submit(); };
    });
    setTimeout(() => $f('email').focus(), 80);
  }

  function menu() {
    const email = read(MAIL);
    if (!read(KEY)) return open();
    const m = vmodal({
      title: 'Đồng bộ', size: 'sm',
      body: `<div class="vstack" style="gap:12px">
        <div>Đang đăng nhập: <b>${esc(email || 'tài khoản của bạn')}</b></div>
        <button class="btn primary" data-now type="button">Đồng bộ ngay</button>
        <button class="btn" data-day type="button">Đẩy dữ liệu máy này lên</button>
        <div class="fs-xs muted">Dùng khi máy này có dữ liệu đúng mà máy khác chưa thấy.
          Bản trên mạng sẽ bị thay bằng dữ liệu của máy này.</div>
        <button class="btn" data-out type="button">Đăng xuất máy này</button>
        <div class="fs-xs muted">Đăng xuất chỉ gỡ máy này khỏi đồng bộ. Dữ liệu trên máy vẫn còn nguyên.</div>
      </div>`,
    });
    m.el.querySelector('[data-now]').onclick = () => { m.close(); Sync.pull(); };
    m.el.querySelector('[data-day]').onclick = async () => {
      const soTu = (Store.data.words || []).length;
      if (!await confirmDialog(
        `Đẩy ${soTu} từ của máy này lên và ghi đè bản trên mạng?`,
        { ok: 'Đẩy lên', danger: true })) return;
      m.close();
      try { await Sync.push(); toast(`Đã đẩy ${soTu} từ lên. Máy khác bấm Đồng bộ ngay là có.`); }
      catch (e) { toast('Không đẩy được: ' + e.message, 'error'); }
    };
    m.el.querySelector('[data-out]').onclick = async () => {
      const t = read(KEY);
      m.close();
      drop(KEY); drop(MAIL);
      Sync.status('🔗', 'Bấm để đăng nhập đồng bộ');
      api({ action: 'logout', token: t }).catch(() => {});
      toast('Đã đăng xuất máy này.');
    };
  }

  // Thay cách lấy mã: không sinh ngẫu nhiên + QR nữa, mà đăng nhập.
  if (typeof Sync === 'object' && Sync) {
    Sync.link = menu;
    Sync.showQR = menu;
    const email = read(MAIL);
    if (read(KEY) && email) {
      setTimeout(() => Sync.status('☁️', 'Đã đồng bộ · ' + email), 1200);
    }
  }
})();
