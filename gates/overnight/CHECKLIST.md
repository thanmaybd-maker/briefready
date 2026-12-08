# Overnight checklist: Claude and Thanmay (8 to 9 Dec 2026)

Your order (16:26 IST): fix every part of the engine the other AIs flagged, run it 10,000 times if needed;
every AI must be loaded (the three on-device models, Gemini through the Worker, Groq and OpenRouter); fix the
loading, the working and the mechanism; fix theme and UI where possible; load superpowers, unlazy and caveman
in every part, plus the skills that part needs; tick each box only with proof.

Base: `origin/main` at `fff2458` (Antigravity's push). Branch: `overnight`. The 21:30 handoff authorises the
push to `main`, the GitHub Pages deploy it triggers and the matching Worker deploy (Part 4).

A box is ticked only when its EVIDENCE line holds the deciding output. `pending` means not done.

## Skill log (proof that the skills were loaded for each part)

| Time (IST) | Part | Skills loaded with the Skill tool |
|---|---|---|
| 16:27 | Part 1, AI loading | superpowers, unlazy, caveman, built-in-browser |
| 17:05 | Part 2, engine | superpowers, unlazy, caveman, blind-eval-loop |
| after 21:30 | Part 3, owner acceptance changes (3.1 to 3.7) | superpowers, unlazy, caveman |
| after 21:30 | Part 4, release gates | superpowers, unlazy, caveman, built-in-browser (live checks) |

## Part 1: every AI loaded and working

- [ ] 1.1 Live site shows all seven AIs ready: topic, wording and answer models on the device; Gemini, the
  Gemini fallback, Groq and OpenRouter through the Worker.
  CHECK: built-in browser on your PC, https://thanmaybd-maker.github.io/briefready/, AI status panel text
  EXPECT: every row reads Ready
  EVIDENCE (16:30-16:45, before the fix): the three on-device models were Ready within 8 s of opening the
  page on every load. The cloud rows were not reliable: load 1 showed "Gemini, second model
  (gemini-flash-lite-latest): Did not answer in time"; a direct check a minute later answered all four
  Ready but took 12,414 ms for the second Gemini and 11,732 ms for OpenRouter (Gemini 926 ms, Groq 697 ms);
  load 3 showed "Gemini (gemini-3.5-flash-lite): Did not answer in time". The fixes are 1.3 and 1.5 below.
  STILL OPEN: proving all rows Ready live needs the Worker redeployed with commit 953a4d3 (Antigravity or
  Codex, morning), then this same check.

- [x] 1.2 The cloud readiness check can never leave the panel stuck on "Checking": the browser gives up on its
  own after a bounded wait and shows a retry, even if the Worker hangs.
  CHECK: `npx vitest run src/ai/__tests__/cloud-readiness-timeout.test.ts`
  EXPECT: passed
  EVIDENCE: written failing first (2 of 4 failed), then `src/ai/cloud.ts` gained a 40 s limit
  (CLOUD_CHECK_TIMEOUT_MS) that reports "timeout", so the panel's retry runs. 4 of 4 pass. Commit 953a4d3.

- [x] 1.3 Gemini's retry ladder is bounded and tries the right repair first (a rejected thinking setting is
  fixed before the answer schema is dropped), so one bad reply cannot burn the free-tier quota.
  CHECK: `npx vitest run server/gemini-ladder.test.ts`
  EXPECT: passed
  EVIDENCE: written failing first (9 of 9 failed), then fixed. The 400 error text decides the repair
  (thinking 'minimal', then 'low', then budget 0, then none; schema only when the error names it); at most
  five calls per model; an explained repair is remembered per Worker isolate. The fallback model is now the
  documented stable `gemini-3.1-flash-lite` (Google's model list, fetched 16:40) instead of the moving
  `gemini-flash-lite-latest` alias. 12 of 12 pass; all 72 gateway tests pass. Commit 953a4d3.

- [x] 1.4 On-device models load on the fastest safe backend and are ready when the page opens.
  EVIDENCE: live, 3 of 3 Ready within 8 s of opening the page (cached), on three loads. Backend kept as
  WebAssembly with 8-bit models: the recorded first review takes 1.3 s and a cached start 3.16 s
  (`gates/neural-ensemble/BROWSER_RUN.md`), so the risky alternatives do not pay: WebGPU would need 16-bit
  downloads twice the size and would change the outputs the merge rules were tuned on, and more threads need
  cross-origin isolation, which GitHub Pages cannot send without a service-worker reload on first visit.
  The worker already uses up to 4 threads wherever the page is cross-origin isolated.

- [x] 1.5 A stalled AI call no longer means "did not answer in time": Gemini, Groq and OpenRouter calls are
  hedged (a copy starts after 6 s, the first good answer wins, the other is cancelled).
  CHECK: `npx vitest run server/hedge.test.ts server/gemini-ladder.test.ts`
  EXPECT: passed
  EVIDENCE: 9 hedge tests plus 3 integration tests (a Gemini call that stalls once is answered by its copy;
  the readiness check then reports Ready, not a timeout; a stalled OpenRouter pick is beaten by its copy).
  25 of 25 Part 1 tests pass; typecheck and static check pass; the Worker bundles with rolldown and
  contains the new code. Commit 953a4d3.

## Part 2: engine

- [x] 2.1 The sweep measures steady state: one untimed warm-up call, with the cold first call reported on its
  own line (the only "slow" message on main was the cold first call: 217 to 322 ms, median 1.1 ms after it).
  CHECK: `node gates/engine6/sweep.mjs 200 | grep -E "cold|I1"`
  EXPECT: /cold first call/
  EVIDENCE (22:18, commit 7af9309): "messages: 200, slowest: 114.1 ms; cold first call (module start-up,
  untimed): 247.3 ms; second call (regex native compile, untimed): 217.6 ms" and "I1 crashes or slow: 0".
  The second slow call is V8 compiling the regular expressions to native code (proved earlier with
  --no-regexp-tier-up), so the sweep now warms up twice before timing.

