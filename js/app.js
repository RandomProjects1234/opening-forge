// Opening Forge: app shell. Hash router, sidebar, global keys, theme.
import { applyTheme, THEME_KEYS } from './ui/themes.js';
import { settings, onSettings, setSetting } from './settings.js';
import { h, $, clear } from './ui/dom.js';
import { icon, logo } from './ui/icons.js';
import { boot, ready } from './state.js';
import { seedStarters } from './rep/starters.js';
import { fmtN } from './ui/dom.js';

const NAV = [
  { id: 'home', label: 'My openings', icon: 'openings', href: '#/' },
  { id: 'train', label: 'Train', icon: 'train', href: '#/train' },
  { id: 'traps', label: 'Trap Lab', icon: 'trap', href: '#/traps' },
  { id: 'forge', label: 'Gambit Forge', icon: 'forge', href: '#/forge' },
  { id: 'library', label: 'Library', icon: 'library', href: '#/library' },
  { id: 'scout', label: 'Scout a player', icon: 'scout', href: '#/scout' },
  null,
  { id: 'settings', label: 'Settings', icon: 'settings', href: '#/settings' },
  { id: 'credits', label: 'Credits', icon: 'heart', href: '#/credits' },
];

const PAGES = {
  home: './pages/home.js', edit: './pages/editor.js', train: './pages/train.js', traps: './pages/traps.js', forge: './pages/forge.js',
  library: './pages/library.js', scout: './pages/scout.js', settings: './pages/settings.js', credits: './pages/credits.js', share: './pages/share.js',
};
const NAV_OF = { edit: 'home', share: 'home' };

let current = null;
let navToken = 0;

function buildSide() {
  const side = $('#side');
  clear(side);
  side.append(
    h('a.brand', { href: '#/' }, logo(), h('div', h('b', 'Opening', h('span', 'Forge')), h('small', 'build · trap · train'))),
    ...NAV.map((n) => (n ? h('a.nav', { href: n.href, dataset: { nav: n.id }, title: n.label }, icon(n.icon), h('span', n.label), h('i.pill.hidden', { dataset: { pill: n.id } })) : h('div.sep'))),
    h('div.foot',
      h('div.row', { id: 'data-status' }, h('span.spinner', { style: { width: '12px', height: '12px' } }), 'Loading human data…'),
      h('button.icon-btn', { title: 'Collapse sidebar', style: { marginTop: '6px' }, onclick: () => setSetting('sideCollapsed', !settings.sideCollapsed) }, icon('collapse'))),
  );
}

function setNav(id) {
  for (const a of document.querySelectorAll('.side a.nav')) a.classList.toggle('on', a.dataset.nav === id);
}

export function setPill(id, text) {
  const el = document.querySelector(`.side [data-pill="${id}"]`);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
}

async function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [path, query] = hash.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const page = PAGES[parts[0]] ? parts[0] : 'home';
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  setNav(NAV_OF[page] || page);
  const token = ++navToken;
  if (current?.destroy) { try { current.destroy(); } catch (e) { console.warn(e); } }
  current = null;
  const view = $('#view');
  clear(view);
  view.scrollTop = 0;
  // each navigation renders into its own host: a page that is still loading
  // when the user moves on then draws into a detached node, not the next page
  const host = h('div.view-host');
  view.append(host);
  try {
    const mod = await import(PAGES[page]);
    if (token !== navToken) return;
    const res = (await mod.render(host, { args: parts.slice(1), params, page })) || null;
    if (token !== navToken) { try { res?.destroy?.(); } catch (e) { console.warn(e); } host.remove(); return; }
    current = res;
  } catch (e) {
    console.error(e);
    if (token === navToken) host.append(h('div.page', h('div.card', h('h2', 'Something went wrong'), h('p.muted', String(e?.message || e)), h('a.btn', { href: '#/' }, 'Back home'))));
  }
}

/** Navigate without leaving a history entry when `replace`. */
export function go(hash, replace = false) {
  if (replace) { history.replaceState(null, '', hash); route(); } else location.hash = hash;
}

function onKey(e) {
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.querySelector('.modal-bg')) return;
  if (e.ctrlKey || e.metaKey) {
    // e.key is 'Z' with Shift or Caps Lock, so compare lower case
    if (current?.onKey && ['z', 'y', 's'].includes(String(e.key).toLowerCase())) current.onKey(e);
    return;
  }
  current?.onKey?.(e);
}

/**
 * Offline support (sw.js). Not on localhost, where the dev server is the
 * source of truth and cached data would hide rebuilt files; add ?sw=1 to try it.
 */
function registerOffline() {
  if (!('serviceWorker' in navigator)) return;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (local && !/[?&]sw=1\b/.test(location.search)) return;
  const reg = () => navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then((r) => {
      // files this page loaded before the worker ran (piece images, data) go into the offline cache too
      const urls = performance.getEntriesByType('resource').map((x) => x.name).filter((u) => u.startsWith(location.origin));
      r.active?.postMessage({ type: 'warm', urls });
    })
    .catch((e) => console.warn('offline mode unavailable', e));
  if (document.readyState === 'complete') reg(); else addEventListener('load', reg, { once: true });
}

async function start() {
  applyTheme();
  registerOffline();
  buildSide();
  onSettings((k) => {
    if (THEME_KEYS.has(k)) applyTheme();
    if (k === 'sideCollapsed') document.body.classList.toggle('side-collapsed', !!settings.sideCollapsed);
  });
  boot();
  addEventListener('hashchange', route);
  addEventListener('keydown', onKey);
  await ready.repo;
  await seedStarters().catch((e) => console.warn('starters', e));
  route();
  ready.human.then((hm) => {
    const el = $('#data-status');
    if (!el) return;
    clear(el);
    if (hm.tree) el.append(icon('db', 'tiny'), h('span', `${fmtN(hm.tree.games)} real games loaded`));
    else el.append(h('span', 'Human data unavailable'));
  });
  import('./train/srs.js').then((m) => m.totalDue()).then((n) => setPill('train', n ? String(n) : '')).catch(() => {});
}

start();
