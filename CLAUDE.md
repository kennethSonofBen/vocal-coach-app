# vocal-coach-app

A web app that helps people practice singing: it listens through the microphone and gives live pitch feedback. The project is also a place to practice agentic workflows with a team of subagents.

## Stack
- **TypeScript** (strict) + **React**, built with **Vite**
- Audio: the browser's **Web Audio API** (`getUserMedia`, `AnalyserNode`/`AudioWorklet`); pitch detection written in plain TypeScript
- Tests: **Vitest** + Testing Library for unit tests, **Playwright** for end-to-end
- Lint/format: ESLint + Prettier

The app skeleton isn't set up yet; the first build item creates it with these tools and a single `npm run check` (lint + typecheck + unit tests).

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

## Agents and backlog
- Work is tracked in `backlog.csv`; rules in `docs/backlog.md`. Check it with `node scripts/check-backlog.mjs`.
- Agents in `.claude/agents/`: `planner`, `implementer`, `test-writer`, `reviewer`.
- Only the owner moves items to `ready`. Only the main session edits `backlog.csv`.
