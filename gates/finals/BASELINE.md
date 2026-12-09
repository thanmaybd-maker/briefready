# Round 3 baseline — the submitted Round 2 build

Measured 10 Dec 2026, 00:50–01:00 IST, in Claude's cloud workspace (Linux, Node 22) on `d8330d8` (local tag `r2-baseline`), before any Round 3 change to the engine's behaviour.

## Suites (`npm run verify`)

| Check | Result |
|---|---|
| Typecheck (app, node, worker) | 0 errors |
| Static check | 68 source files, 0 violations |
| Vitest | 48 files, 702 tests passed |
| Production build | passed; WASM runtime 26,861.77 kB (6,762.79 kB gzip); AI worker 666.27 kB |

## Improvement 2 baseline — set L (launch vs later)

`node gates/finals/score-phase.mjs gates/finals/sets/<half>/set-L.json --compare d8330d8`

Matching: a labelled phrase counts as found when a qualifying finding quotes the same place in the request (span overlap), or its words appear literally in the qualifying text. Literal-only matching was tried first and rejected: it counted normalised but correct values as misses ("Class schedule or timetable" for "class timetable") and missed wrong confirmations ("volunteer signup form — phase 2" confirmed as the launch item "Registration or sign-up form").

| Round 2 (`d8330d8`) | Dev half (15 cases) | Held-out half (15 cases, totals only) |
|---|---:|---:|
| Launch requirements missed | 23 of 50 | 26 of 49 |
| Later items shown as launch scope | 8 of 27 | 4 of 31 |
| Tentative / trap phrases confirmed as launch | 1 of 22 | 2 of 22 |
| **Unsupported launch confirmations (sum of the two rows above)** | **9** | **6** |
| Later items shown in a Later list | 0 of 27 (no Later list exists in Round 2) | 0 of 31 |
| Exclusions missed | 4 of 17 | 1 of 15 |
| Labelled phrases quoted by no finding | 33 of 77 | 48 of 80 |
| Grounding failures | 0 | 0 |

Promise to beat (Round 2 form + PDF): fewer unsupported confirmations than Round 2 and no more missed requirements, measured on 30 fresh labelled requests. The held-out half is scored once more, unchanged, on 14 Dec.

## Improvement 1 baseline — set R (client replies)

Round 2 has no way to merge a reply: every reply decision in set R is unresolved by construction (0 of 27 expected resolutions).

## Improvement 3 baseline — set A (implied conflicts, routing, noise)

`node gates/finals/score-ai.mjs gates/finals/sets/<half>/set-A.json [--ai]`, run from a worktree at `d8330d8`. `--ai` loads the three on-device models in Node and merges them exactly as the app's worker does (`NeuralEnsemblePipeline.warmup()` then `enhance(review)`, warm profile).

| Round 2 (`d8330d8`) | Dev, rules only | Dev, rules + AI | Held-out, rules only (totals) | Held-out, rules + AI (totals) |
|---|---:|---:|---:|---:|
| Implied conflicts caught (both sides quoted) | 0 of 5 (1 half) | 0 of 5 (1 half) | 0 of 4 | 0 of 4 |
| False alarms on clean requests | 0 (3 cases) | 0 | 0 (3 cases) | 0 |
| Routing phrases filed right / wrong / nowhere | 4 / 2 / 4 of 10 | 4 / 2 / 4 | 11 / 2 / 2 of 15 | 11 / 2 / 2 |
| Findings added by the on-device AI | — | 3 | — | 1 |
| …of which on clean requests (noise) | — | 0 | — | 0 |
| AI router clauses abstained (not filed under any decision) | — | 42 of 74 | — | 42 of 73 |
| Grounding failures | 0 | 0 | 0 | 0 |

## Windows baseline (`d8330d8`, 10 Dec 2026 ~01:43 IST, Astra-finals)

Measured on Windows after `npm ci` + `npx playwright test --workers=6` (note: the very first cold `npm run verify` hit a parallel ONNX `.cache` rename race `EPERM` on Windows before the cache populated; the immediate re-run passed cleanly):

| Check | Result |
|---|---|
| `npm run verify` (`d8330d8`) | 0 TypeScript errors (app + node); `68` source files checked, `0` violations; `48` files, `702` Vitest tests passed; main `index.js` `672.50 kB` (`207.36 kB` gzip), `Intro.js` `641.36 kB` (`169.17 kB` gzip), `index.css` `84.09 kB` (`14.00 kB` gzip), AI worker `666.27 kB`, WASM `26,861.77 kB` (`6,762.79 kB` gzip) |
| Playwright Chromium E2E (`d8330d8`) | `137 passed, 9 skipped` (`0 failed`, 1.3m) |
| `npm run verify` after merging `finals-engine` (`c289f25` + `@axe-core/playwright`) | 0 TypeScript errors; `72` source files checked, `0` violations; `50` files, `731` Vitest tests passed; `index.js` `672.74 kB` (`207.44 kB` gzip) |

Reading: the hand-written "personal dashboard + no login" rule never fires on paraphrased conflicts, so Round 2 catches none of the 9. Round 2's AI raises no checks on the clean cases, so the noise target is to stay at 0 while catching conflicts and filing more clauses.
