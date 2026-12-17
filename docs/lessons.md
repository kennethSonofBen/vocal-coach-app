# Lessons learnt

The last step of every backlog item. After the reviewer approves an item and `actual_tokens` is recorded, the `retro` agent compares the estimate to the actual, writes an entry below, and updates the calibration rules. The `planner` reads this file before every estimate and applies the rules. See [Lessons learnt in docs/backlog.md](backlog.md#lessons-learnt).

## Calibration

Rules the `planner` applies when estimating. Each names the evidence; the `retro` agent keeps the list current.

1. **Planning runs:** estimate 40k, and 50k when the item threads through four or more existing modules or the planner must take decisions without the owner. Planner runs averaged 41k across 13 items (28-55k) and never came in under 28k, whatever the item's size (VC-007 to VC-020; VC-014 53k, VC-018 46k, VC-019 55k and VC-020 46k against 50k). **Estimate 75k, not 50-55k, for a bug fix the planner settles alone that changes behaviour across five or more existing modules and must write a test-by-test audit of the existing tests** (which one encodes the bug, why every other one still passes): VC-034's planner ran 75k against 55k for about 47 lines of code across the scoring controller, `PlaybackControls`, `App`, `PitchLane` and `Lyrics`, with six numbered decisions and two open questions. That the per-test audit drives the cost is a guess from the spec, which spends a paragraph on it. **Touching only one component doesn't lower this; budget 90k when the planner also amends another item's data flow:** VC-033 was estimated at 70k as "like VC-034 but one component" and ran 94k; alone, it surveyed every element of `ScorePicker` that changes size, took seven decisions, audited the existing tests (including VC-020's 845-line async suite and the design tests) and reordered VC-020's save flow (save before show, a 500 ms timeout, a list guard). That the audit and the amendment, not the module count, drive the cost is a guess from the spec. Estimate 60-65k for a service item whose planner settles a file-format strategy (binary layout, linkage and fallback rules) alone, even when the investigation has been done outside the run and handed over: VC-031 ran 63k against 50k with the `.omr` findings supplied. Budget more if the planner must investigate the format itself (a guess; not yet measured). Estimate 65k when the item adds visible text or controls to the shared UI and rule 9's audit must check them against the unit and e2e queries (Playwright substring matching on `Play`, `Bar n`, order tests): VC-026 ran 67k against 50k for a small transport feature with no mockup. **That 65k band does not cover a planner that decides alone and extends earlier items' flows: budget about 95k when it carries the flows of four or more earlier items over to a new case and audits their tests, even with no Chromium, no prototype and no converter output.** VC-048 (nine decisions; the edit, save and download flows of VC-041 to VC-045 extended to files opened with Open score; six existing assertions changed) was estimated at 70k from this band and ran 94k, more than VC-045's 79k with a Chromium prototype. That reading the four editors' flows and their tests drove the cost is a guess from the spec. Planners that decide alone and audit the tests have not come in under 77k since VC-041 (VC-045 79k, VC-049 77k, VC-050 89k, VC-048 94k), so don't budget them under 80k. **Estimate 90k when the planner, without the owner, designs rule-heavy pure logic whose acceptance criteria give worked examples computed from fixtures** (shared ones or a new hand-written one), whether or not the item also adds UI: VC-027 (lyric display, with UI and a query audit) ran 86k against 60k, and VC-030 (lyric sharing across voices, no UI, no visible text) ran 88k against 70k. A UI audit doesn't explain the cost, since VC-030 had none; the rule design and the worked examples are the likely driver (a guess from the specs, consistent over both items). **Budget 100k when the planner also reads a real scan's converter output itself** (stems, voices, backup and forward in Audiveris MusicXML) to set the rules: VC-032's planner ran 101k against 70k, the largest single planner run outside the mockup items. **Budget about 105k when the planner, alone, designs new audio signal processing** (onset detection, pairing and rejection rules with worked examples) together with a Web Audio session, a UI block, persistence and an amendment to another item's behaviour: VC-024 ran 106k against 90k. **Budget about 120k when the planner, alone, designs a new visible UI block without a design source** (layout, wording, states) on top of table-tested pure rules with fixture-derived worked examples, a test-by-test audit of the existing tests, and amendments to two other items' flows: VC-023 (run summary) ran 119k against 90k, the largest single planner run so far. Each of those parts has cost 85-95k on its own (VC-027, VC-030, VC-033); together they add up. That the UI design without a mockup drove the extra is a guess from the run log, which says the planner looked at supplied PNGs that turned out to show no summary and then designed it itself. That figure is the top of the range, not the default for every UI-plus-rules item: VC-029 (rule-based singing advice with 11 worked examples from generated traces, a small advice card designed without a source, a test audit and one amendment, to VC-023's report) was estimated at 120k as "the VC-023 shape" and ran 97k. **Budget about 100k when the planner amends one other item and the new UI is a small card**, and keep 120k for two amendments or a larger UI block; that the second amendment and the size of the UI make the difference is a guess from comparing the two specs. **Budget about 130k when the planner prototypes its rules by running them on the real parser and a real score**, not only working examples on paper, even when the UI is small: VC-039 (breath rules from a real song, a parser field, small view additions to three items' components) was estimated at 105k as the 90-100k rules band and ran 128k, the largest single planner run so far. That the prototyping drove the extra is a guess from the run log. A prototype that only checks a file round trip (parse, patch, serialize, re-zip, re-parse), not the rules, costs less: **budget about 110k for an options survey plus a dialog designed without a source, fixture-derived rules with worked examples, a test audit, one amendment and a round-trip prototype on a real scan:** VC-041 was estimated at 120k for that shape and ran 110k. **Budget about 100k, not 90k, even for a small rule and a small extension of an existing dialog, when the planner decides alone, reads a real scan's converter output and prototypes the rule on the real module against the fixtures:** VC-042 ran 100k against 90k; its prototype found the backlog's premise wrong (the Hark scan's missing syllables sit on the other voice at the same beat, not one note late), and the planner kept the item as a general tool and proposed a follow-up. **Budget about 115k for VC-041's shape (decided alone, real scans read, round trip prototyped on the real modules against every fixture, a small dialog without a source, a test audit, one amendment) when it adds a parser refactor:** VC-044 was estimated at 105k between VC-042 and VC-041 and ran 113k. Reading real scan output alone has not yet cost under 100k (VC-032 101k, VC-042 100k, VC-044 113k). **Budget 85k, not 50-60k, when a layout bug's planner measures the bug and a candidate fix in Chromium across several dialogs or modes and viewports:** VC-049 ran 77k against 60k and VC-050 89k against 75k, both with no rules, scans or amendments; see rule 7. **The parts add up when one planner does both: budget about 210k for VC-039's rule prototyping on the real parser plus VC-049's Chromium measuring:** VC-043's planner (decided alone, rules run on every fixture in jsdom, 12 worked examples, DOM writes rechecked in Chromium, a dialog mock at four viewports, a test audit, a small amendment) was budgeted 130k as the VC-039 band and ran 217k, the largest single planner run so far, close to 130k plus 75k. **That 210k is the top, not the default: budget about 170k when the prototype reuses an earlier item's rules on the real parser (a field traced against every fixture) and the Chromium mock is of one new UI in one mode:** VC-046's planner (decided alone, a parser field run against the whole suite, move rules on every fixture, a mock at four viewports, a test audit, four amendments) was budgeted 210k as the VC-043 band and ran 169k. That reusing VC-043's rules rather than designing new ones made the difference is a guess from the spec. The 170k band held a second time: VC-052's planner (decided alone, three earlier items' rules re-run on the real parser against every fixture and a real scan, a Chromium mock of one dialog at four viewports, a test audit, two amendments) ran 167k against 170k. **Budget about 150k, not 110k, when a planner deciding alone prototypes a change to an earlier item's rules on the real modules against every fixture and runs the whole unit suite against the patched module for its audit, even with no Chromium and no UI:** VC-053 (a two-pass `shareLyrics` matching, before/after lyric lines per fixture, 2,193 tests run with 17 failures audited one by one, seven hand-derived worked examples) was budgeted 110k between VC-042 and VC-039 and ran 147k. Dropping the Chromium mock saved only about 20k against VC-052's 167k, so the fixture-wide prototype and the full-suite audit, not the browser, are the main cost (a guess from comparing the two specs). Planners that prototype on the real modules against every fixture have run 113-217k (VC-044 113k, VC-039 128k, VC-053 147k, VC-052 167k, VC-046 169k, VC-043 217k) when they design the rules themselves; VC-042's 100k for a small new rule is the only one under. **Budget about 70k when the main session or owner supplies the exact rule and the planner only prototypes it against every fixture and runs the whole unit suite for the audit** (no rule design, no Chromium, no UI): VC-054's planner (a three-step verse fallback in one pure function, every fixture compared before and after, 2,339 tests run with 2 failures audited) ran 68k against 70k. Designing the rule, not the prototype and suite run, is what pushes VC-053's shape to 150k (a guess from comparing the two specs). Restyles, whole-app layout audits and other items that change visible text or markup across most of the UI cost more: see rule 10 (VC-021 84k, VC-022 80k per run, VC-025 83k).
2. **Browser-API work tested through a hand-written fake** (Web Audio, `getUserMedia`, `AudioWorklet`): add 25% to the implementer and test-writer estimates (VC-008 +24%, VC-009 +28%, VC-011 +24%). This also covers IndexedDB, `crypto.subtle` and download helpers: VC-020's two build roles came in at 131k against 135k with the uplift (+21% over the base). Judge the two roles together: the implementer may write smoke and e2e tests itself, which moves cost between them (VC-020 implementer -21%, test-writer +17%).
3. **Integration with shared components** (`App`, `PlaybackControls`, the player or the scoring controller): add 40% to the implementer and test-writer, even for "one-parameter" changes. Items that crossed them ran +37% to +61% (VC-012, VC-013, VC-014, VC-017); self-contained items came within 11% (VC-010, VC-015, VC-020). `ScorePicker` on its own does not count as shared (VC-015, VC-020). This also applies when a parser or data-model change alters what existing fixtures produce, so that the shared components' tests must change even though their code doesn't: VC-019 ran implementer +43% and test-writer +31% with this rule left out. It also holds for markup-only changes to shared components: VC-021's build roles came in at 193k against 180k with the uplift (+7%), and VC-025 (markup wrappers and CSS slots in `App`, `PlaybackControls` and four panels, checked by a measurement-based e2e suite) left the uplift out and ran 122k against 95k, about what 85k plus 40% gives (119k). Use this instead of rule 2 when both apply. With the uplift, the two build roles together have come in at or under estimate since VC-020, even when the implementer writes the tests too: VC-022's implementer ran 166k (including a 90k stopped run) against 196k for implementer and test-writer, with no separate test-writer run. Don't apply it when the item only adds one new, self-contained block to a shared component (new props, a ref, a few stop calls) and rule 9's audit shows no existing test has to change: VC-026 added 61 lines to `PlaybackControls`, changed no existing test, and its build came in at 80k against 133k with the uplift (95k without). The same held for a `children` slot in `PitchLane` (6 lines) plus App wiring (18 lines) with every test in new files: VC-027's build came in at 83k against 154k with the uplift (110k without). The exception covers one block in one or two components, not markup changes spread over several shared components, even when the audit finds no existing test to change (VC-025).
4. **Budget a fix round, not generic slack,** for timing-sensitive playback and scoring code or rule-heavy logic (player timing, loop and scoring state machines, repeat and jump rules): 40k for an implementer fix plus a re-review. 4 of 13 items that logged every run needed one (VC-013 56k, VC-018 43k, VC-014 22k plus a longer review, VC-022 27k), and 10-20k slack never covered it. It is a budget, not a forecast: VC-019 needed none, and the unused 40k covered the build roles' overrun. Budget it when the item changes the state machine's transitions or timing, not when it only hooks a stop or cleanup call onto existing transitions. Don't extend it to async cancel guards in one self-contained component: VC-020 budgeted 40k for stale-result bugs across hashing, store lookup and fetch, was approved first time, and the unused budget was its whole -20%. Nor to a sound stopped on Play, selection change and unmount: VC-026 budgeted 40k for that, was approved first time, and the unused budget was more than half its -28%. Nor to a view that only reads the playhead (following it across pause, run end and loop passes) or to pure display rules tested by tables: VC-027 budgeted 40k for its lyric rules and its playhead-following view, was approved first time, and the unused budget was half its -28%. Nor to self-contained parsing whose rules are table-tested (zip offsets, containment links, ordering, fallbacks): VC-031 budgeted 40k under rule 8, was approved first time, and the unused budget hid a 30k overrun in planning and review. Nor to a pure, table-tested data step wired in with one line (VC-030, approved first time with no fix round budgeted). **But budget it when the item changes another recent item's logic or data flow**, however pure and table-tested its own core: VC-032's chord split was, yet its amendment to VC-030's `shareLyrics` let borrowed lyrics replace a chord partner's own words, and the fix round cost 42k (implementer 27k, re-review 14k) with none budgeted. The cross-item interaction, not the item's own rules, is what the reviewer catches. It is still a budget, not a forecast, for these items: VC-034 amended VC-022's lane lifetime and VC-027's lyric view, budgeted 40k, was approved first time, and the unused budget covered its planner and build overruns (34k). VC-033 amended VC-020's save flow, budgeted 40k, and was approved first time too. Since VC-019, 3 of 14 items needed a fix round (VC-022 27k, VC-032 42k, VC-029 40k); of the six that amended another item, two needed it (VC-032 and VC-029, not VC-033, VC-034, VC-024 or VC-023). Keep budgeting it for cross-item amendments and rule-heavy logic: once a fix round is needed it costs about 40k. The reviewer may send an item back for missing tests, not only for a bug: VC-029's code was approved as fine, but it asked for tests of untested rule branches (a boundary, a tie-break, two rarely firing rules), and a tests-only fix of 37 lines still cost 25k plus a 15k re-review. With many rules and worked examples, the spec should list a test per rule branch so the first build covers them (a guess at a cheaper path, not yet tried). But don't let it stand in for honest role figures: the unused budget covered overruns elsewhere five times in a row (VC-031, VC-033, VC-034, VC-024, VC-023), each time mostly the planner, so size the planner, build and reviewer lines as if it will be spent. VC-029 did so, spent the fix round, and still came in 12% under. VC-038 amended the layout of three items (VC-022, VC-025, VC-027) and changed the transport's rAF loop, budgeted 40k, and was approved first time; the unused budget covered the implementer's 21k overrun. Of the nine items that amended another item, two needed a fix round (VC-032, VC-029), both changing its logic or data flow; VC-041 changed VC-020/VC-033's save flow (a third caller of save-before-show, one more status-slot state) on top of rule-heavy syllabic logic, budgeted 40k and was approved first time, the unused budget half its -21%. Whether layout-only amendments can skip it is a guess, so keep budgeting it. A CSS-only layout fix measured in Chromium before the build can skip it: VC-049 and VC-050 budgeted none and were approved first time. VC-042 wrote into VC-041's edit state (read by its Escape and Save logic), budgeted 40k and was approved first time; the unused budget was more than its whole -14%, so of ten items that amended another, still two needed the round. VC-044 amended VC-041's save flow and status slot and refactored the parser everything uses (keeping `Score` output identical), budgeted 40k and was approved first time; the unused budget covered the implementer's 23k and the planner's 8k overruns, so of eleven items that amended another, two needed the round. VC-039 (rule-heavy breath logic, additions to VC-007's parser and VC-027's lyric view) was approved first time too, but before reopening its 40k already covered less than half of an 88k overrun across planner, build and review, so the fix round can't rescue role lines that are sized low. **The 40k is for a reviewer-driven fix, not an owner-driven redesign:** VC-039 was reopened after the owner tried it, and that round cost 142k (implementer 102k, re-review 40k); see rule 11. **Don't budget it for amendments to the `ScorePicker` save flow alone** (save-before-show, the status slot, a field on the stored scan record, a shared save helper): six items did exactly that and all were approved first time (VC-033, VC-041, VC-042, VC-044, VC-045, VC-048), and VC-045's unused 40k was its whole -16% (205k without it, against 206k actual). VC-048 budgeted none for extending every editor's save to opened files and needed none. Keep the 40k for amendments to another item's rules or data transforms (VC-032's `shareLyrics`, VC-029's report analysis), the only two of twelve amending items that needed the round. It is still a budget, not a forecast, there: VC-052 amended the same `shareLyrics` (borrowed-lyric donors) and VC-019/VC-032's `splitVoiceParts` names, with every existing test of both passing unedited, budgeted 40k and was approved first time; the unused round was its whole -9% (340k without it, against 347k). VC-053 changed `shareLyrics`' matching itself (17 existing assertions updated), budgeted 40k and was approved first time too; the unused round was more than its whole -6%. So far two of five transform amendments needed the round (VC-032, VC-029; not VC-052, VC-053, VC-054); keep it, but expect the item to come in under when it isn't spent. **Skip it for a tiny rule change (about 10-30 lines in one pure function) whose exact rule the spec states and whose planner ran it against every fixture and the whole unit suite:** VC-054 amended VC-027's `lyricFor` fallback, budgeted a trimmed 30k, was approved first time, and the unused round was about half its -35%. Neither item that needed the round had a fixture-wide prototype and full-suite run behind it (VC-053 and VC-052 had both and needed none); that this is why is a guess. If a tiny prototyped rule change needs a round, restore about 30k. That the save flow is safe to amend because its tests are thorough is a guess; if a save-flow item needs a fix round, restore the budget. **For a new dialog whose content changes while it is open (bar, part or voice navigation), budget the fix round at about 80k (implementer 65k, re-review 15k), not 40k:** VC-043 budgeted 40k for its rule-heavy logic, the rules passed review, and the round went on layout and focus instead (the dialog sized to its rows so bar navigation jumped 32-90 px; focus was lost when Next/Previous disabled itself). It cost 84k (66k + 18k), because the fix also measured the other dialogs per rule 9 and found the same jump in Edit lyrics (logged as VC-050). Rule 9's stability check held for the dialog itself in VC-046 (no jump, focus rules passed), so it prevents that kind of round. **But an overlay on a live view still needs the round, and budget about 100k (implementer 70k, re-review 30k) when it shares space with another item's transient element during a run:** VC-046 budgeted 80k for its in-lane edit control; the reviewer found the new "Edit in lane" overlay covered VC-039's breath cue at 320/375 px while playing, which the planner's static Chromium mock never reached. The completing fix (hide the control while playing or paused, 192 added lines) cost 69k plus a 32k re-review, about 101k; a further 48k went on a stopped implementer run caused by contradictory fix instructions (see rule 6), so the round cost 149k in all.
5. **Minimum per role:** planner 30k, implementer 45k, test-writer 40k, reviewer 30k, so about 150k for the smallest feature. **A tiny pure-function rule change goes under the implementer and reviewer minimums: implementer (with tests) about 35k, reviewer about 25k,** when the spec gives the rule exactly, names the one source file and every existing assertion to change, and the planner has already run it against every fixture and the full unit suite: VC-054 (`lyricFor` +24/-2, about 130 lines of tests over three existing test files, 2 assertion updates, no e2e) ran implementer 31k against 50k and reviewer 21k against 35k, approved first time. Together with rule 1's 70k planner and no fix round (rule 4), that shape costs about 130k. It does not cover a small change whose audit edits eight or more test files (about 95k, below). A CSS-only fix already measured and prototyped by the planner goes under the implementer minimum (VC-049 38k with a 153-line e2e file, VC-050 42k with about 200 added lines; see rule 7). Estimates of 15-20k for a role ran 50-100% over (VC-009, VC-017). **Who writes the tests:** the last three items had no test-writer run; the implementer wrote every unit, component and e2e test (VC-022, VC-026, VC-027). Estimate one "implementer (with tests)" line, not a separate test-writer, unless the main session says it will run one: about 80-85k for a feature with 500-800 lines of tests (VC-026 80k for 704 added lines, 514 of them tests; VC-027 83k for 1,136 added lines, 821 of them tests; VC-022's completing run 76k). The cost grows slowly with the test volume, so don't scale it line for line: VC-031 ran 82k for about 650 lines of service code and about 1,100 lines of tests, helpers and fixtures (61 new tests). VC-029 fits the same shape at 96k against 105k (about 390 lines of code over six source files including CSS, a new pure module and a new component; about 700 lines of tests over three new test files, additions to the controller test and a new e2e spec): estimate about 95-100k, without extra for a test helper or the worked examples. Smaller items land just under the band: VC-030 ran 71k against 75k for 121 lines of code and 622 lines of tests and a hand-written fixture. VC-032 held the band too: 84k against 85k for 735 added lines (about 200 of code, 522 of tests), including an unbudgeted 32-line amendment to VC-030's `shareLyrics`, so a small amendment fits inside the line; the cost it brings is the fix round (rule 4). **Don't go below the band for a small change spread over many files:** the number of modules and test files touched drives the cost more than the line count. VC-034 was estimated at 80k as "under the band" for about 47 lines of code and about 430 lines of tests, but they spanned five source files, six test files and an e2e spec, and the run took 94k (+18%). VC-053 repeated it exactly: estimated at 75k for about 60 lines of code and 350 of tests over one source file, it ran 94k (+25%) for 561 added lines (`shareLyrics.ts` +65/-13 against 40-60; about 500 lines of tests over eight existing unit files, a new 165-line frozen-copy "nothing else changes" test and two e2e specs) plus a full e2e run (217 pass). The planner cited VC-034 and still went under it. **Estimate about 95k for a small rule change whose audit edits eight or more existing test files, whatever the line count** (VC-034 94k, VC-053 94k). For a change touching five or more modules, each with its own test file, estimate about 95k with rule 3 included, plus about 5k for a new pure module: VC-023 ran 103k against 100k for that shape (about 320 lines of code over five modules plus CSS, about 860 lines of tests over five new test files, additions to one existing test file and an e2e spec, no existing test edited). About 95k also fits one component with a measurement-based e2e suite at two viewports and an amendment to another item's flow: VC-033 ran 97k against 90k (136 lines added and 58 removed in `ScorePicker`, 34 lines of CSS, a 174-line unit file and 274 lines of e2e, no existing test changed). **A new feature made of several new modules costs more than the band:** VC-024 added about 520 lines of code over eight source files (a pure timing-maths module, a Web Audio session, a component, storage, wiring) and about 980 lines of tests over nine test and helper files including e2e, and its one implementer run took 128k against 106k (85k plus rule 2's 25%). Estimate about 105k before the uplift for that shape, about 130k with rule 2. Rules 2 and 3 apply to that one line. **Add a large stylesheet and markup across four shared components and it reaches about 170k:** VC-038 (a Fullscreen hook, time maths and a small component, wiring in `App`, `PlaybackControls`, `PitchPanel` and `PitchLane`, 382 lines of CSS, about 1,200 lines of tests including two new and two changed e2e specs, 2,004 added lines in all) ran 171k against 150k (105k plus rule 3's 40%). Size the CSS and new hooks at twice the spec's line guess (VC-038: `global.css` 382 against about 200, `useFullScreen.ts` 151 against about 80). **The same 165-170k holds without a large stylesheet when the test volume reaches about 1,500 lines:** VC-039 (a new 242-line pure module with 55 unit tests, a parser field, view blocks in `PitchLane` and `Lyrics` for both normal and full-screen modes, App wiring, 86 lines of CSS, a new fixture and an e2e spec at two viewports, 2,145 added lines) was estimated at 115k as the 100k band plus 15k and ran 163k (+42%). Before picking a band, add up the spec's expected code and test lines: at about 2,000 added lines, estimate about 165k, whatever the split between code, CSS and tests. A feature that must work in both display modes (VC-038's full-screen and normal) doubles the view tests and e2e cases. **The 165k is for 2,000 lines spread over shared components or both display modes; estimate about 140k when they are new pure modules plus one new component wired into a non-shared one, in one mode, with no existing test changed:** VC-041 (two new pure modules, a dialog, `ScorePicker` wiring, 91 lines of CSS, about 860 lines of code and 1,370 of tests, 2,222 added lines) was estimated at 170k and ran 137k (-19%). That the shared components and second mode drive the difference is a guess from comparing the diffs. Its line guess held (about 750 lines of code with the component and CSS doubled, against about 860). **Small extensions of an existing component fit about 60k:** VC-042 ran 62k against 60k for about 130 lines of code with CSS and about 380 lines of tests added to three existing test files (512 added lines), with the component and CSS guess doubled again (about 150 planned). **For the same shape (a new pure module, one new dialog, the non-shared `ScorePicker`, no existing test changed), scale the build by added lines: about 100k at 1,100 lines (VC-023, VC-029), about 120k at 1,600 (VC-044), about 140k at 2,200 (VC-041).** VC-044 was estimated at 100k for about 1,250 lines and ran 123k for 1,630: the doubled dialog guess held (192 against 200), but the pure module ran 218 against 150, the parser refactor 51 against 30, and the tests about 1,075 lines against 800 (106 unit tests and 4 e2e). Size a new pure module with rule-heavy XML writes at about 1.5 times the first guess too, and tests at about twice the code (VC-041 1.6x, VC-044 1.9x). **Below the band, about 85k holds for a small new dialog, a store field and a new e2e file at about 870 added lines:** VC-045 was estimated at 75k for about 720 lines and ran 87k for 868 (about 150 of code, held against the doubled 170 guess; 718 of tests against 550, including a 397-line component test and a 198-line e2e spec). Don't go under about 85k for a feature with a new component and a new e2e file, and size the tests at about 1.3 times the first guess when the spec lists e2e round trips across reloads plus layout checks at three widths. **About 80k holds for a wiring change in one non-shared component with no new component, a new unit file, a new e2e file and several edited test files:** VC-048 ran 80k against 80k for about 620 added lines (89 changed lines in `ScorePicker`, a 319-line unit file, a 227-line e2e file, five edited unit files), including the browser checks the planner couldn't run and a full e2e suite run. Its tests came in at about 550 lines against the 1.3x guess of 650, so the 1.3x is an upper bound. The line scaling held at the top of the band: VC-043 was estimated at 140k for about 2,150 lines and ran 163k for 2,380 (+16%); the tests and the doubled dialog guess held (about 1,420 lines against 1,400; `PitchEditor.tsx` 297 against 300), but the rule-heavy pure module ran 522 against 350 even after rule 5's 1.5x, and CSS 109 against 80. Size a rule-heavy pure module that writes into converter output at about 2.2 times the first guess (VC-044 1.45x, VC-043 2.2x of the unscaled guess), and add about 10k per 200 lines above 2,200. **Over shared components, add about 15k, not 10k, per 200 lines above 2,000:** VC-046 (a pure `laneEdit.ts`, an edit hook, bar and lane overlay, a parser field, `PlaybackControls` lock, `ScorePicker` save bridge, App wiring, e2e at four viewports with a reload round trip, a full e2e suite run; 2,589 added lines against the spec's 2,800) was estimated at 200k (165k plus 10k per 200 lines) and ran 221k (+11%), so about 220k at 2,600-2,800 lines. **Add about 15k to the line scaling when the build also amends two or more earlier items' pure modules and reworks an existing dialog rather than adding a new one:** VC-052 was estimated at 110k for about 1,350 lines and ran 126k for 1,275 (about 480 of code, held against 450; about 800 of tests, under the 900 guess), with a full e2e suite run (216 pass). The lines held, so the extra is not size: the diff touched nine source files, among them `shareLyrics.ts`, `splitVoices.ts` and `lyricEdit.ts` from earlier items and a `LyricEditor.tsx` rework (136 added, 93 removed), plus seven test files, two of them existing. That the edits to existing modules, not the line count, drove it is a guess from the commit, consistent with VC-034.
6. **Scope added after the estimate:** re-estimate each affected role from the split, don't add a flat amount (VC-008). The same goes for a flaky test left by an earlier item: fixing it lands on the next item's test-writer, so add it to that item's estimate (VC-012). When the spec says another item must be amended (an open question, an "interaction" section), budget the amendment in this item's estimate unless the owner confirms the other item will carry it: VC-032's spec flagged that VC-030 needed changing, budgeted nothing, and the amendment landed in VC-032's build along with a 42k fix round. **When the owner rejects a spec and the item is re-planned,** count the rejected planner run at its logged actual and re-estimate every role from the new spec: VC-038's main session replaced the planner budget with both logged runs (110k + 123k), and the item came in 4% under. The rejected run is a sunk cost of the item, not a reason to trim the rewrite. A bug in an earlier item that the build finds and works around is logged as its own item and budgeted there, not in the item that found it (VC-045 found VC-044's dialog height bug and logged VC-049; VC-043's fix round found the Edit lyrics jump and logged VC-050). **When the planner overruns its own budget, the main session replaces it with the logged actual** (VC-038, VC-043, VC-048): VC-043's 370k became 457k and the item came in at +15% instead of +42% against the planner's figure; VC-048's 185k became 209k, +8% instead of +22%; VC-053's 275k became 312k, -6% instead of +7%. **When the main session amends the spec for a fix round, check each amended behaviour against the code condition it names before handing it over:** VC-046's first amendment said to reuse the breath cue's condition (`running && lane.running`, true while paused) but also to show the control when paused; the implementer stopped at 48k to ask, and the spec was re-amended (hidden while playing or paused) before a 69k completing run. The stopped run is the item's cost, not the planner's; a self-contradictory instruction costs a whole implementer start-up (about 50k).
7. **CI, config or CSS-only items:** estimate ~65k for one workflow file plus a failure-path check, not 90k (VC-016). **A CSS-only layout bug fix that the planner measures and prototypes in Chromium before writing the spec: about 155k, as planner 85k, implementer (with tests) 40-45k, reviewer 30k, no fix round.** VC-049 (a dialog grid row cap plus a short-height padding block, about 15 lines of CSS, a 153-line e2e file with 8 tests at four viewports, a one-line revert of VC-045's workaround) was estimated at 155k as 60/55/40 and ran 142k as 77/38/27, approved first time. The measuring moves the cost into planning: the planner measured every dialog and full-screen mode at four viewports, found the cause, and tested the fix by injecting CSS, so the implementer only applied it, confirmed the new e2e file fails without it, and the reviewer re-measured old against new CSS. VC-050 (a fixed dialog height and a reserved Voice slot, about 50 lines of CSS and TSX, about 155 lines of unit and e2e tests) was estimated at 155k as 75/50/30 and ran 160k as 89/42/29, approved first time; the planner measured two fixtures at four viewports before and after. The per-role minimums of rule 5 don't hold for this shape. If the planner can't run Chromium, expect the cost to move back into the build (a guess; not yet measured for a CSS-only fix). For a feature item it didn't show: VC-048's planner had no Chromium, and the implementer's browser checks fit inside its 80k line.
8. **Pure parsing or data-model work** is estimated well for the build roles when nothing else consumes the new output yet (VC-007 +6%, VC-018 implementer 58k against 55k). Add rule 4's fix round when the rules have many interacting edge cases in shared playback or scoring data (VC-018), not for a self-contained parser tested by tables (VC-031, see rule 4). When the change alters existing fixtures' output, apply rule 3 as well (VC-019). **Reviewer 55-60k, not 40k, when the item hand-writes a parser for a binary or external-tool format** (zip reading and writing, offsets and size limits, a tag tokenizer over converter output): VC-031's reviewer ran 57k against 40k, approved first time. That the bounds and safety review drives the cost is a guess. The same 55-60k held for rules checked against a real converter fixture plus an amendment to another item: VC-032's reviewer ran 57k against 45k and found the cross-item bug (which part drove the cost is a guess). It also held for new signal-processing maths reviewed with its session and UI: VC-024's reviewer ran 59k against 45k, approved first time (that the onset and pairing maths drove it is a guess). Rule-based analysis of already-scored run data (medians, drift, spread, entry timing) with a small UI card costs a little less: VC-029's reviewer ran 50k against 55k. **Reviewer about 25k for a tiny, fully specified pure-function rule change** (VC-054 21k against 35k; see rule 5). **Reviewer about 70k when it also checks the UI by screenshots across many viewports and states** (both display modes): VC-039's reviewer took mid-run screenshots at 5 viewports by 4 states on top of the rule review and ran 72k against 55k, approved first time, the largest reviewer run so far (VC-038 64k for two modes). That the screenshots drove the extra is a guess. Patching and re-zipping converter output, with a dialog checked at two viewports in one mode, held the 60k: VC-041's reviewer ran 62k against 60k, approved first time. **Reviewer about 40k for a small block added to an existing dialog that reuses its save path:** VC-042's reviewer ran 39k against 45k, approved first time. **About 50k for new XML writes to converter output on a reused round trip plus a parser refactor that keeps the output identical:** VC-044's reviewer ran 50k against 55k, approved first time. About 40k also held for a small confirm dialog, an optional field on the stored record and a save path refactored into a shared helper: VC-045's reviewer ran 40k against 45k, approved first time. **Reviewer about 50k, not 35-40k, when the item routes every existing editor through a new path,** even with no new dialog and a small diff: VC-048 (all four editors' saves and a download round trip in two formats for opened files, about 620 added lines) ran 51k against 35k, approved first time, reading the `ScorePicker` diff, the new unit file and four e2e specs. That the breadth of flows to check, not the diff size, drives the cost is a guess. **About 30k for a CSS-only fix the planner already measured**, even with an old-against-new re-measure at several viewports: VC-049's reviewer ran 27k against 40k and VC-050's 29k against 30k, both approved first time. **Reviewer about 75k for an in-place editor over three shared components checked at four viewports, including during a run:** VC-046's reviewer ran 75k against 65k and found the overlay covering VC-039's breath cue; its re-review ran 32k against 15k, since it re-checked the cue at the narrow viewports while playing and paused. Rules checked against a real scan plus an amendment to another item's transform, in an existing dialog, came in a little under the 60k: VC-052's reviewer ran 54k against 60k, approved first time. A rule change to the same transform with a fixture-wide audit and no UI held about 50k: VC-053's reviewer ran 52k against 50k, approved first time.
9. **Check spec thresholds and rules against the existing fixtures and tests before estimating.** If a rule might catch a widely used fixture, settle it in the spec, or budget a stopped implementer run (45-90k): VC-019's "at least 20%" rule split a stray voice in `two-parts.musicxml`, the implementer stopped at 49k, and the spec was amended before a second 44k run. The existing-test audit must cover behavioural tests, not only text and role queries: App-wide `Profiler` and render-count tests (e.g. `App.test.tsx` "does not re-render on identical pitch frames") whenever the spec adds per-frame renders, new state or new subscriptions. VC-022 audited every query but missed that test, and the implementer stopped at 90k until the owner chose to narrow it. It must also cover the `*.design.test.tsx` files when the spec moves or swaps elements: VC-025's audit missed an assertion in `src/App.design.test.tsx`, and the implementer had to replace the spec's header swap with an overlay alert (no stopped run; part of its +27k overrun, size unknown). When the spec changes the shared test setup (`src/test/setup.ts`), check the change against every test project Vitest runs, including the Node-environment `omr-service` tests: VC-024's `localStorage.clear()` broke 99 of them until guarded with `typeof window !== 'undefined'` (no stopped run; cost inside the implementer's 128k, size unknown). Check the spec's own test expectations against earlier items' limits and windows too, not only its thresholds: VC-039's spec expected a lyric line of 28 characters (`Sing out and sing on, breathe`) where VC-027 caps lines at 24, and a preview check of the fixture's first breath that the preview window can't reach; the implementer corrected both assertions (no stopped run; cost inside its 163k, size unknown). **Check the spec's worked examples against its own rules too:** derive each one by applying the rules to the fixture note by note, and list the notes the rules exclude. VC-041's example counted a grace note (D5) and a tie stop (G5) of `two-parts.musicxml` as slots that its own slot rule excludes; the fixture check read the fixture's lyrics and pitches but not the rule, and the implementer and reviewer followed the rule (no stopped run, cost small). **Mark prototype findings made only in jsdom as unchecked in the browser** and give them an e2e case: VC-041's prototype found that `XMLSerializer` drops the XML declaration, true in jsdom but not in Chromium; the e2e test caught it and the implementer replaced any leading declaration (cost inside its 137k, size unknown). The marking paid off again in VC-044: its planner had no Chromium and marked the DOM writes and the 375 px row wrap as unchecked, with e2e cases; the implementer ran them in Chromium and the 375 px case caught a real sideways scroll from the name field's width, fixed in the build (cost inside its 123k, size unknown). Give every new text input or dialog a narrow-viewport e2e case that checks for horizontal overflow, not only the button rows. The note-by-note check pays for itself: in VC-042 it found the backlog's premise wrong before the build, so the spec could say what the item will and won't fix and propose the right follow-up (cost inside the planner's 100k, see rule 1; the follow-up is budgeted as its own item, rule 6). **Narrow-viewport dialog checks must use a short height too, and check that the action buttons are reachable, not only horizontal overflow:** VC-044's checks ran only at 375 px wide with tall viewports, so its Edit details dialog shipped 734 px tall at 320 px wide with Save below a 640 px screen (`max-height` didn't cap it inside the grid backdrop). VC-045's 320x640 e2e case found it; the implementer logged it as VC-049 and moved its own case to 320x800 (cost inside its 87k, size unknown). Test every dialog at 320x640 as well as 375 px, asserting both overflow and that every button is inside the viewport. Measure every dialog, not only the one reported: VC-049's planner found VC-041's Edit lyrics dialog worse than the reported Edit details, and one shared fix covered all three. **Check that the controls stay put when the dialog's content changes, not only that it fits:** for every dialog with navigation (bar, part, voice, verse), measure the action buttons' positions before and after stepping to content of a different size, and specify a fixed dialog height or reserved slots. VC-043's planner measured fit at four viewports but not stability across bars, so its dialog sized to its rows and Next/Previous moved 32-90 px between bars; the reviewer sent it back under the layout-stability rule. **Also specify where focus goes when the focused control disables itself** (Next on the last bar, Previous on the first): VC-043 lost focus there and moved it to the Bar select in the fix. Its spec had marked the real component's focus order as unchecked in the browser, but gave no e2e case for it. **Make layout fixes and layout assertions font-independent:** local runs render in Inter, CI in a fallback system font, and their text widths differ, digits included. Don't let a fix rely on text widths (equal-width digits, two buttons fitting one line), don't assert a wrap or a shared line that holds for one font only, and prefer a grid, fixed columns or `font-variant-numeric: tabular-nums`; mark any measurement that depends on text width as font-dependent in the spec. VC-050's planner judged the Voice select's width constant "because voice ids are digits", which Inter's proportional digits break, and the implementer added an off-spec `tabular-nums` rule (cost small, inside its 42k). Two e2e tests (`editNotes`, `revertScan`) asserted that Download .mxl and Edit lyrics share a line at 320 px; they passed locally and failed CI from VC-045 on until the row became a grid (`28ae998`, outside any item's tokens). **A planner without Chromium can't see the fold: write fit criteria for page elements as "inside the viewport after scrolling into view"**, and keep "without scrolling" for dialogs and anything the spec places on the first screen. VC-048's criterion that the file row's buttons are inside the viewport at 320x640 couldn't hold, since the row starts below the fold; the implementer found it in the browser and scrolled the row into view in the e2e test (cost small, inside its 80k). **Audit the e2e design rules too, not only unit and e2e queries:** `e2e/design.spec.ts` requires every interactive target to be at least 44 px tall; VC-046's spec specified a 32 px button from its mock, and the build changed it to 44 px off-spec (cost small). **Measure every overlay in every run state, with other items' transient elements showing:** for anything laid over the lane or another live view, mock it while playing, paused and in a loop gap, with the breath cue, status pills and live feedback active, at 320 and 375 px. VC-046's mock measured only a stopped lane, so the overlay's collision with VC-039's breath cue during a run reached review (rule 4). Run Prettier on the spec before handing it over: VC-050's measurement table failed `format:check` and was reformatted in the build.
10. **Items built from a mockup** (restyles, new visual components from the design): planner 80k, not 50k, when it must turn a mockup into decisions without the owner and check every new visible string against the existing unit and e2e queries (VC-021 84k, VC-022 80k for the run that used the real mockup). The same 80k holds without a mockup for a whole-app audit that surveys most of the UI and specifies changes in many components: VC-025's planner surveyed 20 elements and specified fixes for 9 across 6 components, and ran 83k against 65k. Rule 10's 60k reviewer does not carry over to items without a mockup comparison: VC-025's reviewer ran 44k against 40k, and VC-023's 47k against 50k for a new UI block designed without a mockup. Give the planner the design source itself (the design canvas or mockup file), never PNG screenshots of the built app; if the source isn't available, ask before estimating. When the owner can't be asked, budget the planner as designing the UI alone (rule 1, VC-023: the supplied PNGs showed no summary and the planner ran 119k). VC-022's first planner run (77k) worked from screenshots, concluded the mockup had no lane and had to be rewritten, so planning cost 157k against 80k. Reviewer 60k, not 45k, for these items: VC-021 60k for 2,600 added lines, and VC-022 62k for a much smaller diff with one bug and a flaky e2e test to rule out (that the mockup comparison drives the cost is a guess). Use rule 3 for the build roles, and expect a stylesheet to run well past a line estimate (VC-021 `global.css` 996 lines against ~600 planned, VC-038 382 against ~200). **Budget about 120k, not 80-95k, when the planner also measures the mockup's PNGs, designs a browser-API mode (Fullscreen with a fallback) and amends several items' layout:** VC-038's rewrite ran 123k against 95k, the largest single planner run so far. Its first run, a sizing spec without a mockup that measured the app at eight viewports, prototyped the CSS and audited the tests, ran 110k against 85k: budget about 110k for that shape (rule 1's UI-without-a-source band). Mockups made by the main session from the owner's direction count as a design source. The 60k reviewer held for a 2,000-line diff (VC-038 64k against 65k).
11. **Real-time interaction features (cues, prompts that tell the singer to do something at a moment):** the spec must include a design-level timeline check: for each cue, list what the lane, scoring, guide voice and other cues still ask of the singer at the same moment, and make sure the cue never asks the singer to stop doing something (breathe, rest) while the UI still asks them to do it. VC-039's breath cue took the breath out of the previous note but left that note drawn, scored and played through it, and lit the cue a beat early while the note still sounded; the reviewer approved it, the owner found it on trying it, and the redesign (a shortened-notes helper wired into lane, scoring and guide voice, a two-phase cue, a spec rewrite) cost 142k against a 40k fix round. When the owner will try such an item before `done`, budget a try-out round of about 140k (implementer 100k, re-review 40k) in place of rule 4's 40k. One item so far; whether the timeline check prevents the round is a guess, not yet tried.

## Accuracy

| Item      |  Estimate |    Actual | Variance |
| --------- | --------: | --------: | -------: |
| VC-006    |       150 |       141 |      -6% |
| VC-016    |        90 |        64 |     -29% |
| VC-007    |       175 |       185 |      +6% |
| VC-008    |       180 |       224 |     +24% |
| VC-009    |       115 |       147 |     +28% |
| VC-010    |       185 |       206 |     +11% |
| VC-011    |       200 |       247 |     +24% |
| VC-012    |       170 |       273 |     +61% |
| VC-013    |       200 |       299 |     +50% |
| VC-014    |       190 |       261 |     +37% |
| VC-015    |       170 |       183 |      +8% |
| VC-017    |       110 |       166 |     +51% |
| VC-018    |       160 |       244 |     +53% |
| VC-019    |       260 |       263 |      +1% |
| VC-020    |       265 |       213 |     -20% |
| VC-021    |       275 |       337 |     +23% |
| VC-022    |       361 |       412 |     +14% |
| VC-026    |       263 |       190 |     -28% |
| VC-027    |       294 |       213 |     -28% |
| VC-031    |       215 |       201 |      -7% |
| VC-030    |       185 |       196 |      +6% |
| VC-032    |       200 |       283 |     +42% |
| VC-025    |       200 |       250 |     +25% |
| VC-034    |       215 |       205 |      -5% |
| VC-033    |       245 |       231 |      -6% |
| VC-024    |       281 |       293 |      +4% |
| VC-023    |       280 |       268 |      -4% |
| VC-029    |       320 |       283 |     -12% |
| VC-038    |       490 |       468 |      -4% |
| VC-039    |       315 |       505 |     +60% |
| VC-041    |       390 |       309 |     -21% |
| VC-042    |       235 |       202 |     -14% |
| VC-044    |       300 |       285 |      -5% |
| VC-045    |       245 |       206 |     -16% |
| VC-049    |       155 |       142 |      -8% |
| VC-043    |       457 |       524 |     +15% |
| VC-050    |       155 |       160 |      +3% |
| VC-048    |       209 |       225 |      +8% |
| VC-046    |       555 |       615 |     +11% |
| VC-052    |       380 |       347 |      -9% |
| VC-053    |       312 |       293 |      -6% |
| VC-054    |       185 |       121 |     -35% |
| **Total** | **10337** | **10880** |  **+5%** |

By role, for the nine overnight items (VC-009 to VC-018), which logged every run: planner 180k estimated against 365k actual (+103%), implementer 510k against 635k (+25%), test-writer 415k against 575k (+39%), reviewer 285k against 330k (+16%), fix rounds 0 against 120k, slack 110k against 0.

## Entries

Newest first. The nine entries from VC-009 to VC-018 were written in one pass after the overnight run, from each item's run log; those planners estimated before this file existed, so they applied no rules. The four older entries were written when this step was added, when only planner runs were logged per role.

### VC-054: Lyric line shows a later verse's word in verse 1

Estimate 185k, actual 121k (-35%).

| Role                     | Estimate | Actual | Notes                                                                                                         |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------------------------------- |
| planner                  |       70 |     68 | rule supplied by the main session; prototyped on every fixture, whole unit suite run (2,339 tests, 2 failing) |
| implementer (with tests) |       50 |     31 | one run; 152 added lines over 4 files: `lyrics.ts` +24/-2, ~130 lines of tests, the 2 named assertion edits   |
| reviewer                 |       35 |     21 | approved first time                                                                                           |
| fix round                |       30 |      0 | not needed                                                                                                    |

**Why:** the build and review lines were sized at the rule 5 minimums plus a margin, and the trimmed fix round was kept, for a change the spec had already reduced to one function, an exact rule, and the two assertion edits found by the planner's full-suite run; the implementer and reviewer needed about 60% of their lines and the unused 30k round was about half the gap. The planner's 70k held. The spec didn't change after the estimate (one commit, `bdc85d0`). Kenny was waiting live; a laptop session built an equivalent fix in parallel (`02c4112`), which isn't counted here.

**Lesson:** for a tiny pure-function rule change whose rule the spec states exactly and that the planner has run against every fixture and the full unit suite, estimate about 130k as planner 70k, implementer (with tests) 35k, reviewer 25k and no fix round (calibration rules 1, 4, 5 and 8 updated).

### VC-053: Borrowed lyrics never drop a word

Estimate 312k, actual 293k (-6%). The planner's spec said 275k; the main session replaced its 110k planner line with the logged 147k (rule 6).

| Role                     | Estimate | Actual | Notes                                                                                                                                             |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| planner                  |      147 |    147 | spec budgeted 110 (+34%); decided alone, rule prototyped on the real modules against every fixture, whole unit suite run against the patch        |
| implementer (with tests) |       75 |     94 | one run; 561 added lines over 11 files (spec ~400): `shareLyrics.ts` +65/-13, 17 assertion updates in 8 files, 165-line frozen-copy test, e2e 217 |
| reviewer                 |       50 |     52 | approved first time; also found an unrelated flaky VC-052 zip-timestamp test (fixed by the main session outside this item, `10f16cc`)             |
| implementer (fix)        |       25 |      0 | not needed                                                                                                                                        |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                                                                        |

**Why:** two role lines were sized low and the unused 40k fix round covered both. The planner ran 37k over its own 110k: it ran the whole unit suite against a patched `shareLyrics` and audited all 17 failures, on top of prototyping against every fixture, which costs about what VC-052's planner did without the Chromium mock (that the full-suite audit is the driver is a guess from the spec). The implementer ran 19k over (+25%) for a one-module change spread over eight existing test files, a new test file and two e2e specs, the same shape and the same 94k as VC-034, which the spec cited and still went under. The spec didn't change after the estimate (one commit, `9b933c7`). Kenny found the bug by comparing a full playback against Edit lyrics; a parallel laptop session built an overlapping fix, which isn't counted here.

**Lesson:** budget about 150k for a planner that prototypes on the real modules against every fixture and runs the full unit suite for its audit, even with no Chromium, and about 95k for a build whose audit edits eight or more existing test files, however small the code change (calibration rules 1, 4, 5, 6 and 8 updated).

### VC-052: Edit lyrics matches the part you practise

Estimate 380k, actual 347k (-9%).

| Role                     | Estimate | Actual | Notes                                                                                                                                           |
| ------------------------ | -------: | -----: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| planner                  |      170 |    167 | decided alone; earlier rules re-run on the real parser against every fixture and the Hark scan, Chromium mock at four viewports, two amendments |
| implementer (with tests) |      110 |    126 | one run; 1,275 added lines over 15 files (spec ~1,350): ~480 code, ~800 tests; amended `shareLyrics`, `splitVoices`, `lyricEdit`; full e2e 216  |
| reviewer                 |       60 |     54 | approved first time                                                                                                                             |
| implementer (fix)        |       25 |      0 | not needed                                                                                                                                      |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                                                                      |

**Why:** the whole under-run is the unused 40k fix round, budgeted under rule 4 because the item amended VC-030's `shareLyrics` (the transform whose amendment needed a round in VC-032); without it the estimate was 340k against 347k (+2%). The planner and reviewer held; the implementer ran 16k over (+15%) with fewer lines than planned, so the extra likely came from editing three earlier items' modules and reworking `LyricEditor.tsx` (93 lines removed) rather than from size (a guess from commit `8c58ef9`). The spec didn't change after the estimate (one commit, `9be900d`). The item fixed a bug Kenny hit while testing; in parallel, a Remote Control session on his laptop made an overlapping fix (the editor message and a lane bug where a note with no verse 1 lyric showed its verse 2 word), which isn't counted here. Kenny is choosing which to keep, so some of this item's cost may be discarded.

**Lesson:** when the build amends two or more earlier items' pure modules and reworks an existing dialog, add about 15k to rule 5's line scaling; keep rule 4's round for transform amendments but expect it to go unspent about one time in three (calibration rules 1, 4, 5 and 8 updated).

### VC-046: Edit notes in the pitch lane

Estimate 555k, actual 615k (+11%).

| Role                     | Estimate | Actual | Notes                                                                                                                                                                              |
| ------------------------ | -------: | -----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| planner                  |      210 |    169 | decided alone; parser field run on the whole suite, move rules on every fixture, Chromium mock at four viewports (stopped lane only)                                               |
| implementer (with tests) |      200 |    221 | one run; 2,589 added lines over 19 files (spec ~2,800); full e2e suite; off-spec 44 px button, MIDI undo clean-up, C0-B8 range                                                     |
| reviewer                 |       65 |     75 | changes requested: "Edit in lane" overlay covered VC-039's breath cue at 320/375 px during a run                                                                                   |
| implementer (fix)        |       65 |    117 | 48k stopped: amended spec said reuse the cue's condition (true while paused) and also show when paused; 69k completing run, 192 added lines; confirmed a VC-039 bug, logged VC-051 |
| reviewer (re-review)     |       15 |     32 | approved                                                                                                                                                                           |

**Why:** the planner came in 41k under, which hid most of the overrun; the gap is the fix round (149k against 80k) plus smaller build and review overruns (+21k, +10k). The round was not the dialog-stability kind rule 4 budgeted for: the planner's Chromium mock measured only a stopped lane, so the overlay's collision with VC-039's breath cue during a run reached review; then the main session's first spec amendment contradicted itself (commit `b568dcd`, run log), costing a 48k stopped implementer run before the re-amendment and a 69k fix (`d28e4f5`). The off-spec 44 px button came from a test audit that missed `e2e/design.spec.ts`'s target-size rule. The spec changed only after review (two amendment commits).

**Lesson:** mock every overlay on a live view in every run state with other items' transient elements showing, audit the e2e design rules, and have the main session check fix-round amendments against the code condition they name; budget about 100k for an overlay's fix round, about 220k for a 2,800-line build over shared components, and about 170k, not 210k, for a planner that reuses earlier rules (calibration rules 1, 4, 5, 6, 8 and 9 updated).

### VC-048: Edit scores opened from a file

Estimate 209k, actual 225k (+8%). Against the planner's own 185k, before the main session replaced its 70k planner budget with the logged 94k, +22%.

| Role                     | Estimate | Actual | Notes                                                                                                             |
| ------------------------ | -------: | -----: | ----------------------------------------------------------------------------------------------------------------- |
| planner                  |    70/94 |     94 | own budget 70k; decided alone (nine decisions), extended VC-041 to VC-045's flows, test audit; no Chromium        |
| implementer (with tests) |       80 |     80 | one run; ~620 added lines (89 in `ScorePicker`, 319-line unit file, 227-line e2e); browser checks, full e2e suite |
| reviewer                 |       35 |     51 | approved first time; read the `ScorePicker` diff and four e2e specs                                               |

**Why:** the build held exactly; the gap is the planner (+24k, +34%) and the reviewer (+16k, +47%). The planner priced itself at rule 1's 65k band for visible controls with a query audit, but it decided alone and carried the edit, save and download flows of four earlier items over to opened files, and ran above VC-045 (79k with a Chromium prototype) without any measuring; that reading those flows and their tests drove it is a guess from the spec. The reviewer was budgeted under VC-042/VC-045's 40k for a small diff, but had every editor's flow and the download round trip in two formats to check, across four e2e specs (from the run log). Without Chromium the planner couldn't see that the file row starts below the fold at 320x640, so one fit criterion couldn't hold; the implementer found it and scrolled the row into view in the e2e test (`fcff73b`, cost small). The spec didn't change after the estimate (one commit, `c9a7549`); no fix round was budgeted or needed.

**Lesson:** a planner that decides alone and extends four or more earlier items' flows costs about 95k, even without Chromium or prototypes, and the reviewer about 50k when every existing editor gets a new path; write fit criteria for page elements as "after scrolling into view" when the planner can't see the fold (calibration rules 1, 8 and 9 updated; 4, 5, 6 and 7 given VC-048 as evidence).

### VC-050: Edit lyrics dialog jumps when the voice changes

Estimate 155k, actual 160k (+3%).

| Role                     | Estimate | Actual | Notes                                                                                                       |
| ------------------------ | -------: | -----: | ----------------------------------------------------------------------------------------------------------- |
| planner                  |       75 |     89 | measured two fixtures at four viewports in Chromium, before and after; audited three test files             |
| implementer (with tests) |       50 |     42 | one run; ~50 lines of CSS and TSX, ~155 of tests; added off-spec `tabular-nums`, reformatted the spec table |
| reviewer                 |       30 |     29 | approved first time                                                                                         |

**Why:** within ±15%, with the same shift as VC-049: the planner ran 14k over (+18%) measuring the bug and the fix in Chromium, and the build ran 8k under. One planning miss stands out: the spec assumed the selects keep their width because the options are digits, which is false for Inter's proportional digits, so the implementer added an off-spec `tabular-nums` rule (commit `125664a`; small cost). The same font dependence had broken CI's e2e since VC-045 (two tests asserting two buttons share a line at 320 px; fixed with a grid in `28ae998`, not counted here). The spec's only change after the estimate was the Prettier reformat in the build commit.

**Lesson:** budget a Chromium-measured CSS-only fix at about 155k (planner 85k), and keep layout fixes and assertions independent of font metrics, since CI renders in a different font than local runs (calibration rules 1, 7 and 9 updated; 4, 5 and 8 given VC-050 as evidence).

### VC-043: Fix wrong pitches in a scanned score

Estimate 457k, actual 524k (+15%). Against the planner's own 370k, before the main session replaced its 130k planner budget with the logged 217k, +42%.

| Role                     | Estimate | Actual | Notes                                                                                                                      |
| ------------------------ | -------: | -----: | -------------------------------------------------------------------------------------------------------------------------- |
| planner                  |  130/217 |    217 | own budget 130k; rules run on every fixture in jsdom, Chromium rechecks, 12 worked examples, dialog mock at four viewports |
| implementer (with tests) |      140 |    163 | one run; ~970 lines of code incl. 109 of CSS, ~1,420 lines of tests (~98 unit, 8 e2e), 2,380 added lines                   |
| reviewer                 |       60 |     61 | changes requested: dialog jumped 32-90 px between bars (layout-stability rule); focus lost when Next/Previous disabled     |
| implementer (fix)        |       25 |     66 | fixed dialog height, focus to the Bar select, 3 e2e + 1 unit test; measured the other dialogs, found Edit lyrics (VC-050)  |
| reviewer (re-review)     |       15 |     18 | approved                                                                                                                   |

**Why:** the biggest gap is the planner, 87k over its own budget: it combined VC-039's rule prototyping on the real parser with VC-049's Chromium measuring, and the two costs added up (130k + 75k, against 217k actual); the main session absorbed this before the build by using the logged actual. Of the 67k left over, the fix round took 44k: the budget was for the rule-heavy logic, which passed, but the reviewer found that the dialog's controls moved between bars and that focus was lost at the ends. The planner's mock had measured fit at four viewports, not stability as the content changed, and VC-049's dialog rule only asks for fit; the fix round also measured the other dialogs (rule 9) and logged VC-050. The implementer ran 23k over (+16%), mostly from `pitchEdit.ts` at 522 lines against 350 (commit `f5805d7`). The spec didn't change after the estimate (one commit, `eeed7aa`).

**Lesson:** a planner that both prototypes rules on the real parser and measures in Chromium costs about 210k, and every dialog with navigation needs a stability check (controls stay put when the content changes, focus has somewhere to go) before the build; without one, budget about 80k for the fix round (calibration rules 1, 4, 5, 6 and 9 updated).

### VC-049: Editor dialogs cut off on short screens

Estimate 155k, actual 142k (-8%).

| Role                     | Estimate | Actual | Notes                                                                                                              |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------------------------------------ |
| planner                  |       60 |     77 | decided alone; measured all dialogs and full-screen at four viewports in Chromium, tested the fix by CSS injection |
| implementer (with tests) |       55 |     38 | one run; ~15 lines of CSS, 153-line e2e file (8 tests), one-line revert; checked the e2e fails without the fix     |
| reviewer                 |       40 |     27 | approved first time; re-measured old against new CSS                                                               |

**Why:** the total landed within 15%, but the cost moved between roles: the planner did the investigation the build would otherwise have done (finding the cause, the backdrop's auto grid row not capping `max-height: 100%`, and proving the fix in Chromium, with Edit lyrics worse than the reported Edit details), so it ran 17k over while the implementer and reviewer, left to apply and confirm a known fix, ran 17k and 13k under. The spec didn't change after the estimate (one commit, `8d95578`); no fix round was budgeted or needed.

**Lesson:** budget a measured CSS-only layout bug fix at about 145k as planner 75k, implementer 40k, reviewer 30k, no fix round (calibration rule 7 extended; rules 1, 4, 5, 8 and 9 updated).

### VC-045: Keep the original scan and undo edits

Estimate 245k, actual 206k (-16%).

| Role                     | Estimate | Actual | Notes                                                                                        |
| ------------------------ | -------: | -----: | -------------------------------------------------------------------------------------------- |
| planner                  |       85 |     79 | decided alone (nine decisions); Chromium prototype of the button row at 320, 375 and 1280 px |
| implementer (with tests) |       75 |     87 | one run; ~150 lines of code incl. CSS, 718 lines of tests (27 unit, 5 e2e), 868 added lines  |
| reviewer                 |       45 |     40 | approved first time                                                                          |
| implementer (fix)        |       25 |      0 | not needed                                                                                   |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                   |

**Why:** the whole gap is the unused 40k fix round, budgeted because the item refactored VC-041/VC-044's save flow into a shared `replaceEntry`; without it the estimate was 205k against 206k actual. Inside that, the implementer ran 12k over (+16%) because the tests came in at 718 lines against the spec's 550 (the code held, about 150 against 170), and part of its run went on a VC-044 bug its 320x640 e2e case exposed (the Edit details dialog 734 px tall, Save unreachable), logged as VC-049 and worked around by testing at 320x800 (size unknown). The spec didn't change after the estimate (one commit, `f46865c`); built overnight with no owner try-out.

**Lesson:** stop budgeting rule 4's fix round for amendments to the `ScorePicker` save flow alone (five approved first time), keep the implementer at about 85k or more for a new dialog plus an e2e file, and test every dialog at a short narrow viewport (calibration rules 4, 5, 6, 8 and 9 updated).

### VC-044: Fix part names and tempo of a scanned score

Estimate 300k, actual 285k (-5%).

| Role                     | Estimate | Actual | Notes                                                                                                   |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------------------------- |
| planner                  |      105 |    113 | decided alone; read the real scans, prototyped names and tempo round trips on the real modules in jsdom |
| implementer (with tests) |      100 |    123 | one run; ~570 lines of code incl. 53 of CSS, ~1,075 lines of tests (106 unit, 4 e2e), 1,630 added lines |
| reviewer                 |       55 |     50 | approved first time                                                                                     |
| implementer (fix)        |       25 |      0 | not needed                                                                                              |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                              |

**Why:** the total landed within 15% only because the unused 40k fix round (budgeted for the amendment to VC-041's save flow and the parser refactor) covered the implementer's 23k overrun (+23%) and the planner's 8k (+8%); without it the estimate was 260k, 9% under. The build commit `8bb392f` adds 1,630 lines over 10 source and test files against the spec's about 1,250: the dialog held its doubled guess (`ScoreDetailsEditor.tsx` 192 against 200), but `detailsEdit.ts` ran 218 against 150, the `parseMusicXml.ts` refactor 51 against 30, `ScorePicker` 60 against 40, CSS 53 against 40, and the tests about 1,075 lines against 800, so the build sat between the VC-023/VC-029 band (about 100k) and VC-041 (137k) by line count. Part of the implementer's run went on a real bug the 375 px e2e case caught (a sideways scroll from the name field's width), which the planner had marked unchecked in the browser because Chromium wasn't available to it (size unknown). The spec didn't change after the estimate (one commit, `d206f3f`). Built overnight straight after refinement, with no owner try-out.

**Lesson:** for a new pure module plus one non-shared dialog, scale the build by added lines (about 120k at 1,600 lines) and size a rule-heavy pure module and the tests above the first guess; the jsdom/browser marking with e2e cases caught a real layout bug, so keep it and give every new text input a narrow-viewport overflow check (calibration rules 1, 4, 5, 8 and 9 updated).

### VC-042: Move scanned lyrics to the right notes

Estimate 235k, actual 202k (-14%).

| Role                     | Estimate | Actual | Notes                                                                                                |
| ------------------------ | -------: | -----: | ---------------------------------------------------------------------------------------------------- |
| planner                  |       90 |    100 | decided alone; read the Hark scan, prototyped the rule on VC-041's module, found the premise wrong   |
| implementer (with tests) |       60 |     62 | one run; ~130 lines of code incl. 27 of CSS, ~380 lines of tests incl. e2e; no existing test changed |
| reviewer                 |       45 |     39 | approved first time                                                                                  |
| implementer (fix)        |       25 |      0 | not needed                                                                                           |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                           |

**Why:** the whole underrun is the unused 40k fix round (budgeted because the move writes into VC-041's edit state); without it the estimate was 195k, 4% under the actual. The planner ran 10k over (+11%): applying rule 9 note by note on the real scan, it found that the Hark scan's lyrics aren't one note late but that missing syllables sit on the other voice at the same beat, specced the shift as a general tool anyway and proposed a follow-up ("fill a voice's missing syllables from the other voice of its staff"); that the investigation drove the extra is a guess from the spec. The build commit `12fa07f` adds 512 lines over 6 source and test files (`lyricEdit.ts` +24, `LyricEditor.tsx` +81, CSS +27; tests +168, +164 and 50 lines of e2e), close to the spec's 150 and 400. The spec didn't change after the estimate (one commit, `71128f8`). Built overnight straight after refinement, with no owner try-out.

**Lesson:** a planner that reads a real scan and prototypes on the fixtures costs about 100k even for a small rule; a small extension of an existing dialog needs about 60k to build and 40k to review (calibration rules 1, 4, 5, 8 and 9 updated).

### VC-041: Edit a scanned score: fix lyrics first

Estimate 390k, actual 309k (-21%).

| Role                     | Estimate | Actual | Notes                                                                                                                     |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------------------------------------------- |
| planner                  |      120 |    110 | decided alone; options survey, dialog without a mockup, slot and syllabic rules, round-trip prototype in jsdom            |
| implementer (with tests) |      170 |    137 | one run; ~860 lines of code incl. 91 of CSS, ~1,370 lines of tests incl. e2e, 2,222 added lines; no existing test changed |
| reviewer                 |       60 |     62 | approved first time                                                                                                       |
| implementer (fix)        |       25 |      0 | not needed                                                                                                                |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                                                |

**Why:** half the gap is the unused 40k fix round (the amendment to VC-020/VC-033's save flow and the syllabic rules were approved first time); the other half is the build, which the spec sized at rule 5's 165k band for about 2,000 lines plus 5k, and which ran 137k for 2,222 lines. The 165k items (VC-038, VC-039) spread their lines over shared components and two display modes; VC-041's lines sat in new pure modules, one new dialog and the non-shared `ScorePicker`, with no existing test changed, which is the likely reason it ran cheaper (a guess from comparing the diffs). Two spec errors cost little but were not caught in planning: the worked example in the acceptance criteria counted a grace note (D5, bar 1) and a tie stop (G5, bar 2) of `two-parts.musicxml` as slots, against the spec's own slot rule, and the implementer and reviewer followed the rule; and the prototype's finding that `XMLSerializer` drops the XML declaration held only in jsdom (Chromium keeps it), which the e2e test caught and the implementer fixed by replacing any leading declaration (cost inside its 137k, size unknown). A second planner run (a pitches-first version) ran in a separate session on Kenny's device; it wasn't used and isn't counted. The item was built overnight at Kenny's request with no owner try-out, so rule 11's try-out risk did not arise.

**Lesson:** at about 2,000 added lines, estimate about 140k, not 165k, for the build when the lines are new pure modules and one non-shared component with no existing test changed, and keep 165k when they spread over shared components or two display modes; derive every worked example by applying the spec's own rules to the fixture note by note, and mark prototype findings made only in jsdom as unchecked in the browser (calibration rules 1, 4, 5, 8 and 9 updated).

### VC-039: Show where to breathe

Estimate 315k, actual 505k (+60%).

| Role                     | Estimate | Actual | Notes                                                                                                                                   |
| ------------------------ | -------: | -----: | --------------------------------------------------------------------------------------------------------------------------------------- |
| planner                  |      105 |    128 | decided alone; prototyped the breath rules on the real parser and a real song (Bell Carol)                                              |
| implementer (with tests) |      115 |    163 | one run; ~460 lines of code incl. 86 of CSS, ~1,510 lines of tests, a 187-line fixture                                                  |
| reviewer                 |       55 |     72 | approved first time; screenshots at 5 viewports by 4 states, normal and full-screen modes                                               |
| implementer (fix)        |       25 |    102 | reopened after the owner's try-out: `breathNotes` helper, shortened notes in lane, scoring and guide voice, two-phase cue, spec updated |
| reviewer (re-review)     |       15 |     40 | approved                                                                                                                                |

**Why:** the main cause is a design flaw the owner found by trying the item, not something review could catch: the spec took the breath from the end of the previous note but left that note drawn, scored and played by the guide voice through the breath, and lit the cue a beat early while the note was still sounding ("the notes are still showing when it wants me to breathe, how can I do both"). The fix was a second design pass across four places (a pure `breathNotes` helper; the lane, scoring and guide voice all using the shortened notes; a two-phase cue, "Breathe next" then "Breathe"; the spec rewritten to match), and it cost 142k against the 40k fix round, which assumed a reviewer-driven fix of one bug. Before the reopening the item already ran 15% over (363k), from three role lines sized low: the build (163k against 115k) is the size of VC-038's 2,000-line build, not the 100k band, with two spec test expectations the implementer had to correct (a 28-character lyric line over VC-027's 24-character limit, a preview check the preview window can't reach); the planner's 128k (prototyping on a real score) and the reviewer's 72k (20 screenshot combinations) were the largest of their kind so far (both causes are guesses from the run log). The item was built straight after refinement at the owner's request, with no owner check of the spec; whether one would have caught the overlap is a guess. The owner's try-out ran on his own device, where another Claude session made a parallel fix outside the agent workflow; it isn't counted here.

**Lesson:** a cue that asks the singer to stop doing something (breathe, rest) must be checked in the spec against everything the UI still asks for at the same moment (notes drawn, scored, played, cue timing); for real-time interaction features that the owner will try before `done`, budget a design-level try-out round of about 140k, not rule 4's 40k, and size the build by its full shape (calibration rules 4 and 11 updated; rules 1, 5, 8 and 9 from the first entry kept).

### VC-038: Full-screen practice mode, with a bigger lane and lyrics

Estimate 490k, actual 468k (-4%).

| Role                     | Estimate | Actual | Notes                                                                                         |
| ------------------------ | -------: | -----: | --------------------------------------------------------------------------------------------- |
| planner (first spec)     |      110 |    110 | logged actual put in by the main session; the run's own budget was 85k; rejected by the owner |
| planner (rewrite)        |      123 |    123 | logged actual put in; the rewrite's own guess was 95k; mockup made by the main session        |
| implementer (with tests) |      150 |    171 | one run; ~450 lines of code, 382 of CSS, ~1,200 of tests over 11 test files incl. 4 e2e specs |
| reviewer                 |       65 |     64 | approved first time                                                                           |
| implementer (fix)        |       25 |      0 | not needed                                                                                    |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                    |

The role lines add up to 488k; `backlog.csv` records 490k.

**Why:** the total landed within 15% because the main session replaced the planner budget with the two logged planner actuals, and the unused 40k fix round covered the implementer's 21k overrun (+14%); without the fix round the estimate was 450k, 4% under the actual. The planner's own guesses were low twice, each by about 29%: the first run (fixed 360px lane and 28px words, no mockup, the app measured at eight viewports, CSS prototyped, a test-by-test audit) ran 110k against 85k, and the rewrite after Kenny asked for a full-screen mode (mockup PNGs measured, the Fullscreen API with a CSS fallback, amendments to the layout of VC-022, VC-025 and VC-027, a decision list) ran 123k against 95k, the largest single planner run so far. The build commit `ab3d05e` adds 2,004 lines over 21 source and test files: about 450 lines of code (new `useFullScreen.ts` 151 lines against the spec's "about 80", `transportTime.ts`, `HitSoFar`, plus `PlaybackControls` +132, `App`, `PitchPanel` and `PitchLane`), 382 lines of `global.css` against the spec's "about 200", and about 1,200 lines of tests (360-line `e2e/fullScreen.spec.ts`, `laneSize.spec.ts`, a 242-line `PlaybackControls.fullScreen.test.tsx`). That the stylesheet and the hook, both about twice the spec's size, made the implementer's overrun is a guess from the commit; the run log has one figure. The spec changed once after the first estimate (`e561545` 210k, then `4b0b26a` 490k), which was the owner's change of direction, not added scope.

**Lesson:** budget the planner at about 120k for a mockup item that measures the mockup and amends several items' layout, and about 110k for a sizing spec without a mockup that measures the app at many viewports; after an owner redirect, count the rejected run at its logged actual (calibration rules 4, 5, 6 and 10 updated).

### VC-029: Analyse my singing and give advice

Estimate 320k, actual 283k (-12%).

| Role                     | Estimate | Actual | Notes                                                                                   |
| ------------------------ | -------: | -----: | --------------------------------------------------------------------------------------- |
| planner                  |      120 |     97 | decided alone (owner asleep); 11 worked examples, small advice card, VC-023 amendment   |
| implementer (with tests) |      105 |     96 | one run; ~390 lines of code over 6 files incl. CSS, ~700 lines of tests incl. e2e       |
| reviewer                 |       55 |     50 | code fine; asked for tests of high-sharp, high-notes boundary, long-rise, sag tie-break |
| implementer (fix)        |       25 |     25 | tests only, 37 lines in `advice.test.ts`                                                |
| reviewer (re-review)     |       15 |     15 | approved                                                                                |

**Why:** the whole underrun is the planner, which ran 23k under rule 1's 120k (-19%); every other line came in at or just under estimate, and the 40k fix round was spent almost exactly. The estimate priced the planner as the VC-023 shape, but VC-029 amended one item (VC-023's report, 14 lines of `runSummary.ts` and 29 of the controller), not two, and its UI is a 33-line card rather than a summary screen; that these are why it cost less is a guess from comparing the specs. The fix round was the first since VC-032 and was not for a bug: the reviewer found the code fine but four rule branches untested, which fits rule 4's rule-heavy logic. The build commit `5545b70` adds 1,079 lines over 11 source and test files (new `advice.ts` 294 lines, `AdvicePanel`, App wiring, CSS; 335 lines of `advice.test.ts`, panel, App and controller tests, 99 lines of e2e). The spec didn't change after the estimate (one commit, `2f76342`).

**Lesson:** 120k is the top of the planner range; budget about 100k when the planner amends one item and adds a small card, and keep budgeting the fix round for rule-heavy logic, since a reviewer can send it back for missing branch tests (calibration rules 1, 4, 5 and 8 updated).

### VC-023: Run summary screen

Estimate 280k, actual 268k (-4%).

| Role                     | Estimate | Actual | Notes                                                                                |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------ |
| planner                  |       90 |    119 | decided alone (owner asleep); PNGs showed no summary, so designed the UI; test audit |
| implementer (with tests) |      100 |    103 | one run, 48 tool uses; 5 source modules plus CSS, 5 new test files plus e2e          |
| reviewer                 |       50 |     47 | approved first time                                                                  |
| implementer (fix)        |       25 |      0 | not needed                                                                           |
| reviewer (re-review)     |       15 |      0 | not needed                                                                           |

**Why:** the total is within 15% only because the unused 40k fix round covered the planner, which ran 29k over (+32%); this is the fifth item in a row where that happened (VC-031, VC-033, VC-034, VC-024). The build (+3%) and review (-7%) held. The planner was given PNGs that turned out to be screenshots of the built app with no summary screen, so it designed the summary block itself, on top of table-tested pure rules with worked examples from `four-a4` and `repeat-a4`, a test-by-test audit (controller `toEqual`, ScoringPanel snapshots, `App.design.test.tsx`, Playwright queries, layout recordings) and amendments to VC-014's loop flow and VC-025's reserved slot. The estimate priced it like one of those items (85-95k); doing all of them in one run cost more. That designing the UI without a source drove most of the extra is a guess from the run log. The build commit `7dfb73c` adds 1,176 lines over 14 files: about 320 lines of code (new `runSummary.ts`, the controller report, `ScoringPanel`, a range request in `PlaybackControls`, `App` wiring, 69 lines of CSS) and about 860 lines of tests in five new files, additions to `scoringController.test.ts` and `e2e/runSummary.spec.ts`; no existing test was edited. The spec didn't change after the estimate (one commit, `18b6d6f`).

**Lesson:** a planner that designs a new UI block without a design source, on top of rule design, a per-test audit and two cross-item amendments, needs about 120k; size it as if the fix round will be spent (calibration rules 1, 4, 5 and 10 updated).

### VC-024: Calibrate mic latency

Estimate 281k, actual 293k (+4%).

| Role                     | Estimate | Actual | Notes                                                                                |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------ |
| planner                  |       90 |    106 | decided alone (owner asleep); onset detection and pairing rules, VC-013 amendment    |
| implementer (with tests) |      106 |    128 | one run, 53 tool uses; 8 source files, 9 test files incl. e2e; `setup.ts` guard trap |
| reviewer                 |       45 |     59 | approved first time                                                                  |
| implementer (fix)        |       25 |      0 | not needed                                                                           |
| reviewer (re-review)     |       15 |      0 | not needed                                                                           |

**Why:** the total is within 15% only because the unused 40k fix round covered three overruns, as in VC-031, VC-033 and VC-034: the planner ran 16k over (+18%), the build 22k over (+21%) and the reviewer 14k over (+30%). The build commit `7592047` adds 1,502 lines over 20 files: about 520 lines of code across a new pure timing-maths module (`latencyCalibration.ts`), a Web Audio session, a component, storage and wiring in `App`, `ScoringPanel` and `scoring.ts`, and about 980 lines of tests and helpers (five new test files, two e2e specs, signal and calibration helpers). The estimate kept the build at rule 5's 85k band plus rule 2's 25%, but the item is several new modules, not one feature block, and 128k sits with VC-025's 122k. Part of the run went on a test-infra trap: the spec's `localStorage.clear()` in `src/test/setup.ts` broke 99 Node-environment `omr-service` tests until guarded; the run log has no figure for it. The planner and reviewer overruns most likely come from the new signal-processing maths (onset detection, pairing, rejection rules), designed alone and then reviewed; that is a guess from the spec and run log. The spec didn't change after the estimate (one commit, `e7d5204`).

**Lesson:** a feature built from several new modules (pure DSP, a Web Audio session, UI, storage) needs about 130k for the build with rule 2, a 105k planner when designed alone, and a 55-60k reviewer for the maths; check changes to the shared test setup against the Node test projects (calibration rules 1, 4, 5, 8 and 9 updated).

### VC-033: Stable layout in the score picker

Estimate 245k, actual 231k (-6%).

| Role                     | Estimate | Actual | Notes                                                                                    |
| ------------------------ | -------: | -----: | ---------------------------------------------------------------------------------------- |
| planner                  |       70 |     94 | decided alone (owner asleep); survey, seven decisions, test audit, VC-020 flow amendment |
| implementer (with tests) |       90 |     97 | one run; `ScorePicker`, CSS, 174-line unit file, 9 e2e scenarios at 2 viewports          |
| reviewer                 |       45 |     41 | approved first time                                                                      |
| implementer (fix)        |       25 |      0 | not needed                                                                               |
| reviewer (re-review)     |       15 |      0 | not needed                                                                               |

**Why:** as in VC-031 and VC-034, the total is within 15% only because the unused 40k fix round covered an overrun: the planner ran 24k over (+34%). The build (+7%) and review (-9%) held. The estimate cut the planner to 70k from VC-034's 75k because only one component changes, but the run cost more than VC-034's: alone, it surveyed every element in `ScorePicker` that changes size, settled seven decisions, audited the existing tests (VC-020's 845-line async suite, the design tests, the scan and saved-scan e2e specs) and reordered VC-020's save flow (save before show, a 500 ms timeout, a guard against stale lists). That the audit and the amendment drive the cost is a guess from the spec; the run log has one planner run. The build commit `c2fea50` adds 618 lines over 4 source and test files (136 added and 58 removed in `ScorePicker`, 34 of CSS, a new 174-line unit file, 274 lines of e2e) and changes no existing test. One unrelated unit test timed out once. The spec didn't change after the estimate (one commit, `6ac62d6`).

**Lesson:** the component count doesn't make a planner run cheaper. Budget about 90k when the planner, working alone, audits the existing tests one by one and amends another item's data flow (calibration rules 1, 4 and 5 updated).

### VC-034: Pressing Stop does not reset the note track

Estimate 215k, actual 205k (-5%).

| Role                     | Estimate | Actual | Notes                                                                                     |
| ------------------------ | -------: | -----: | ----------------------------------------------------------------------------------------- |
| planner                  |       55 |     75 | decided alone (owner asleep); six decisions; per-test audit found the test with the bug   |
| implementer (with tests) |       80 |     94 | one run; ~47 lines of code over 5 modules, ~430 lines of tests over 6 test files plus e2e |
| reviewer                 |       40 |     36 | approved first time                                                                       |
| implementer (fix)        |       25 |      0 | not needed                                                                                |
| reviewer (re-review)     |       15 |      0 | not needed                                                                                |

**Why:** the total is within 15% only because the unused 40k fix round covered two overruns, as in VC-031: the planner ran 20k over (+37%) and the build 14k over (+18%). The planner took every decision without the owner and wrote a test-by-test audit of why each existing Stop, progression, render-count and lane test still passes. That this audit is what drove the cost is a guess from the spec. The build commit `f9aae16` has a small code change (about 47 lines across the scoring controller, `PlaybackControls`, `App`, `PitchLane` and `Lyrics`), but it adds 465 lines over 12 files: six unit and component test files, one of them a new 154-line `PlaybackControls.stop.test.tsx`, plus `e2e/lane.spec.ts`. That is more than the 250-400 lines of tests the spec expected, and the estimate put the build under rule 5's band. One existing test (`App.lane.test.tsx`) encoded the bug and was rewritten as the spec planned, so no run was stopped. The fix round was budgeted under rule 4 because the item amends VC-022's and VC-027's data flow, but the reviewer approved first time. The spec didn't change after the estimate (one commit, `660ce95`).

**Lesson:** a small bug fix spread over five modules costs like a mid-sized feature. Budget the planner at about 75k when it decides alone and audits the existing tests one by one, and keep the build at about 95k, inside rule 5's band, not under it (calibration rules 1, 4 and 5 updated).

### VC-025: Fix layout shift when status pills appear

Estimate 200k, actual 250k (+25%).

| Role                     | Estimate | Actual | Notes                                                                                |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------------ |
| planner                  |       65 |     83 | whole-app survey of 20 elements; fixes for 9 across 6 components; query audit        |
| implementer (with tests) |       95 |    122 | one run, 34 tool uses; CSS slots, 435-line `layoutStability.spec.ts`, header overlay |
| reviewer                 |       40 |     44 | approved first time                                                                  |

**Why:** the planner and the implementer both ran about 28% over; the reviewer held. The implementer line left out rule 3 on the grounds that `App` and `PlaybackControls` only got markup wrappers and CSS, but the item spread slot markup and CSS over six components (`App`, `PlaybackControls`, the microphone, pitch, scoring and progression panels plus `global.css`) and verified it with a new 435-line, measurement-based e2e suite at two viewports with a fake mic, running the full check and e2e. 122k is almost exactly 85k plus rule 3's 40% (119k). Part of the overrun came from a gap in the planner's test audit: it missed an assertion in `src/App.design.test.tsx`, so the implementer replaced the spec's header swap with an overlay alert; the run log has no figure for that detour. The planner ran 18k over, most likely because it surveyed the whole app (20 elements) before scoping (a guess from the spec and run log), which matches the restyle planners (VC-021 84k, VC-022 80k) more than VC-026's audit (67k). The spec didn't change after the estimate, according to the main session; the repo has no git history, so this can't be checked.

**Lesson:** markup and CSS changes spread over several shared components need rule 3's uplift even when no existing test has to change, a whole-app audit needs an 80k planner, and the test audit must include the `*.design.test.tsx` files (calibration rules 1, 3, 9 and 10 updated).

### VC-032: Split hymn staves written as chords into SATB

Estimate 200k, actual 283k (+42%).

| Role                     | Estimate | Actual | Notes                                                                         |
| ------------------------ | -------: | -----: | ----------------------------------------------------------------------------- |
| planner                  |       70 |    101 | read the real Audiveris scan output itself; chord, stem and precedence rules  |
| implementer (with tests) |       85 |     84 | one run; chord split, `stem` field, 522 lines of tests, e2e, VC-030 amendment |
| reviewer                 |       45 |     57 | found a cross-item bug in the VC-030 amendment                                |
| implementer (fix)        |        0 |     27 | chord halves take lyrics from the note the split reads them from              |
| reviewer (re-review)     |        0 |     14 | approved                                                                      |

**Why:** two things the estimate left out make up most of the 83k gap: a planner run 31k over, and a 42k fix round with nothing budgeted. The planner read the real Audiveris MusicXML (stems, voices, backup and forward, unisons) to set the hymn-staff and chord rules, on top of the fixture-based worked examples that already cost VC-030 88k. The spec's open questions and its "Interaction with VC-030" section said VC-030 needed an amendment, but the estimate budgeted neither the amendment nor a fix round because the core split was pure and table-tested. VC-030 was built before this item, so the amendment moved into this build (commit `4f567da`, 32 lines of `shareLyrics.ts`). The reviewer found that borrowed lyrics could replace a chord partner's own words, and the fix (`fa318d9`, 39 added lines) needed a second implementer run and a re-review. The implementer line itself held (84k against 85k) with the amendment included. The reviewer's extra 12k most likely went on the cross-item data flow (a guess). The spec didn't change after the estimate (one commit, `79910c0`).

**Lesson:** when an item has to change another recent item's logic, budget the amendment and a 40k fix round even if the item's own rules are pure and table-tested, and budget the planner at 100k when it reads real converter output itself (calibration rules 1, 4, 5, 6 and 8 updated).

### VC-030: Share lyrics between voices and staves

Estimate 185k, actual 196k (+6%).

| Role                     | Estimate | Actual | Notes                                                                          |
| ------------------------ | -------: | -----: | ------------------------------------------------------------------------------ |
| planner                  |       70 |     88 | trigger, donor order and syllable matching settled without the owner           |
| implementer (with tests) |       75 |     71 | one run; 121-line `shareLyrics`, 40 unit tests, ScorePicker test, e2e, fixture |
| reviewer                 |       40 |     37 | approved first time                                                            |

**Why:** the build and review came in just under estimate, and the whole overrun is planning (+18k, +25%). The planner designed the matching rules for syllables across voices (the 25% threshold, donor order, onset windows per verse) without the owner and wrote worked examples from a new hand-written fixture and `satb-two-staves`; the spec has no UI and no visible text to audit, so this rules out VC-027's UI audit as the main planning cost. That the rule design and worked examples drive it is a guess from the spec, but it now holds across VC-027 (86k), VC-030 (88k) and VC-032's planner run (101k). The spec didn't change after the estimate (one commit, `f877031`); VC-032, planned in between, noted VC-030 won't fire on chord-style hymn scans, but VC-030 was built as specified on VC-019's split, so that cost nothing here. The build commit `c0a8217` adds 745 lines (121 of code, 622 of tests and fixture, one line in `ScorePicker`). One `loop.spec` flake passed on rerun and was unrelated.

**Lesson:** planning rule-heavy pure logic with fixture-derived worked examples costs about 90k with or without UI, and 100k when the planner reads real scan output itself (calibration rules 1, 4 and 5 updated).

### VC-031: Read full staff labels and tempo correctly in scans

Estimate 215k, actual 201k (-7%).

| Role                     | Estimate | Actual | Notes                                                                              |
| ------------------------ | -------: | -----: | ---------------------------------------------------------------------------------- |
| planner                  |       50 |     63 | settled zip strategy, label rule and fallbacks alone; investigation handed over    |
| implementer (with tests) |       85 |     82 | one run; hand-written zip reader/writer, tokenizer, relabel step, 61 new tests     |
| reviewer                 |       40 |     57 | approved first time; bounds and safety of hand-written parsing of converter output |
| implementer (fix)        |       25 |      0 | not needed                                                                         |
| reviewer (re-review)     |       15 |      0 | not needed                                                                         |

**Why:** the total is within 15% only because the unused 40k fix round covered a planner and a reviewer that both ran long; without it the estimate was 175k, 15% under. The reviewer ran 17k over (+42%), likely on the security and bounds review of a hand-written zip reader (offsets, sizes, zip64 and encryption rejection, an inflate size cap) and an XML tokenizer reading Audiveris output; that this drives the cost is the main session's guess, not visible in the run log. The planner ran 13k over (+25%) although the Audiveris experiments and the `.omr` structure were worked out on the owner's machine outside the runs and handed over in `VC-031-omr-notes.md`; the spec still settles the zip strategy, the "more than the exported name" rule, the fallbacks and a test-file-level audit of `omr-service/test` without the owner. The implementer came in on its rule 5 line (82k against 85k) for about 650 lines of `server.mjs` and about 1,100 lines of tests, helpers and fixtures, so the rule held above its 500-800-line band. The repo has no git history, so whether the spec changed after the estimate can't be checked; the run log shows one planner run and no amendments, and the line counts come from the current files.

**Lesson:** hand-written parsing of a binary or external-tool format needs a 55-60k reviewer, not 40k, and a self-contained parser whose rules are table-tested doesn't need rule 4's fix round (calibration rules 1, 4, 5 and 8 updated).

### VC-027: Show the lyrics during playback

Estimate 294k, actual 213k (-28%).

| Role                 | Estimate | Actual | Notes                                                                               |
| -------------------- | -------: | -----: | ----------------------------------------------------------------------------------- |
| planner              |       60 |     86 | no mockup; lyric rules with fixture-derived examples; query audit; 3 open questions |
| implementer          |       84 |     83 | one run; code plus all unit, component, App and e2e tests (1,136 lines, 821 tests)  |
| test-writer          |       70 |      0 | no separate run: the implementer wrote all the tests                                |
| reviewer             |       40 |     43 | approved first time                                                                 |
| implementer (fix)    |       25 |      0 | not needed                                                                          |
| reviewer (re-review) |       15 |      0 | not needed                                                                          |

**Why:** the same two budgets as VC-026 went unused, and planning ran long. The build came in at 83k against 154k: rule 3's +40% was applied for `App` and `PitchLane`, but the item only added a `children` slot (6 lines) and App wiring (18 lines), and every test went into new files, so no existing test changed; the implementer wrote all the tests in one run, as in VC-022 and VC-026. The 40k fix round wasn't needed: the lyric rules are pure and table-tested, and the view only reads the playhead. Planning ran 26k over (86k, the largest single planner run so far); the spec defines the lyric rules with worked examples computed from `two-parts` and `satb-two-staves`, settles placement and styling without a mockup, and audits the existing queries. That the worked examples drive the cost is a guess from the spec. This spec was estimated before VC-026's retro. With the updated rules (planner 65k, one 80-85k implementer line without rule 3, reviewer 40k) the estimate would have been about 190k (+12%), or 230k (-7%) if rule 4 had still been read as covering the lyric rules. The spec didn't change after the estimate: `fe72a73` only re-indents one line. The planner run appears in both `6fb5fce` and `fe72a73` and is counted once.

**Lesson:** the VC-026 changes to rules 3, 4 and 5 held. Planning a rule-heavy pure module plus UI without a mockup costs about 85k (calibration rules 1, 3, 4 and 5 updated).

### VC-026: Give the singer their first note

Estimate 263k, actual 190k (-28%).

| Role                 | Estimate | Actual | Notes                                                                                 |
| -------------------- | -------: | -----: | ------------------------------------------------------------------------------------- |
| planner              |       50 |     67 | no mockup; decided UI and tone alone; audit of Playwright substring and order queries |
| implementer          |       70 |     80 | one run; code plus all unit, component and e2e tests (704 added lines, 514 tests)     |
| test-writer          |       63 |      0 | no separate run: the implementer wrote all the tests                                  |
| reviewer             |       40 |     43 | approved first time                                                                   |
| implementer (fix)    |       25 |      0 | not needed                                                                            |
| reviewer (re-review) |       15 |      0 | not needed                                                                            |

**Why:** the underrun is two budgets that didn't apply. The build roles came in at 80k against 133k: rule 3's +40% was applied because `PlaybackControls` is shared, but the item only added a self-contained block (61 lines, a prop, a ref and three stop calls) and changed no existing test, so the uplift had nothing to pay for; even the 95k base was 15k over. The 40k fix round wasn't needed: hooking a tone stop onto Play, selection change and unmount didn't touch the loop state machine's transitions. Planning ran 17k over 50k; the spec's long existing-test audit (Playwright substring matching on `Play` and `Bar n`, the order tests, AudioContext and oscillator counts) is the likely cause, but that is a guess from the spec, not from the run log. The spec didn't change after the estimate (one commit, `6fb5fce`). The implementer narrowed the e2e layout check, comparing the block's size and its offset in the transport while playing and its absolute position only before Play and after Stop, because the pre-existing `Bar n` readout shift (VC-025) moves the block while playing; the run log shows no cost for this.

**Lesson:** apply rule 3 only when a shared component's existing behaviour or tests change, budget one implementer line that includes the tests, and keep the fix round for changes to a state machine's transitions or timing (calibration rules 1, 3, 4 and 5 updated).

### VC-022: Pitch lane: target notes and sung pitch over time

Estimate 361k, actual 412k (+14%).

| Role                 | Estimate | Actual | Notes                                                                                   |
| -------------------- | -------: | -----: | --------------------------------------------------------------------------------------- |
| planner              |       80 |    157 | 77k run from screenshots of the built app (no lane seen), then an 80k rewrite to mockup |
| implementer          |      112 |    166 | 90k run stopped on the App `Profiler` test; 76k run finished code, tests, e2e, layout   |
| test-writer          |       84 |      0 | no separate run: the implementer wrote all the tests                                    |
| reviewer             |       45 |     62 | one bug (`laneWidth` tie-breaking); chased a `loop.spec` flake that didn't reproduce    |
| implementer (fix)    |       25 |     17 |                                                                                         |
| reviewer (re-review) |       15 |     10 | approved                                                                                |

**Why:** the total is within 15% only because overruns and underruns cancel. Planning nearly doubled (+77k): the first planner run saw only PNG screenshots of the built app, not the design canvas, wrote a spec without the lane, and the second run rewrote it for the real Practice mockup, raising the estimate from 312k to 361k. The 80k figure covered one good run, not two. The spec's existing-test audit checked every text and role query but missed the App-wide `Profiler` test "does not re-render on identical pitch frames", which the spec's per-frame renders broke; the implementer stopped at 90k, the owner chose to narrow the test, and a second 76k run finished the work. Even so, the build roles came in 30k under their combined 196k, and the fix round used 27k of its 40k. The reviewer ran 17k over, partly on a flaky `loop.spec` it couldn't reproduce. The repo has no git history, so spec revisions and commit sizes come from the run log and the current files (the lane component, its tests and `e2e/lane.spec.ts` are about 515 lines). The pre-existing layout shifts the implementer found are tracked in VC-025 and cost nothing here as far as the run log shows.

**Lesson:** give the planner the design source, not screenshots, and extend the existing-test audit to App-wide `Profiler` and render-count tests when a spec adds per-frame renders (calibration rules 3, 4, 9 and 10 updated).

### VC-021: Restyle to the new visual design

Estimate 275k, actual 337k (+23%).

| Role        | Estimate | Actual | Notes                                                                     |
| ----------- | -------: | -----: | ------------------------------------------------------------------------- |
| planner     |       50 |     84 | mockup from the prompt; checked every new string against unit/e2e queries |
| implementer |      110 |    120 | ~1,000-line stylesheet, 7 components, 6 `*.design.test.tsx` and an e2e    |
| test-writer |       70 |     73 | 14 unit and 13 e2e tests: contrast, target size, reduced motion           |
| reviewer    |       45 |     60 | approved first time; ~2,600 added lines across two commits                |

**Why:** the build roles came in on estimate with rule 3's uplift (193k against 180k, +7%), even though the implementer again wrote much of the test suite itself. The gap is planning (+34k, the largest planner run so far, against a previous high of 55k) and review (+15k, against a previous high of 44k). The planner turned a mockup described in its prompt into design decisions without the owner and audited every new visible string and structural change against the existing unit and e2e queries across seven components. The reviewer then read a 2,112-line first commit (a 996-line `global.css`, against the ~600 lines the spec expected) plus 465 lines of tests. That review cost grows with the diff's size is an inference from the commits; the run log has no finer split. The spec was committed with the implementation and didn't change after the estimate.

**Lesson:** a whole-app restyle needs a planner budget of about 80k and a reviewer budget of about 60k; rule 3 is right for its build roles (calibration rules 1, 3 and 10).

### VC-020: Save scanned scores so they don't need rescanning

Estimate 265k, actual 213k (-20%).

| Role                 | Estimate | Actual | Notes                                                      |
| -------------------- | -------: | -----: | ---------------------------------------------------------- |
| planner              |       50 |     46 | decided keys, cap, hash reuse and failure behaviour alone  |
| implementer          |       70 |     55 | one run; also wrote smoke tests and both e2e tests         |
| test-writer          |       65 |     76 | 75 unit tests, 2 more e2e incl. real IndexedDB in Chromium |
| reviewer             |       40 |     37 | approved first time, 4 non-blocking notes                  |
| implementer (fix)    |       25 |      0 | not needed                                                 |
| reviewer (re-review) |       15 |      0 | not needed                                                 |

**Why:** the whole underrun is the unused 40k fix round, which rule 4 was stretched to cover (async cancel guards across hashing, store lookup and fetch in `ScorePicker`). Without it the estimate was 225k, 5% over the actual. The build roles came in on estimate together (131k against 135k with rule 2's uplift). The cost moved from the implementer to the test-writer because the implementer wrote smoke tests and both e2e tests itself (commit `da8f3fd`), and the test-writer then added an 845-line acceptance suite and a real IndexedDB contract test (`12dbac5`). The spec didn't change after the estimate.

**Lesson:** keep the fix round for timing-sensitive playback and scoring code and rule-heavy logic; async cancel guards in one self-contained component didn't need one (calibration rules 2, 3 and 4 updated).

### VC-019: Split two-voice staves into separate parts

Estimate 260k, actual 263k (+1%).

| Role                 | Estimate | Actual | Notes                                                               |
| -------------------- | -------: | -----: | ------------------------------------------------------------------- |
| planner              |       50 |     55 |                                                                     |
| implementer          |       65 |     93 | 49k run stopped on the 20% rule, then 44k; ~15 existing tests fixed |
| test-writer          |       65 |     85 | 75 unit tests plus App, picker and e2e                              |
| reviewer             |       40 |     30 | approved first time                                                 |
| implementer (fix)    |       25 |      0 | not needed                                                          |
| reviewer (re-review) |       15 |      0 | not needed                                                          |

**Why:** the total landed on estimate only because the 40k fix round went unused. The build roles ran 48k over (130k against 178k). The implementer's first run stopped when the spec's "at least 20%" rule split a one-note stray voice in the shared `two-parts.musicxml` fixture; after the main session amended the spec, a second run had to start over and update about 15 existing App, picker, progression and e2e tests. The test-writer also ran long on a large rule table (496 lines of `splitVoices` tests) and on App and picker tests. The planner didn't apply rule 3 because no shared component's code changed, but the cost of changing their tests followed the same +40% pattern.

**Lesson:** a data-model change that alters existing fixtures' output counts as integration work (rule 3), and spec thresholds should be checked against the existing fixtures before estimating (calibration rules 3, 8 and 9).

### VC-018: Expand repeats in playback and scoring

Estimate 160k, actual 244k (+53%).

| Role                 | Estimate | Actual | Notes                                        |
| -------------------- | -------: | -----: | -------------------------------------------- |
| planner              |       20 |     46 | decided jump and volta rules alone overnight |
| implementer          |       55 |     58 |                                              |
| test-writer          |       45 |     60 | ~25 table tests plus e2e                     |
| reviewer             |       30 |     38 |                                              |
| implementer (fix)    |        0 |     26 | a tie into a jump target lost its note       |
| reviewer (re-review) |        0 |     17 |                                              |
| slack                |       10 |      0 |                                              |

**Why:** the build itself came in on estimate. The overrun is planning (more than double) and a review round the estimate didn't allow for: the reviewer found an edge case in the repeat rules (a tie into a jump target), which cost a fix and a re-review (43k together).

**Lesson:** rule-heavy logic (repeats, jumps, state machines) is where reviewers find edge cases; budget a fix round for it (calibration rule 4).

### VC-017: Pick a voice within a part

Estimate 110k, actual 166k (+51%).

| Role        | Estimate | Actual | Notes                                          |
| ----------- | -------: | -----: | ---------------------------------------------- |
| planner     |       15 |     37 |                                                |
| implementer |       35 |     59 | changes threaded through player, controls, App |
| test-writer |       30 |     41 |                                                |
| reviewer    |       20 |     30 |                                                |
| slack       |       10 |      0 |                                                |

**Why:** the item was estimated as "small", but every role has a fixed cost (reading the spec, the code it touches and running checks) that the 15-35k figures didn't cover. The "one-parameter changes" touched the player, PlaybackControls, the picker and App, which is where the implementer ran long.

**Lesson:** use minimum per-role costs, and treat a change that crosses the shared components as integration work, however small the diff (calibration rules 2 and 3).

### VC-015: Scan sheet music (OMR)

Estimate 170k, actual 183k (+8%).

**Lesson:** none: within ±15%, estimate was sound. A self-contained Node service with its own tests needed no integration with the shared UI code.

### VC-014: Loop a bar range

Estimate 190k, actual 261k (+37%).

| Role              | Estimate | Actual | Notes                                                     |
| ----------------- | -------: | -----: | --------------------------------------------------------- |
| planner           |       20 |     53 | range end threaded through four modules                   |
| implementer       |       65 |     83 | loop state machine in PlaybackControls                    |
| test-writer       |       50 |     61 |                                                           |
| implementer (fix) |        0 |     22 | Pause or Loop-off at a pass end didn't cancel the restart |
| reviewer          |       35 |     42 | logged as one run                                         |
| slack             |       20 |      0 |                                                           |

**Why:** planning was the largest miss (the spec had to trace the range end through schedule, targets, the player and the controls). The loop state machine then had a timing bug the reviewer caught, which the 20k slack didn't cover.

**Lesson:** planning cost grows with the number of existing modules the item touches; timing state machines need a fix round (calibration rules 1 and 4).

### VC-013: Progressive accompaniment

Estimate 200k, actual 299k (+50%).

| Role                 | Estimate | Actual | Notes                                                  |
| -------------------- | -------: | -----: | ------------------------------------------------------ |
| planner              |       20 |     40 |                                                        |
| implementer          |       70 |     96 | two VC-011 fixes plus a controlled override            |
| test-writer          |       55 |     76 |                                                        |
| reviewer             |       40 |     33 |                                                        |
| implementer (fix)    |        0 |     41 | override leaked into a new selection; flush on unmount |
| reviewer (re-review) |        0 |     15 |                                                        |
| slack                |       15 |      0 |                                                        |

**Why:** the item changed timing-sensitive shared code (the player, the scoring controller and PlaybackControls), so both build roles ran about 35% long, and the review round cost 56k, the largest fix round of the batch.

**Lesson:** shared-component work needs the integration uplift and a fix round (calibration rules 3 and 4).

### VC-012: Mix in other parts

Estimate 170k, actual 273k (+61%).

| Role        | Estimate | Actual | Notes                                               |
| ----------- | -------: | -----: | --------------------------------------------------- |
| planner     |       20 |     45 |                                                     |
| implementer |       60 |     88 | refactor of the player into a multi-track engine    |
| test-writer |       45 |     99 | includes hunting a flaky pitch e2e test from VC-010 |
| reviewer    |       35 |     42 |                                                     |
| slack       |       10 |      0 |                                                     |

**Why:** a refactor of the central player, tested through the fake `AudioContext`, ran 47% over in the implementer. The test-writer more than doubled, partly because it chased a flaky e2e test left by VC-010 (the split of that cost isn't known).

**Lesson:** refactoring a shared audio module counts as integration work; a flaky test inherited from an earlier item lands on the next item's test-writer (calibration rules 3 and 6).

### VC-011: Score singing against expected notes

Estimate 200k, actual 247k (+24%).

| Role        | Estimate | Actual | Notes                                          |
| ----------- | -------: | -----: | ---------------------------------------------- |
| planner     |       25 |     45 |                                                |
| implementer |       65 |     84 | controller plus run events in PlaybackControls |
| test-writer |       55 |     74 | timing-sensitive e2e with a mic stub           |
| reviewer    |       35 |     44 |                                                |
| slack       |       20 |      0 |                                                |

**Why:** every role ran 20-30% long, the pattern rule 2 (browser APIs through fakes) predicts; the 20k slack absorbed part of it.

**Lesson:** rule 2 held (calibration rule 2).

### VC-010: Live pitch detection

Estimate 185k, actual 206k (+11%).

**Lesson:** none: within ±15%, estimate was sound. Planning (42k against 25k) was the only role clearly over, which rule 1 covers.

### VC-009: Mic permission and headphones prompt

Estimate 115k, actual 147k (+28%).

| Role        | Estimate | Actual | Notes              |
| ----------- | -------: | -----: | ------------------ |
| planner     |       20 |     28 |                    |
| implementer |       40 |     45 |                    |
| test-writer |       35 |     41 | fake `MediaStream` |
| reviewer    |       20 |     34 |                    |

**Why:** each role came in close to the smallest cost any role has had (planner 28k, reviewer 30k and up), so the low per-role figures, not any one problem, made the gap.

**Lesson:** no role costs less than about 30k (calibration rule 5).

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
