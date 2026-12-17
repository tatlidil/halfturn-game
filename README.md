# Halfturn

A single-player logic puzzle for iPhone in which every shape must look the same after a half turn around its star. It is a mobile take on the Tentai Show (Spiral Galaxies) puzzle family, built with TypeScript, Canvas and Capacitor.

<p>
  <img src="docs/screenshots/play.jpg" width="240" alt="A puzzle in progress">
  <img src="docs/screenshots/solved.jpg" width="240" alt="A solved board">
  <img src="docs/screenshots/night.jpg" width="240" alt="Daily puzzle in the night theme">
</p>

## What it does

- Split the board into one shape per star so that every shape is symmetric under a 180-degree turn around its star, holds together, and covers each tile once.
- Painting works in pairs: every tile you paint brings its twin (the tile half a turn away), so a shape can never be lopsided. A dashed guide shows the twin, and tiles cut off from their star are drawn faded.
- When a board is solved, each shape lifts off, turns 180 degrees and lands on itself, and each star plays a note on a pentatonic scale.
- Four books of 150 puzzles each (5x5 up to 10x12) and a daily puzzle that is the same for everyone on a given date, with the last 60 days playable. Every puzzle has exactly one answer that can be reached by reasoning alone.
- Undo, hints that always move toward the answer, best times, a daily streak, and a three-board interactive tutorial.
- Light, dark and night themes; 10 languages (English, Turkish, Spanish, French, German, Italian, Portuguese, Japanese, Korean, Chinese). Offline, no accounts.

## Tech

- **Stack:** TypeScript, Vite, Canvas 2D, Capacitor 8 (iOS) with the Haptics, Preferences, Share and Status Bar plugins. No other runtime libraries. Sound is synthesized with Web Audio.
- **Pure core.** `src/core/` is plain logic that runs in the browser and in Node: geometry on a doubled lattice so stars can sit on a tile centre, an edge or a corner (`grid.ts`), the solver, the generator, the play board, the codec and the catalog.
- **Logic solver** (`solver.ts`). It only removes options it can prove impossible, in three tiers: twins and reach, bottlenecks, and one-step what-ifs. If it fills the board, the answer is unique. Tests check it against a brute-force solution counter so it can never call an ambiguous puzzle unique.
- **Generator** (`generator.ts`, `tools/gen.ts`). Plants stars, grows every shape a symmetric pair of tiles at a time (favouring tiles that stick out, so shapes get arms instead of rectangles), merges trivial shapes when the union stays symmetric, keeps only boards the logic solver finishes, makes three candidates per slot and keeps the one that needs the most reasoning, then sorts each book by a difficulty score. Everything is seeded, so `npm run gen` always produces the same `src/data/puzzles.ts` (600 book puzzles and 1,540 daily puzzles, each with its stored answer).
- **Compact codec** (`codec.ts`). A puzzle is one short string: width, height and star coordinates in base 36, then the owner of each cell in base 62. Saves use the same packing, and decoding refuses anything that is not a valid board.
- **Symmetric board model** (`board.ts`). Every edit paints a tile together with its twin, so the board state can never break rule 1; undo is exact even mid-stroke.
- **Shape colours** (`color.ts`) are assigned per star so touching shapes never share an ink.
- **Defensive storage** (`src/meta/profile.ts`). Everything read back from storage is validated (records only for real puzzles, saves only with a sane shape, no prototype-key pollution), and blocked storage still gives a working game.
- **CSP per mode** (`vite.config.ts`): a Vite plugin writes a strict Content-Security-Policy into `index.html`, with the dev-server websocket allowed only in `serve` mode.

## Project layout

```
src/
  core/      grid.ts, solver.ts, generator.ts, board.ts, codec.ts, catalog.ts, color.ts, tutorial.ts, rng.ts
  data/      puzzles.ts (generated; the long strings are encoded puzzles)
  ui/        app.ts (screens and flow), boardView.ts (canvas, touch input, solve animation),
             theme.ts, i18n.ts, languages.ts, dom.ts (DOM helpers, no innerHTML)
  meta/      profile.ts (settings, records, saves)
  services/  storage.ts, haptics.ts, sound.ts, share.ts
test/        Node test runner suites
tools/
  gen.ts     puzzle generator
  e2e/       end-to-end play test in headless Chrome
  icon/      app icon renderer (with icon.html)
  look/      screenshot helpers for checking every screen by eye
ios/         Capacitor iOS project
DESIGN.md    rules, design and how puzzles are made
```

## Run it

Requires Node.js 22.18 or newer (the tools run `.ts` files directly).

```bash
npm ci
npm run dev          # http://localhost:5350
npm run build        # type-check and production build into dist/
npm run gen          # regenerate src/data/puzzles.ts (deterministic; about 15 minutes on 9 cores)
```

iOS (requires Xcode):

```bash
npm run build && npx cap sync ios && npx cap open ios
```

Set your own Apple Team ID in Xcode (Signing & Capabilities) before running on a device; `DEVELOPMENT_TEAM` is empty in this repository. The bundle id is `com.tatlidil.halfturn`; change it if you sign with your own team.

## Tests

```bash
npm test             # 49 tests in test/, under a second
```

- `core.test.ts`: geometry, solution checks, solver soundness against brute force, generator uniqueness and repeatability, board symmetry and exact undo, hints always reaching the answer.
- `codec-board.test.ts`: codec round-trips, malformed and truncated input, and a fuzz test that every one-character change to a shipped code is refused or still a valid puzzle.
- `catalog.test.ts`: every shipped puzzle has exactly one answer reachable by logic alone, no duplicates, daily calendar maths, tutorial boards.
- `profile.test.ts`: storage validation against garbage input, records, saves, streaks.
- `i18n.test.ts`: every language covers every string and keeps its placeholders.

End-to-end: `npm run build && npm run preview`, then `node tools/e2e/play.ts`. It reads the puzzles from the source, computes where each tile is on the canvas, and taps through real games in headless Chrome at phone size (the app has no test hooks). It needs Google Chrome; set `CHROME_PATH` if it is not in `/Applications`, and `HT_URL` if the preview is not on port 5351.

## How it was built

Halfturn is a personal project. It was built with an AI-directed workflow: I set the product direction, the design rules and the acceptance tests, and Claude Code agents wrote most of the implementation under that review.

## License

Copyright (c) 2026 Onur Tatlidil. All rights reserved. The source is published for review only.