- [x] 2.2 New sweep invariants for what a judge will paste: Windows line endings, WhatsApp emoji and smart
  quotes, zero-width characters, and the same answer on every run.
  EVIDENCE: I5 (CRLF gives the same findings), I6 (emoji, zero-width, direction marks, odd spaces and curly
  quotes added: no quote broken, no trap confirmed), I7 (same text, same answer), I8 (negation recall on the
  decorated paste). When added they found 41 false confirmations in 300 decorated pastes and negation recall
  of 69 of 113; fixed by reading a folded copy and re-slicing quotes from the original (41f536d). 200-run
  now: I5 0, I6 0, I7 0, I8 73/73.

- [x] 2.3 10,000-message sweep, seed A, on the final code: no crash, no slow message, every quote verbatim,
  nothing confirmed inside a trap, every negation caught.
  CHECK: `node gates/engine6/sweep.mjs 10000 20261208`
  EVIDENCE (22:20, engine as in 7af9309; `gates/overnight/sweep-10k-seedA.txt`): slowest 104.5 ms;
  I1 0, I2 0, I3 0, I4 3722/3722, I5 0, I6 0, I7 0, I8 3722/3722.

- [x] 2.4 10,000-message sweep, seed B, same bar.
  CHECK: `node gates/engine6/sweep.mjs 10000 424242`
  EVIDENCE (22:21; `gates/overnight/sweep-10k-seedB.txt`): slowest 104.8 ms; I1 0, I2 0, I3 0,
  I4 3718/3718, I5 0, I6 0, I7 0, I8 3718/3718.

- [x] 2.5 Set 8's four lost facts: fixed at the pattern level with tests, or each one explained.
  CHECK: `node gates/engine5/score-set.mjs gates/engine6/set8.json --detail | grep LOST`
  EVIDENCE: still 4, each explained; none is a wrong confirmation.
  1. "budget around 80k" and 2. "roughly forty product pages": an approximate amount or count is kept as
  Unclear with a question ("Is that the full budget?") by design, so nobody quotes against a figure the
  client did not commit to. 3. "Please make it work well on mobile": Confirmed and quoted, filed under
  Features (how it behaves) rather than Platform, so the literal scorer counts the field mismatch.
  4. "I think three screens is enough": "I think" is tentative, so it is asked, not confirmed, which is the
  promise (only firm statements are Confirmed).

- [x] 2.6 New blind set (Set 9) written by a code-blind subagent; first-run numbers recorded before any fix;
  fixes at the pattern level with regression tests; Set 8 and Set 7 re-scored for regressions.
  CHECK: `node gates/engine5/score-set.mjs <set>` on `fff2458` and on 7af9309
  EVIDENCE (22:19, both revisions scored by the same script; table in `SET9_RESULTS.md`):
  Set 9 first run 18 of 48 lost, 9 not quoted, 5 false confirmations; now 1 lost, 0 not quoted, 0 false
  confirmations (no longer unseen). Set 8: 4 lost, 0 false confirmations, before and after. Set 7: 8 lost,
  7 not quoted before; 7 lost, 6 not quoted after; 0 false confirmations both. 30 regression tests in
  `src/engine/__tests__/engine7-patterns.test.ts`.

