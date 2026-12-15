// Train: spaced repetition through your own lines (learn new moves, review the
// due ones, drill everything, or only the traps), and sparring against a bot
// that plays like real people at a chosen level.
import { h, clear, pct, fmtWait, confirmBox, sleep, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { BoardView } from '../ui/board.js';
import { sound } from '../ui/sound.js';
import { repo } from '../rep/repo.js';
import { ready } from '../state.js';
import { settings, setSetting } from '../settings.js';
import { getProgress, saveProgress, summary, answer, pickLines, logSession, streakDays, totalDue, resetProgress } from '../train/srs.js';
import { fmtSan } from '../editor/movelist.js';
import { NAG_SYMBOL } from '../rep/repertoire.js';
import { human, BANDS } from '../human/human.js';
import { segmented } from './home.js';
import { setPill, go } from '../app.js';
import { uci as uciOf, WHITE } from '../core/board.js';
import { nameAt } from '../rep/openings.js';

const MODES = {
  review: { label: 'Review', icon: 'refresh', hint: 'Moves that are due today' },
  learn: { label: 'Learn', icon: 'bulb', hint: 'New moves: shown first, then you play them' },
  drill: { label: 'Drill', icon: 'target', hint: 'Every line, shuffled, no mercy' },
  traps: { label: 'Traps', icon: 'trap', hint: 'Only the lines with traps' },
  spar: { label: 'Spar', icon: 'swords', hint: 'Play it out against a bot that plays like real people' },
};

const refreshPill = () => totalDue().then((n) => setPill('train', n ? String(n) : '')).catch(() => {});

export async function render(view, { args, params }) {
  await ready.repo;
  if (args[0] === 'all') return session(view, null, 'review');
  if (args[0]) {
    const op = await repo.get(args[0]);
    if (!op) { view.append(h('div.page', h('div.card', h('h2', 'Opening not found'), h('a.btn', { href: '#/train' }, 'Back')))); return; }
    let mode = params.mode;
    if (!MODES[mode]) { const s = await summary(op); mode = s.due ? 'review' : s.fresh ? 'learn' : 'drill'; }
    return mode === 'spar' ? sparring(view, op) : session(view, op, mode);
  }
  return overview(view);
}

// ------------------------------------------------------------------ overview

async function overview(view) {
  const page = h('div.page');
  view.append(page);
  const ops = await repo.list();
  const sums = await Promise.all(ops.map((op) => summary(op)));
  const tot = sums.reduce((a, s) => ({ due: a.due + s.due, fresh: a.fresh + s.fresh, learned: a.learned + s.learned, total: a.total + s.total, mastered: a.mastered + s.mastered }), { due: 0, fresh: 0, learned: 0, total: 0, mastered: 0 });
  const streak = await streakDays();
  page.append(h('div.page-head',
    h('div.grow', h('h1', 'Train'), h('div.sub', 'Every move you play in your lines is a card. Get it right and it comes back later (4 hours, then days, then months). Miss it and it comes back soon.')),
    h('div.hero-stats',
      h('div.stat' + (tot.due ? '.warn' : ''), h('b', String(tot.due)), h('span', 'moves due')),
      h('div.stat', h('b', String(tot.fresh)), h('span', 'new moves')),
      h('div.stat.good', h('b', `${tot.mastered}`), h('span', 'mastered')),
      h('div.stat', h('b', String(streak)), h('span', 'day streak')))));
  if (tot.due) page.append(h('div.due-strip', h('b', icon('train'), `${plural(tot.due, 'move')} ${tot.due === 1 ? 'is' : 'are'} waiting`), h('div.grow'), h('a.btn.primary', { href: '#/train/all' }, icon('play'), 'Review everything due')));
  if (!ops.length) { page.append(h('div.card.empty', icon('train'), h('p', 'No openings yet.'), h('a.btn.primary', { href: '#/' }, 'Make one'))); return; }
  const grid = h('div.grid.auto.op-grid', { style: { marginTop: '18px' } });
  page.append(grid);
  ops.forEach((op, i) => {
    const s = sums[i];
    const traps = Object.values(op.nodes).some((n) => n.tags?.includes('trap'));
    const boxes = s.boxes.slice(1);
    const peak = Math.max(1, ...boxes);
    grid.append(h('div.op-card.train-card', { style: { '--op-color': op.color } },
      h('div.row', h('span.color-dot', { style: { background: op.color } }), h('b.grow', op.name), h('span.chip', op.side === 'white' ? '♔ White' : '♚ Black')),
      h('div.row', { style: { gap: '14px', alignItems: 'flex-end', margin: '10px 0' } },
        h('div.stat' + (s.due ? '.warn' : ''), h('b', String(s.due)), h('span', 'due')),
        h('div.stat', h('b', String(s.fresh)), h('span', 'new')),
        h('div.stat', h('b', `${s.learned}/${s.total}`), h('span', 'learned')),
        h('div.grow'),
        h('div.boxes.mini-boxes', { title: 'Cards per box: left = just learned, right = long term' }, boxes.map((n) => h('i', { style: { height: Math.max(4, (n / peak) * 100) + '%', opacity: n ? 0.9 : 0.2 } })))),
      h('div.small.dim', s.due ? `${s.due} due now` : s.nextDue ? `Next review in ${fmtWait(s.nextDue - Date.now())}` : s.fresh ? 'Nothing learned yet' : 'All done'),
      h('div.row.wrap', { style: { gap: '6px', marginTop: '10px' } },
        Object.entries(MODES).map(([k, m]) => {
          const off = (k === 'review' && !s.due) || (k === 'learn' && !s.fresh) || (k === 'traps' && !traps);
          return h('a.btn.small' + (k === 'review' && s.due ? '.primary' : k === 'learn' && !s.due && s.fresh ? '.primary' : '') + (off ? '.disabled' : ''), { href: off ? null : `#/train/${op.id}?mode=${k}`, title: m.hint }, icon(m.icon), m.label);
        }),
        h('button.btn.small.ghost', { title: 'Forget all progress for this opening', onclick: async () => { if (await confirmBox('Reset progress?', `All cards of "${op.name}" go back to new. This cannot be undone.`, 'Reset', true)) { await resetProgress(op.id); refreshPill(); clear(view); overview(view); } } }, icon('refresh')))));
  });
}

// ------------------------------------------------------------------ drill session

/**
 * One training run. `op` null = every opening's due lines.
 * Lines play from the start: the opponent's moves are made for you, you find yours.
 */
async function session(view, op, mode) {
  let lines = [];
  const ops = op ? [op] : await repo.list();
  for (const o of ops) for (const l of await pickLines(o, mode, op ? 40 : 15)) lines.push({ op: o, ...l });
  if (mode === 'drill' || !op) lines.sort(() => Math.random() - 0.5);
  const firstOp = op || lines[0]?.op;
  const root = h('div.trainer');
  view.append(root);
  if (!lines.length) {
    root.append(h('div.card.empty', { style: { gridColumn: '1 / -1' } }, icon('check'), h('h2', mode === 'review' ? 'Nothing is due' : mode === 'learn' ? 'No new moves left' : 'No lines to train'),
      h('p', mode === 'review' ? 'Come back later, or learn new moves.' : 'Add more lines in the editor.'),
      h('div.row', { style: { justifyContent: 'center', gap: '8px' } }, op ? h('a.btn.primary', { href: `#/train/${op.id}?mode=drill` }, icon('target'), 'Drill anyway') : null, h('a.btn', { href: '#/train' }, 'Back'))));
    return;
  }
  const bv = new BoardView({ orientation: settings.autoFlip === false ? 'white' : firstOp.side, movable: firstOp.side, onMove: (u) => userMove(u) });
  const feedback = h('div.feedback');
  const note = h('div.lp-note');
  const lineBox = h('div.train-line');
  const title = h('h2', { style: { margin: 0 } });
  const sub = h('div.small.dim');
  const bar = h('div.progress', h('i', { style: { width: '0%' } }));
  const scoreEl = h('div.row', { style: { gap: '16px' } });
  const hintBtn = h('button.btn', { onclick: () => hint(), title: 'Show the move (H). Counts as a miss.' }, icon('bulb'), 'Hint');
  const skipBtn = h('button.btn.ghost', { onclick: () => nextLine(), title: 'Skip this line' }, icon('next'), 'Skip line');
  const side = h('div.col', { style: { gap: '14px' } },
    h('div.card.col', { style: { gap: '8px' } },
      h('div.row', h('span.chip', MODES[mode].label), h('div.grow'), h('a.btn.small.ghost', { href: '#/train' }, icon('x'), 'Stop')),
      title, sub, bar, scoreEl),
    h('div.card.col', { style: { gap: '10px' } }, feedback, note, lineBox, h('div.row', { style: { gap: '8px' } }, hintBtn, skipBtn)),
    h('div.small.dim', 'Keys: H hint · → next line when done · Esc stop'));
  root.append(h('div.board-col', bv.el), side);

  let li = -1, cur = null, ids = [], pos = 0, attempts = 0, missedHere = false, busy = false, finished = false;
  const stats = { right: 0, wrong: 0, lines: 0, cards: new Set() };
  const progress = new Map();
  const progOf = async (o) => { if (!progress.has(o.id)) progress.set(o.id, await getProgress(o.id)); return progress.get(o.id); };
  // the session counts for the streak once, whether it ends on the summary screen or the user leaves early
  let logged = false;
  async function logIt() {
    if (logged || !(stats.right + stats.wrong)) return;
    logged = true;
    for (const [id, p] of progress) { logSession(p, { mode, right: stats.right, wrong: stats.wrong, lines: stats.lines }); await saveProgress(id, p).catch(() => {}); }
  }

  function drawScore() {
    clear(scoreEl);
    scoreEl.append(h('div.stat.good', h('b', String(stats.right)), h('span', 'right')), h('div.stat' + (stats.wrong ? '.warn' : ''), h('b', String(stats.wrong)), h('span', 'missed')),
      h('div.stat', h('b', `${Math.min(li + 1, lines.length)}/${lines.length}`), h('span', 'lines')));
    bar.firstChild.style.width = (lines.length ? (Math.max(0, li) / lines.length) * 100 : 0) + '%';
  }

  function drawLine() {
    clear(lineBox);
    const o = cur.op;
    for (let i = 0; i < pos; i++) {
      const n = o.node(ids[i]);
      const p = n.ply - 1; // node plies count from 1 (1.e4 is ply 1)
      const num = p % 2 === 0 ? `${p / 2 + 1}.` : i === 0 ? `${(p - 1) / 2 + 1}…` : '';
      lineBox.append(h('span.lp-mv' + (o.isMine(ids[i]) ? '.mine' : ''), num + fmtSan(n.san) + (n.nags || []).filter((x) => x <= 7).map((x) => NAG_SYMBOL[x] || '').join('')));
    }
    if (pos < ids.length) lineBox.append(h('span.lp-mv.next', '?'));
  }

  function showNote(id) {
    clear(note);
    const n = cur.op.node(id);
    if (!n?.comment || !settings.showComments) return;
    if (!cur.op.isMine(id) && !settings.trainOpponentNotes) return;
    note.append(n.comment);
  }

  async function nextLine() {
    if (finished) return;
    li++;
    drawScore();
    if (li >= lines.length) return done();
    cur = lines[li];
    ids = cur.ids;
    pos = 0;
    attempts = 0;
    const o = cur.op;
    bv.setOrientation(settings.autoFlip === false ? 'white' : o.side);
    bv.setMovable(o.side);
    title.textContent = o.name;
    const end = o.node(ids[ids.length - 1]);
    sub.textContent = (nameAt(o.boardAt(ids[ids.length - 1]))?.name || '') + (cur.trap ? ' · has a trap' : '') + ` · line of ${end.ply} plies`;
    clear(feedback); clear(note);
    bv.setPosition(o.boardAt('r'), null, { shapes: [] });
    bv.setAuto('extra', []);
    bv.setBadge(null);
    drawLine();
    await advance();
  }

  /** Play the opponent's moves until it is your turn (or the line ends). */
  async function advance() {
    const o = cur.op;
    busy = true;
    while (pos < ids.length && !o.isMine(ids[pos])) {
      await sleep(pos === 0 ? 250 : settings.opponentDelay);
      if (finished) return;
      const id = ids[pos];
      const n = o.node(id);
      const before = o.boardAt(n.parent);
      const m = before.parseUci(n.uci);
      if (m) sound.forMove(before, m);
      pos++;
      bv.setPosition(o.boardAt(id), n.uci, { shapes: [] });
      showNote(id);
      drawLine();
    }
    busy = false;
    if (pos >= ids.length) return lineDone();
    attempts = 0;
    missedHere = false;
    const p = await progOf(o);
    const rec = p.cards[keyOf(ids[pos])];
    const fresh = !rec || rec.box < 0;
    if ((mode === 'learn' && fresh && settings.learnArrows) || (fresh && mode !== 'drill' && settings.learnArrows && mode !== 'review')) {
      const n = o.node(ids[pos]);
      bv.setAuto('extra', [{ orig: n.uci.slice(0, 2), dest: n.uci.slice(2, 4), brush: 'paleGreen' }]);
      setFeedback('', `New move: play ${fmtSan(n.san)}`);
      if (n.comment) { clear(note); note.append(n.comment); }
    } else {
      bv.setAuto('extra', []);
      setFeedback('', 'Your move');
    }
  }

  const keyOf = (id) => cur.op._board(cur.op.node(id).parent).epd();

  function setFeedback(kind, text) {
    clear(feedback);
    feedback.className = 'feedback' + (kind === 'ok' ? ' ok' : kind === 'no' ? ' no' : '');
    if (kind === 'ok') feedback.append(icon('check'));
    if (kind === 'no') feedback.append(icon('x'));
    feedback.append(h('span', text));
  }

  async function userMove(u) {
    if (busy || finished || !cur || pos >= ids.length) return;
    const o = cur.op;
    const id = ids[pos];
    const n = o.node(id);
    const parent = n.parent;
    const board = o.boardAt(parent);
    const m = board.parseUci(u);
    const played = m ? uciOf(m) : u;
    const alts = o.children(parent).filter((c) => o.isMine(c.id)).map((c) => c.uci);
    const right = played === n.uci;
    const alsoOk = !right && !settings.strictMain && alts.includes(played);
    const p = await progOf(o);
    const key = keyOf(id);
    if (right || alsoOk) {
      const fresh = !p.cards[key] || p.cards[key].box < 0;
      const due = p.cards[key] && p.cards[key].due <= Date.now();
      if (!missedHere && (fresh || due || mode !== 'review')) {
        if (fresh || due) p.cards[key] = answer(p.cards[key], true);
      }
      if (!missedHere) stats.right++;
      stats.cards.add(o.id + key);
      drawScore();
      bv.flash('good');
      bv.setAuto('extra', []);
      if (alsoOk) setFeedback('ok', `Also in your repertoire. In this line you play ${fmtSan(n.san)}.`);
      else setFeedback('ok', ['Right!', 'Correct', 'Yes!', 'Good'][stats.right % 4]);
      pos++;
      bv.setPosition(o.boardAt(id), n.uci, { shapes: n.shapes || [] });
      if (o.node(id).nags?.includes(3)) bv.setBadge(n.uci.slice(2, 4), 'brilliant');
      else if (o.node(id).cls === 'brilliant' || o.node(id).cls === 'great') bv.setBadge(n.uci.slice(2, 4), o.node(id).cls);
      else bv.setBadge(null);
      showNote(id);
      drawLine();
      await saveProgress(o.id, p);
      await sleep(Math.max(200, settings.opponentDelay * 0.6));
      return advance();
    }
    // wrong
    attempts++;
    if (!missedHere) {
      missedHere = true;
      stats.wrong++;
      p.cards[key] = answer(p.cards[key], false);
      await saveProgress(o.id, p);
    }
    bv.flash('bad');
    sound.play('bad');
    bv.setPosition(board, pos ? o.node(ids[pos - 1]).uci : null);
    if (attempts >= (settings.hintAfter || 2)) hint(true);
    else setFeedback('no', 'Not this one. Try again.');
    drawScore();
  }

  async function hint(auto = false) {
    if (!cur || pos >= ids.length || busy) return;
    const o = cur.op;
    const n = o.node(ids[pos]);
    if (!missedHere && !auto) {
      missedHere = true;
      stats.wrong++;
      const p = await progOf(o);
      p.cards[keyOf(ids[pos])] = answer(p.cards[keyOf(ids[pos])], false);
      await saveProgress(o.id, p);
      drawScore();
    }
    bv.setAuto('extra', [{ orig: n.uci.slice(0, 2), dest: n.uci.slice(2, 4), brush: 'green' }]);
    setFeedback('no', `The move is ${fmtSan(n.san)}. Play it to go on.`);
    if (n.comment) { clear(note); note.append(n.comment); }
  }

  async function lineDone() {
    stats.lines++;
    const o = cur.op;
    const last = o.node(ids[ids.length - 1]);
    setFeedback('ok', li + 1 < lines.length ? 'Line complete! Next one coming…' : 'Line complete!');
    sound.play(last.tags?.includes('trap') || cur.trap ? 'done' : 'good');
    await sleep(settings.autoNext ? 1100 : 0);
    if (!settings.autoNext) {
      clear(lineBox);
      lineBox.append(h('button.btn.primary', { onclick: () => nextLine() }, icon('next'), 'Next line'));
      return;
    }
    if (!finished) nextLine();
  }

  async function done() {
    finished = true;
    await logIt();
    refreshPill();
    const answered = stats.right + stats.wrong;
    const acc = answered ? stats.right / answered : 0;
    clear(root);
    if (answered >= 4 && acc >= 0.9 && settings.confetti && !settings.reduceMotion) confetti(root);
    root.append(h('div.card.col', { style: { gridColumn: '1 / -1', alignItems: 'center', textAlign: 'center', padding: '40px', gap: '12px' } },
      icon(answered && acc >= 0.9 ? 'crown' : 'check', 'huge'),
      h('h1', !answered ? 'Session over' : acc >= 0.9 ? 'Great session!' : acc >= 0.7 ? 'Good work' : 'Keep at it'),
      h('div.row', { style: { gap: '30px', justifyContent: 'center' } },
        h('div.stat', h('b', answered ? pct(acc) : '–'), h('span', 'accuracy')), h('div.stat.good', h('b', String(stats.right)), h('span', 'right')),
        h('div.stat', h('b', String(stats.wrong)), h('span', 'missed')), h('div.stat', h('b', String(stats.lines)), h('span', 'lines'))),
      h('p.muted', !answered ? 'No moves answered this time.' : stats.wrong ? 'Missed moves come back in about 10 minutes, so they stick.' : 'Every move you got right comes back later, at a longer interval.'),
      h('div.row', { style: { gap: '8px' } },
        h('button.btn.primary', { onclick: () => go(op ? `#/train/${op.id}?mode=${mode}` : location.hash, true) }, icon('refresh'), 'Again'),
        op ? h('a.btn', { href: `#/train/${op.id}?mode=spar` }, icon('swords'), 'Spar') : null,
        h('a.btn', { href: '#/train' }, 'All openings'))));
  }

  nextLine();
  return {
    destroy() { finished = true; logIt().then(refreshPill); bv.destroy(); },
    onKey(e) {
      if (e.key === 'h' || e.key === settings.keys.hint) { hint(); e.preventDefault(); }
      else if (e.key === 'ArrowRight' && cur && pos >= ids.length) nextLine();
      else if (e.key === 'Escape') location.hash = '#/train';
    },
  };
}

function confetti(root) {
  const box = h('div.confetti');
  const colors = ['#f2b33d', '#4cc38a', '#5b8cff', '#d9437a', '#c58af9'];
  for (let i = 0; i < 80; i++) box.append(h('i', { style: { left: Math.random() * 100 + '%', background: colors[i % colors.length], animationDelay: Math.random() * 0.6 + 's', transform: `rotate(${Math.random() * 360}deg)` } }));
  root.append(box);
  setTimeout(() => box.remove(), 3200);
}

// ------------------------------------------------------------------ sparring

/**
 * Play the opening out against a bot that picks moves the way real players at
 * the chosen level do. While the game is inside your repertoire the bot picks
 * among the replies you prepared (weighted by how often people play them), so
 * every branch gets tested; afterwards it plays human moves from the data.
 */
async function sparring(view, op) {
  await ready.human;
  const root = h('div.trainer');
  view.append(root);
  const bv = new BoardView({ orientation: settings.autoFlip === false ? 'white' : op.side, movable: op.side, onMove: (u) => userMove(u) });
  const feedback = h('div.feedback');
  const note = h('div.lp-note');
  const moveBox = h('div.train-line');
  const info = h('div.small.dim');
  const bandBox = h('div');
  const drawBand = () => { clear(bandBox); bandBox.append(segmented(BANDS.map((b) => [String(b.id), b.short]), String(settings.sparringBand ?? 2), (v) => { setSetting('sparringBand', +v); })); };
  drawBand();
  root.append(h('div.board-col', bv.el),
    h('div.col', { style: { gap: '14px' } },
      h('div.card.col', { style: { gap: '10px' } },
        h('div.row', h('span.chip', 'Spar'), h('h2.grow', { style: { margin: 0 } }, op.name), h('a.btn.small.ghost', { href: '#/train' }, icon('x'), 'Stop')),
        h('div.lbl', 'Opponent plays like people rated'), bandBox,
        h('label.switch', h('input', { type: 'checkbox', checked: !!settings.sparringBookOnly, onchange: (e) => setSetting('sparringBookOnly', e.target.checked) }), 'Stop when we leave my repertoire'),
        h('div.row', { style: { gap: '8px' } }, h('button.btn.primary', { onclick: () => restart() }, icon('refresh'), 'New game'), h('button.btn', { onclick: () => takeBack() }, icon('prev'), 'Take back'), h('a.btn', { href: `#/edit/${op.id}` }, icon('edit'), 'Editor'))),
      h('div.card.col', { style: { gap: '10px' } }, feedback, note, moveBox, info)));

  let board, history = [], node = 'r', inBook = true, over = false, token = 0, deviations = 0, good = 0;

  function restart() {
    token++;
    board = op.boardAt('r');
    history = [];
    node = 'r';
    inBook = true;
    over = false;
    deviations = 0;
    good = 0;
    bv.setOrientation(settings.autoFlip === false ? 'white' : op.side);
    bv.setPosition(board, null, { shapes: [] });
    bv.setAuto('extra', []);
    clear(note); clear(moveBox); clear(info);
    say('', 'Play your opening. The bot answers like a real player.');
    if (!op.myTurnAt('r')) botMove();
  }

  function say(kind, text) {
    clear(feedback);
    feedback.className = 'feedback' + (kind === 'ok' ? ' ok' : kind === 'no' ? ' no' : '');
    if (kind === 'ok') feedback.append(icon('check'));
    if (kind === 'no') feedback.append(icon('x'));
    feedback.append(h('span', text));
  }

  function drawMoves() {
    clear(moveBox);
    const b = op.boardAt('r');
    history.forEach((u, i) => {
      const m = b.parseUci(u);
      const ply = (b.fullmove - 1) * 2 + (b.stm === WHITE ? 0 : 1);
      const num = ply % 2 === 0 ? `${ply / 2 + 1}.` : i === 0 ? `${(ply - 1) / 2 + 1}…` : '';
      moveBox.append(h('span.lp-mv', num + fmtSan(b.san(m))));
      b.make(m);
    });
  }

  /** Move the repertoire pointer after `u` was played (`board` already shows it). */
  function follow(u) {
    if (!inBook) return;
    const next = op.children(node).find((c) => c.uci === u);
    if (next) { node = next.id; return; }
    // transpositions: the same position elsewhere in the tree
    const elsewhere = op.findByKey(board.key());
    if (elsewhere.length) { node = elsewhere[0]; return; }
    inBook = false;
  }

  function apply(u, mover) {
    const m = board.parseUci(u);
    if (!m) return false;
    sound.forMove(board, m);
    board.make(m);
    history.push(uciOf(m));
    bv.setPosition(board, uciOf(m), { shapes: [] });
    drawMoves();
    if (!board.hasLegalMove()) {
      over = true;
      say(board.inCheck() ? (mover === 'me' ? 'ok' : 'no') : '', board.inCheck() ? (mover === 'me' ? 'Checkmate! You win.' : 'Checkmated. Take back and try again?') : 'Stalemate.');
    }
    return true;
  }

  async function userMove(u) {
    if (over) return;
    const my = token;
    const expected = inBook ? op.children(node).filter((c) => op.isMine(c.id)) : [];
    const wasBook = inBook && expected.length > 0;
    if (!apply(u, 'me')) return;
    if (wasBook) {
      const hit = expected.find((n) => n.uci === history[history.length - 1]);
      if (hit) { good++; say('ok', 'Book move'); clear(note); if (hit.comment) note.append(hit.comment); }
      else {
        deviations++;
        const sans = expected.map((n) => fmtSan(n.san)).join(' or ');
        say('no', `You left your repertoire: you prepared ${sans} here.`);
        bv.setAuto('extra', expected.map((n) => ({ orig: n.uci.slice(0, 2), dest: n.uci.slice(2, 4), brush: 'paleGreen' })));
      }
    } else if (inBook) say('', 'Past the end of your prepared line. Play on!');
    follow(history[history.length - 1]);
    if (!inBook && settings.sparringBookOnly) { over = true; finish(); return; }
    if (over) return;
    await sleep(settings.opponentDelay);
    if (my !== token) return;
    botMove();
  }

  function botMove() {
    if (over) return;
    const band = settings.sparringBand ?? 2;
    let pick = null;
    if (inBook) {
      // test the repertoire: choose among the prepared replies, weighted by how often people play them
      const kids = op.children(node).filter((c) => !op.isMine(c.id));
      if (kids.length) {
        const dist = human.distribution(board, { band, prev: history[history.length - 1] || '', source: settings.humanSource === 'personal' && human.personal ? 'personal' : 'auto' });
        const w = kids.map((n) => Math.max(0.03, dist.moves.find((x) => x.uci === n.uci)?.p || 0));
        pick = kids[sample(w)].uci;
      }
    }
    if (!pick) {
      const dist = human.distribution(board, { band, prev: history[history.length - 1] || '', source: settings.humanSource === 'personal' && human.personal ? 'personal' : 'auto' });
      const top = dist.moves.slice(0, 8);
      pick = top[sample(top.map((x) => Math.pow(x.p, 1.15)))]?.uci;
      if (inBook && op.children(node).length === 0) say('', 'You are past your preparation now: the bot plays what real players play.');
    }
    if (!pick || !board.parseUci(pick)) {
      // no human data for this position: any legal move keeps the game going
      const legal = board.legalMoves();
      pick = legal.length ? uciOf(legal[Math.floor(Math.random() * legal.length)]) : null;
    }
    if (!pick) return;
    const n = inBook ? op.children(node).find((x) => x.uci === pick) : null;
    apply(pick, 'bot');
    bv.setAuto('extra', []);
    follow(pick);
    clear(note);
    if (n?.comment && settings.trainOpponentNotes) note.append(n.comment);
    if (n?.tags?.includes('trap')) say('', 'Careful: this is a trap line. Find the punishment!');
    if (!inBook && settings.sparringBookOnly) { over = true; finish(); }
    if (history.length >= 80) { over = true; finish(); }
  }

  function finish() {
    clear(info);
    info.append(`Game over: ${good} book moves, ${deviations} slips. `, h('a', { href: `#/edit/${op.id}` }, 'Open the editor'), ' to add the moves you were unsure about.');
  }

  function takeBack() {
    if (!history.length) return;
    const myTurnNow = (board.stm === WHITE ? 'white' : 'black') === op.side;
    restartWith(history.slice(0, Math.max(0, history.length - (myTurnNow && !over ? 2 : 1))));
  }

  function restartWith(moves) {
    token++;
    board = op.boardAt('r');
    history = [];
    node = 'r';
    inBook = true;
    over = false;
    for (const u of moves) {
      const m = board.parseUci(u);
      if (!m) break;
      board.make(m);
      history.push(uciOf(m));
      follow(uciOf(m));
    }
    bv.setPosition(board, history[history.length - 1] || null, { shapes: [] });
    bv.setAuto('extra', []);
    drawMoves();
    say('', 'Your move');
    if (!board.hasLegalMove()) over = true;
    else if ((board.stm === WHITE ? 'white' : 'black') !== op.side) botMove();
  }

  restart();
  return { destroy() { token++; bv.destroy(); }, onKey(e) { if (e.key === 'ArrowLeft') takeBack(); } };
}

function sample(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}

