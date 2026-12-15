// Small context / dropdown menu.
import { h } from './dom.js';
import { icon } from './icons.js';

let open = null, detach = null;

export function closeMenu() {
  detach?.(); detach = null;
  if (open) { open.remove(); open = null; }
}
// a menu never outlives the page or layout it was opened on
addEventListener('hashchange', closeMenu);
addEventListener('resize', closeMenu);

/** items: [{label, icon, run, danger, disabled, checked, sep, hint}] */
export function contextMenu(e, items, opts = {}) {
  e.preventDefault?.();
  e.stopPropagation?.();
  closeMenu();
  const menu = h('div.ctx-menu');
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { menu.append(h('div.ctx-sep')); continue; }
    if (it.title) { menu.append(h('div.ctx-title', it.title)); continue; }
    menu.append(h('button.ctx-item' + (it.danger ? '.danger' : '') + (it.checked ? '.checked' : ''), {
      disabled: !!it.disabled, role: 'menuitem',
      onclick: (ev) => { ev.stopPropagation(); closeMenu(); it.run?.(); },
    }, it.icon ? icon(it.icon) : h('span.ctx-ic', it.checked ? '✓' : ''), h('span.grow', it.label), it.hint ? h('kbd', it.hint) : null));
  }
  document.body.append(menu);
  const r = opts.anchor ? opts.anchor.getBoundingClientRect() : null;
  let x = r ? r.left : e.clientX, y = r ? r.bottom + 4 : e.clientY;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  if (x + mw > innerWidth - 8) x = Math.max(8, (r ? r.right : x) - mw);
  if (y + mh > innerHeight - 8) y = Math.max(8, (r ? r.top - 4 : y) - mh);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  menu.setAttribute('role', 'menu');
  open = menu;
  const onDown = (ev) => { if (!menu.contains(ev.target)) closeMenu(); };
  const onKey = (ev) => {
    // the menu owns the keyboard while it is open: Escape must not also leave the page below
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeMenu(); return; }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault(); ev.stopPropagation();
      const list = [...menu.querySelectorAll('.ctx-item:not([disabled])')];
      if (!list.length) return;
      const at = list.indexOf(document.activeElement);
      const k = ev.key === 'Home' ? 0 : ev.key === 'End' ? list.length - 1 : ev.key === 'ArrowDown' ? (at + 1) % list.length : at <= 0 ? list.length - 1 : at - 1;
      list[k].focus();
    } else if (ev.key === 'Tab') closeMenu();
  };
  const t = setTimeout(() => { document.addEventListener('mousedown', onDown, true); document.addEventListener('keydown', onKey, true); }, 0);
  detach = () => { clearTimeout(t); document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  if (!e.clientX && !e.clientY) setTimeout(() => menu.querySelector('.ctx-item:not([disabled])')?.focus(), 0); // opened from the keyboard
  return menu;
}

/** Dropdown under a button. */
export function dropdown(btn, items) { return contextMenu({ clientX: 0, clientY: 0 }, items, { anchor: btn }); }
