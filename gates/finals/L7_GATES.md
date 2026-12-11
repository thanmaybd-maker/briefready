# Gates: L7 — implied conflicts, AI routing, noise (Improvement 3, engine side)

Scope: a requires/excludes dependency table of at least 15 rules that turns "a wanted feature + something that rules
out what it needs" into one Unclear tension with both quotes and one question; an on-device NLI check for paraphrases
the table misses; every AI-rescued clause filed under a decision; no new noise on clean requests. Owner: Claude.
Worked on `finals-engine` from `483fe5d` (11 Dec 2026). Held-out halves stay sealed until the final run.

- [x] G1: at least 15 rules, each with a firing test, a negated or unrelated non-firing test and an "already answered" (unless) test where the rule has one
  CHECK: npx vitest run src/engine/__tests__/dependencies.test.ts
  EXPECT: / passed/ and no / failed/
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: `Tests  80 passed (80)`. 22 rules; every rule has fire / quiet / answered cases in `CASES` plus pattern tests (L7, L9, critic C7-C8, L10 near misses and the past-tool-before-"so" case); "no rule regex is global" passes.

- [x] G2: the Round 2 login rule keeps its behaviour (personal dashboard + no login asks how users access it; a magic link silences it)
  CHECK: npx vitest run src/engine/__tests__/context-accuracy.test.ts
  EXPECT: no / failed/
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: `Tests  24 passed (24)`, 0 failed.

- [x] G3: set A dev, rules only: implied conflicts caught (both sides quoted) at least 4 of 5; false alarms on clean cases 0; mustNotFlag broken 0; grounding failures 0
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json
  EXPECT: "conflictsCaught":4 or 5, "falseAlarms":0, "notFlagBroken":0, "groundingFailures":0
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: "conflictsCaught":5 "falseAlarms":0 "notFlagBroken":0 "groundingFailures":0 (5 of 5).

- [x] G4: no regressions: typecheck, static check, every Vitest suite (labelled, unseen, locked-set patterns, phase, reply) and the build
  CHECK: npm run verify
  EXPECT: /Tests\s+\d+ passed/ and no / failed/
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: check-all verify line "Static check passed (80 source files checked, 0 violations). | Test Files  65 passed (65) | Tests  1185 passed (1185)"; merged `finals` `b82920f`: "Static check passed (90 source files checked, 0 violations)", "Test Files  69 passed (69)", "Tests  1199 passed (1199)".

- [x] G5: noise sweep: dependency tensions raised on every dev and spent request (set L dev, L2, R dev, A dev, unseen 1-2, samples) are listed and each one read; target 0 false alarms
  CHECK: node gates/finals/dependency-sweep.mjs
  EXPECT: "falseAlarmsByReading": 0 (recorded below with the list)
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: {"requests":65,"tensions":5}. Each read: #29 accounts, #30 email-list, #31 booking-calendar, #32 self-editing, #33 third-party-script are the five labelled conflicts of dev set A (A-01, A-03, A-05, A-07, A-09). falseAlarmsByReading: 0.

- [x] G6: on-device NLI dependency check catches paraphrased conflicts the table misses, only ever as Unclear tension, never Confirmed; set A dev with --ai: caught >= rules-only, false alarms 0
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json --ai
  EXPECT: "conflictsCaught" >= the rules-only number, "falseAlarms":0, "aiAddedOnClean":0
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: --ai "conflictsCaught":5 (rules only 5), "falseAlarms":0, "aiAddedOnClean":0. AI tensions are always Unclear ('Found by on-device AI, please confirm'). Fresh-data view: Gemini sets first run with AI 6 of 12 caught vs Round 2's 1 (`GEMINI_RESULTS.md`).

- [x] G7: routing: every AI-rescued finding carries a decision; close calls keep candidateDecisions and say "Filed under X — check"
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json --ai
  EXPECT: "uncategorised":0
  EVIDENCE: 11 Dec, `finals-engine` `1d04cb5` (code = `6a6b370`), cloud Linux, 11 Dec ~19:10 IST: --ai "uncategorised":0; close calls carry `tentativeFiling` / candidate decisions and say "Filed under X - check".

Ledger: 7 of 7 (11 Dec ~19:10 IST, Claude; every CHECK re-run on `1d04cb5`).
