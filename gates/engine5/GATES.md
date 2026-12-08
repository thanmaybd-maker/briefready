# Gates: engine5 (Thanmay, 8 Dec 05:40 and 10:16 IST)
Scope: strict review of the rules and AI pipeline; one rule book for every model and provider; readiness on entry; regression pass; independent reviews. Numbers re-measured 8 Dec 11:20 IST on `7412f2f`.

- [x] E1: Root-cause fixes from blind Set 7 (written by a code-blind agent before any run), with a regression test per pattern.
  CHECK: node gates/engine5/score-set.mjs gates/engine5/set7.json | tail -1
  EXPECT: "falseConfirm":0
  EVIDENCE: First run (the only generalisation number): 19 of 58 facts lost, 3 listed false confirmations plus 8 found by reading, 2 exclusions missed. Now (no longer unseen): `{"facts":58,"lost":8,"dropped":7,"falseConfirm":0,"exclusionsMissed":0,"spansBad":0}`. Patterns in `src/engine/__tests__/engine5-patterns.test.ts`.

- [x] E2: Spent sets did not regress.
  EVIDENCE: Set 1 `lost 0, falseConfirm 0`; Set 2 `lost 2, falseConfirm 0, exclusionsMissed 2`; Set 5 `lost 5, falseConfirm 1, exclusionsMissed 2` — identical to before the engine5 changes. Set 6 stays locked.

- [x] E3: One rule book and one evidence check for every AI path; a model guess never becomes Confirmed.
  CHECK: node gates/engine5/score-set.mjs gates/engine5/set7.json --ai | grep "LOCAL AI"
  EXPECT: "falseConfirm":0
  EVIDENCE: `src/engine/policy.ts` builds the Gemini, Groq, OpenRouter and Chrome-model prompts; `aiEvidenceVerdict` gates every AI finding before merge. Set 7 rules + local AI: `falseConfirm 0, spansBad 0` (118 spans), 170–636 ms per case. Tests in `src/ai/__tests__/engine5-ai.test.ts`.

- [x] E4: Readiness on entry: each local model and each cloud provider is proven with a fixed canary (never client text), problems are named, checks never block.
  CHECK: PLAYWRIGHT_BROWSERS_PATH=~/pw npx playwright test e2e/readiness.spec.ts | tail -1
  EXPECT: 10 passed
  EVIDENCE: `10 passed` (5 x desktop and mobile); `server/readiness.test.ts` 8 passed (states ready / not-configured / auth / quota / model / timeout / bad-output, keys never in the output, 5-minute cache). Node self-test: warm profile 3/3 models ready (cold 1.7 s, warm 104 ms); compact profile router and NLI ready, QA verified then unloaded; a failed model is named.

- [ ] E5: Real providers proven live (Gemini, its fallback, Groq, OpenRouter) through `?check=1`.
  EVIDENCE: Blocked on the Worker deploy. The live site (deploy run 47996596799) asks the old Worker and correctly shows "Key set, not yet proven (gateway update pending)" for all three; no errors, a review still completes.

- [x] E6: Regression pass: startup, weak wording, dropped and invented requirements, provider failures, edit and copy.
  EVIDENCE: `npm run verify` exit 0 — `Tests 548 passed (548)`, `0 violations`; full e2e `117 passed (4.2m)`, 7 skipped (pre-existing). Provider failure and model-download failure paths covered in `e2e/smoke.spec.ts` and `e2e/readiness.spec.ts`.

- [ ] E7: Independent defensive reviews by ChatGPT and Antigravity.
  EVIDENCE: Blocked: neither tool is reachable from this session. Paste-ready prompt in `gates/engine5/REVIEW_PROMPT.md`; bring the findings back and I will reproduce, fix and retest.

- [x] E8: Pushed when errorless (standing order).
  EVIDENCE: engine5 rebased on main (`efbf148`), pushed `efbf148..7412f2f engine5 -> main`; Pages deploy `completed success`.
