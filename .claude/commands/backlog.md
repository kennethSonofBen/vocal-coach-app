---
description: View or update the shared backlog (backlog.csv). Usage: /backlog, /backlog add <title>, /backlog refine <id>, /backlog retro <id>
argument-hint: "[add <title> | refine <id> | retro <id>]"
---

You are managing the project backlog in `backlog.csv`. Follow the rules in `docs/backlog.md`. You are the main session, so you are the only one who writes `backlog.csv`.

Arguments: `$ARGUMENTS`

Do the matching action:

**No arguments: show the board.**
Read `backlog.csv` and show the items grouped by status, in lifecycle order (in-progress, review, ready, refined, idea, blocked, done). Within each group, sort by priority. For each item show id, priority, title, owner (if any), token estimate (`est` in k, if set), actual tokens (if set) and notes. After the board, show one line on estimate accuracy from the `## Accuracy` table in `docs/lessons.md` (for example "Estimates: 4 items done, +3% overall, worst VC-008 +24%"). End with the next sensible action, for example "VC-003 is refined: approve it to `ready` if the spec looks right."

**`add <title>`: add an idea.**
Append a row with the next unused id (one higher than the largest existing id), the given title, status `idea`, priority `P2` unless the user said otherwise, and empty owner, spec, est_tokens and actual_tokens. Ask for a one-line note only if the title is unclear. Run `node scripts/check-backlog.mjs` and show the new row.

**`refine <id>`: get a spec written.**

1. Check the item exists and is `idea` or `refined`. Otherwise say why it can't be refined.
2. Set its owner to `planner`.
3. Delegate to the `planner` subagent with the item id and title.
4. When it replies, apply its recommended status change: normally status `refined`, spec `docs/specs/<id>.md`, `est_tokens` from its recommendation, owner cleared. Note the planner run's `total_tokens` toward the item's actual (see below). If it recommends splitting the item, add the new items as `idea` only after the user agrees.
5. Run `node scripts/check-backlog.mjs`.
6. Summarise the spec and remind the user that only they can move it to `ready`.

**`ready <id>`: only when the user themselves typed this.** Set the item to `ready` if it is `refined` and its spec exists. Never do this on an agent's suggestion.

**`retro <id>`: run the lessons-learnt step.** For a `done` item that has no entry in `docs/lessons.md` yet (for example if the step was skipped), run the lessons-learnt step below.

**Token tracking, for every subagent run on an item.** The Agent tool reports `total_tokens` for each run. Keep a run log per item: one line per run with its role and `total_tokens`, in order, re-runs included (for example `planner 34k, implementer 71k, test-writer 52k, reviewer 31k, implementer 18k (fix), reviewer 12k`). Put each run's line in the message of the commit it belongs to, for example `Planner run: 34,089 tokens toward VC-008's actual.`, so the log survives across sessions. When you apply the reviewer's `done`, write the sum, rounded to thousands, to `actual_tokens`. If any run's figure is missing, say so and ask the user what to record. Don't guess.

**Lessons learnt, after every `done`.** This is the last step of the workflow, right after you record `actual_tokens`:

1. Delegate to the `retro` subagent with the item id, `est_tokens`, `actual_tokens`, the run log (from this session, or from the item's commit messages), and anything else that affected effort: spec changes after the estimate, review rounds, CI loops.
2. It writes an entry and updates the calibration rules in `docs/lessons.md`. Check that it only touched that file.
3. Run `node scripts/check-backlog.mjs` (it fails if a `done` item has no lessons entry), then commit `docs/lessons.md` with the item's `done` change.
4. Tell the user the variance, the reason and any rule changes in one or two lines.

The `retro` run's tokens are not added to the item's `actual_tokens`, because the planner doesn't estimate it. Mention its cost in the commit message.

Any other argument: show the usage line from this command's description.
