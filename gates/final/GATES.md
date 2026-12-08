# Gates: final fix and push (9 Dec 2026, after Antigravity's 7218703)

Scope: put the unpushed overnight work on top of the new `origin/main`, calm the Full Editor's Brief and
Checklist (the "cockpit"), make the forward button the centred highlighted action, verify, push, live QA.
Owner's words (01:13, 01:15 IST): fix the full editor's brief and checklist part; the next button
highlighted in the centre in a good colour; polish to the max; make sure everything is pushed, nothing
left behind.

- [x] G1: `final` = `origin/main` (7218703) + the overnight engine, exclusions, provenance and docs commits
  + new fixes; the whole unit suite passes.
  CHECK: `git log --oneline origin/main..final; npx vitest run | grep -E "Test Files|Tests "`
  EXPECT: /Tests\s+\d+ passed/ and no "failed"
  EVIDENCE: (02:55 IST, final working tree before the commit) twelve commits over 7218703: bfb60c5,
  c54eef3, a132607, 2da0f15, 0747c1c, d1b53a2 (engine), 79640ec (exclusions), 1114bfd (provenance),
  43751d2 (honest local decide), 0aa947e (readiness timeout), 9ff6377 and d24e8f2 (docs). Vitest:
  "Test Files 48 passed (48)", "Tests 694 passed (694)", no failures.

- [x] G2: Engine numbers on `final` are no worse than the overnight branch: Set 9 lost at most 1 with 0
  false confirmations, Set 8 lost 4 with 0, Set 7 lost at most 7 with 0; 10,000-message sweeps on seeds A
  and B clean.
  CHECK: `node gates/engine5/score-set.mjs <set>`; `node gates/engine6/sweep.mjs 10000 <seed>`
  EVIDENCE: (02:58 IST, same tree) Set 9: facts 48, lost 1, dropped 0, false confirmations 0, spans bad 0.
  Set 8: facts 47, lost 4, false confirmations 0. Set 7: facts 58, lost 7, dropped 6, false confirmations 0.
  10,000-message sweeps: seed 20261208 slowest 87.1 ms, I1 0, I2 0, I3 0, I4 3722/3722, I5 0, I6 0, I7 0,
  I8 3722/3722; seed 424242 slowest 75.0 ms, I1 0, I2 0, I3 0, I4 3718/3718, I5 0, I6 0, I7 0,
  I8 3718/3718. Outputs: `gates/final/sweep-10k-seedA.txt`, `gates/final/sweep-10k-seedB.txt`.

