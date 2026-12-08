# Gates: engine6 (Thanmay, 8 Dec 11:25 IST)

The order, in his words:
- "If you haven't finished the upper chat's UI theme etc, finish that, okay?"
- "when the user logins, that all those language models, three language models should be loaded. Gemini API should be loaded. Those CloudWorker should be loaded. And the backup Grok and OpenAPI. Every should be already ready. It's non-negotiable."
- "First be the worst senior elite critical engine. Find all the faults, fix it. Run a billion times if you have to. Fix everything."
- "Second, make sure all those rules and AI or whatever you are training in the engine, it's accessed by all the AIs and the language models they have."
- "If you have an idea of implementing a new execution method or new something, you are free to execute and do."
- "the second and most important part I'm stressing right now: bugs."
- "open anti-gravity ChatGPT, set to ... Sol medium or high and anti-gravity ... Gemini 4 Neon extra high ... Tell them to also find loopholes and everything"

Skills used: unlazy (this ledger), superpowers (root cause first, failing test first, fresh verification), blind-eval-loop (new unseen set before any fix), caveman (reports), built-in-browser (live checks on his machine), computer-use (ChatGPT and Antigravity on his computer).

## A. UI carried over
- [x] A1: Round 5 UI finished, pushed and live; theme prompt written (ask Google Stitch).
  EVIDENCE: `gates/round5/GATES.md` 12/12; `gates/round5/THEME_PROMPT.md`.

## B. Everything ready on entry
- [x] B1: The red "On-device models: Could not start" in his screenshot is fixed at the root.
  EVIDENCE: Root cause: a restored brief (or typing in the first second) started a plain preload; the readiness check reused that promise, which resolves with no report → "Could not start" with no detail. Reproduced by `src/ai/__tests__/client-warmup.test.ts` (failed: `expected null to deeply equal {profile:'warm',…}`), fixed in `client.ts` (warm-ups queued in worker order; self-test never answered by a preload; preloader runs the proving warm-up). Test now 3/3; e2e "typing before the check starts… never 'Could not start'" passes on desktop and mobile. Commit `fda1383`.
- [x] B2: Failed model or provider checks are retried by themselves (backoff and on reconnect) and never show an empty failure.
  EVIDENCE: `src/ui/useReadiness.test.ts` 3/3: model check retried after a dropped download and ends `done`; a missing report is named (`the self-test returned no report`); a timed-out provider is asked again and ends `ready`. Gateway keeps shaky checks 10 s (`server/readiness.test.ts` new case passes).
- [ ] B3: The live gateway proves Gemini, its fallback, Groq and OpenRouter (Worker deployed with the readiness code).
  EVIDENCE: pending
- [x] B4: Live site on his machine shows all three on-device models Ready.
  EVIDENCE: Live (deploy run 47998984795), built-in browser on his PC, brief saved then page reloaded: panel `Topic model (MiniLM) Ready / Wording model (DeBERTa) Ready / Answer model (RoBERTa) Ready`, label `AI ready`.

