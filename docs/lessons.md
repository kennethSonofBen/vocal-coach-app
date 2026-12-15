# Lessons learnt

The last step of every backlog item. After the reviewer approves an item and `actual_tokens` is recorded, the `retro` agent compares the estimate to the actual, writes an entry below, and updates the calibration rules. The `planner` reads this file before every estimate and applies the rules. See [Lessons learnt in docs/backlog.md](backlog.md#lessons-learnt).

## Calibration

Rules the `planner` applies when estimating. Each names the evidence; the `retro` agent keeps the list current.

1. **Planning runs:** estimate 35k, not 20-25k, for any item whose spec will get owner decisions or revisions. Measured planner runs were 36k and 34k against ~25k estimated (VC-007, VC-008).
2. **Browser-API wrappers tested through a hand-written fake** (Web Audio, `getUserMedia`, `AudioWorklet`): add 25% to the implementer and test-writer estimates. VC-008's fake `AudioContext` was flagged as the trickiest part and the item ran 24% over (VC-008). Applies to VC-009, VC-010, VC-011 and VC-012.
3. **Scope added after the estimate:** re-estimate each affected role from the split, don't add a flat amount. VC-008 added pause/resume and a voice-like tone for +20k and finished 44k over (VC-008; the link between the two is a guess, since the per-role split wasn't recorded).
4. **CI or config-only items:** the push/poll/fix loop costs less than feared when the workflow is small. Estimate ~65k for one workflow file plus a failure-path check, not 90k (VC-016).
5. **Pure parsing or data-model work with many edge cases** is estimated well as it is: keep the current approach (VC-007, +6%).

## Accuracy

| Item      | Estimate |  Actual | Variance |
| --------- | -------: | ------: | -------: |
| VC-006    |      150 |     141 |      -6% |
| VC-016    |       90 |      64 |     -29% |
| VC-007    |      175 |     185 |      +6% |
| VC-008    |      180 |     224 |     +24% |
| **Total** |  **595** | **614** |  **+3%** |

## Entries

Newest first. The four entries below were written when this step was added, from the backlog, the specs and the commit history. Only planner runs were logged per role then, so the rest of the split is unknown.

### VC-008: Play a selected part

Estimate 180k, actual 224k (+24%).

| Role                               | Estimate | Actual | Notes                                  |
| ---------------------------------- | -------: | -----: | -------------------------------------- |
| planner                            |       25 |     34 | spec revised twice for owner decisions |
| implementer, test-writer, reviewer |      155 |    190 | split not recorded                     |

**Why:** the scope grew twice after the first estimate (tempo cap, then pause/resume and a voice-like tone), and the estimate went up by only 20k. The spec named the hand-written fake `AudioContext` as the trickiest part; that is the likeliest place the extra went, but without per-role figures this is a guess.

**Lesson:** add 25% for browser-API work tested through a fake, re-estimate per role when scope grows, and record every run's tokens by role so the next retro can see where the gap is (calibration rules 1-3).

### VC-007: Load MusicXML and list parts

Estimate 175k, actual 185k (+6%).

| Role                               | Estimate | Actual | Notes                               |
| ---------------------------------- | -------: | -----: | ----------------------------------- |
| planner                            |       25 |     36 | owner decision on `fflate` mid-spec |
| implementer, test-writer, reviewer |      150 |    149 | split not recorded                  |

**Why:** the build roles came in on estimate; the whole overrun was planning, which took a revision for the owner's `fflate` decision.

**Lesson:** planning with owner decisions costs ~35k (calibration rule 1).

### VC-016: Run CI pipeline in GitHub Actions

Estimate 90k, actual 64k (-29%).

**Why:** the estimate allowed for several push/poll/fix loops, but the workflow passed with one failure-path round trip (break, then revert).

**Lesson:** small CI items need less contingency (calibration rule 4).

### VC-006: Project skeleton and npm run check

Estimate 150k, actual 141k (-6%).

**Lesson:** none: within ±15%, estimate was sound.
