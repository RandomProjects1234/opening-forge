// Settings: every preference in one place, applied live, with a preview board.
import { h, clear, toast, confirmBox, download, pickFile, plural } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { settings, setSetting, setMany, resetSettings, onSettings, DEFAULTS } from '../settings.js';
import { UI_THEMES, FONTS, BOARD_THEMES, PIECE_SETS, boardSvg, pieceUrl } from '../ui/themes.js';
import { SOUND_STYLES, sound } from '../ui/sound.js';
import { BoardView } from '../ui/board.js';
import { Board } from '../core/board.js';
import { BANDS } from '../human/human.js';
import { RISK } from '../analysis/traps.js';
import { segmented } from './home.js';
import { repo } from '../rep/repo.js';
import { Opening } from '../rep/repertoire.js';
import { getProgress, saveProgress, totalDue } from '../train/srs.js';
import { seedStarters } from '../rep/starters.js';
import { db, local } from '../store.js';
import { setPill } from '../app.js';

const SECTIONS = [
  ['look', 'Look', 'palette'], ['board', 'Board & pieces', 'board'], ['notation', 'Moves & notes', 'pgn'], ['sound', 'Sound', 'sound'],
  ['engine', 'Engine', 'engine'], ['humans', 'Human data', 'users'], ['grading', 'Move grades', 'star'], ['traps', 'Trap finder', 'trap'],
  ['trainer', 'Trainer', 'train'], ['keys', 'Keyboard', 'keyboard'], ['data', 'Your data', 'db'],
];

const KEY_LABELS = {
  next: 'Next move', prev: 'Previous move', first: 'Go to the start', last: 'Go to the end of the line', flip: 'Flip the board',
  engine: 'Engine on/off', best: 'Play the engine move', comment: 'Write a comment', del: 'Delete the move', hint: 'Hint (trainer)', train: 'Train this opening',
};

