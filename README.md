# Vocal coach app

A web app for practising your part in a choir or ensemble piece. Load a score, pick your part and play it back at a comfortable tempo. Live pitch feedback from the microphone is on the way.

## What it does today

- **Open a score:** load a MusicXML file (`.musicxml`, `.xml`) or a compressed `.mxl` file, such as a MuseScore export. The app detects the format from the file's contents, not its name.
- **Pick your part:** each part is listed with its note count and range, for example "Tenor: 5 notes, G3–E4". If only one part has notes, it is picked for you. Notes are read as they sound, so transposing parts and the octave-down tenor clef come out right.
- **Play your part:** Play, Pause/Resume and Stop, with a tempo slider from 50% to 100% of the written tempo and the current bar number shown. Notes are played with a synthesized "ah" voice with gentle vibrato.

### Current limits

- Repeats are not expanded, so playback follows the written order (VC-018).
- When two voices share a staff, for example Soprano and Alto, both are played (VC-017).
- Microphone input, pitch detection and scoring are not built yet (VC-009 to VC-011).

## Getting started

You need Node.js 22 or later.

```sh
npm install
npm run dev
```

Then open the URL that Vite prints, usually http://localhost:5173, and choose **Open score**.

## Scripts

| Command           | What it does                                                          |
| ----------------- | --------------------------------------------------------------------- |
| `npm run dev`     | Start the Vite dev server                                             |
| `npm run build`   | Type-check and build for production into `dist/`                      |
| `npm run preview` | Serve the production build                                            |
| `npm run check`   | Lint, format check, type-check and unit tests (run before committing) |
| `npm test`        | Run the unit tests once (`npm run test:watch` to watch)               |
| `npm run e2e`     | Run the Playwright end-to-end tests in Chromium                       |
| `npm run format`  | Format all files with Prettier                                        |

CI in GitHub Actions runs `check`, `build` and `e2e` on every push to `main` and on pull requests.

## Project layout

- `src/score/`: MusicXML and `.mxl` loading and parsing into a plain data model (pure functions)
- `src/audio/`: tempo map, note scheduling, playback clock and the Web Audio part player
- `src/features/`: React UI (score picker, playback controls)
- `e2e/`: Playwright tests and fixtures
- `docs/specs/`: one spec per backlog item

Tech: TypeScript (strict), React, Vite, the Web Audio API, Vitest with Testing Library, Playwright, ESLint and Prettier. The only runtime dependency beyond React is `fflate`, used to unzip `.mxl` files.

## How work is organised

Work is tracked in [`backlog.csv`](backlog.csv), with the rules in [`docs/backlog.md`](docs/backlog.md). Each item moves from idea to refined, ready, in progress, review and done. Claude Code agents in `.claude/agents/` do the work: `planner` writes the spec, `implementer` builds it, `test-writer` tests it against the acceptance criteria and `reviewer` checks it. Only the owner approves items to `ready`. See [`CLAUDE.md`](CLAUDE.md) for the project rules.
