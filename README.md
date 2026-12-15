# Opening Forge

Build your own chess openings, find the traps real players at your level fall
into, invent new gambits, and drill everything until it sticks. A static web
app: no account, no server, everything runs in your browser (Stockfish too).

**Use it now:** <https://games.randomstuff.world/opening-forge/>. It works
offline after the first visit and can be installed as an app.

![The opening editor: a move tree with notes and grades, Stockfish lines and what real players chose](screenshot.jpg)

## What it does

- **My openings**: a move-tree editor with variations, comments, move and
  position symbols, arrows and circles, tags (trap, gambit, key move, sideline,
  skip in training), a name, a mnemonic and a colour for each opening. Undo and
  redo, transpositions, keyboard shortcuts, PGN import (files, pasted text or a
  Lichess study link).
- **Analysis**: Stockfish 19 (lite, WebAssembly) with several lines and arrows,
  an evaluation bar, and grades for every move (brilliant, great, best,
  excellent, good, book, inaccuracy, mistake, miss, blunder). "Brilliant" is
  strict: a real sacrifice that is the engine's top move and clearly better
  than anything else.
- **What people play**: for every position, how often players in five rating
  bands choose each move and how they score, from 4.8 million real Lichess
  games, with a small human move model for positions the games do not cover.
  Optional live Lichess explorer with your own token.
- **Trap Lab**: finds traps the way people make them by hand. It walks the
  likely games from a position, tests the moves real players at your level
  choose, keeps the ones Stockfish punishes, and checks how people answer the
  punishing move (the double traps like Legal's mate). Every trap shows how
  often people fall for it, how much it wins and how often you get there.
- **Gambit Forge**: invents gambits (ported from Gambiteer): a natural trunk
  from real games, a material offer checked by Stockfish, the accepted and
  declined lines with explanations, and the traps people fall into after it.
  Soundness, danger and surprise ratings, and how many real games ever
  reached it.
- **Library**: 43 hand-written lessons (famous gambits and openings with
  notes, traps and pitfalls) and all 3,865 named openings with how often real
  players reach them. One click to add any of them to your openings.
- **Train**: spaced repetition on every move of your lines (learn, review,
  drill, traps only), plus sparring against a bot that answers like real
  players at the level you pick, or like a player you scouted.
- **Scout a player**: downloads someone's public games from Lichess or
  Chess.com and shows what they play, how they score in each opening, and an
  explorer of their own moves. Make them "the opponent" and the trap finder,
  the human panel and sparring use their moves.
- **Exports**: PGN, an En Croissant repertoire, Lichess study chapters, a
  standalone HTML lesson, JSON backups and share links.
- **Make it yours**: 11 site themes, 20 boards (some textured), 26 piece sets,
  custom colours, fonts, sounds, coordinates, animation, blindfold mode, engine
  depth and lines, trap-finder thresholds, review intervals and every keyboard
  shortcut.

## Run it

Any static file server works. The repository includes a tiny one:

```
node tools/serve.js 3537
```

then open http://localhost:3537. Data (openings, progress, scouted players,
settings) is stored in the browser (IndexedDB and localStorage). Settings, Your
data shows how much is stored and can ask the browser to protect it from
automatic clean-up.

### Offline and install

Served from a real host, the site registers a service worker (`sw.js`) and can
be installed as an app (`manifest.webmanifest`, icons in `icons/`). After the
first visit it opens without internet, Stockfish and the games data included;
only scouting and Lichess study imports need the network.

- Code (html, js, css) is network-first, so a new release shows up at once.
- `data/`, `engine/`, `pieces/`, `vendor/` and `icons/` come from the cache.
  `data/` files are re-checked in the background (a cheap 304 when unchanged),
  so the next visit picks up rebuilt data. Bump `VERSION` in `sw.js` when you
  replace the engine, a piece set or a vendor file.
- On localhost the worker is off, so rebuilt files always show; add `?sw=1`
  to the address to try it there.

## Rebuilding the data

The site ships with its data; these are only needed to rebuild it.

| Tool | Makes |
|---|---|
| `node tools/build-openings.mjs` | `data/openings.json` from the Lichess `a.tsv`..`e.tsv` files |
| `node --max-old-space-size=12000 tools/build-human.mjs <lichess.pgn.zst> [maxGames]` | `data/human/tree.bin(.gz)` and `meta.json` from a Lichess database month |
| `node tools/train-model.mjs` | `data/human/model.json`, the human move model |
| `node tools/build-library.mjs [path/to/gambiteer/src/library/data.rs]` | `data/library.json` from Gambiteer's lessons, every move checked |
| `node tools/test-kernel.mjs`, `node tools/test-pgn.mjs` | tests for the move generator (against chess.js) and the PGN reader/writer |

`tools/cache/` holds downloads and logs for the builds; it is not part of the
site.

## Layout

```
index.html, css/          the app shell and styles
sw.js, manifest.webmanifest, icons/   offline mode and app install
card.jpg, screenshot.jpg   homepage card and link preview / README image
js/core/                  board, move generation, quick evaluation
js/engine/                Stockfish workers (live engine and a batch pool)
js/human/                 real-game tree, human move model, scouting
js/analysis/              move grades, explanations, trap finder, gambit forge
js/rep/                   openings (trees), PGN, named openings, exports
js/train/                 spaced repetition
js/editor/, js/pages/     the editor panels and one module per page
data/, pieces/, engine/, vendor/   data, piece sets, Stockfish, Chessground
```

## Credits

- [Stockfish](https://stockfishchess.org) 19, GPL-3.0, via
  [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0)
- [Chessground](https://github.com/lichess-org/chessground), GPL-3.0-or-later
- [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause (tests)
- [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), CC0
- [Lichess open database](https://database.lichess.org), CC0
- Piece sets from [Lichess](https://github.com/lichess-org/lila), each with its
  own license: see [pieces/LICENSES.md](pieces/LICENSES.md)
- Gambiteer: the gambit generator, lessons, explanations and names

The in-app Credits page lists all of them with their authors.

## License

GPL-3.0-or-later (because of Chessground and Stockfish). See [LICENSE](LICENSE).
Some piece sets are CC BY-NC-SA: remove them before any commercial use.
