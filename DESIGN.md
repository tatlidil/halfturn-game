# Halfturn: design

> Every shape survives a half turn.

## Design goal

A puzzle that is honest. Many puzzle apps make you guess, hide progress behind timers, or let you get stuck on a
board with two answers. Halfturn makes one promise and keeps it in code: **every puzzle has exactly one answer, and
reasoning alone always gets you there.** A solver proves this for every board before it ships, and the test suite proves
it again on every run.

The puzzle family is old and little known: Nikoli's *Tentai Show* ("astronomical show"), also called *Galaxies* or
*Spiral Galaxies*. It is far less known than its cousins (Sudoku, nonograms, Wordle-style dailies), which makes it a
good candidate for a careful mobile version.

## The rule

The board has stars. Split it into shapes, one per star, so that:

1. every shape looks the same after a half turn (180°) around its star,
2. every shape holds together in one piece,
3. every tile belongs to exactly one shape.

Stars can sit in the middle of a tile, on the edge between two tiles, or on the corner where four tiles meet. The tiles
under a star always belong to it.

## What makes Halfturn different

- **Paint in pairs.** In the classic puzzle you draw walls and check symmetry in your head. Here every tile you paint
  brings its twin with it (the tile half a turn away around the star), so a shape can never be lopsided. Rule 1 is
  handled by your hand; your head works on rules 2 and 3. That makes the genre learnable in ten seconds.
- **The twin guide.** While you paint, a dashed line runs from the tile, through the star, to its twin. If the twin
  would fall off the board, the line ends in a cross outside the board and the tile shakes. The rule teaches itself.
- **Cut-off tiles fade.** Tiles that are not connected to their star are drawn faded, so a broken shape is visible.
- **The half turn.** When a board is solved, each shape lifts off the paper, turns 180° around its star and lands
  exactly where it was: the proof of the solution, played as an animation. Each star has its own note on a pentatonic
  scale, so the solve plays a short melody.

## Look and feel

Paper and ink, not glass and gradients. Warm off-white paper (dark mode: ink-black paper; night: a navy sky where the stars glow and turn gold when solved), ink outlines, shape colours
taken from risograph inks, with a fixed paper grain printed over the inked tiles. Serif headings (New York on iOS).
No mascots, no confetti, no streak guilt, no energy meters.

## Content

- **Four books, 150 puzzles each:** Gentle (5×5 and 6×6), Steady (7×9), Tricky (8×10), Fiendish (10×12). Each book is
  sorted from easiest to hardest.
- **Daily puzzle:** same for everyone on the same date. Monday 6×7 … Sunday 10×12. 220 puzzles per weekday, so more
  than four years before any repeat. Daily #1 is 9 November 2026, the night Halfturn was made.
- **Past days:** the last 60 days are playable.
- **How to play:** three tiny boards that teach by doing.

## How puzzles are made (`src/core/`)

1. **Partition** (`generator.ts`): plant stars spread over the board, then grow every shape a pair of tiles at a time
   (a tile and its twin), favouring tiles that stick out so shapes get arms and hooks instead of rectangles.
2. **Merge small shapes:** shapes that are a single tile, or nothing but the star's own tiles, give the player nothing
   to do. They are merged with neighbours whenever the union is still symmetric (the centre of a symmetric set must be
   its centroid, which makes this a cheap check).
3. **Solve** (`solver.ts`): a logic solver that only removes options it can prove impossible. If it fills the board,
   the answer is unique. Tiers: (1) twins and reach, (2) bottlenecks, (3) one-step what-ifs.
4. **Grade and pick** (`tools/gen.ts`): three candidates are made for every puzzle kept; the ones where the most of the
   board must be worked out win, then each book is sorted by a difficulty score (reasoning rounds, hard steps, tiles per
   star).

Everything is seeded, so `node tools/gen.ts` always produces the same `src/data/puzzles.ts`.

## Ideas for later

- iCloud sync of progress (needs a native plugin; adds a privacy line).
- Game Center leaderboards for the daily time.
- A "zen" book of huge boards for iPad.
- Weekly pack of hand-picked "beautiful" boards whose solution draws a picture.
