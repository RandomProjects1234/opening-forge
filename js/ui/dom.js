// Tiny DOM helpers: h() element builder, toasts, modals, confirm/prompt.

export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v);
    }
  }
  add(el, kids);
  return el;
}

function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

/** "1 move", "3 moves" (pass the plural for irregular words). */
export const plural = (n, word, many = word + 's') => `${typeof n === 'number' ? n.toLocaleString('en-US') : n} ${Number(n) === 1 ? word : many}`;

/** Like el.append(), but skips null/undefined/false (the DOM's append prints them as text). */
export function put(el, ...kids) { add(el, kids); return el; }

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const svgEl = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

let toastWrap;
export function toast(msg, kind = '', ms = 2600) {
  if (!toastWrap) { toastWrap = h('div.toast-wrap'); document.body.append(toastWrap); }
  const t = h('div.toast' + (kind ? '.' + kind : ''), msg);
  toastWrap.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, ms);
}

export function modal(build, opts = {}) {
  return new Promise((resolve) => {
    const bg = h('div.modal-bg');
    const box = h('div.modal' + (opts.wide ? '.wide' : ''));
    bg.append(box);
    const close = (v) => { bg.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(undefined); } };
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg && !opts.sticky) close(undefined); });
    build(box, close);
    document.body.append(bg);
    const f = box.querySelector('[autofocus], input, textarea, select');
    if (f) setTimeout(() => f.focus(), 30);
  });
}

export function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return modal((box, close) => {
    box.append(h('h2', title), h('p.muted', text), h('div.actions',
      h('button.btn.ghost', { onclick: () => close(false) }, 'Cancel'),
      h('button.btn' + (danger ? '.danger' : '.primary'), { onclick: () => close(true), autofocus: true }, okLabel)));
  });
}

export function promptBox(title, label, value = '', opts = {}) {
  return modal((box, close) => {
    const input = opts.multiline ? h('textarea', { rows: opts.rows || 8 }) : h('input', { type: 'text' });
    input.value = value;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !opts.multiline) close(input.value); });
    put(box, h('h2', title), h('label.field', label, input), opts.note ? h('p.small.muted', { style: { marginTop: '8px' } }, opts.note) : null,
      h('div.actions', h('button.btn.ghost', { onclick: () => close(null) }, 'Cancel'), h('button.btn.primary', { onclick: () => close(input.value) }, opts.ok || 'OK')));
  });
}

export function download(name, data, type = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function pickFile(accept = '', multiple = false) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    document.body.append(inp); inp.click();
  });
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
export const pct = (x, d = 0) => (x * 100).toFixed(d) + '%';
export function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}
export function fmtWait(ms) {
  if (ms <= 0) return 'now';
  const m = ms / 60000;
  if (m < 60) return Math.ceil(m) + ' min';
  const hrs = m / 60;
  if (hrs < 48) return Math.round(hrs) + ' h';
  return Math.round(hrs / 24) + ' days';
}
