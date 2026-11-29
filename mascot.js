/* TYS — linh vật đi dưới đáy màn hình và phản ứng theo việc học.
 *
 * Đọc characters.json, dựng sprite ở mép dưới, đi qua đi lại, và nghe các sự
 * kiện có sẵn của app: trả lời đúng thì nhảy, sai thì xịu xuống, xong một ván
 * thì ăn mừng. Bấm vào nó để đổi nhân vật (lưu trong localStorage).
 *
 * Tắt hẳn: localStorage.setItem('tys:mascot:off','1') rồi tải lại trang.
 */
(() => {
  'use strict';

  const PICK_KEY = 'tys:mascot';
  const OFF_KEY = 'tys:mascot:off';

  const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };

  if (read(OFF_KEY) === '1') return;
  // Bản desktop đã có con thú đi trên taskbar rồi, không cần linh vật trong cửa sổ
  if (location.hash.indexOf('desktop') >= 0) return;

  let chars = [], cur = null;
  let wrap, el, bubble, panel;
  let x = 40, dir = 1, speed = 0.75;
  let pauseUntil = 0, jump = null, sadUntil = 0, cheers = 0;
  let state = 'idle', fi = 0, ft = 0, last = 0, started = false;

  const FW = 96, FH = 114;                       // mọi nhân vật đều quy về cỡ này

  function css() {
    const s = document.createElement('style');
    s.id = 'tys-mascot-css';
    s.textContent = `
      #tys-mascot-wrap{position:fixed;left:0;right:0;bottom:0;height:${FH + 10}px;
        pointer-events:none;z-index:60;overflow:visible}
      #tys-mascot{position:absolute;bottom:0;width:${FW}px;height:${FH}px;
        background-repeat:no-repeat;image-rendering:pixelated;pointer-events:auto;
        cursor:pointer;transform-origin:50% 100%;
        filter:drop-shadow(0 3px 2px rgba(0,0,0,.25))}
      #tys-bubble{position:absolute;bottom:${FH - 6}px;pointer-events:none;
        background:#fff;border:2px solid #3a2a22;border-radius:10px;padding:3px 9px;
        font:600 13px/1.3 system-ui,sans-serif;color:#3a2a22;white-space:nowrap;
        opacity:0;transition:opacity .18s;transform:translateX(-50%)}
      #tys-bubble.on{opacity:1}
      #tys-pick{position:fixed;right:14px;bottom:${FH + 14}px;z-index:61;
        background:#fffdf8;border:2px solid #e3d9c8;border-radius:12px;padding:10px;
        box-shadow:0 8px 22px rgba(80,64,40,.2);display:none;max-width:260px}
      #tys-pick.on{display:block}
      #tys-pick h4{margin:0 0 8px;font:600 13px system-ui,sans-serif;color:#44382e}
      #tys-pick .r{display:flex;flex-wrap:wrap;gap:6px}
      #tys-pick button{font:13px system-ui,sans-serif;padding:6px 10px;border-radius:8px;
        border:2px solid #d8c9ae;background:#fff;color:#44382e;cursor:pointer}
      #tys-pick button.on{background:#44382e;color:#fff;border-color:#44382e}
      @media (max-width:640px){ #tys-mascot-wrap{transform:scale(.62);transform-origin:left bottom} }
      @media (prefers-reduced-motion:reduce){ #tys-mascot-wrap{display:none} }
    `;
    document.head.appendChild(s);
  }

  function build() {
    wrap = document.createElement('div');
    wrap.id = 'tys-mascot-wrap';
    el = document.createElement('div');
    el.id = 'tys-mascot';
    bubble = document.createElement('div');
    bubble.id = 'tys-bubble';
    wrap.append(bubble, el);
    document.body.appendChild(wrap);

    panel = document.createElement('div');
    panel.id = 'tys-pick';
    document.body.appendChild(panel);

    el.addEventListener('click', () => panel.classList.toggle('on'));
    document.addEventListener('click', e => {
      if (!panel.contains(e.target) && e.target !== el) panel.classList.remove('on');
    });
  }

  function renderPanel() {
    panel.innerHTML = '<h4>Chọn bạn đồng hành</h4>';
    const row = document.createElement('div');
    row.className = 'r';
    chars.forEach(c => {
      const b = document.createElement('button');
      b.textContent = c.name;
      if (cur && c.id === cur.id) b.className = 'on';
      b.onclick = () => { pick(c.id); renderPanel(); say(c.name + ' đây!'); };
      row.appendChild(b);
    });
    panel.appendChild(row);
    const off = document.createElement('button');
    off.textContent = 'Ẩn linh vật';
    off.style.marginTop = '8px';
    off.onclick = () => { write(OFF_KEY, '1'); wrap.remove(); panel.remove(); };
    panel.appendChild(off);
  }

  function apply(c) {
    cur = c;
    const scale = c.scale || 1;
    const w = c.frameW * scale, h = c.frameH * scale;
    el.style.backgroundImage = `url('${c.sheet}')`;
    el.style.backgroundSize = `${(c.frames || 14) * w}px ${h}px`;
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    frame(0);
  }

  const pick = id => {
    const c = chars.find(x => x.id === id);
    if (c) { write(PICK_KEY, id); apply(c); }
  };

  function frame(n) {
    const w = cur.frameW * (cur.scale || 1);
    el.style.backgroundPosition = `${-n * w}px 0`;
  }

  let bubbleTimer = null;
  function say(text) {
    bubble.textContent = text;
    bubble.style.left = (x + FW / 2) + 'px';
    bubble.classList.add('on');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove('on'), 1800);
  }

  const now = () => performance.now();
  const doJump = () => { if (!jump) jump = { start: now(), dur: 500 }; };

  function cheer() { doJump(); }
  function sad() { sadUntil = now() + 900; pauseUntil = now() + 900; }
  function party(msg) { cheers = 3; pauseUntil = 0; if (msg) say(msg); }

  function tick(t) {
    const dt = Math.min(100, t - last); last = t;
    const maxX = Math.max(0, window.innerWidth - FW);

    if (cheers && !jump) { doJump(); cheers--; }

    const moving = t > pauseUntil && !jump;
    if (moving) {
      x += dir * speed;
      if (x <= 0) { x = 0; dir = 1; }
      if (x >= maxX) { x = maxX; dir = -1; }
      if (Math.random() < 0.0012) doJump();
      if (Math.random() < 0.0012) pauseUntil = t + 1800 + Math.random() * 3000;
    }
    if (x > maxX) x = maxX;
    el.style.left = x + 'px';
    el.style.transform = `scaleX(${dir})`;

    const a = cur.anim || {};
    if (jump) {
      const p = (t - jump.start) / jump.dur;
      if (p >= 1) { jump = null; el.style.marginBottom = '0px'; }
      else {
        el.style.marginBottom = `${34 * Math.sin(p * Math.PI)}px`;
        const f = (a.jump && a.jump.frames) || [0];
        frame(f[Math.min(f.length - 1, p < 0.12 ? 0 : p < 0.45 ? 1 : p < 0.8 ? 2 : 3)]);
      }
    } else if (t < sadUntil) {
      const f = (a.jump && a.jump.frames) || [0];
      frame(f[0]);                                  // khung thu người = dáng xịu
    } else {
      const want = moving && a.walk ? 'walk' : 'idle';
      if (want !== state) { state = want; fi = 0; ft = 0; }
      const set = a[state] || a.idle;
      if (set) {
        ft += dt;
        const step = 1000 / (set.fps || 3);
        while (ft >= step) { ft -= step; fi = (fi + 1) % set.frames.length; }
        frame(set.frames[fi]);
      }
    }
    requestAnimationFrame(tick);
  }

  /** Nghe các sự kiện có sẵn của app học từ vựng. */
  function hook(tries) {
    const VS = window.VS || window.VocaStudio;
    if (!VS || typeof VS.on !== 'function') {
      if (tries > 0) setTimeout(() => hook(tries - 1), 600);
      return;
    }
    VS.on('answer', d => { if (d && d.correct) cheer(); else sad(); });
    VS.on('gameEnd', d => {
      const ok = d && d.total ? Math.round((d.correct / d.total) * 100) : 0;
      party(ok >= 80 ? 'Giỏi quá!' : ok >= 50 ? 'Cố thêm nào!' : 'Mai làm lại nhé');
    });
    VS.on('gameStart', () => say('Bắt đầu thôi!'));
  }

  async function init() {
    if (started) return;
    started = true;
    try {
      const res = await fetch('characters.json');
      chars = (await res.json()).characters.filter(c => c.sheet);
    } catch (err) {
      console.warn('[TYS] không đọc được characters.json:', err);
      return;
    }
    if (!chars.length) return;

    css(); build(); renderPanel();
    apply(chars.find(c => c.id === read(PICK_KEY)) || chars[0]);
    renderPanel();
    x = Math.random() * Math.max(1, window.innerWidth - FW);
    last = now();
    requestAnimationFrame(tick);
    hook(40);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
