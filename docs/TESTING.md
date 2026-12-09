# BriefReady Verification & Test Pyramid

Every verification claim in BriefReady ties to a runnable command and raw recorded output.

## Quick Verification From a Fresh Clone

```bash
npm ci
npm run verify      # Typecheck (app + node) + static CSP/safety lint + Vitest + Vite build
npx playwright test --workers=6
```

> **Windows cold-cache note:** On a brand-new Windows clone (`node_modules/@huggingface/transformers/.cache` empty), the very first parallel `npm run verify` can hit an `EPERM` temp-file rename race while concurrent test workers download `all-MiniLM-L6-v2` simultaneously; re-running `npm run verify` immediately succeeds (`731/731` measured on Windows `Astra-finals`).

---

## Test Pyramid (Exact Measured Baseline Counts)

| Layer | Suite / Command | Round 2 (`d8330d8`, Windows) | `finals` (`0b60545`, Contract + `bench.ts`) | Target / Notes |
|---|---|---|---|---|
| Static safety & Typecheck | `npm run typecheck && npm run check:static` | 0 TS errors · 68 files, 0 violations | 0 TS errors · 72 files, 0 violations | Also `npx tsc -p worker/tsconfig.json --noEmit` |
| Unit, engine, AI & UI suites | `npm test` (Vitest) | **48 files, 702 tests passed** | **50 files, 731 tests passed** | Includes 70-input labelled set (`99` mandatory items, `0` misses) |
| Browser E2E (Desktop `1440x900` + Mobile `375x812`) | `npx playwright test --workers=6` | **137 passed, 9 skipped, 0 failed** | *Pending Round 3 UI merge* | Skips are viewport-specific tests running on the other viewport |
| Production CSP + Hostile + Axe accessibility | `npx playwright test e2e/hostile.spec.ts` | Covered in `workflow.spec.ts` | *Pending L11 (`>=25` cases + axe-core)* | Includes `320px` overflow, offline rules-only journey, & ARIA checks |
| Blind holdout evaluation (Sets L, R, A) | `gates/finals/score-*.mjs` | Measured in `BASELINE.md` | *Final held-out run scheduled Mon 14 Dec* | Held-out halves remain sealed until final scoring |
| 10,000-message fuzz sweeps | `node gates/finals/fuzz-merge.mjs --n 10000 --seed 7` | Round 2 engine sweep `0` faults (20k inputs) | *Pending L12 (`I1` + `I2` + `I3` fuzz)* | Must maintain `0` grounding or manual-edit loss faults |

---

## R3 Sealed Holdout Scorers (How to Re-Run)

Verify seal integrity before scoring:

```bash
cd gates/finals/sets && sha256sum -c SEALS.sha256
```

Score dev halves during iteration (held-out halves run **once** on frozen code):

```bash
# Improvement 1: Reply merge
node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json

# Improvement 2: Launch vs Later (compare against Round 2 baseline d8330d8)
node gates/finals/score-phase.mjs gates/finals/sets/dev/set-L.json --compare d8330d8

# Improvement 3: Implied conflicts, routing & noise (rules + 3 on-device ONNX models)
node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json --ai
```

## Round 2 vs Round 3 Baseline Comparison (`gates/finals/BASELINE.md`)

| Metric | Round 2 (`d8330d8`) Dev | Round 2 (`d8330d8`) Held-out | Round 3 Target |
|---|---:|---:|---|
| Improvement 1: Client reply resolutions | 0 of 14 | 0 of 13 | All aligned answers merged cleanly, `0` grounding failures |
| Improvement 2: Unsupported launch confirmations | 9 | 6 | `< Round 2` unsupported, `<= Round 2` missed launch items |
| Improvement 2: Later items in Later list | 0 of 27 | 0 of 31 | Non-empty separated Launch & Later lists + exports |
| Improvement 3: Implied conflicts caught | 0 of 5 | 0 of 4 | Catch dependency + paraphrased conflicts (`never Confirmed`) |
| Improvement 3: AI router clause abstentions | 42 of 74 | 42 of 73 | `0` uncategorised AI rescues, `<= Round 2` noise on clean cases |