export async function render(view, { args }) {
  const page = h('div.page.wide');
  view.append(page);
  const nav = h('nav.settings-nav');
  const body = h('div.settings-body');
  const preview = new BoardView({ orientation: 'white', movable: 'both', onMove: (u) => { const m = pv.parseUci(u); if (m) { pv.make(m); preview.setPosition(pv, u); } } });
  const pv = Board.fromFen('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  preview.setPosition(pv, 'g8f6');
  preview.setAuto('extra', [{ orig: 'f3', dest: 'g5', brush: 'green' }, { orig: 'c4', dest: 'f7', brush: 'red' }]);
  preview.setBadge('f6', 'book');
  const side = h('div.settings-preview.card', preview.el, h('div.small.dim', 'Preview: you can move the pieces.'),
    h('div.row', { style: { gap: '6px' } }, h('button.btn.small', { onclick: () => preview.flip() }, icon('flip'), 'Flip'), h('button.btn.small', { onclick: () => { sound.play('move'); } }, icon('sound'), 'Test sound')));
  page.append(h('div.page-head', h('div', h('h1', 'Settings'), h('div.sub', 'Everything applies right away and is saved in this browser.'))),
    h('div.settings-grid', nav, body, side));

  const sections = {};
  for (const [id, label, ic] of SECTIONS) {
    const sec = h('section.card.settings-sec', { id: 'set-' + id }, h('h2', icon(ic), label));
    sections[id] = sec;
    body.append(sec);
    nav.append(h('a', { href: `#/settings/${id}`, onclick: (e) => { e.preventDefault(); sec.scrollIntoView({ behavior: settings.reduceMotion ? 'auto' : 'smooth', block: 'start' }); history.replaceState(null, '', `#/settings/${id}`); } }, icon(ic), label));
  }

  // ------------------------------------------------------------------ controls
  const row = (label, control, hint) => h('div.set-row', h('div.set-label', h('b', label), hint ? h('span', hint) : null), h('div.set-control', control));
  const toggle = (key, label, hint, after) => row(label, h('label.switch', h('input', { type: 'checkbox', checked: !!settings[key], onchange: (e) => { setSetting(key, e.target.checked); after?.(); } })), hint);
  const range = (key, label, min, max, step, fmt, hint) => {
    const out = h('b.range-val', fmt(settings[key]));
    return row(label, h('div.row', { style: { gap: '10px' } }, h('input', { type: 'range', min, max, step, value: settings[key], oninput: (e) => { out.textContent = fmt(+e.target.value); setSetting(key, +e.target.value); } }), out), hint);
  };
  const choice = (key, label, opts, hint) => row(label, segmented(opts, settings[key], (v) => setSetting(key, v)), hint);
  const select = (key, label, opts, hint) => row(label, h('select', { onchange: (e) => setSetting(key, e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: settings[key] === v }, t))), hint);

  // look
  const themeGrid = h('div.swatch-grid');
  const drawThemes = () => {
    clear(themeGrid);
    for (const [k, t] of Object.entries(UI_THEMES)) {
      const v = t.vars;
      themeGrid.append(h('button.theme-swatch' + (settings.uiTheme === k ? '.on' : ''), { title: t.name, onclick: () => { setSetting('uiTheme', k); drawThemes(); } },
        h('div.ts-prev', { style: { background: v.bg } }, h('i', { style: { background: v.panel, borderColor: v.line } }, h('u', { style: { background: v.accent } }), h('s', { style: { background: v.fg2 } }))),
        h('span', t.name)));
    }
  };
  drawThemes();
  const accent = h('input', { type: 'color', value: settings.accent || (UI_THEMES[settings.uiTheme] || UI_THEMES.midnight).vars.accent, oninput: (e) => setSetting('accent', e.target.value) });
  sections.look.append(
    row('Theme', themeGrid),
    row('Accent colour', h('div.row', { style: { gap: '8px' } }, accent, h('button.btn.small.ghost', { onclick: () => { setSetting('accent', ''); accent.value = (UI_THEMES[settings.uiTheme] || UI_THEMES.midnight).vars.accent; } }, 'Theme default')), 'Buttons, highlights and the active menu item.'),
    select('font', 'Font', Object.keys(FONTS).map((k) => [k, k[0].toUpperCase() + k.slice(1)])),
    range('fontSize', 'Text size', 12, 18, 1, (v) => v + ' px'),
    range('radius', 'Corner roundness', 0, 24, 1, (v) => v + ' px'),
    toggle('reduceMotion', 'Reduce motion', 'Fewer animations everywhere.'),
    toggle('confetti', 'Celebrate good sessions', 'Confetti after a training session with 90% or more.'),
    toggle('sideCollapsed', 'Compact sidebar', 'Icons only.'));

  // board
  const boardGrid = h('div.swatch-grid.boards');
  const customRow = h('div');
  const drawBoards = () => {
    clear(boardGrid);
    for (const [k, t] of Object.entries(BOARD_THEMES)) {
      const light = k === 'custom' ? settings.boardLight : t.light, dark = k === 'custom' ? settings.boardDark : t.dark;
      boardGrid.append(h('button.board-swatch' + (settings.boardTheme === k ? '.on' : ''), { title: t.name, onclick: () => { setSetting('boardTheme', k); drawBoards(); } },
        h('div', { style: { backgroundImage: boardSvg(light, dark, t.texture), backgroundSize: '200% 200%' } }), h('span', t.name)));
    }
    clear(customRow);
    if (settings.boardTheme === 'custom') {
      customRow.append(row('Custom squares', h('div.row', { style: { gap: '10px' } },
        h('label.row', { style: { gap: '6px' } }, 'Light', h('input', { type: 'color', value: settings.boardLight, oninput: (e) => setSetting('boardLight', e.target.value) })),
        h('label.row', { style: { gap: '6px' } }, 'Dark', h('input', { type: 'color', value: settings.boardDark, oninput: (e) => setSetting('boardDark', e.target.value) })))));
    }
  };
  drawBoards();
  const pieceGrid = h('div.swatch-grid.pieces');
  const drawPieces = () => {
    clear(pieceGrid);
    for (const [k, p] of Object.entries(PIECE_SETS)) {
      pieceGrid.append(h('button.piece-swatch' + (settings.pieceSet === k ? '.on' : ''), { title: `${p.name} by ${p.by} (${p.license})`, onclick: () => { setSetting('pieceSet', k); drawPieces(); } },
        h('div', h('img', { src: pieceUrl(k, 'white', 'knight'), alt: '', loading: 'lazy' }), h('img', { src: pieceUrl(k, 'black', 'queen'), alt: '', loading: 'lazy' })), h('span', p.name)));
    }
  };
  drawPieces();
  sections.board.append(
    row('Board', boardGrid), customRow,
    row('Pieces', pieceGrid),
    range('boardSize', 'Board size', 360, 1000, 20, (v) => v + ' px', 'The largest it gets; it still shrinks to fit the window.'),
    choice('coords', 'Coordinates', [['inside', 'Inside'], ['outside', 'Outside'], ['all', 'Every square'], ['none', 'None']]),
    range('animation', 'Piece animation', 0, 500, 25, (v) => (v ? v + ' ms' : 'Off')),
    toggle('showDests', 'Show legal moves', 'Dots on the squares a piece can go to.'),
    toggle('highlightLast', 'Highlight the last move'),
    row('Last move colour', h('div.row', { style: { gap: '8px' } }, h('input', { type: 'color', value: rgbToHex(settings.lastColor) || '#9bc700', oninput: (e) => setSetting('lastColor', hexToRgba(e.target.value, 0.45)) }), h('button.btn.small.ghost', { onclick: () => setSetting('lastColor', '') }, 'Board default'))),
    toggle('highlightCheck', 'Highlight check'),
    toggle('evalBar', 'Evaluation bar', 'Next to the board in the editor.'),
    toggle('boardBadges', 'Move grade badges on the board', 'Brilliant, great, mistake and so on.'),
    toggle('drawOnBoard', 'Draw arrows with right-click', 'Shift, Ctrl or Alt for other colours. Arrows are saved with the move.'),
    toggle('rookCastle', 'Castle by moving the king onto the rook'),
    toggle('autoFlip', 'Flip the board to my side', 'Openings for Black are shown from Black\'s side.'),
    toggle('blindfold', 'Blindfold', 'Hide the pieces. For brave memorisers.'));

  // notation
  sections.notation.append(
    choice('notation', 'Notation', [['san', 'Letters (Nf3)'], ['figurine', 'Figurines (♘f3)']]),
    choice('moveList', 'Move list', [['columns', 'Table'], ['inline', 'Text']]),
    toggle('showComments', 'Show comments'),
    toggle('listBadges', 'Grade badges in the move list'),
    toggle('trainOpponentNotes', 'Show notes on the opponent\'s moves while training'));

  // sound
  sections.sound.append(
    toggle('sound', 'Sound'),
    range('volume', 'Volume', 0, 1, 0.05, (v) => Math.round(v * 100) + '%'),
    row('Style', h('div.row.wrap', { style: { gap: '6px' } }, Object.entries(SOUND_STYLES).map(([k, t]) => h('button.btn.small' + (settings.soundStyle === k ? '.primary' : ''), { onclick: (e) => { setSetting('soundStyle', k); for (const b of e.currentTarget.parentNode.children) b.classList.remove('primary'); e.currentTarget.classList.add('primary'); sound.play('move'); setTimeout(() => sound.play('capture'), 260); setTimeout(() => sound.play('check'), 520); } }, t)))));

  // engine
  const cores = navigator.hardwareConcurrency || 4;
  sections.engine.append(
    h('p.small.muted', 'Stockfish 19 lite (WebAssembly) runs on your computer: nothing is sent anywhere.'),
    toggle('engineOn', 'Engine on when the editor opens'),
    range('engineDepth', 'Live analysis depth', 10, 40, 1, (v) => String(v), 'How deep the live engine searches before it stops.'),
    range('engineLines', 'Lines shown', 1, 5, 1, (v) => String(v)),
    toggle('engineArrows', 'Engine arrows on the board'),
    range('batchDepth', 'Depth for grading every move', 10, 24, 1, (v) => String(v), 'Higher = better grades, slower.'),
    range('engineWorkers', 'Background engines', 1, Math.max(2, Math.min(8, cores - 1)), 1, (v) => String(v), `For grading and the trap finder. Your computer has ${cores} threads.`),
    range('engineHash', 'Memory (hash)', 16, 256, 16, (v) => v + ' MB'));

  // humans
  const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'lip_…', value: settings.lichessToken || '', onchange: (e) => setSetting('lichessToken', e.target.value.trim()) });
  sections.humans.append(
    h('p.small.muted', 'How likely people are to play each move comes from 4.8 million real Lichess games (CC0) bundled with the site, and a small model trained on them for positions the games do not cover.'),
    row('Your opponents are rated', segmented(BANDS.map((b) => [String(b.id), b.label]), String(Math.round(settings.band)), (v) => setSetting('band', +v)), 'Used by the human panel, the trap finder and the trainer.'),
    choice('humanSource', 'Move data', [['auto', 'Real games, then the model'], ['model', 'Only the model'], ['personal', 'A scouted player']], 'Scout a player to train against their real choices.'),
    range('prior', 'Trust in the model', 0, 60, 1, (v) => (v === 0 ? 'off' : `${v} games`), 'How many games the model is worth when real games are few.'),
    toggle('useExplorer', 'Use the live Lichess explorer', 'Asks lichess.org for positions the bundled games do not cover. Needs a free token.'),
    row('Lichess token', token, 'Create one at lichess.org/account/oauth/token (no scopes needed). Stored only in this browser, never in backups.'),
    select('explorerSpeeds', 'Explorer game speeds', [['blitz,rapid,classical', 'Blitz, rapid, classical'], ['rapid,classical', 'Rapid and classical'], ['bullet,blitz', 'Bullet and blitz'], ['blitz', 'Blitz only']]));

  // grading
  sections.grading.append(
    toggle('classify', 'Grade moves', 'Brilliant, great, best, excellent, good, book, inaccuracy, mistake, miss, blunder.'),
    choice('brilliant', 'Brilliant moves', [['strict', 'Strict'], ['normal', 'Normal'], ['off', 'Never']], 'Strict: only real sacrifices that are the engine\'s top move and clearly better than anything else.'),
    toggle('bookFromTree', 'Count popular moves as book', 'Moves played 400+ times in the real games count as theory.'));

  // traps
  sections.traps.append(
    range('trapMinFall', 'People fall for it at least', 0.02, 0.3, 0.01, (v) => Math.round(v * 100) + '%'),
    range('trapMinDrop', 'Win chance it throws away', 0.08, 0.6, 0.01, (v) => Math.round(v * 100) + '%'),
    range('trapMaxLen', 'Longest punishment', 3, 15, 1, (v) => v + ' plies'),
    range('trapDepth', 'Engine depth', 8, 22, 1, (v) => String(v)),
    range('trapScanPlies', 'Look ahead', 4, 24, 1, (v) => v + ' plies'),
    choice('trapRisk', 'Your risk', Object.entries(RISK).map(([k, r]) => [k, r.label]), 'Safe: only sound moves for you. Wild: anything that works against people.'));

  // trainer
  const iv = h('input', { type: 'text', value: settings.intervals.map(fmtDays).join(', '), onchange: (e) => {
    const list = e.target.value.split(/[,\s]+/).map(parseDays).filter((x) => x > 0);
    if (list.length >= 2) { setSetting('intervals', list.sort((a, b) => a - b)); toast('Review steps saved', 'good'); } else toast('Give at least two steps, like 4h, 1d, 3d, 1w', 'bad');
    e.target.value = settings.intervals.map(fmtDays).join(', ');
  } });
  sections.trainer.append(
    row('Review steps', iv, 'When a card comes back after each right answer. Use h, d, w, m (hours, days, weeks, months).'),
    range('newPerSession', 'New moves per session', 2, 50, 1, (v) => String(v)),
    range('opponentDelay', 'Opponent move delay', 0, 1500, 50, (v) => v + ' ms'),
    toggle('learnArrows', 'Show new moves before asking', 'Learn mode draws an arrow for moves you have never seen.'),
    range('hintAfter', 'Show the answer after', 1, 5, 1, (v) => `${v} wrong ${v === 1 ? 'try' : 'tries'}`),
    toggle('strictMain', 'Only the line\'s own move counts', 'Off: any move from your repertoire in that position counts as right.'),
    toggle('autoNext', 'Go to the next line automatically'),
    row('Sparring opponent', segmented(BANDS.map((b) => [String(b.id), b.short]), String(settings.sparringBand ?? 2), (v) => setSetting('sparringBand', +v))),
    toggle('sparringBookOnly', 'Sparring stops when we leave my repertoire'));

  // keys
  const keyList = h('div.col', { style: { gap: '4px' } });
  let stopGrab = null; // only one key button listens at a time
  const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn'];
  const drawKeys = () => {
    stopGrab?.();
    clear(keyList);
    const buttons = [];
    for (const [k, label] of Object.entries(KEY_LABELS)) {
      const btn = h('button.kbd-btn', keyName(settings.keys[k]));
      buttons.push([k, btn]);
      btn.onclick = () => {
        // switching to another key button cancels the one that was waiting
        stopGrab?.();
        for (const [kk, b] of buttons) { b.textContent = keyName(settings.keys[kk]); b.classList.remove('wait'); }
        btn.textContent = 'Press a key…';
        btn.classList.add('wait');
        const grab = (e) => {
          if (MODIFIERS.includes(e.key)) return; // wait for the real key
          e.preventDefault(); e.stopImmediatePropagation();
          stopGrab();
          if (e.key !== 'Escape') {
            const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
            const keys = { ...settings.keys };
            // a key can only do one thing: the action that had it takes this one's old key
            const clash = Object.keys(keys).find((x) => x !== k && keys[x] === key);
            if (clash) { keys[clash] = keys[k]; toast(`${KEY_LABELS[clash]} moved to ${keyName(keys[k])}`); }
            keys[k] = key;
            setSetting('keys', keys);
          }
          drawKeys();
        };
        addEventListener('keydown', grab, true);
        stopGrab = () => { removeEventListener('keydown', grab, true); stopGrab = null; };
      };
      keyList.append(h('div.set-row.slim', h('div.set-label', h('b', label)), h('div.set-control', btn)));
    }
    keyList.append(h('div.row', { style: { marginTop: '6px' } }, h('button.btn.small.ghost', { onclick: () => { setSetting('keys', { ...DEFAULTS.keys }); drawKeys(); } }, 'Default keys')));
  };
  drawKeys();
  sections.keys.append(h('p.small.muted', 'Click a key to change it, then press the new key (Esc cancels). Shift + arrows jump between variations in the editor.'), keyList);

  // data
  // storage health: size, whether the browser may evict it, and offline mode
  const usage = h('div.col.small.storage-status');
  async function drawStorage() {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    const kept = await navigator.storage?.persisted?.().catch(() => false);
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const sw = !!navigator.serviceWorker?.controller;
    clear(usage);
    if (est) usage.append(h('span.dim', `Using ${(est.usage / 1e6).toFixed(1)} MB of browser storage.`));
    if (navigator.storage?.persist) {
      usage.append(h('div.row.wrap', kept ? h('span.chip.good', 'Protected') : h('span.chip.warn', 'Not protected'),
        h('span.dim', kept ? 'The browser will not clear your openings to free up disk space.' : 'The browser may clear site data when the disk is nearly full.'),
        kept ? null : h('button.btn.small', { onclick: async () => {
          const ok = await navigator.storage.persist().catch(() => false);
          toast(ok ? 'Your data is protected' : 'The browser said no. It usually agrees once the site is installed or bookmarked.', ok ? 'good' : '', 5000);
          drawStorage();
        } }, icon('check'), 'Protect my data')));
    }
    usage.append(h('div.row.wrap', sw ? h('span.chip.good', 'Works offline') : h('span.chip', 'Online only'),
      h('span.dim', sw ? 'The site, the engine and the games data are cached: it opens without internet (scouting and study imports still need it).'
        : !('serviceWorker' in navigator) ? 'This browser cannot keep the site for offline use.'
        : local ? 'Offline mode is off on localhost so rebuilt files always show. Add ?sw=1 to the address to try it.'
        : 'Offline mode switches on after the next visit.')));
  }
  drawStorage();
  sections.data.append(
    h('p.small.muted', 'Your openings and training progress live in this browser (IndexedDB). Download a backup now and then, or to move to another computer.'),
    usage,
    h('div.row.wrap', { style: { gap: '8px', marginTop: '10px' } },
      h('button.btn.primary', { onclick: () => backup() }, icon('download'), 'Download a backup'),
      h('button.btn', { onclick: () => restore() }, icon('upload'), 'Restore a backup'),
      h('button.btn', { onclick: async () => { const n = await seedStarters(true); toast(`Added ${n} starter openings`, 'good'); } }, icon('plus'), 'Add the starter openings again')),
    h('div.row.wrap', { style: { gap: '8px', marginTop: '10px' } },
      h('button.btn.ghost', { onclick: async () => { if (await confirmBox('Reset all settings?', 'Themes, board, engine, trainer and keys go back to their defaults. Your openings stay.', 'Reset')) { resetSettings(); location.reload(); } } }, icon('refresh'), 'Reset settings'),
      h('button.btn.danger', { onclick: () => wipe() }, icon('trash'), 'Delete everything')));

  const off = onSettings(() => preview.refreshSettings());
  if (args[0] && sections[args[0]]) setTimeout(() => sections[args[0]].scrollIntoView({ block: 'start' }), 50);
  return { destroy() { stopGrab?.(); off(); preview.destroy(); } };
}