- [ ] 2.7 Full verify (typecheck, static check, unit tests, build) and full end-to-end suite pass on the
  final code.
  CHECK: `npm run verify && npx playwright test`
  EXPECT: 0 failed
  EVIDENCE: pending

## Part 3: owner acceptance changes (handoff received 21:30, in its priority order)

Theme and intro polish is out of scope tonight (owner: "no extra theme/intro polish, providers, or
client-reply merge overnight"), so the earlier UI-polish items are dropped.

- [x] 3.1 Explicit client exclusions hold in every path, including the rules fallback: "No blog" never
  becomes a Blog page or item (engine, draft, guided picks, Let AI decide, cloud additions, client-question
  options, exports). Focused regression test.
  CHECK: `npx vitest run src/ui/exclusions-every-path.test.ts`
  EVIDENCE (commit cde021b; re-run 22:22): 7 of 7 pass: rules, draft and exports, guided picks, the rules
  fallback for a "big" site, a cloud "Let AI decide" answer, cloud additions, options offered to the client.
  The on-device decide tier (3.7) is never offered an excluded option either (decide-local test 5).

- [x] 3.2 Accepted cloud suggestions keep their AI provenance (Antigravity's c3fa769), checked for
  regressions; a client's own confirmed words are never relabelled as an AI pick when the AI adds nothing.
  CHECK: `npx vitest run src/engine/__tests__/ai-provenance.test.ts`
  EVIDENCE (commit d77cf25; re-run 22:22): 3 of 3 pass: an AI addition the field already holds changes
  nothing and is not tagged; an AI answer the client already gave keeps the client as the source; a real
  AI addition is tagged and the export tags only the AI part.

- [x] 3.3 The offline model-failure scripts make no remote downloads (Antigravity's 6ee7f72), checked.
  CHECK: `node gates/engine5/local-selftest-fail.mjs; node gates/engine6/local-selftest-router-fail.mjs`
  EVIDENCE (re-run 22:22): both set `env.allowRemoteModels = false`. The router-failure run reports
  "`local_files_only=true` or `env.allowRemoteModels=false` and file was [not found]" for the missing
  model, and the other two lines say "Loaded, but not checked: it needs the topic model". The QA-failure run
  reports router and NLI ready, QA failed. Neither run reached the network.

- [x] 3.4 An ordinary browser refresh from a workspace step clears the active brief and shows the blank
  paste page, without replaying the intro (supersedes keep-current-step). Regression test: start a brief,
  refresh, blank input, no intro. Desktop and mobile.
  CHECK: `npx playwright test e2e/refresh-reset.spec.ts`
  EVIDENCE (commit cfb61bf; re-run 22:24): 4 of 4 pass (2 tests, desktop and mobile). The two older specs
  that expected the step to survive a reload were updated to the new rule.

- [x] 3.5 Full editor: a forward action from Brief to Client questions, from Client questions to Findings,
  and after Findings a finish action to the final review details and the export options. Guided flow
  unchanged. Regression test.
  CHECK: `npx playwright test e2e/editor-forward.spec.ts`
  EVIDENCE (commit 576317f; re-run 22:24): 4 of 4 pass: "Next: Client questions", "Next: Findings", then
  "Finish review" opens the final review with the export options; the guided steps show none of these.

- [x] 3.6 A separate custom-wording entry for each brief field (the actual field keys), alongside the preset
  choices; manual wording is told apart from AI suggestions and source quotes; it persists in the draft and
  is exported. Regression test.
  CHECK: `npx vitest run src/engine/__tests__/custom-wording.test.ts; npx playwright test e2e/custom-wording.spec.ts`
  EVIDENCE (commit 32ce4bd; re-run 22:22 and 22:24): 5 of 5 unit tests (all 12 field keys, blank removes,
  survives a re-check, exported as "Your wording" in brief, plain text and prompt, kept in the saved
  session) and 4 of 4 browser runs (full editor across steps, copy and download; guided step entry that a
  tapped preset never overwrites).

- [x] 3.7 "Let AI decide" uses the on-device models when the cloud gateway is unavailable and returns a
  usable answer labelled as theirs; a rules-only answer is never labelled as local-model success.
  CHECK: `npx vitest run src/ui/decide-local.test.ts src/ai/__tests__/pipeline-decide.test.ts
  src/ai/__tests__/client-decide.test.ts; npx playwright test e2e/local-decide.spec.ts;
  node gates/overnight/local-decide.mjs; node gates/overnight/local-decide-browser.mjs [mobile]`
  EVIDENCE (commit 7af9309): a new tier after Chrome AI: the topic model finds the three clauses closest to
  each question and the wording model scores the options the rules already checked; it only chooses, never
  writes. Unit 17 of 17 (the tier's tests were written first and 2 of 9 failed before it existed; the
  abstain and own-words guards were mutation-checked: removing either fails its test), e2e 4 of 4 with a
  stand-in worker. Real models in Node: 13 of 35 points chosen by the models, 22 by the rules, every answer
  usable (`local-decide.txt`). Real models in Chromium on the production build, gateway healthy at load and
  then cut on the loaded page, cold download from Hugging Face: "11 points decided by On-device AI,
  BriefReady's rules", 7 tagged "Chosen by On-device AI", 4 "Chosen by BriefReady's rules", decide 1.3 s
  desktop and 1.4 s mobile emulation (`local-decide-browser-desktop.txt`, `-mobile.txt`). Labels stay the
  rules' for one-option points, the rules' readings of the client's own words, abstentions and failures; a
  claim about the client ("The client already has hosting") needs clear support (it was picked without
  support before that guard, and the guard stopped it).

## Part 4: release gates (owner authorised the push to main, the Pages deploy and the matching Worker deploy)

- [ ] 4.1 `npm run verify` and the full browser suite pass on the final commit.
  EVIDENCE: pending
- [ ] 4.2 Diff reviewed for credentials, client data and unrelated edits; rebased on the latest `main`;
  pushed to `main` without force; GitHub Pages deployment succeeded.
  EVIDENCE: pending
- [ ] 4.3 Matching Worker deployed through its already-authorised route, or the exact blocker and the step
  for Thanmay recorded.
  EVIDENCE: pending
- [ ] 4.4 Live provider proof with BriefReady's synthetic sample only: Gemini, Groq and OpenRouter each
  return a validated answer; the actual model named.
  EVIDENCE: pending
- [ ] 4.5 Live judge smoke test, signed out: paste, review, edit, copy; Let AI decide and the AI
  refinement give grounded answers; with only the gateway blocked, Let AI decide uses the on-device models.
  EVIDENCE: pending
- [ ] 4.6 Cold visit (empty cache) and warm visit, desktop and mobile emulation: time to working local AI;
  any model that fails or is skipped on compact devices; what Thanmay should check on real devices.
  EVIDENCE: pending
- [ ] 4.7 Engine ledger updated; independent-verification checklist for Antigravity; morning report.
  EVIDENCE: pending

## Status log

- 16:27 Started. Branch `overnight` from `fff2458`. Main re-checked before starting: verify passed (619 tests,
  0 static violations); sweep 3,000: I2 0, I3 0, I4 1123/1123, I1 one cold-start message; Set 8: lost 4,
  false confirmations 0, exclusions missed 0; end-to-end 118 passed, 1 failed (intro Escape race, 8 of 8 pass
  when run alone), 7 skipped.
- 16:58 Part 1 committed (953a4d3): hedged calls, named 400 repairs, pinned fallback model, browser time
  limit. Live re-proof waits for the Worker deploy.
- 17:20 Set 9 written by a code-blind subagent; first run recorded before any fix: 18 of 48 facts lost,
  9 not quoted, 5 false confirmations, 0 exclusions missed, 0 quotes not verbatim.
- 17:40 Paste robustness (41f536d): the sweep's new checks found 41 false confirmations in 300 decorated
  pastes and negation recall of 69 of 113; both fixed (I6 0, I8 1123/1123 on 3,000).
- 18:05-21:30 Set 9 patterns fixed (3d810d0, a974aea, 7204147, de64ecf): false confirmations 5 to 0, facts
  lost 18 to 1; Sets 7 and 8 no worse (Set 7 improved).
- 21:30 New handoff from Thanmay: owner acceptance changes, release gates, push and Worker deploy authorised.
  Parts 3 and 4 rewritten to it.
- 22:25 3.7 committed (7af9309): on-device "Let AI decide" tier with honest labels, real-model proof in Node
  and in Chromium. Parts 2 and 3 evidence re-run on 7af9309: 10,000-message sweeps on two seeds clean; Set 9
  1 lost and 0 false confirmations (first run 18 and 5); Sets 7 and 8 no worse.
