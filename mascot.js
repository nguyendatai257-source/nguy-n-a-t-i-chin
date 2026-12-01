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
  let wrap, el, bubble, panel, board, fab;
  let curWord = null, wordTimer = 0;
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
      #tys-board{position:absolute;bottom:${FH - 18}px;pointer-events:auto;cursor:pointer;
        background:#fffdf3;border:3px solid #7a5230;border-radius:8px;padding:5px 11px 6px;
        box-shadow:0 3px 0 #5d3d23,0 6px 14px rgba(60,40,20,.28);
        font:system-ui,sans-serif;color:#3a2a22;white-space:nowrap;text-align:center;
        transform:translateX(-50%);opacity:0;transition:opacity .2s;display:none}
      #tys-board.on{opacity:1;display:block}
      #tys-board .bz{font-size:19px;font-weight:700;line-height:1.15}
      #tys-board .bp{font-size:12px;color:#8a6a46;line-height:1.3}
      #tys-board .bm{font-size:12.5px;line-height:1.3;max-width:200px;
        overflow:hidden;text-overflow:ellipsis}
      #tys-pick{position:fixed;right:14px;bottom:${FH + 14}px;z-index:61;
        background:#fffdf8;border:2px solid #e3d9c8;border-radius:12px;padding:10px;
        box-shadow:0 8px 22px rgba(80,64,40,.2);display:none;max-width:260px}
      #tys-pick.on{display:block}
      #tys-pick{max-height:70vh;overflow:auto}
      #tys-fab{position:fixed;left:14px;bottom:calc(60px + env(safe-area-inset-bottom));
        z-index:62;width:46px;height:46px;border-radius:50%;border:2px solid #e3d9c8;
        background:#fffdf8;box-shadow:0 6px 16px rgba(80,64,40,.22);cursor:pointer;
        font-size:22px;line-height:1;display:flex;align-items:center;justify-content:center;
        padding:0}
      #tys-fab:active{transform:scale(.94)}
      #tys-pick h4{margin:0 0 8px;font:600 13px system-ui,sans-serif;color:#44382e}
      #tys-pick .r{display:flex;flex-wrap:wrap;gap:6px}
      #tys-pick button{font:13px system-ui,sans-serif;padding:6px 10px;border-radius:8px;
        border:2px solid #d8c9ae;background:#fff;color:#44382e;cursor:pointer}
      #tys-pick button.on{background:#44382e;color:#fff;border-color:#44382e}
      @media (max-width:640px){ #tys-mascot-wrap{transform:scale(.62);transform-origin:left bottom} }
      /* Bật "Giảm chuyển động" thì linh vật đứng yên, chứ KHÔNG biến mất —
         biến mất thì không còn chỗ nào chạm vào để mở bảng điều khiển. */
      @media (prefers-reduced-motion:reduce){ #tys-mascot{transition:none} }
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
    board = document.createElement('div');
    board.id = 'tys-board';
    board.addEventListener('click', e => { e.stopPropagation(); nextWord(); });
    wrap.append(board, bubble, el);
    document.body.appendChild(wrap);

    panel = document.createElement('div');
    panel.id = 'tys-pick';
    document.body.appendChild(panel);

    // Nút cố định: trên điện thoại linh vật nhỏ và khó chạm trúng.
    fab = document.createElement('button');
    fab.id = 'tys-fab';
    fab.type = 'button';
    fab.textContent = '🪧';
    fab.title = 'Bạn đồng hành';
    fab.setAttribute('aria-label', 'Bạn đồng hành');
    document.body.appendChild(fab);
    // prepFloat ngay tại cú chạm mở bảng: lúc bấm "Thả ra màn hình" thì video
    // đã chạy sẵn, chỉ còn một lệnh đồng bộ nên Safari vẫn tính là cử chỉ hợp lệ.
    fab.addEventListener('click', e => {
      e.stopPropagation(); panel.classList.toggle('on');
      if (panel.classList.contains('on')) prepFloat();
    });

    el.addEventListener('click', () => {
      panel.classList.toggle('on');
      if (panel.classList.contains('on')) prepFloat();
    });
    document.addEventListener('click', e => {
      if (!panel.contains(e.target) && e.target !== el && e.target !== fab) panel.classList.remove('on');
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

    // Phần bảng từ: chọn nhắc theo bộ từ, hay theo danh sách mình tự chọn.
    const s = conf();
    const box = document.createElement('div');
    box.style.cssText = 'margin-top:10px;border-top:1px solid #e3d9c8;padding-top:9px';
    const sets = (app() && app().data && app().data.sets) || [];
    box.innerHTML = `<h4 style="margin:0 0 7px">Bảng từ nó cầm</h4>
      <div class="r" style="margin-bottom:7px">
        <button data-bd-mode="set" class="${s.buddyMode === 'pick' ? '' : 'on'}">Theo bộ từ</button>
        <button data-bd-mode="pick" class="${s.buddyMode === 'pick' ? 'on' : ''}">Từ tôi chọn</button>
      </div>
      ${s.buddyMode === 'pick'
        ? `<button data-bd-pick style="width:100%">🪧 Chọn từ (${(s.buddyWordIds || []).length})</button>`
        : `<select data-bd-set style="width:100%;padding:6px;border-radius:8px;border:2px solid #d8c9ae;font:13px system-ui,sans-serif">
             <option value="">Mọi bộ — từ chưa thuộc</option>
             ${sets.map(x => `<option value="${x.id}"${x.id === s.buddySetId ? ' selected' : ''}>${(x.icon || '') + ' ' + x.name}</option>`).join('')}
           </select>`}
      <label style="display:block;margin-top:8px;font:12px system-ui,sans-serif;color:#6b5a48">
        Đổi từ mỗi <b data-bd-out>${Math.min(60, Math.max(1, Number(s.buddyIntervalMin) || 5))}</b> phút
        <input type="range" min="1" max="60" value="${Math.min(60, Math.max(1, Number(s.buddyIntervalMin) || 5))}" data-bd-min style="width:100%">
      </label>
      <div style="margin-top:9px;border-top:1px solid #e3d9c8;padding-top:9px">
        <h4 style="margin:0 0 4px">Ninja chạy trên thanh taskbar</h4>
        <div style="font:12px/1.45 system-ui,sans-serif;color:#6b5a48">
          Mở <b>VocaBuddyPet.exe</b> (thư mục VocaBuddyPet trên Desktop). Nó nhắc đúng bảng từ chọn ở trên.
        </div>
        <div data-bd-desk style="margin-top:6px;font:12px system-ui,sans-serif;color:#6b5a48">${deskText()}</div>
        <button data-bd-desk-now style="width:100%;margin-top:6px">Gửi bảng từ này sang ninja</button>
      </div>`;
    panel.appendChild(box);

    box.querySelectorAll('[data-bd-mode]').forEach(b => {
      b.onclick = () => { saveConf({ buddyMode: b.dataset.bdMode }); startWordCycle(); renderPanel(); };
    });
    const pickBtn = box.querySelector('[data-bd-pick]');
    if (pickBtn) pickBtn.onclick = () => { panel.classList.remove('on'); openPicker(); };
    const setSel = box.querySelector('[data-bd-set]');
    if (setSel) setSel.onchange = e => { saveConf({ buddySetId: e.target.value }); startWordCycle(); };
    const minIn = box.querySelector('[data-bd-min]');
    minIn.oninput = e => { box.querySelector('[data-bd-out]').textContent = e.target.value; };
    minIn.onchange = e => { saveConf({ buddyIntervalMin: Number(e.target.value) }); startWordCycle(); };

    box.querySelector('[data-bd-desk-now]').onclick = () => {
      box.querySelector('[data-bd-desk]').textContent = 'Đang gửi…';
      deskSync();
    };
    deskSync();   // mở bảng ra là biết ngay ninja ngoài taskbar có chạy không

    const noi = document.createElement('button');
    noi.textContent = '📺 Thả ra màn hình';
    noi.title = 'Mở nhân vật trong khung nổi, hiện đè lên các ứng dụng khác';
    noi.style.cssText = 'width:100%;margin-bottom:10px;font-weight:600';
    noi.onclick = openFloat;
    panel.insertBefore(noi, panel.firstChild);   // để ngay trên cùng cho dễ thấy

    const off = document.createElement('button');
    off.textContent = 'Ẩn linh vật';
    off.style.marginTop = '8px';
    off.onclick = () => {
      write(OFF_KEY, '1'); clearInterval(wordTimer);
      wrap.remove(); panel.remove(); if (fab) fab.remove();
    };
    panel.appendChild(off);
  }

  function apply(c) {
    cur = c;
    preloadSheet(c);                               // sẵn sàng cho khung nổi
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
    if (board) board.classList.remove('on');          // một lúc chỉ hiện một thứ
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => { bubble.classList.remove('on'); drawBoard(); }, 1800);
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
    if (board) {                                       // bảng đi theo linh vật
      const bw = board.offsetWidth || 0;
      const half = bw / 2 + 6;
      board.style.left = Math.min(window.innerWidth - half, Math.max(half, x + FW / 2)) + 'px';
    }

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

  /* ---------------------------------------------------------------- bảng từ
   * Linh vật cầm một cái bảng nhỏ ghi từ đang cần nhớ. Danh sách từ lấy từ
   * cài đặt trong dữ liệu app (settings.buddy*), nên nó theo tài khoản sang
   * mọi máy — iPhone cũng có.
   */
  const app = () => window.VS || window.VocaStudio || null;
  const conf = () => { const a = app(); return (a && a.data && a.data.settings) || {}; };

  function saveConf(patch) {
    const a = app(); if (!a || !a.data) return;
    Object.assign(a.data.settings, patch);
    a.data.save();
    deskSync();   // đổi bảng từ ở đây thì ninja ngoài taskbar đổi theo
  }

  /* ---- Ninja ngoài taskbar -------------------------------------------------
   * VocaBuddyPet.exe mở sẵn một server nhỏ ở 127.0.0.1:47321. Đẩy đúng bảng từ
   * đang chọn sang đó, để con ninja ngoài taskbar và linh vật trong app luôn
   * nhắc cùng một bộ từ. Chỉ gửi đi, không đọc gì về.
   */
  const DESK_URL = 'http://127.0.0.1:47321/words';
  let desk = { ok: null, count: 0 };

  function deskLabel() {
    const s = conf(), a = app();
    if (s.buddyMode === 'pick') return 'Từ bạn chọn';
    const sets = (a && a.data && a.data.sets) || [];
    const set = s.buddySetId ? sets.find(x => x.id === s.buddySetId) : null;
    return (set ? set.name : 'Tất cả bộ từ') + ' (từ chưa thuộc)';
  }

  function deskText() {
    if (desk.ok === null) return 'Đang kiểm tra…';
    return desk.ok ? `🟢 Đã kết nối — đang nhắc ${desk.count} từ`
                   : '⚪ Ninja chưa chạy — mở VocaBuddyPet.exe rồi bấm nút dưới';
  }

  async function deskSync() {
    const s = conf();
    const words = pool()
      .map(w => ({ w: w.word || '', p: w.pinyin || '', m: w.meaning || '' }))
      .filter(x => x.w);
    try {
      const r = await fetch(DESK_URL, {
        method: 'POST',
        body: JSON.stringify({
          v: 1,
          interval: Math.min(60, Math.max(1, Number(s.buddyIntervalMin) || 5)),
          set: deskLabel(),
          words,
        }),
      });
      const j = await r.json();
      desk = { ok: !!j.ok, count: j.count || 0 };
    } catch { desk = { ok: false, count: 0 }; }
    const txt = deskText();
    const out = panel && panel.querySelector('[data-bd-desk]');
    if (out) out.textContent = txt;
    const st = document.getElementById('st-buddy-desk');   // bảng trong trang Cài đặt
    if (st) st.textContent = txt;
  }

  /* ---- Ảnh nhân vật do người dùng tự tải lên ------------------------------
   * Dựng thành một "nhân vật" như mọi nhân vật trong characters.json, nên mọi
   * phần còn lại (đi, nhảy, khung nổi) chạy y nguyên, không phải sửa gì thêm.
   */
  const CUSTOM_ID = 'anh-cua-toi';

  function buildCustom(dataUrl, frames, done) {
    const img = new Image();
    img.onload = () => {
      const n = Math.max(1, Math.min(12, Number(frames) || 4));
      const c = {
        id: CUSTOM_ID, name: 'Ảnh của tôi', sheet: dataUrl,
        frameW: Math.round(img.width / n), frameH: img.height, frames: n, scale: 1,
      };
      chars = chars.filter(x => x.id !== CUSTOM_ID).concat([c]);
      done(c);
    };
    img.onerror = () => done(null);
    img.src = dataUrl;
  }

  function setSpriteFile(file, cb) {
    const fr = new FileReader();
    fr.onerror = () => { keu('Không đọc được ảnh này'); cb && cb(false); };
    fr.onload = () => {
      const url = String(fr.result);
      buildCustom(url, conf().buddyFrames || 4, c => {
        if (!c) { keu('Không đọc được ảnh này'); cb && cb(false); return; }
        saveConf({ buddySprite: url });
        write(PICK_KEY, CUSTOM_ID);
        apply(c);
        if (panel) renderPanel();
        cb && cb(true);
      });
    };
    fr.readAsDataURL(file);
  }

  function clearSprite() {
    saveConf({ buddySprite: null });
    chars = chars.filter(x => x.id !== CUSTOM_ID);
    const c = chars[0];
    if (c) { write(PICK_KEY, c.id); apply(c); }
    if (panel) renderPanel();
  }

  function setFrames(n) {
    const f = Math.max(1, Math.min(12, Number(n) || 4));
    saveConf({ buddyFrames: f });
    const url = conf().buddySprite;
    if (url) buildCustom(url, f, c => { if (c && cur && cur.id === CUSTOM_ID) apply(c); });
  }

  /** Mở lại app mà trước đó đang dùng ảnh riêng thì dựng lại ảnh đó. */
  function restoreCustom() {
    const url = conf().buddySprite;
    if (!url || chars.some(c => c.id === CUSTOM_ID)) return;
    buildCustom(url, conf().buddyFrames || 4, c => {
      if (c && read(PICK_KEY) === CUSTOM_ID) apply(c);
      if (panel) renderPanel();
    });
  }

  const floating = () => !!document.pictureInPictureElement ||
    !!(fVid && fVid.webkitPresentationMode === 'picture-in-picture');

  function floatOff() {
    try {
      if (document.pictureInPictureElement) document.exitPictureInPicture();
      else if (fVid && fVid.webkitSetPresentationMode) fVid.webkitSetPresentationMode('inline');
    } catch (err) { console.warn('[TYS] không đóng được khung nổi:', err); }
  }

  /** Những từ linh vật được phép nhắc, theo chế độ người dùng chọn. */
  function pool() {
    const a = app(); if (!a || !a.data) return [];
    const s = conf(), ws = a.data.words || [];
    if (s.buddyMode === 'pick') {
      const ids = new Set(s.buddyWordIds || []);
      return ws.filter(w => ids.has(w.id) && !w.suspended);
    }
    return ws.filter(w => !w.suspended && !w.learned &&
      (!s.buddySetId || w.setId === s.buddySetId));
  }

  function drawBoard() {
    if (!board) return;
    if (!curWord) { board.classList.remove('on'); return; }
    const e = s => String(s == null ? '' : s).replace(/[&<>"]/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    board.innerHTML = `<div class="bz">${e(curWord.word)}</div>` +
      (curWord.pinyin && !conf().hidePinyin ? `<div class="bp">${e(curWord.pinyin)}</div>` : '') +
      `<div class="bm">${e(curWord.meaning)}</div>`;
    board.classList.add('on');
  }

  /** Đổi sang một từ khác trong danh sách; cố tránh lặp lại từ vừa hiện. */
  function nextWord() {
    const list = pool();
    if (!list.length) { curWord = null; drawBoard(); return; }
    let w = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && curWord && w.id === curWord.id)
      w = list[(list.indexOf(w) + 1) % list.length];
    curWord = w;
    drawBoard();
    doJump();
  }

  function startWordCycle() {
    clearInterval(wordTimer);
    nextWord();
    const phut = Math.min(60, Math.max(1, Number(conf().buddyIntervalMin) || 5));
    wordTimer = setInterval(nextWord, phut * 60000);
  }

  /** Hộp chọn từ. Dùng hộp thoại sẵn có của app nên trông đồng bộ với phần còn lại. */
  function openPicker() {
    const a = app();
    if (!a || !a.ui || !a.ui.modal) return;
    const esc = a.ui.esc || (s => String(s));
    const words = a.data.words || [], sets = a.data.sets || [];
    const sel = new Set(conf().buddyWordIds || []);
    const f = { set: conf().buddySetId || '', q: '', onlyNew: false };
    const LIMIT = 400;
    const bo = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    const list = () => words.filter(w => {
      if (w.suspended) return false;
      if (f.set && w.setId !== f.set) return false;
      if (f.onlyNew && w.learned) return false;
      if (f.q) {
        const q = bo(f.q);
        if (!(w.word || '').includes(f.q) &&
            !bo(w.pinyin || '').includes(q) &&
            !bo(w.meaning || '').includes(q)) return false;
      }
      return true;
    });

    const body = `<div class="vstack" style="gap:10px">
      <div class="row gap wrap" style="gap:8px">
        <select class="vinput" data-pk-set style="max-width:200px"><option value="">Mọi bộ từ</option>${
          sets.map(s => `<option value="${esc(s.id)}"${s.id === f.set ? ' selected' : ''}>${esc(s.icon || '')} ${esc(s.name)}</option>`).join('')}</select>
        <input class="vinput" data-pk-q placeholder="Tìm Hán tự, pinyin hoặc nghĩa" style="flex:1;min-width:160px">
        <label class="small" style="display:flex;align-items:center;gap:6px">
          <input type="checkbox" data-pk-new> Chỉ từ chưa thuộc</label>
      </div>
      <div class="row gap wrap" style="gap:8px;align-items:center">
        <button class="btn sm" data-pk-all>Chọn hết đang hiện</button>
        <button class="btn sm" data-pk-none>Bỏ chọn đang hiện</button>
        <button class="btn sm" data-pk-clear>Xoá hết lựa chọn</button>
        <span class="small muted" data-pk-count></span>
      </div>
      <div data-pk-list style="max-height:46vh;overflow:auto;border:1px solid var(--line,#e3d9c8);border-radius:10px;padding:6px"></div>
    </div>`;

    a.ui.modal({
      title: '🪧 Chọn từ cho bạn đồng hành nhắc',
      body, wide: true,
      actions: [
        { label: 'Thôi' },
        {
          label: 'Lưu', primary: true, onClick: () => {
            saveConf({ buddyWordIds: [...sel], buddyMode: 'pick' });
            startWordCycle(); renderPanel();
            a.ui.toast(`Bạn đồng hành sẽ nhắc ${sel.size} từ`, 'success');
          }
        }
      ],
      onOpen(bodyEl) {
        const $ = s => bodyEl.querySelector(s);
        const listEl = $('[data-pk-list]');
        function draw() {
          const rows = list();
          $('[data-pk-count]').textContent = `Đã chọn ${sel.size} từ`;
          listEl.innerHTML = rows.slice(0, LIMIT).map(w =>
            `<label style="display:flex;gap:8px;align-items:center;padding:4px 2px">
               <input type="checkbox" data-pk-id="${esc(w.id)}"${sel.has(w.id) ? ' checked' : ''}>
               <b style="min-width:70px">${esc(w.word)}</b>
               <span class="small muted" style="min-width:90px">${esc(w.pinyin || '')}</span>
               <span class="small">${esc(w.meaning || '')}</span>
             </label>`).join('') +
            (rows.length > LIMIT ? `<div class="small muted" style="padding:6px">Còn ${rows.length - LIMIT} từ nữa — lọc hẹp lại để thấy hết.</div>` : '') +
            (rows.length ? '' : '<div class="small muted" style="padding:6px">Không có từ nào khớp.</div>');
        }
        $('[data-pk-set]').onchange = e => { f.set = e.target.value; draw(); };
        $('[data-pk-q]').oninput = e => { f.q = e.target.value.trim(); draw(); };
        $('[data-pk-new]').onchange = e => { f.onlyNew = e.target.checked; draw(); };
        $('[data-pk-all]').onclick = () => { list().slice(0, LIMIT).forEach(w => sel.add(w.id)); draw(); };
        $('[data-pk-none]').onclick = () => { list().slice(0, LIMIT).forEach(w => sel.delete(w.id)); draw(); };
        $('[data-pk-clear]').onclick = () => { sel.clear(); draw(); };
        listEl.addEventListener('change', e => {
          const id = e.target.dataset && e.target.dataset.pkId;
          if (!id) return;
          e.target.checked ? sel.add(id) : sel.delete(id);
          $('[data-pk-count]').textContent = `Đã chọn ${sel.size} từ`;
        });
        draw();
      }
    });
  }

  /* ------------------------------------------------ cửa sổ nổi (thử nghiệm)
   * iPhone không cho ứng dụng vẽ đè lên màn hình hay lên app khác. Thứ duy
   * nhất nổi được trên mọi ứng dụng là khung video Picture-in-Picture. Nên ta
   * vẽ nhân vật + bảng từ vào một canvas, biến canvas thành luồng video, rồi
   * đẩy luồng đó vào khung PiP. Chrome máy tính có API riêng gọn hơn, nhưng
   * đường canvas→video là đường duy nhất Safari iOS đi được.
   */
  let fCv = null, fVid = null, fRaf = 0, sheetImg = null, fFi = 0, fFt = 0, fLast = 0;
  const FLOAT_MP4 = 'float/ninja.mp4';   // video dựng sẵn cho iPhone

  function preloadSheet(c) {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => { sheetImg = im; };
    im.onerror = () => { sheetImg = null; };
    im.src = c.sheet;
  }

  function cut(g, text, max) {
    let s = String(text || '');
    while (s && g.measureText(s).width > max) s = s.slice(0, -1);
    return s === String(text || '') ? s : s.slice(0, -1) + '…';
  }

  function drawFloat(t) {
    fRaf = requestAnimationFrame(drawFloat);
    const g = fCv.getContext('2d'), W = fCv.width, H = fCv.height;
    g.fillStyle = '#fffdf3';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#7a5230'; g.lineWidth = 8;
    g.strokeRect(4, 4, W - 8, H - 8);

    let x0 = 24;
    if (sheetImg && cur) {
      const a = cur.anim || {}, set = a.walk || a.idle;
      const dt = Math.min(100, t - fLast); fLast = t;
      if (set) {
        fFt += dt;
        const step = 1000 / (set.fps || 3);
        while (fFt >= step) { fFt -= step; fFi = (fFi + 1) % set.frames.length; }
        const f = set.frames[fFi];
        const dh = H - 48, dw = cur.frameW / cur.frameH * dh;
        g.imageSmoothingEnabled = false;
        g.drawImage(sheetImg, f * cur.frameW, 0, cur.frameW, cur.frameH, 18, 24, dw, dh);
        x0 = 18 + dw + 16;
      }
    }

    g.textBaseline = 'top';
    const rong = W - x0 - 18;
    if (curWord) {
      g.fillStyle = '#3a2a22'; g.font = '700 46px system-ui,-apple-system,sans-serif';
      g.fillText(cut(g, curWord.word, rong), x0, 46);
      g.fillStyle = '#8a6a46'; g.font = '24px system-ui,-apple-system,sans-serif';
      if (!conf().hidePinyin) g.fillText(cut(g, curWord.pinyin, rong), x0, 106);
      g.fillStyle = '#3a2a22'; g.font = '26px system-ui,-apple-system,sans-serif';
      g.fillText(cut(g, curWord.meaning, rong), x0, 144);
    } else {
      g.fillStyle = '#8a6a46'; g.font = '22px system-ui,-apple-system,sans-serif';
      g.fillText('Chưa có từ nào để nhắc', x0, 100);
    }
  }

  function keu(msg, loai) {
    const a = app();
    if (a && a.ui && a.ui.toast) a.ui.toast(msg, loai || 'error'); else say(msg);
  }

  /** Dựng sẵn canvas + video và cho chạy. Gọi lúc MỞ BẢNG, không phải lúc bấm
   *  nút: Safari chỉ cho mở khung nổi ngay trong cú chạm, mà chờ video chạy
   *  xong rồi mới gọi thì cú chạm đã hết hiệu lực ("not triggered by a user
   *  activation"). Chuẩn bị trước thì lúc bấm chỉ còn một lệnh đồng bộ. */
  function prepFloat() {
    if (fVid) { if (fVid.paused) fVid.play().catch(() => {}); return; }

    // Safari/iPhone: canvas không vào được khung nổi (lỗi WebKit 181663),
    // nhưng video thật thì vào bình thường — nên dùng file dựng sẵn.
    if (document.createElement('video').webkitSetPresentationMode) {
      fVid = document.createElement('video');
      fVid.src = FLOAT_MP4;
      fVid.loop = true; fVid.muted = true; fVid.defaultMuted = true;
      fVid.setAttribute('muted', ''); fVid.setAttribute('playsinline', '');
      fVid.setAttribute('loop', ''); fVid.playsInline = true;
      fVid.preload = 'auto';
      fVid.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0';
      document.body.appendChild(fVid);
      fVid.addEventListener('webkitpresentationmodechanged', () => {});
      fVid.play().catch(() => {});
      return;
    }

    if (!document.createElement('canvas').captureStream) return;
    fCv = document.createElement('canvas');
    fCv.width = 640; fCv.height = 220;
    fVid = document.createElement('video');
    fVid.muted = true; fVid.defaultMuted = true; fVid.autoplay = true;
    fVid.setAttribute('muted', ''); fVid.setAttribute('playsinline', '');
    fVid.setAttribute('autoplay', ''); fVid.playsInline = true;
    fVid.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0';
    document.body.appendChild(fVid);
    fVid.addEventListener('leavepictureinpicture', () => { cancelAnimationFrame(fRaf); fRaf = 0; });
    fVid.addEventListener('webkitpresentationmodechanged', () => {
      if (fVid.webkitPresentationMode === 'inline') { cancelAnimationFrame(fRaf); fRaf = 0; }
    });
    if (!curWord) nextWord();
    fLast = performance.now();
    cancelAnimationFrame(fRaf);
    drawFloat(fLast);                      // có nội dung trước khi gắn luồng
    try { fVid.srcObject = fCv.captureStream(12); } catch (e) { fCv = null; fVid = null; return; }
    fVid.play().catch(() => {});
  }

  /** Thả nhân vật ra khung nổi. Toàn bộ thân hàm phải chạy đồng bộ. */
  function openFloat() {
    prepFloat();
    if (!fVid) { keu('Trình duyệt này không hỗ trợ cửa sổ nổi'); return; }
    if (fCv) {                              // đường canvas: cần vẽ liên tục
      if (!curWord) nextWord();
      if (!fRaf) { fLast = performance.now(); drawFloat(fLast); }
    }
    fVid.play().catch(() => {});           // không chờ: chờ là mất cú chạm

    try {
      if (fVid.webkitSetPresentationMode) {          // Safari, iPhone
        fVid.webkitSetPresentationMode('picture-in-picture');
        if (panel) panel.classList.remove('on');
        // Safari không báo lỗi khi từ chối, nó chỉ lặng thinh. Kiểm lại sau một
        // nhịp và nói rõ cho người dùng thay vì để họ tưởng app hỏng.
        setTimeout(() => {
          const vao = fVid.webkitPresentationMode === 'picture-in-picture' ||
                      !!document.pictureInPictureElement;
          if (vao) return;
          cancelAnimationFrame(fRaf); fRaf = 0;
          keu(fVid.videoWidth
            ? 'iPhone từ chối mở khung nổi. Thử lại, hoặc dùng nút 🔔 để được nhắc bằng thông báo.'
            : 'Chưa tải xong video cho khung nổi. Đợi vài giây rồi bấm lại.');
        }, 1400);
        return;
      }
      if (fVid.requestPictureInPicture) {            // Chrome, Edge
        fVid.requestPictureInPicture()
          .then(() => { if (panel) panel.classList.remove('on'); })
          .catch(e => { cancelAnimationFrame(fRaf); fRaf = 0; keu('Không mở được: ' + (e && e.message || e)); });
        return;
      }
      keu('Máy này không có chế độ cửa sổ nổi');
    } catch (e) {
      cancelAnimationFrame(fRaf); fRaf = 0;
      keu('Không mở được: ' + (e && e.message || e));
    }
  }

  /* Trang Từ vựng gọi vào đây khi bấm "Cho bạn đồng hành nhắc". */
  window.TYSBuddy = {
    picked: () => (conf().buddyWordIds || []).slice(),
    /** App vừa tự sửa danh sách rồi lưu — chỉ cần dựng lại bảng. */
    refresh() { startWordCycle(); if (panel) renderPanel(); },
    setPicked(ids) {
      saveConf({ buddyWordIds: [...new Set(ids)], buddyMode: 'pick' });
      startWordCycle();
      if (panel) renderPanel();
    },
    // Bảng "Bạn đồng hành từ vựng" trong trang Cài đặt gọi những cái dưới đây.
    floating, floatOff, openPicker, deskStatus: deskText, syncDesktop: deskSync,
    setSpriteFile, clearSprite, setFrames,
    floatOn() { openFloat(); },
  };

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
    // Dữ liệu đã sẵn sàng: dựng lại bảng chọn và bắt đầu cầm bảng từ.
    restoreCustom();
    renderPanel();
    startWordCycle();
    VS.on('save', () => { if (!curWord || !pool().some(w => w.id === curWord.id)) nextWord(); });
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

    // Mở app lên là ninja ngoài taskbar có bộ từ mới nhất; sau đó dò lại mỗi
    // phút để bật app trước hay sau ninja cũng ăn.
    deskSync();
    setInterval(deskSync, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