async function backup() {
  const ops = await repo.list();
  const progress = {};
  for (const op of ops) progress[op.id] = await getProgress(op.id);
  const { lichessToken, ...safe } = settings;
  void lichessToken;
  const data = { app: 'opening-forge', version: 1, exported: new Date().toISOString(), openings: ops.map((o) => o.toJSON()), progress, settings: safe };
  download(`opening-forge-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
  toast(`Backup of ${plural(ops.length, 'opening')} downloaded`, 'good');
}

async function restore() {
  const [file] = await pickFile('.json,application/json');
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('That is not a backup file', 'bad'); return; }
  if (data?.app !== 'opening-forge' || !Array.isArray(data.openings)) { toast('That is not an Opening Forge backup', 'bad'); return; }
  const have = new Set((await repo.list()).map((o) => o.id));
  const clash = data.openings.filter((o) => have.has(o.id)).length;
  if (!(await confirmBox('Restore this backup?', `${plural(data.openings.length, 'opening')} from ${String(data.exported || '').slice(0, 10)}.` + (clash ? ` ${clash} of them replace openings you have now.` : '') + ' Settings are restored too.', 'Restore'))) return;
  let ok = 0, bad = 0;
  for (const j of data.openings) {
    try {
      const op = Opening.fromJSON(j);
      if (!op.nodes?.r) throw new Error('no move tree');
      op.boardAt('r'); // throws on a broken start position
      await repo.save(op, { touch: false });
      if (data.progress?.[op.id]) await saveProgress(op.id, data.progress[op.id]);
      ok++;
    } catch (e) { console.warn('skipped opening in backup', e); bad++; }
  }
  if (data.settings && typeof data.settings === 'object') {
    const { lichessToken, ...rest } = data.settings; void lichessToken;
    // only settings this version knows, with the type it expects
    for (const k of Object.keys(rest)) if (!Object.hasOwn(DEFAULTS, k) || (DEFAULTS[k] !== null && rest[k] !== null && typeof rest[k] !== typeof DEFAULTS[k])) delete rest[k];
    if (rest.keys) rest.keys = { ...DEFAULTS.keys, ...rest.keys }; // older backups may lack newer actions
    setMany(rest);
  }
  totalDue().then((n) => setPill('train', n ? String(n) : ''));
  toast(`Restored ${plural(ok, 'opening')}${bad ? ` (${bad} damaged ${bad === 1 ? 'one' : 'ones'} skipped)` : ''}`, bad ? 'bad' : 'good');
}

async function wipe() {
  if (!(await confirmBox('Delete everything?', 'All openings, all training progress and all settings in this browser are deleted. This cannot be undone. Download a backup first if you might want them back.', 'Delete everything', true))) return;
  for (const op of await repo.list()) await repo.remove(op.id);
  await db.clear('progress').catch(() => {});
  for (const k of Object.keys(localStorage)) if (k.startsWith('of:')) localStorage.removeItem(k);
  local.set('seeded', true);
  location.hash = '#/';
  location.reload();
}

function keyName(k) { return k === ' ' ? 'Space' : k?.startsWith('Arrow') ? { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[k] : k?.length === 1 ? k.toUpperCase() : k || '–'; }
function fmtDays(d) { return d < 1 ? Math.round(d * 24) + 'h' : d >= 30 && d % 30 === 0 ? d / 30 + 'm' : d >= 7 && d % 7 === 0 ? d / 7 + 'w' : (Math.round(d * 10) / 10) + 'd'; }
function parseDays(t) {
  const m = /^(\d+(?:\.\d+)?)\s*([hdwm]?)$/i.exec(t.trim());
  if (!m) return 0;
  const n = +m[1];
  return { h: n / 24, d: n, w: n * 7, m: n * 30, '': n }[m[2].toLowerCase()];
}
function rgbToHex(c) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
  return m ? '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('') : '';
}
function hexToRgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; }
