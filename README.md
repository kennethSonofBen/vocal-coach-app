# Vocal coach app

A browser app for practising your part in a piece of choral or ensemble music. You load a score, pick the part you sing, and the app will play it, listen to you through the microphone and give live pitch feedback.

## What it does today

- **Open a score** exported from a notation app (`.musicxml`, `.xml` or compressed `.mxl`), or scan one (see below). Repeats, voltas and D.C./D.S./coda are played in performed order.
- **Pick your part**, and when two voices share a staff (for example Soprano and Alto), pick your voice.
- **Play** your part with Play, Pause/Resume and Stop, a tempo slider from 50% to 100% of the written tempo, and the current bar number. Your part is sung by a synthesized "ah" voice; the other parts play softly as accompaniment, with a volume slider for each.
- **Practise a passage:** choose From bar and To bar to start part-way through, and tick Loop to repeat it with a short gap between passes.
- **Sing along:** turn on the microphone (headphones recommended) to see your live pitch as a note and cents, and get hit/miss feedback for each note plus a summary at the end of each run. A latency adjustment lines your singing up with the playback.
- **Progressive accompaniment:** when it is on, each run where you hit at least 80% of the notes brings the other parts in a step (0, 25, 50, 100%), and the last stage mutes your own part.

## Scanning sheet music

"Scan sheet music" turns a PDF, scan or photo of printed music into a score, using an optional self-hosted OMR service ([Audiveris](https://github.com/Audiveris/audiveris), free and open source) in [`omr-service/`](omr-service/README.md). Run the service and start the app with `VITE_OMR_URL` set to its address. Without it, convert the file to `.mxl` with Audiveris or MuseScore and open it with "Open score". Recognition is not perfect, so check a scanned score against the original.

## Planned

Every item in [`backlog.csv`](backlog.csv) is built. New ideas go there as `idea` items.

## Getting started

You need Node.js 22 or newer.

```sh
npm install
npm run dev        # start the app at http://localhost:5173
```

| Command             | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Vite dev server                                                 |
| `npm run build`     | Typecheck and build to `dist/`                                  |
| `npm run check`     | Lint, format check, typecheck and unit tests. Run before commit |
| `npm test`          | Unit tests once with Vitest (`npm run test:watch` to watch)     |
| `npm run e2e`       | Playwright smoke tests in Chromium (starts the dev server)      |
| `npm run format`    | Format everything with Prettier                                 |
| `npm run lint`      | ESLint                                                          |
| `npm run typecheck` | TypeScript, no output                                           |

The first time you run `npm run e2e`, install the browser with `npx playwright install chromium`.

CI (GitHub Actions, [`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs `check`, the build and `e2e` on pushes to `main` and on pull requests.

## Stack and layout

TypeScript (strict), React and Vite. Vitest and Testing Library for unit tests, Playwright for end-to-end tests, ESLint and Prettier for style. `fflate` unzips `.mxl` files.

- `src/score/`: MusicXML and `.mxl` parsing, as pure functions
- `src/audio/`: tempo map, note scheduling and the playback clock as pure functions, plus the Web Audio part player
- `src/features/`: React UI
- `e2e/`: Playwright tests and fixtures
- `docs/specs/`: one spec per backlog item

Audio logic stays in pure functions, separate from React. Automated runs have no microphone, so audio code is tested with generated signals such as a sine wave at a known frequency.

## How work gets done

The project is also a place to practise agentic workflows with [Claude Code](https://claude.com/claude-code). Work is tracked in [`backlog.csv`](backlog.csv); the rules are in [`docs/backlog.md`](docs/backlog.md). Each item moves through `idea → refined → ready → in-progress → review → done`.

Five subagents in [`.claude/agents/`](.claude/agents/) do the work:

- **planner** turns an idea into a spec in `docs/specs/` with acceptance criteria and a token estimate.
- **implementer** builds a `ready` item, staying within its spec.
- **test-writer** writes tests from the spec's acceptance criteria.
- **reviewer** checks the change against the spec and marks it `done`.
- **retro** runs the lessons-learnt step: it compares the token estimate with the actual, records why they differ in [`docs/lessons.md`](docs/lessons.md) and updates the calibration rules the planner applies to the next estimate.

Only the owner moves an item to `ready`, and only the main session edits `backlog.csv`. In Claude Code, `/backlog` shows the board, `/backlog add <title>` adds an idea `/backlog refine <id>` asks the planner for a spec and `/backlog retro <id>` runs the lessons-learnt step. Check the file with `node scripts/check-backlog.mjs`.

See [`CLAUDE.md`](CLAUDE.md) for the full project rules.
