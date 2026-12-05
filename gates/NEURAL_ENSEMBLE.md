# Gate: BriefReady Tri-Stage Neural Ensemble (`src/ai/`)

Created: 2026-12-05 (Phase 1 — Gate-first discipline)
Owners:
- **Antigravity (Gemini):** Phase 1 benchmark (`gates/neural-ensemble/benchmark.mjs`), `src/ai/**` (worker, stages, merge, invariants, tests), progressive opt-in UI (`src/ui/**`, `src/styles/**`).
- **Claude:** `ml/gold/clauses.jsonl` (clause-level gold labels), `gates/neural-ensemble/locked-set-3.json` (blind holdout — DO NOT OPEN during tuning), `src/engine/**`.
- **Codex:** Review and merge.

## Non-Negotiable Safety Rules

1. **No AI Confirmations (Hard Invariant in `src/ai/merge.ts`):**
   - The AI layer NEVER creates a `confirmed` finding (`label: 'confirmed'`).
   - The AI layer NEVER promotes an `unclear` or `missing` finding to `confirmed`.
   - Stage 2 NLI ("definite") NEVER promotes anything; it may ONLY demote a Stage 0 `confirmed` finding to `unclear` when it detects `tentative` or `context/reference` with calibrated high confidence, OR add a `conflict` finding (`label: 'unclear'`, `kind: 'conflict'`).
   - Allowed AI outputs ONLY:
     - Add an `unclear` finding (`source: 'ai'`, exact verbatim `SourceSpan` verified via `request.slice(start, end) === text`), e.g. `Possible budget: "forty grand" — confirm if this is the cap`.
     - Add a semantic `conflict` finding (`source: 'ai'`, `kind: 'conflict'`, `label: 'unclear'`, two exact verbatim `SourceSpan`s).
     - Demote a Stage 0 `confirmed` finding to `unclear` (recording the demotion reason).
2. **Blind Holdout Discipline:**
   - Tune thresholds ONLY on `gates/engine-repair/unseen-set-1.json`, `gates/engine-repair/unseen-set-2.json`, `gates/neural-ensemble/dev-adversarial.json`, and `ml/gold/clauses.jsonl` (when available).
   - **NEVER inspect, open, or tune on `gates/neural-ensemble/locked-set-3.json`** until the single final locked scoring run.
3. **Zero Estimated Numbers:**
   - Every number reported in `gates/EVIDENCE.md` (accuracy, recall, false confirmations, conflict F1, latency ms, peak RSS/heap MB, model bytes downloaded) MUST come directly from live measured runs on Thanmay's laptop and phone.
4. **Kill/Go Gate (Monday 7 Dec 2026, 22:00 IST):**
   - If the neural layer does not add correct findings with **0 new false confirmations** and `grounding.ok === true` on `gates/neural-ensemble/locked-set-3.json`, the feature stays disabled by default and moves to Round 3.

## Models Under Test (Phase 1)

| Stage | Model ID (Hugging Face ONNX INT8) | Role |
|---|---|---|
| Stage 1 (Router) | `onnx-community/all-MiniLM-L6-v2-ONNX` (`q8`) | Semantic routing of unmapped/review clauses to `DecisionKey` + deduplication |
| Stage 2 (NLI) | `Xenova/nli-deberta-v3-xsmall` (`q8`) | (A) Demote false Stage 0 Confirmed (`tentative`/`context` only); (B) Detect semantic contradictions between claims |
| Stage 3 (QA) | `onnx-community/roberta-base-squad2-ONNX` (`q8`) | Exact-span extraction on Missing decision slots with explicit `[CLS]` `null_score` unanswerable gate |

## Runnable Verification Checks

- [ ] `node gates/neural-ensemble/benchmark.mjs` — runs all 3 real models on dev tuning sets + unseen-set-1 + unseen-set-2 (+ `ml/gold/clauses.jsonl` if present), outputting measured precision, recall, conflict detection, false confirmations (`MUST BE 0`), latency (ms), and peak RSS/heap (MB).
- [ ] `npm run typecheck` — 0 TypeScript errors.
- [ ] `npm run check:static` — 0 violations across all `src/` files.
- [ ] `npm test` — all existing 164+ tests AND new `src/ai/__tests__/merge.test.ts` invariant tests pass (`0` failures).
- [ ] `npm run build` — clean Vite build with code-split worker bundle (main bundle stays lean; default load triggers 0 model downloads).
- [ ] `npx playwright test` — all desktop + mobile tests pass with 0 outbound network requests on default load/analysis.
- [ ] Final blind run (once Claude delivers `gates/neural-ensemble/locked-set-3.json`): `node gates/neural-ensemble/benchmark.mjs --locked` — **0 new false confirmations**, `grounding.ok === true`, positive net correct findings added.
