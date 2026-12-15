// Scouting: download a player's recent games from Lichess (api/games/user,
// NDJSON) or Chess.com (PubAPI monthly archives), turn their openings into a
// GameTree of the moves they really play, and keep it in IndexedDB.
import { Board, splitMovetext, WHITE, BLACK } from '../core/board.js';
import { GameTree, human } from './human.js';
import { nameAt } from '../rep/openings.js';
import { db, local } from '../store.js';
import { settings } from '../settings.js';

export const MAX_PLIES = 24;
export const SPEEDS = {
  lichess: [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classical'], ['correspondence', 'Daily']],
  chesscom: [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']],
};

async function* ndjson(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

/** {white, black, whiteElo, blackElo, result (1 white won, 0 black won, .5 draw), sans, speed, date, url} */
async function* lichessGames(user, { max, speeds, signal }) {
  const q = new URLSearchParams({ max: String(max), moves: 'true', clocks: 'false', evals: 'false', opening: 'false', finished: 'true' });
  if (speeds?.length) q.set('perfType', speeds.join(','));
  const headers = { Accept: 'application/x-ndjson' };
  if (settings.lichessToken) headers.Authorization = 'Bearer ' + settings.lichessToken;
  const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, { headers, signal });
  if (res.status === 404) throw new Error(`Lichess has no player called "${user}".`);
  if (res.status === 429) throw new Error('Lichess says slow down (429). Wait a minute and try again.');
  if (!res.ok) throw new Error('Lichess answered ' + res.status);
  for await (const g of ndjson(res)) {
    if (g.variant !== 'standard' || g.initialFen || !g.moves) continue;
    yield {
      white: g.players?.white?.user?.name || '', black: g.players?.black?.user?.name || '',
      whiteElo: g.players?.white?.rating || 0, blackElo: g.players?.black?.rating || 0,
      result: g.winner === 'white' ? 1 : g.winner === 'black' ? 0 : 0.5,
      sans: g.moves.split(' '), speed: g.speed, date: g.createdAt, url: `https://lichess.org/${g.id}`,
    };
  }
}

async function* chesscomGames(user, { max, speeds, signal }) {
  const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`, { signal });
  if (r.status === 404) throw new Error(`Chess.com has no player called "${user}".`);
  if (!r.ok) throw new Error('Chess.com answered ' + r.status);
  const { archives = [] } = await r.json();
  let n = 0;
  for (const url of [...archives].reverse()) {
    const res = await fetch(url, { signal });
    if (!res.ok) continue;
    const { games = [] } = await res.json();
    for (const g of [...games].reverse()) {
      if (g.rules !== 'chess' || !g.pgn) continue;
      if (speeds?.length && !speeds.includes(g.time_class)) continue;
      if (/\[SetUp "1"\]/.test(g.pgn)) continue;
      const movetext = g.pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, '').trim();
      const res2 = g.white?.result === 'win' ? 1 : g.black?.result === 'win' ? 0 : 0.5;
      yield {
        white: g.white?.username || '', black: g.black?.username || '', whiteElo: g.white?.rating || 0, blackElo: g.black?.rating || 0,
        result: res2, sans: splitMovetext(movetext), speed: g.time_class, date: (g.end_time || 0) * 1000, url: g.url,
      };
      if (++n >= max) return;
    }
  }
}

/**
 * Download and digest a player's games. opts: {platform, user, max, speeds, signal, onProgress(n)}
 * Resolves a scout record {id, platform, user, fetched, games: [summary], tree (GameTree)}.
 */
export async function scoutPlayer(opts) {
  const user = opts.user.trim();
  const lower = user.toLowerCase();
  const tree = new GameTree(user);
  const games = [];
  const gen = opts.platform === 'chesscom' ? chesscomGames(user, opts) : lichessGames(user, opts);
  let shownName = user;
  for await (const g of gen) {
    const color = g.white.toLowerCase() === lower ? WHITE : g.black.toLowerCase() === lower ? BLACK : null;
    if (color === null) continue;
    shownName = color === WHITE ? g.white : g.black;
    const b = Board.start();
    const moves = [];
    let named = null, namedAt = 0;
    for (const san of g.sans.slice(0, MAX_PLIES)) {
      const m = b.parseSan(san);
      if (!m) break;
      moves.push([b.key(), m, b.stm]);
      b.make(m);
      const n = nameAt(b);
      if (n) { named = n; namedAt = moves.length; }
    }
    if (!moves.length) continue;
    tree.addGame(moves, color, g.result);
    games.push({
      c: color, r: color === WHITE ? g.result : 1 - g.result, me: color === WHITE ? g.whiteElo : g.blackElo, opp: color === WHITE ? g.blackElo : g.whiteElo,
      o: named ? named.idx : -1, oa: namedAt, s: g.speed, d: g.date, u: g.url, first: g.sans.slice(0, 2).join(' '),
    });
    if (games.length % 25 === 0) opts.onProgress?.(games.length);
    if (games.length >= opts.max) break;
  }
  tree.name = shownName;
  return { id: `${opts.platform}:${lower}`, platform: opts.platform, user: shownName, fetched: Date.now(), speeds: opts.speeds || [], games, tree };
}

export async function saveScout(rec) {
  await db.put('scout', rec.id, { ...rec, tree: rec.tree.toJSON() });
}
export async function listScouts() {
  const all = await db.all('scout').catch(() => []);
  return all.map((r) => ({ id: r.id, platform: r.platform, user: r.user, fetched: r.fetched, n: r.games.length })).sort((a, b) => b.fetched - a.fetched);
}
export async function getScout(id) {
  const r = await db.get('scout', id);
  return r ? { ...r, tree: GameTree.fromJSON(r.tree) } : null;
}
export async function deleteScout(id) {
  await db.del('scout', id);
  if (local.get('scoutActive', null) === id) setActiveScout(null);
}

/** Make a scouted player the "opponent" for the human panel, the trap finder and sparring. */
export function setActiveScout(rec) {
  human.personal = rec ? rec.tree : null;
  human.cache.clear();
  local.set('scoutActive', rec ? rec.id : null);
}
export async function loadActiveScout() {
  const id = local.get('scoutActive', null);
  if (!id) return null;
  const rec = await getScout(id).catch(() => null);
  if (rec) { human.personal = rec.tree; human.cache.clear(); } else local.set('scoutActive', null);
  return rec;
}
export const activeScoutId = () => local.get('scoutActive', null);