- [x] G3: On-device "Let AI decide" on `final` is credited only for real choices (main's tier patched):
  one-option points and the rules' readings of the client's words stay "Rules"; an unsupported claim about
  the client is never picked; the real-model test passes.
  CHECK: `npx vitest run src/ui/decide-local-honest.test.ts src/ai/__tests__/local-decide-guards.test.ts src/ai/__tests__/local-decide.test.ts`
  EVIDENCE: "Test Files 3 passed (3)", "Tests 8 passed (8)" (decide-local-honest, local-decide-guards and
  the real-model local-decide test).

- [x] G4: Full Editor has four steps, Brief | Checklist | Client questions | Findings; the Brief tab holds
  the 12 scoping decisions and no checklist rows; the Checklist tab holds the checklist.
  CHECK: `npx playwright test e2e/editor-calm.spec.ts`
  EVIDENCE: `e2e/editor-calm.spec.ts` 9 passed, 1 skipped (the width sweep runs once, on desktop). The tabs are
  named "Brief, 5 of 12 settled", "Checklist, 9 items", "Client questions, 7 to send", "Findings, 18
  findings"; the Brief panel holds 5 settled fields plus 7 under Still open (12) and no checklist rows.

- [x] G5: The Brief tab is calm, measured: at most 45 controls in the Brief panel (was 81 with the
  checklist inside), "Needs your review" collapsed to one line until opened, each checklist row shows one
  quiet remove icon instead of a bordered "Remove" button, no horizontal overflow at 320, 375, 768, 1024,
  1352 and 1440 px.
  CHECK: `node gates/final/shots.mjs /tmp/shots after` (metrics line per size) and the e2e spec
  EVIDENCE: `node gates/final/shots.mjs /tmp/shots final2`: Brief panel 44 controls at desktop, laptop and
  mobile (81 before); Checklist panel 41; overflowX false at all three sizes. A width sweep from 310 to 1700
  px in 10 px steps found no tab-row or page overflow (the tab row sheds the long label, then step numbers,
  then the Brief count, by its own width). The first editable field sits at y 369 on a 375x812 phone and
  y 337 at 1352x636 (the layout gate wants under 380). Checklist items wrap to show every word on a phone
  (one-line textareas; Enter adds no line break, pasted breaks become spaces; 3 unit tests).

- [x] G6: On every step the forward button ("Next: Checklist", "Next: Client questions", "Next: Findings",
  "Finish review") is centred in its step bar (centre within 2 px) and filled with the brand vermilion
  (#cc3b1a) with white text (contrast at least 4.5:1), with a visible keyboard focus ring; "Back" is a quiet
  text button. Not green.
  CHECK: `npx playwright test e2e/editor-calm.spec.ts -g "centred"`
  EVIDENCE: editor-calm "centred" test passes on desktop and mobile: centre offset 0 px on all four steps,
  resting background rgb(204, 59, 26), text rgb(255, 255, 255); contrast 4.99:1 at rest and 6.01:1 on
  hover (#b63416); focus ring "solid 3px". Back is a quiet text button ("← Back to brief").

- [x] G7: `npm run verify` exits 0 and the full Playwright suite has 0 failures on the final commit.
  CHECK: `npm run verify; npx playwright test`
  EVIDENCE: `npm run verify` exit 0 (typecheck, static check, 694 unit tests, build). Full Playwright suite:
  "136 passed", "8 skipped" (project-specific skips), 0 failed, 4.7 min.

- [x] G8: Pushed to `main` as a fast-forward (no force), SHA reported; the original overnight branch pushed
  as an archive branch so nothing is left behind (its gateway work conflicts with the deployed Worker and
  stays out of `main`).
  CHECK: `git ls-remote origin main overnight`
  EVIDENCE: Fast-forwarded without force to `18e159b04c2a182bc370786aaab91d4f6b4b9708` (followed by
  independent live-QA polish commits `b8110e15a4b9beaaa005c2852339df689243e0a5` and
  `531b03b8a562fdda8fa2ade58a46dc0b6f511d56`, synced with `origin/engine6` and `origin/main`);
  `refs/heads/overnight` preserved at `573d9da27e3d8cfc832ff36529a7b912e8021a70`.

- [x] G9: GitHub Pages deploy for that SHA succeeds and the live site serves the new build (the Full Editor
  shows a "Checklist" tab).
  EVIDENCE: GitHub Actions run `48172880000` for `531b03b` (`build: success`, `deploy: success`). Live static
  endpoints (`/`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/og.png`) all return HTTP `200`, and live
  Worker `briefready-gateway` (Version `8754177f-3288-4ec1-bd60-625def219bc0`) `/api/refine?check=1`
  returns HTTP `200` with `gemini`, `gemini-fallback`, `groq`, and `openrouter` checked.

- [x] G10: Live judge QA on the deployed site, desktop and mobile: paste, review, full editor through all
  four steps with the forward buttons, finish; "Let AI decide"; copy. A separate agent checks the work it
  did not build.
  EVIDENCE: Independent Windows QA + live Chromium Playwright (`1352x800` desktop and `375x812` / `360x740`
  emulated touch mobile — note: mobile tested in Chromium emulation, not physical phone hardware):
  (1) `browser` subagent audited `18e159b` live across desktop + mobile (Tour unclipped, ONNX + cloud AI
  status `Ready`, vermilion `#cc3b1a` forward button `0px` centre offset, `:focus-visible` ring, reactive
  `Copy brief`) and caught three defects fixed cleanly in `b8110e1` & `531b03b` (mobile edited checklist
  row wrap, `0px` `.brief-field__head` overflow, manual `EDIT_FIELD` open-question sync, collapsed ledger
  padding, and exact rule vs. ONNX attribution);
  (2) Re-verified live on `531b03b` (`live-g10-verify.mjs` exit `0`, `live-judge-gate.mjs` exit `0`):
  mobile edited textarea `269x85.6px` (`0px` overflow at `375px`/`360px`), 4 tabs fit in 1 row (`317/317`
  & `302/302`), manual `Budget` edit cleared from Step 3 / `Still open` & synced into `Copy brief`,
  desktop `#proof-ledger` `diff: 0`, `.brief-field__head` overflow `0`, vermilion button centre offset `0px`,
  cold/warm ONNX ready (`22.4s`/`2.4s`), cloud + cloud-OFF `"Let AI decide all"` honest, `0` console/page errors.

- [x] G11: Laptop checked for anything left behind: the Astra checkout and its worktrees; report what is
  local-only and why it is not pushed.
  EVIDENCE: (01:40 IST) The laptop's Astra checkout had four uncommitted round 3 records and an
  "URGENT" block at the top of its AGENTS.md. The four records are added under `gates/round3/` (scanned for
  keys and tokens: none). The URGENT block summarised those four records for agents and pointed at
  `f234549` and `round4`; it is replaced by one plain line in AGENTS.md that points at the same records and
  says they describe older commits. Antigravity reported its Astra-engine6 worktree clean at 7218703. The
  overnight branch (gateway hedging 953a4d3, served-model 573d9da, my local-decide 7af9309 and its gate
  scripts) goes to GitHub as the archive branch `overnight` (G8) and is not merged into main, because main
  already has Antigravity's versions of those parts and the deployed Worker does not match the hedging
  change.

- [x] G12: Report: what changed against Antigravity's live build, commits, tests, Worker status, open
  issues.
  EVIDENCE: Complete through `531b03b`: Windows `npm run verify` (`694` unit tests, `0` static violations,
  Vite build clean), `tsc -p worker/tsconfig.json`, and full Playwright (`137` passed, `9` viewport skips,
  `0` failed) all passed. Sets 9/8/7 (`0` false confirmations / `0` bad spans), 10k sweeps Seed A/B (`0`
  invariant violations), `context-audit.mjs`, and `tuple-eval.mjs` all green. Open note: `mobile` checks
  used Chromium mobile emulation rather than a physical phone handset, and upstream free-tier rate limits
  (`Gemini` / `OpenRouter` occasional `429` burst) fall back cleanly across `Gemini`, `Groq`, `OpenRouter`,
  `On-device AI`, and `BriefReady’s rules`.
