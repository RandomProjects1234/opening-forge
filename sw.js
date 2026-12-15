// Opening Forge service worker: the site keeps working offline after the
// first visit, and the 5 MB games tree is downloaded once instead of on
// every visit.
//   * code (html, js, css) is network-first, so an update shows up at once
//     and the cached copy is only used when the network is gone;
//   * data, the engine, piece sets and vendor files are cache-first: they
//     only change with a new VERSION below (bump it when you rebuild data);
//   * other sites (the Lichess and Chess.com APIs) are never touched.
const VERSION = '2026-12-14';
const CODE = `of-code-${VERSION}`;
const DATA = `of-data-${VERSION}`;
const SHELL = ['./', 'index.html', 'css/app.css', 'css/more.css', 'favicon.svg', 'manifest.webmanifest', 'vendor/chessground/chessground.base.css'];
// what every visit needs: names, the games tree and its model, the engine
const CORE_DATA = ['data/openings.json', 'data/human/meta.json', 'data/human/model.json', 'data/human/tree.bin.gz',
  'engine/stockfish-19-lite-single.js', 'engine/stockfish-19-lite-single.wasm', 'data/library.json'];
// top-level folders (relative to the site) whose files are big and versioned with VERSION
const BIG_DIRS = /^(data|engine|pieces|vendor|icons)\//;

const storable = (res) => res && res.ok && res.status === 200 && res.type === 'basic';
const here = (path) => new URL(path, self.registration.scope).href;
const rel = (href) => (href.startsWith(self.registration.scope) ? href.slice(self.registration.scope.length) : null);
const isBig = (href) => BIG_DIRS.test(rel(href) ?? '');
// data files can change between releases without a VERSION bump: served from the cache at once,
// then re-checked in the background (a 304 when unchanged), so the next visit has the new copy
const RECHECK = /^data\//;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const code = await caches.open(CODE);
    await code.addAll(SHELL);
    await crawlModules(code);
    const data = await caches.open(DATA);
    await Promise.all(CORE_DATA.map((p) => data.add(here(p)).catch(() => {}))); // optional files must not block the install
    await self.skipWaiting();
  })());
});

/** Cache js/app.js and every module it imports, also lazily (pages are loaded on demand). */
async function crawlModules(cache) {
  const seen = new Set(), queue = [here('js/app.js')];
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    let res;
    try { res = await fetch(url, { cache: 'no-cache' }); } catch { continue; }
    if (!storable(res)) continue;
    const target = isBig(url) ? await caches.open(DATA) : cache;
    await target.put(url, res.clone());
    const text = await res.text();
    for (const m of text.matchAll(/['"](\.{1,2}\/[^'"\s]+\.js)['"]/g)) {
      const next = new URL(m[1], url).href;
      if (next.startsWith(self.registration.scope) && !seen.has(next)) queue.push(next);
    }
  }
}

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('of-') && k !== CODE && k !== DATA) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(isBig(url.href) ? cacheFirst(req, e) : networkFirst(req));
});

async function cacheFirst(req, event) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) {
    if (event && RECHECK.test(rel(req.url) ?? '')) event.waitUntil(recheck(cache, req, hit));
    return hit;
  }
  const res = await fetch(req);
  if (storable(res)) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function recheck(cache, req, hit) {
  const etag = hit.headers.get('etag'), modified = hit.headers.get('last-modified');
  if (!etag && !modified) return;
  try {
    const res = await fetch(req.url, { cache: 'no-store', headers: etag ? { 'if-none-match': etag } : { 'if-modified-since': modified } });
    if (res.status === 200 && storable(res)) await cache.put(req, res);
  } catch { /* offline: keep the cached copy */ }
}

async function networkFirst(req) {
  const cache = await caches.open(CODE);
  try {
    const res = await fetch(req, { cache: 'no-cache' }); // always ask the server (a 304 when unchanged), never a stale HTTP-cache copy
    if (storable(res)) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = (await cache.match(here('./'))) || (await cache.match(here('index.html')));
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener('message', (e) => {
  // the page lists what it loaded before this worker was running (piece images, data), so the first visit is enough
  if (e.data?.type === 'warm' && Array.isArray(e.data.urls)) e.waitUntil(warm(e.data.urls));
});

async function warm(urls) {
  const [code, data] = await Promise.all([caches.open(CODE), caches.open(DATA)]);
  for (const u of urls.slice(0, 500)) {
    let url;
    try { url = new URL(u); } catch { continue; }
    if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) continue;
    const cache = isBig(url.href) ? data : code;
    if (await cache.match(url.href, { ignoreSearch: true })) continue;
    try { const res = await fetch(url.href); if (storable(res)) await cache.put(url.href, res); } catch { /* offline: try next time */ }
  }
}
