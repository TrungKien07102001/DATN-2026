// =====================================================================
//  Tiện ích dùng chung: DOM, thông báo, hộp thoại, định dạng thời gian
// =====================================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// Ảnh đại diện: dùng ảnh khuôn mặt, nếu chưa có thì hiện chữ cái đầu của tên
function avatar(photo, name = '', size = 40) {
  const style = { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.45) + 'px' };
  if (photo) return el('img', { class: 'avatar', src: photo, alt: '', style });
  const parts = String(name).trim().split(/\s+/);
  const letter = (parts[parts.length - 1] || '?')[0] || '?';
  return el('div', { class: 'avatar avatar-text', style }, letter.toUpperCase());
}

function fmtSize(bytes) {
  if (!bytes) return '';
  return bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------------- Định dạng ----------------
function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${mm}:${String(s).padStart(2, '0')}`;
}

function fmtDuration(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec} giây`;
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h} giờ ${m} phút` : `${m} phút`;
}

function fmtDateTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isToday(ts) {
  const a = new Date(ts), b = new Date();
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Xếp loại mức độ tập trung
function focusGrade(pct) {
  if (pct >= 80) return { label: 'Rất tập trung', cls: 'g-a', stars: 5, emoji: '🌟' };
  if (pct >= 65) return { label: 'Tập trung tốt', cls: 'g-b', stars: 4, emoji: '😊' };
  if (pct >= 50) return { label: 'Khá', cls: 'g-c', stars: 3, emoji: '🙂' };
  if (pct >= 35) return { label: 'Chưa tập trung', cls: 'g-d', stars: 2, emoji: '😐' };
  return { label: 'Rất kém', cls: 'g-e', stars: 1, emoji: '😟' };
}

function csvRow(cells) {
  return cells.map(c => {
    const s = String(c ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
}

// ---------------- Thông báo nhỏ (toast) ----------------
function toast(msg, type = 'info', ms = 3200) {
  const t = el('div', { class: `toast ${type}` }, msg);
  $('#toasts').append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------------- Âm báo (không cần file âm thanh) ----------------
let _audioCtx = null;
function beep(freq = 660, ms = 180, times = 2) {
  try {
    _audioCtx = _audioCtx || new AudioContext();
    let t = _audioCtx.currentTime;
    for (let i = 0; i < times; i++) {
      const o = _audioCtx.createOscillator();
      const g = _audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(_audioCtx.destination);
      o.start(t);
      o.stop(t + ms / 1000 + 0.02);
      t += ms / 1000 + 0.08;
    }
  } catch { /* không có âm thanh */ }
}

// ---------------- Hộp thoại ----------------
function openModal({ title, body, actions = [], wide = false, dismissable = true }) {
  return new Promise(resolve => {
    const root = $('#modalRoot');
    const close = (val) => {
      backdrop.classList.remove('show');
      setTimeout(() => backdrop.remove(), 200);
      document.removeEventListener('keydown', onKey);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) close(null);
    };
    const footer = el('div', { class: 'modal-actions' },
      actions.map(a => el('button', {
        class: `btn ${a.cls || 'btn-ghost'}`,
        onclick: async () => {
          if (a.onClick) {
            const r = await a.onClick(close);
            if (r === false) return;
          }
          close(a.value);
        }
      }, a.label)));
    const box = el('div', { class: `modal ${wide ? 'wide' : ''}` },
      title ? el('h2', {}, title) : null,
      el('div', { class: 'modal-body' }, body),
      actions.length ? footer : null);
    const backdrop = el('div', {
      class: 'modal-backdrop',
      onclick: (e) => { if (e.target === backdrop && dismissable) close(null); }
    }, box);
    root.append(backdrop);
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => {
      backdrop.classList.add('show');
      const first = box.querySelector('input, textarea, select');
      if (first) first.focus();
    });
  });
}

function confirmBox(title, message, okLabel = 'Đồng ý', okCls = 'btn-primary') {
  return openModal({
    title,
    body: el('p', {}, message),
    actions: [
      { label: 'Hủy', value: false },
      { label: okLabel, value: true, cls: okCls }
    ]
  }).then(v => v === true);
}

function promptBox(title, label, value = '') {
  const input = el('input', { type: 'text', value, class: 'input' });
  return openModal({
    title,
    body: el('label', { class: 'field' }, label, input),
    actions: [
      { label: 'Hủy', value: null },
      { label: 'Lưu', cls: 'btn-primary', onClick: (close) => { close(input.value.trim()); return false; } }
    ]
  });
}

// Hỏi mã PIN của thầy cô / phụ huynh
function askPin(reason = 'Nhập mã PIN của thầy cô / phụ huynh') {
  const input = el('input', {
    type: 'password', inputmode: 'numeric', maxlength: '8',
    class: 'input pin-input', placeholder: '••••', autocomplete: 'off'
  });
  const err = el('div', { class: 'error-text' });
  const check = (close) => {
    if (input.value === App.db.settings.pin) { close(true); return false; }
    err.textContent = 'Sai mã PIN, thử lại nhé.';
    input.value = '';
    input.focus();
    return false;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('.modal .btn-primary')?.click();
  });
  return openModal({
    title: '🔐 Cần mã PIN',
    body: el('div', {}, el('p', {}, reason), input, err,
      typeof App !== 'undefined' && App.resetEverything && !(typeof Study !== 'undefined' && Study.isActive())
        ? el('button', {
          class: 'link-btn',
          onclick: () => {
            $('.modal-backdrop:last-child .btn-ghost')?.click(); // đóng hộp thoại PIN
            setTimeout(() => App.resetEverything({ forgotPin: true }), 250);
          }
        }, 'Quên mã PIN? Reset lại từ đầu')
        : null),
    actions: [
      { label: 'Hủy', value: false },
      { label: 'Xác nhận', cls: 'btn-primary', onClick: check }
    ]
  }).then(v => v === true);
}