## C. Engine review
- [x] C1: New unseen Set 8 written by a code-blind agent before any run; first-run numbers recorded.
  EVIDENCE: Set 8 (`gates/engine6/set8.json`, sha256 `b93e090c…6e89`) written by a code-blind agent before any run, 10 cases. First run on `fda1383` (the only generalisation number): rules `{facts 47, lost 17, dropped 6, falseConfirm 2, exclusionsMissed 4/9, spansBad 0}`; rules + local AI the same except dropped 5. Read by hand: 10 more false confirmations not listed ("Not doing a blog" confirmed as Blog; booking calendar likewise; "no decision has been taken" as an exclusion; Google Analytics confirmed from a question; a friend's hosting as the hosting decision; "trust has not approved" as acceptance; WhatsApp excluded from "people will call us on WhatsApp"; a range read as "40k"; chatbot named a WhatsApp button; an update heading confirmed as a feature).
- [x] C2: Adversarial sweep (thousands of generated inputs): no crash, every span verbatim, no Confirmed finding from a hedged, retracted, asked-about or someone-else's clause.
  EVIDENCE: `node gates/engine6/sweep.mjs 3000` and `10000 777`: `I1 crashes or slow: 0` (slowest 193.5 ms), `I2 quotes not verbatim: 0`, `I3 confirmed inside a trap: 0`, `I4 negation recall: 3741/3741`. The first sweep found 364/3000 messages confirming someone else's idea ("The board says we should add a blog", "My co-founder suggested X, I am not convinced"); fixed with one general attribution rule (`THIRD_PARTY_RE` + `ADOPTED_RE`), then 0.
- [x] C3: Every fault found is fixed at the pattern level with a regression test; spent sets do not regress.
  EVIDENCE: 36 pattern tests in `src/engine/__tests__/engine6-patterns.test.ts` (fresh wording, not Set 8 sentences). Set 8 after fixes (no longer unseen): `lost 4, falseConfirm 0, exclusionsMissed 0, dropped 0`. The 4 left are kept rules: approximate amounts and counts ("around 80k", "roughly forty") and "I think…" stay Unclear until confirmed; "work well on mobile" is filed under features, not platform. Spent sets unchanged: Set 1 lost 0; Set 2 lost 2; Set 5 lost 5 / falseConfirm 1; Set 7 lost 8 / falseConfirm 0. `npm run verify` exit 0, 593 tests; e2e 119 passed.

## D. One rule book for every AI
- [x] D1: Audit: Gemini, its fallback, Groq, OpenRouter, Chrome's built-in model and the on-device models all receive or are gated by `policy.ts`; a test fails if any path bypasses it.
  EVIDENCE: `server/policy-chain.test.ts` 6/6 (8 Dec 15:12): in review, decide and suggest modes the chain tries `gemini, gemini-fallback, groq, openrouter` and every one is sent every `DECISION_DEFINITIONS` value and `EVIDENCE_RULES` line (plus `ANSWER_RULES` when answering), identical text (OpenAI-style providers only append the JSON schema); client text only in the user turn; each key only to its own provider and never in a body; an off-schema reply hands over to the next provider. Prompt-level parity, Chrome's model included, in `src/ai/__tests__/engine5-ai.test.ts`; on-device findings gated by `aiEvidenceVerdict` and the merge invariants (`src/ai/merge.ts`). No regression found, so no code change.

## E. Bugs
- [ ] E1: Bug hunt across the app (state, restore, edit, copy, export, intro to app hand-off, readiness), each bug reproduced, fixed with a test.
  EVIDENCE: pending

## F. Independent reviews
- [ ] F1: ChatGPT (Sol, medium or high) given the review prompt on his computer; findings collected.
  EVIDENCE: pending
- [ ] F2: Antigravity (Gemini, Neon extra high) given the review prompt; findings collected.
  EVIDENCE: pending
- [ ] F3: Every reviewer finding reproduced or refuted; reproduced ones fixed and retested.
  EVIDENCE: pending

## G. Release
- [ ] G1: verify exit 0, full e2e green, pushed to main, live check.
  EVIDENCE: pending

## Handoff 8 Dec 15:00-15:30 IST (owner's limits: no push to main, no Worker deploy, no production or settings change, no credentials, no paid usage, no data to other services)
- [x] H1: 10k second-seed sweep on the final code.
  CHECK: node gates/engine6/sweep.mjs 10000 777 | sed -n 2,5p
  EXPECT: I3 confirmed inside a trap: 0
  EVIDENCE: run alone 15:14: `I1 crashes or slow: 0` (slowest 247.9 ms), `I2 quotes not verbatim: 0`, `I3 confirmed inside a trap: 0`, `I4 negation recall: 3741/3741`. A first run under CPU contention flagged 2 messages at 276 ms and 269 ms (slow, not crashes): the 250 ms budget is tight under load.
- [x] H2: Sets re-scored on the final code: Set 8 lost 4 / falseConfirm 0 / exclusionsMissed 0; Set 7 lost 8 / 0; Set 1 lost 0; Set 2 lost 2 / 0; Set 5 lost 5 / falseConfirm 1 (unchanged from before engine6).
- [x] H3: On-device self-test regression tests for the three models (`src/ai/__tests__/pipeline-selftest.test.ts`).
  CHECK: npx vitest run src/ai/__tests__/pipeline-selftest.test.ts | grep "Tests "
  EXPECT: 6 passed
  EVIDENCE: the router-down test failed first (`expected [ 'router' ] to deeply equal [ 'router', 'nli', 'qa' ]`): a topic-model failure dropped the wording and answer models from the status panel. Fixed in `src/ai/pipeline.ts` (each loaded model keeps a line: "Loaded, but not checked: it needs the topic model, which did not load."); 6/6 pass. Real models (`gates/engine6/local-selftest-router-fail.mjs`): `[router failed "Unauthorized access to file…does-not-exist"], [nli failed "Loaded, but not checked…"], [qa failed "Loaded, but not checked…"]`.
- [x] H4: The deployed gateway's own handler (`worker/src/index.ts`) under test (`server/worker-gateway.test.ts`).
  CHECK: npx vitest run server/worker-gateway.test.ts | grep "Tests "
  EXPECT: 6 passed
  EVIDENCE: 6/6 on the first run (no regression, no code change): origin guard 403/404 with no provider called; GET lists `gemini, groq, openrouter` with no key; `?check=1` sends only the canary and reports `gemini ready, gemini-fallback ready, groq auth, openrouter ready`; POST with Gemini 429 on both models and Groq 503 is answered by OpenRouter after trying all four in order; all down gives a clean JSON error; nothing configured gives `available: false` and 503 without a call.
- [x] H5: Final checks on the last commit: `npm run verify` exit 0 (`Tests 611 passed`, `0 violations`) on `32d0e83`. Full e2e on `32d0e83`: `118 passed, 1 failed, 7 skipped`; the failure (mobile, workflow test 2, reproduced 2/2) was the readiness GET `/api/refine?check=1` (bodiless, no client text, started on a timer since `fda1383`) counted as an interaction request. The spec now classifies it as a readiness check (at most 3); the test then passed 2/2 on desktop and mobile. The full suite was not re-run after that one spec change.
- [x] H6: Antigravity's check (8 Dec 15:23) confirmed the 4 open findings; fix 1 of 4 done: `GET /api/refine?check=1` now has its own per-caller budget (6 a minute, `try/finally release()`) before any provider call, shaky readiness results are held 60 s (was 10 s), and the page retries after 65 s and 125 s to match. `server/worker-gateway.test.ts` new case: 7 checks from one caller give `[200 x6, 429]` with only 4 provider calls. `npm run verify` exit 0, `Tests 612 passed`, `0 violations`. Open: fix 2 (exclusions beyond shop/payments in `fitsClient`, and `ruleAnswer`), fix 3 (cloud Add saved with an AI tag), fix 4 (offline real-model failure scripts).
- ABANDON (this handoff): B3, needs the Worker deploy the owner has not approved; the deploy workflow file stays untracked and unpushed.
- ABANDON (this handoff): F1-F3, sending the code to ChatGPT or Antigravity is sending data to other services.
- ABANDON (this handoff): G1 push and live check, no push to main. Local verify and commit only.
- Not started: E1 bug hunt (new scope; the paused batch comes first).
