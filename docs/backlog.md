# Backlog

All work for this project is tracked in [`backlog.csv`](../backlog.csv) at the repo root. It is the shared list that the owner and every agent read and work from. GitHub shows it as a table, and it opens in any spreadsheet app.

## Columns

| Column | Meaning |
|---|---|
| `id` | `VC-001`, `VC-002`, … Assigned in order, never reused |
| `title` | Short name of the item |
| `status` | See the lifecycle below |
| `priority` | `P1` (do first), `P2`, `P3` |
| `owner` | Who holds the item right now (`kenneth`, `planner`, `implementer`, `test-writer`, `reviewer`), empty if free |
| `spec` | Path to `docs/specs/<id>.md`. Required from `refined` on |
| `notes` | One line: context, or why it is blocked |

Keep every cell on one line. Details and acceptance criteria belong in the spec file, not the CSV. Quote a cell with `"…"` if it contains a comma.

## Lifecycle

```
idea → refined → ready → in-progress → review → done
                      (any of these can go to blocked, and back)
```

| Status | Meaning | Who moves it here |
|---|---|---|
| `idea` | Raw request, not yet specified | Anyone |
| `refined` | Spec written in `docs/specs/` with acceptance criteria | `planner` |
| `ready` | Approved to be built | **Owner only** |
| `in-progress` | Being built and tested | Main session, when work starts |
| `review` | Built and tested, waiting for review | `implementer` / `test-writer` |
| `done` | Reviewer approved, work committed | `reviewer` |
| `blocked` | Can't continue; reason in `notes` | Anyone |

## Rules

1. **Only the owner moves items to `ready`.** Agents never approve their own work for building.
2. **Only the main session writes `backlog.csv`.** Subagents read it and end their reply with a recommended change, such as `Backlog: VC-003 → refined`. The main session applies it. This keeps two agents from editing the file at once.
3. **One item per agent run.** If an item is too big, the planner proposes splitting it into new items.
4. **Commit backlog changes with the work they describe**, so history shows what changed and why.
5. **Check it after editing:** `node scripts/check-backlog.mjs`

## Commands

- `/backlog`: show the board grouped by status
- `/backlog add <title>`: add a new `idea`
- `/backlog refine <id>`: have the `planner` write a spec for an item
