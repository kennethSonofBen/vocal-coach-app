# vocal-coach-app

A web app that helps people practice singing: it listens through the microphone and gives live pitch feedback. The project is also a place to practice agentic workflows with a team of subagents.

## Stack

- **TypeScript** (strict) + **React**, built with **Vite**
- Audio: the browser's **Web Audio API** (`getUserMedia`, `AnalyserNode`/`AudioWorklet`); pitch detection written in plain TypeScript
- Tests: **Vitest** + Testing Library for unit tests, **Playwright** for end-to-end
- Lint/format: ESLint + Prettier

Scripts (`npm run <name>`):

- `check`: lint + format check + typecheck + unit tests (no Playwright); run before committing
- `test`: Vitest once (`test:watch` for watch mode)
- `e2e`: Playwright smoke tests (Chromium; starts the Vite dev server itself)
- `lint`: ESLint
- `typecheck`: `tsc` with no output
- `format`: Prettier write (`format:check` only checks)

A Claude Code hook in `.claude/settings.json` (`SubagentStop`) runs `scripts/format-hook.sh`, which runs `npm run format` whenever a subagent stops. It is a no-op before `npm install` and never blocks the agent.

## Running locally

"Open the app locally" means both the app and the OMR scanning service, so "Scan sheet music" works:

1. Start the OMR service from `omr-service/` (see its README) on `http://localhost:4319`, or reuse one that is already running. On Kenny's laptop Audiveris is at `/opt/audiveris/bin/Audiveris` (not on the PATH).
2. Start the app with `VITE_OMR_URL=http://localhost:4319 npm run dev` and check that the service's health check answers.

## Layout (target)

- `src/audio/`: mic capture and pitch detection, pure functions where possible
- `src/features/`, `src/components/`: UI
- `e2e/`: Playwright tests
- `docs/specs/`: one spec per backlog item

## Rules

- Keep audio logic in pure, testable functions, separate from React.
- No microphone exists in automated runs: test audio code with generated signals (e.g. a sine wave at a known frequency).
- Every feature comes with tests. Run `npm run check` before committing.
- Don't add dependencies a spec doesn't call for.
- Layout must stay stable: an element that appears, disappears or changes size (status pills, warnings, live feedback) must never push other elements around. Reserve its space up front or show it as an overlay. Specs and reviews check for this.
- CI (`.github/workflows/ci.yml`) runs `check` (lint, format, typecheck, unit tests, build) and `e2e` on pushes to `main` and on PRs.

## Agents and backlog

- Work is tracked in `backlog.csv`; rules in `docs/backlog.md`. Check it with `node scripts/check-backlog.mjs`.
- Agents in `.claude/agents/`: `planner`, `implementer`, `test-writer`, `reviewer`, and `retro` for the lessons-learnt step after `done`.
- Estimates learn from past items: `retro` records estimate vs actual in `docs/lessons.md`, and the `planner` applies its calibration rules.
- Only the owner moves items to `ready`. Only the main session edits `backlog.csv`.
