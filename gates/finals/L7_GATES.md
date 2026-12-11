# Gates: L7 — implied conflicts, AI routing, noise (Improvement 3, engine side)

Scope: a requires/excludes dependency table of at least 15 rules that turns "a wanted feature + something that rules
out what it needs" into one Unclear tension with both quotes and one question; an on-device NLI check for paraphrases
the table misses; every AI-rescued clause filed under a decision; no new noise on clean requests. Owner: Claude.
Worked on `finals-engine` from `483fe5d` (11 Dec 2026). Held-out halves stay sealed until the final run.

- [ ] G1: at least 15 rules, each with a firing test, a negated or unrelated non-firing test and an "already answered" (unless) test where the rule has one
  CHECK: npx vitest run src/engine/__tests__/dependencies.test.ts
  EXPECT: / passed/ and no / failed/
  EVIDENCE: pending

- [ ] G2: the Round 2 login rule keeps its behaviour (personal dashboard + no login asks how users access it; a magic link silences it)
  CHECK: npx vitest run src/engine/__tests__/context-accuracy.test.ts
  EXPECT: no / failed/
  EVIDENCE: pending

- [ ] G3: set A dev, rules only: implied conflicts caught (both sides quoted) at least 4 of 5; false alarms on clean cases 0; mustNotFlag broken 0; grounding failures 0
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json
  EXPECT: "conflictsCaught":4 or 5, "falseAlarms":0, "notFlagBroken":0, "groundingFailures":0
  EVIDENCE: pending

- [ ] G4: no regressions: typecheck, static check, every Vitest suite (labelled, unseen, locked-set patterns, phase, reply) and the build
  CHECK: npm run verify
  EXPECT: /Tests\s+\d+ passed/ and no / failed/
  EVIDENCE: pending

- [ ] G5: noise sweep: dependency tensions raised on every dev and spent request (set L dev, L2, R dev, A dev, unseen 1-2, samples) are listed and each one read; target 0 false alarms
  CHECK: node gates/finals/dependency-sweep.mjs
  EXPECT: "falseAlarmsByReading": 0 (recorded below with the list)
  EVIDENCE: pending

- [ ] G6: on-device NLI dependency check catches paraphrased conflicts the table misses, only ever as Unclear tension, never Confirmed; set A dev with --ai: caught >= rules-only, false alarms 0
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json --ai
  EXPECT: "conflictsCaught" >= the rules-only number, "falseAlarms":0, "aiAddedOnClean":0
  EVIDENCE: pending

- [ ] G7: routing: every AI-rescued finding carries a decision; close calls keep candidateDecisions and say "Filed under X — check"
  CHECK: node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json --ai
  EXPECT: "uncategorised":0
  EVIDENCE: pending

Ledger: 0 of 7.
