# Gates: engine repair (Claude, 5 Dec 2026)
Scope: the Claude rows of `docs/repair/START-HERE.md`. Clause roles, action and object requirements, responsibilities, definition of done, constraints, Needs your review, medium-aware questions. Edits stay inside `src/engine/**`, its tests, this file and one coordination note. Run every CHECK from the repository root.

- [x] G1: All seven repair probes pass (six were failing at `97cd382`).
  CHECK: node docs/repair/acceptance.mjs | grep -c '^PASS'
  EXPECT: 7
  EVIDENCE: `7` (all seven PASS lines; supported website, reservation and duration, custom spreadsheet, captioned film, asset owner and handoff date, approver and definition of done, per-photo upper limit). At `97cd382`: 1 PASS, 6 FAIL.

- [x] G2: Every row of the repair test file passes. It covers pottery, film, workbook, handoff, the second handoff run with facts removed, clause roles, negated ability, constraint comparators, coordinated abilities, non-web questions and draft rebase.
  CHECK: npx vitest run src/engine/__tests__/repair.test.ts 2>&1 | grep -E 'Tests +[0-9]+ passed'
  EXPECT: /Tests +\d+ passed/
  EVIDENCE: `Tests  42 passed (42)`

- [x] G3: The full unit and component suite passes, with the 118 existing tests still green.
  CHECK: npx vitest run 2>&1 | grep -E '^ +Tests'
  EXPECT: /Tests +\d+ passed \(\d+\)$/
  EVIDENCE: `Tests  160 passed (160)` (118 existing + 42 repair).

- [x] G4: Typecheck passes.
  CHECK: npm run typecheck >/dev/null 2>&1 && echo TYPECHECK_OK
  EXPECT: TYPECHECK_OK
  EVIDENCE: `TYPECHECK_OK`

- [x] G5: Static checks and the production build pass.
  CHECK: npm run check:static >/dev/null 2>&1 && npm run build >/dev/null 2>&1 && echo BUILD_OK
  EXPECT: BUILD_OK
  EVIDENCE: `Static check passed (33 source files checked, 0 violations).` then `BUILD_OK`. The first run flagged a regex containing `(?:any`; the fix was reordering it.

- [x] G6: The browser suite passes against the repaired engine, or is recorded as not runnable here with the reason.
  CHECK: npx playwright test 2>&1 | tail -3
  EXPECT: /\d+ passed/
  EVIDENCE: Run against the UI and e2e files staged from the Astra folder at ~22:16 with this engine: `41 passed (40.3s)`, `7 skipped`, 0 failed. An earlier UI snapshot (~21:36) failed desktop tests 7 and 8 (height 1859 px, ledger scrollTop 0). The same two failed with the `97cd382` engine, so they came from the UI work in progress, not from this repair.

- [x] G7: Bookstore control. The four-page bookstore request still settles at least 7 decisions (7 at baseline). The pickup reservation is no longer lost.
  EVIDENCE: Readiness 8 (baseline 7). Deliverable, pages, features, exclusions, content, assets, deadline and budget confirmed. New row: `Customers can reserve a book for pickup`. Test: `bookstore control stays settled`.

- [x] G8: Unseen requests from an independent author (expected facts written before the run). No invented commitment. No lost mandatory item. No reference promoted into scope. Mismatches are recorded, not hidden.
  EVIDENCE: See `gates/engine-repair/RESULTS.md`. Set 2 first run (never seen before): 27 of 38 facts lost (baseline 32), 16 not quoted anywhere (baseline 30), 7 of 12 exclusions missed (baseline 11), 0 listed must-not phrases confirmed. Reading the output found 9 false confirmations that both engines shared. All are fixed, with regression tests. After fixes: set 1 lost 2 of 26, set 2 lost 5 of 38, all spans exact. A person still has to run a fresh set.

- [x] G9: Only engine files, tests, this file, `gates/engine-repair/` (request sets, scorer, results) and the coordination note changed.
  CHECK: git status --porcelain | grep -vE '^\?\? \.scratch/' | awk '{print $2}' | grep -vE '^(src/engine/|gates/ENGINE_REPAIR\.md|gates/engine-repair/|coordination/ENGINE_REPAIR_NOTE\.md)' | wc -l
  EXPECT: 0
  EVIDENCE: `0`

- [x] G10: Changed files were copied back into the Astra folder on Thanmay's computer, and the device copies match the workspace byte for byte.
  EVIDENCE: 14 files were written to `C:\Users\skc\Documents\Codex\Astra` with `device_commit_files`, using mtime guards on the 7 existing engine files and 0 rejections. Re-staged from the device and compared with `cmp`: `14 checked, 0 differ`. This ledger is the 15th file, written last.
