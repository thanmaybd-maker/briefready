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
- [ ] B1: The red "On-device models: Could not start" in his screenshot is fixed at the root.
  EVIDENCE: pending
- [ ] B2: Failed model or provider checks are retried by themselves (backoff and on reconnect) and never show an empty failure.
  EVIDENCE: pending
- [ ] B3: The live gateway proves Gemini, its fallback, Groq and OpenRouter (Worker deployed with the readiness code).
  EVIDENCE: pending
- [ ] B4: Live site on his machine shows all three on-device models Ready.
  EVIDENCE: pending

## C. Engine review
- [ ] C1: New unseen Set 8 written by a code-blind agent before any run; first-run numbers recorded.
  EVIDENCE: pending
- [ ] C2: Adversarial sweep (thousands of generated inputs): no crash, every span verbatim, no Confirmed finding from a hedged, retracted, asked-about or someone-else's clause.
  EVIDENCE: pending
- [ ] C3: Every fault found is fixed at the pattern level with a regression test; spent sets do not regress.
  EVIDENCE: pending

## D. One rule book for every AI
- [ ] D1: Audit: Gemini, its fallback, Groq, OpenRouter, Chrome's built-in model and the on-device models all receive or are gated by `policy.ts`; a test fails if any path bypasses it.
  EVIDENCE: pending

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
