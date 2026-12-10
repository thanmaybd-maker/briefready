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

| Layer | Suite / Command | Round 2 (`d8330d8`, Windows) | `finals` (`d515887` UI + `8be4ccb` L5 Engine) | Target / Notes |
|---|---|---|---|---|
| Static safety & Typecheck | `npm run typecheck && npm run check:static` | 0 TS errors · 68 files, 0 violations | **0 TS errors · 83 files, 0 violations** | Also `npx tsc -p worker/tsconfig.json --noEmit` (`0` errors); `handoff.ts` narrow navigation allowlist |
| Unit, engine, AI & UI suites | `npm test` (Vitest) | **48 files, 702 tests passed** | **56 files, 843 tests passed** | Adds `phase.test.ts` (`70`), `export-phase.test.ts` (`28`), `forged-workflows.test.tsx` (`6`), `reply-merge`, `launch-later`, `device-check` (`8`) + 70-input labelled set (`0` misses) |
| Browser E2E (Desktop `1440x900` + Mobile `375x812`) | `npx playwright test --workers=6` | **137 passed, 9 skipped, 0 failed** | **151 passed, 9 skipped, 0 failed** | Adds `forged-workflows.spec.ts`; skips are viewport-scoped tests running on the other viewport |
| Production CSP + Hostile + Axe accessibility | `npx playwright test e2e/hostile.spec.ts` | Covered in `workflow.spec.ts` | **6 passed, 0 failed (`25+` hostile cases, `@axe-core/playwright` 0 violations)** | Checks `320px` overflow (`0`), `>=44x44px` hit boxes, offline/429 rules journey, corrupt storage & WCAG AA |
| Blind holdout evaluation (Sets L, R, A) | `gates/finals/score-*.mjs` | Measured in `BASELINE.md` | **Set L Dev (`d98597f`):** `laterFound` `24/27`, `laterInLaunch` `1`, `unsupportedConfirmations` `1` (down from `9`), `wronglyConfirmed` `0`, `groundingFailures` `0` | `L3`/`L7` awaiting `finals-engine` merges; held-out halves remain sealed (`SEALS.sha256`) until final scoring |
| 10,000-message fuzz sweeps | `node gates/finals/fuzz-merge.mjs --n 10000 --seed 7` | Round 2 engine sweep `0` faults (20k inputs) | *Awaiting engine L3/L7 merges (`I1` + `I2` + `I3` fuzz)* | Must maintain `0` grounding or manual-edit loss faults |

Preview deployment (`https://briefready-finals.pages.dev/`): bundle measured on merged `d98597f` (`VITE_REFINE_URL` set) — `index-D7TSAdhu.js` `738.24 kB` (`226.45 kB` gzip), `Intro-C-ul4ZnP.js` `641.37 kB` (`169.18 kB` gzip), lazy chunks `DeviceCheckPanel-BUB7z1bO.js` `13.35 kB` (`4.95 kB` gzip) & `ReplyReview-BrpoKJYd.js` `12.33 kB` (`3.46 kB` gzip), `worker-DQl8XaMJ.js` `670.24 kB`, `index-yVBszHa4.css` `96.90 kB` (`15.61 kB` gzip), `ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm` `26,861.77 kB` (`6,762.79 kB` gzip, proxied on Pages preview via `_worker.js`).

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
