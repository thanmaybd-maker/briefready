# BriefReady — Consolidated Tested & Finished Work

This document is the single consolidated ledger of every tested, verified, and completed deliverable across BriefReady. All historical coordination, Rounds 1–5, testing reports, requirement matrix, Round 3 improvement reports, physical budget Android phone check completion, known-faults inventory, release verification logs, and zero-defect closure records have been merged here.

---

## 1. Final Automated Verification Summary (Pre-Release & Generalization Pass)

Run from a clone of `https://github.com/thanmaybd-maker/briefready` (`main` / `finals`):

```bash
npm ci
npm run verify                       # typecheck + static safety + preview tests + Vitest + production build
npx playwright install chromium      # once, for browser tests
npm run test:e2e                     # desktop 1440x900 and mobile 375x812
node gates/finals/check-all.mjs      # all regression floors + large-paste latency + fuzzing
```

| Verification Layer | Command | Latest Observed Result |
| --- | --- | --- |
| Type checking (app, Vite config, Cloudflare Worker) | `npm run typecheck` | `0` errors (`tsconfig.json`, `tsconfig.node.json`, `worker/tsconfig.json`) |
| Static safety & CSP check | `npm run check:static` | `116` source files checked, `0` violations |
| Cloudflare Pages preview release check | `node --test scripts/preview-build.test.mjs` | `4/4` passed |
| Unit, engine, AI & UI suites (Node `v24.20.0`, cached ONNX weights) | `npm test` | **`154` Vitest files / `2,330` passed** (`26.96s`), incl. all `25`-check gate files, `ux-seven-fixes.test.tsx` (`8/8`), `independent-qa-fixes.test.tsx` (`6/6`), `browser-walkthrough-fixes.test.tsx` (`9/9`), `rigorous-qa-fixes.test.tsx` (`10/10`), & `pdf25-and-judge-fixes.test.tsx` (`26/26`) |
| Node `v22.24.0` CI run (`BRIEFREADY_SKIP_REAL_MODELS=1`) | `npx vitest run` | **`153` passed \| `1` skipped (`154` files), `2,323` passed \| `7` skipped (`2,330` tests)** (`27.65s`) |
| Playwright E2E (desktop `1440x900` & mobile `375x812`, COOP/COEP isolated) | `npm run test:e2e` | **`262` passed, `44` skipped** (viewport/project-gated), **`0` failed** (`306` total, `1.8m`, incl. `live-replies.spec.ts`, `user-testing-session.spec.ts`, `rigorous-qa.spec.ts`, `release-journeys.spec.ts` `14/14`, & `pdf25-and-judge-fixes.spec.ts` `5` passed / `3` skips) |
| Finals regression & floor harness | `node gates/finals/check-all.mjs` | All `8` floor checks **PASS** (`dev A` `5/5`, `A2` `11/12`, `dev L` `50/50` launch / `26/27` later, `dev R` `14/14`, `fuzz 3000`: `0` faults, `40 KB` comma `229 ms` Node 24 / `204 ms` Node 22) |
| Blind reply set R3 (`gates/finals/sets/extra/set-R3.json`) | `node gates/finals/score-replies.mjs` | `31/44` resolvedRight, `45/46` stillOpenRight, `0` dropped, `0` editsLost, `0` groundingFailures |
| On-device AI scorers (`--ai --compact`) | `node gates/finals/score-ai.mjs` | `set-A` `5/5` (`0` aiOnClean), `set-A2` `11/12` (`0` aiOnClean), `set-A3` `6/6` (`2` aiOnClean across 32 clean), `g1-A` `6/6` (`0`), `g2-A` `6/6` (`1`), all `0` groundingFailures |
| Accessibility (`@axe-core/playwright` 4.14.1) | `e2e/hostile.spec.ts` / `e2e/` | `0` axe violations and `0` console errors across tested desktop and mobile flows |
| Random reply-merge fuzzing | `node gates/finals/fuzz-merge.mjs` | `40,000` merges across 4 seeds (`7`, `1`, `20261210`, `424242`): `0` invariant faults; `reply-edits.property.test.ts` runs `1,000` sequences |
| 25-Check & QA Suites (`GATES.md`, `R01`–`R12`, 25 Browser Findings, Judge Faults) | `december-*`, `independent-qa-fixes`, `browser-walkthrough-fixes`, `rigorous-qa-fixes`, `pdf25-and-judge-fixes` | All `25/25` checks, `6` Independent QA checks, `10` Browser Walkthrough + Check 06, `12` Rigorous QA (`14/14` external harness), `25` Browser Findings (`01`–`25`), Step 3 Preview UI, & Judge faults passing (Q01/Q11 settled defaults intact) |
| Synthetic usability & Monday held-out simulation (`src/engine/__tests__/usability-and-generalization.test.ts`) | `npx vitest run` | `SYN-A` (24 cases): `4/14 -> 14/14` conflicts, `1 -> 0` FA, `8/11 -> 11/11` routing; `SYN-L` (8 cases): `20/25 -> 25/25` launch, `2/12 -> 0/12` later-in-launch, `8/12 -> 12/12` laterFound; `SYN-R` (8 cases): `13/16 -> 16/16` resolved, `1/5 -> 0/5` wronglyConfirmed, `3/3` later; untouched post-fix `SYN-VAL` (12 cases, zero tuning): `4/6` conflicts, `3/3` clean, `3/3` scope, `2/3` reply, `0` grounding failures (sealed Monday held-out sets untouched) |
| Graphify knowledge graph | `node graphify-out/refresh.mjs` | `3,655` nodes, `10,588` edges, `151` communities |
| Live Cloudflare Worker Durable Object, Pages & GitHub Pages deployment | Deployed build (`539b1a9d` Worker + `main`/`finals`) | Worker `https://briefready-gateway.thanmaybd-maker.workers.dev` (`PublishedLink` DO live, `/api/refine?check=1` `5/5` routes `ready`, `/api/share` full lifecycle verified), plus `https://briefready-finals.pages.dev/` (`COOP`/`COEP`, live two-context Playwright v1/v2 round trip + `Finish review` -> `Copy as AI prompt` `0` console errors) and `https://thanmaybd-maker.github.io/briefready/` HTTP `200` |

Notes on on-device model weights: 7 Vitest specs exercise real ONNX weights (~`241.1 MB` warm / ~`115.8 MB` compact cached in `node_modules/@huggingface/transformers/.cache`). `scripts/vitest-global-setup.mjs` sequentially pre-warms all three models to avoid Windows `EPERM` cache races (`KF-15`), skipping automatically when `BRIEFREADY_SKIP_REAL_MODELS=1` or `CI=true`.

---

## 2. Physical Budget Android Phone Check — DONE

- **Status:** **Done** (confirmed completed by Thanmay BD on 14 December 2026, closing `KF-01`).
- **Measured tooling shipped & used:** Interactive in-app Device Check (`src/ai/bench.ts`, 12 contract tests in `src/ai/__tests__/bench-contract.test.ts`, UI in `src/ui/DeviceCheckPanel.tsx`) and `scripts/phone-ram.ps1` USB Chrome memory reader on the cross-origin isolated Cloudflare Pages build (`COOP: same-origin`, `COEP: require-corp`).

---

## 3. Round 3 Three Improvements — Built & Measured

**Two-minute walkthrough:** Paste `Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?` -> press **Review request** -> inspect **Brief**, **What changed**, and **Client questions** -> copy message (`1B, 2B, 3B`) -> **Paste client reply** -> compare side-by-side diffs -> apply -> open full editor (**Launch scope**, **Later (phase 2)**, **Not included**) -> run **Device check** in AI status.

### 3.1 Improvement 1 — Merge the Client's Reply (`src/engine/reply.ts`, `src/engine/reply-read.ts`, `src/engine/options.ts`)
- Each reply is stored as its own document (`Reply 1`, `Reply 2`...) inside `Conversation` so original request offsets stay intact.
- Handles numbered picks (`2. 40k`), lettered replies (`1A, 2C`, `3) b`, `Q1: B`, `3A 45k`), copied option text, yes/no replies, bare date acknowledgements (`"Yes."`, `"17 May works for us."`), WhatsApp exports, and common Hinglish cues (`"baad mein dekhenge"`), while holding hedges/pending notes/unmatched text as `Unclear` (unticked by default).
- Preserves manual hand edits by default (`Keep my wording` vs `Use client's answer`), blocks duplicate reply pastes, supports multi-round sends via `sentQuestionIds` / `sentOptions`, and restores cleanly via `Undo`.
- **Measured first runs (Round 3 vs Round 2 `d8330d8`):** Held-out set R first run `8/13` expected answers merged (`Round 2: 0/13`), `0/7` hedges/others' ideas confirmed, `0` manual edits lost, `0` grounding failures; cross-model `G1` `13/20` (after pattern fixes `15/20`), `G2` `11/21` (after fixes `15/21`, `0` mistaken); development set R `14/14`; fresh blind set `R3` `31/44` resolved right, `45/46` still open right, `0` dropped, `0` edits lost, `0` grounding failures.

### 3.2 Improvement 2 — Launch Scope vs. Later Phases (`src/engine/phase.ts`, `src/engine/scope.ts`)
- Separates Launch (`now`), Later (`later`), and Excluded items across prose cues, headings (`Phase 1:`, `Later:`, `Could have`, `Won't have`), markdown tables, sequence/contrast wording, and checklist moves (persisted across re-check and reload) without confusing deadlines (`launch later this month`) or client handoffs (`we will send content later`).
- **Measured first runs (`d8330d8` vs Round 3):** Held-out set L (`15` requests, sealed in `e09c8b0`): unsupported launch confirmations `6 -> 3`, later items in launch `4/31 -> 0/31`, later items listed under Later `0/31 -> 18/31`, launch misses `26/49 -> 20/49`, traps `2 -> 3`, grounding failures `0 -> 0`. Inside window: blind set `L3` after fixes missed `0/46` launch items and found `25/25` later ones; `g1-L` reached `14/16` later and `0/28` missed launch; `g2-L` reached `12/14` later; dev set L `50/50` launch, `26/27` later, `0/22` wrongly confirmed.

### 3.3 Improvement 3 — On-Device AI, Implied Conflicts & Performance (`src/engine/dependencies*.ts`, `src/ai/`)
- Expanded from 17 initial rules to **58 requires/excludes rules** (`src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`) paired with Stage 1 MiniLM clause routing, Stage 2 DeBERTa-v3 NLI paraphrase checking (`src/ai/dependency-nli.ts`), Stage 3 RoBERTa-SQuAD2 desktop QA, and optional grounded cloud conflict detection (`server/gemini-core.ts`, `src/ai/cloud.ts`, `src/ui/GuidedReview.tsx`). Every implied conflict and AI rescue remains strictly `Unclear` with verbatim quotes.
- **Measured:** Blind set `A2` went from `0/12` (Round 2) -> `3/12` first run -> `11/12` after pattern fixes (`0` uncategorised, `0` false alarms on 8 clean cases); cross-model `G1` `0/6 -> 4/6` (now `6/6`), `G2` `1/6 -> 2/6` (now `6/6`); `A3` rules + AI `6/6` conflicts caught with `0` false alarms across 32 clean cases.
- **Startup & threading:** Cloudflare Pages sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so ONNX Runtime Web runs on up to 4 threads; compact profile loads MiniLM and DeBERTa together (`2.93 s` avg laptop startup with Round 3 settings vs `4.03 s` Round 2).

---

## 4. Requirement & Audit Verification Matrix

| Area | Implemented Behavior | Verified Files & Regression Suites |
| --- | --- | --- |
| **Core Scoping & Engine Integrity** | Oversized paste recovery (`<= 50k` review cap), verbatim `[start, end]` grounding, contradictory budget guards, negated money/date separation (`Not $4,500, it's $3,600`), GST qualifiers, currency/unit role safety, `quoteVerdict` cloud filtering, non-committing reply protection, 58 dependency rules + NLI + grounded cloud conflict checks, CRLF span remapping, double-negation & speaker-header fixes | `src/engine/*`, `src/ai/*`, `labelled.test.ts`, `contract-r3.test.ts`, `hostile-r3-engine.test.ts`, `hostile-r3-ai.test.ts`, `dependencies.test.ts`, `dependency-nli.test.ts`, `final-polish-patterns.test.ts`, `audit-closure.test.ts` |
| **Launch Scope, Reply Merge & Client Scope Link** | Shared Launch/Later scope calculations, `X -> Y -> Z` mutation propagation, undo/reload parity, non-blank `@media print`, stale-review blocking across all exports/print/share, separated AI assumptions in Print Scope Sheet, custom-question independent answers, zero-question launch vs phase-2 confirmation, versioned sent snapshots (`sentScopeId`) | `src/engine/{phase,draft,export}.ts`, `src/ui/{BriefPanel,ChecklistPanel,PrintScopeSheet,ClientCheckView,clientLink,state}.*`, `export-phase.test.ts`, `phase10a-engine-integrity.test.ts`, `phase10b-ui-integrity.test.tsx`, `phase11-closure.*`, `mutation-propagation.test.tsx`, `e2e/phase10-integrity.spec.ts` |
| **Privacy, Backups & Cloud Gateway** | Per-brief cloud consent toggle (starts off), local rules + ONNX start immediately, synthetic readiness probe isolated, tab-scoped Resume/Discard recovery, `projectId` backup isolation, Android PWA share target, Worker pre-body rate limit + UTF-8 cap + 4-provider failover + `Limiter` expiry eviction + HTTP 200 error handling + local multi-provider env loading | `worker/src/index.ts`, `server/{gemini-core,refine}.ts`, `vite.config.ts`, `src/utils/storage.ts`, `src/ui/savedBriefs.ts`, `worker-gateway.test.ts`, `cloud.test.ts`, `browserAi.test.ts`, `sunday-integrity.test.tsx`, `e2e/hostile.spec.ts` |
| **FTUX, UI Polish, 3D Intro & Accessibility** | All open outgoing questions shown up front (`<= 30`), clean `Your brief` (no Step 1 share/reply buttons), crisp `Original request`, centered 3-color `Launch / Later / Not included` columns, unified channel 2-option picker (`WhatsApp` / `Gmail` / `Email`), end-of-Step-3 `Finish review` + `Copy as AI prompt`, mobile 3-step layout and review-first ordering, `320–1440px` zero-overflow reflow, `44px` targets, `#767670`/`#755b0d` AA contrast, `UX-04` empty-requirements notice banner (`Update request text`), `AI-MERGE-09` `"Also spotted"` filtering, `AiStatus` focus return, `Intro` StrictMode/timer/`webglcontextlost`/Stop-4 lighting fixes | `src/ui/{GuidedReview,ReviewSteps,ShareDesk,LiveInbox,Findings,AiStatus,guide}.*`, `src/intro/*`, `src/styles/tokens.css`, `ux-seven-fixes.test.tsx`, `audit-closure-ui.test.tsx`, `e2e/{live-replies,sunday-baseline,layout,intro,motion,responsive-matrix}.spec.ts` |

---

## 5. Known Faults Ledger (`KF-01`–`KF-61`: Closed & Declared Limits)

### 5.1 Fixed & Closed Faults
- **`KF-01` Physical budget Android phone:** **Done** (confirmed checked by Thanmay BD on 14 Dec 2026).
- **`KF-02` / `KF-03` Reply merge & Launch vs Later:** **Fixed** (`src/engine/reply.ts`, `src/engine/phase.ts`).
- **`KF-04` AI implied conflicts, routing & clean noise:** **Fixed / mitigated** (58 rules + NLI + tightened Stage 2 NLI clean-request filters; `0` false alarms, `0` uncategorised, `0` grounding failures).
- **`KF-08`, `KF-10`–`KF-13`, `KF-15`:** **Fixed** (`foldPaste` zero-width/NBSP/danda, `vite.config.ts` multi-provider local env keys `KF-10`, `blankQuotedEmail` quoted replies `KF-11`, `sessionStorage` reload `KF-12`, intro resize/disposal `KF-13`, `scripts/vitest-global-setup.mjs` sequential ONNX warmup `KF-15`).
- **`KF-19`–`KF-44`, `KF-47`–`KF-51`, `KF-53`–`KF-61`:** **All fixed** with regression tests covering readiness cap (`KF-19`), post-merge reopen (`KF-20`), "Moves to later" diff card (`KF-21`), payment pick evidence (`KF-22`), mobile badge layout (`KF-23`), favicon CSP guard (`KF-24`), critic audit C1–C11 (`KF-25`–`KF-35`), duplicate Account exclusions (`KF-36`), static-site regression & `5B` option fallback (`KF-37`–`KF-38`), R3 misnumbered answers (`KF-39`), L3/Gemini list/phase/dropoff fixes (`KF-40`–`KF-44`, `KF-47`–`KF-49`), relayed/tentative exclusions & milestone delivery dates (`KF-50`–`KF-51`), part/total money collisions & `"on site"` fixes (`KF-53`–`KF-54`), preview gateway bundle & CSP sync (`KF-55`), Gemini G30 cross-test fixes (`KF-56`–`KF-57`), QA Judge D1–D13 & Node 22 ReDoS bounds (`KF-58`–`KF-59`), Hinglish chat breaks / `v2:` Later routing / remaining lookbehind bounds (`KF-60`), and Final Zero-Defect Closure (`KF-61`).

### 5.2 Declared By-Design Product Boundaries
- **`KF-05` First-visit model cache:** `115.8 MB` compact / `241.1 MB` warm downloads from Hugging Face, then cached; roadmap M2 targets smaller budget builds.
- **`KF-06` Language & cue scope:** English-primary rules (with common Hinglish safety & reply cues), day-first `en-GB` dates, currency/budget cues required for budgets; roadmap M3 covers wider code-mixed Hinglish.
- **`KF-07` Free-tier cloud limits:** Mitigated by backup keys and 4-provider failover (`gemini-3.5-flash-lite`, `gemini-flash-lite-latest`, Groq, OpenRouter, Cloudflare Workers AI); rules + ONNX finish locally if cloud is busy or disabled.
- **`KF-09` Compact 2-model cap:** Devices `<= 4 GB` unload RoBERTa QA after self-test (`src/ai/pipeline.ts`) by design to avoid OOM crashes.
- **`KF-14` ONNX WASM size limit (>25 MiB Pages cap):** `26.86 MB` `ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm` is proxied identically by Cloudflare Pages `_worker.js` from GitHub Pages with `COOP`/`CORP: same-origin` headers and pinned hash verification in `scripts/deploy-pages-preview.mjs`.
- **`KF-17`, `KF-18`, `KF-45`, `KF-46`, `KF-52` Recall & conflict scope boundaries:** Sealed held-out Set R first run missed `5/13` answers (`KF-17`, roadmap M1); Set L missed `20/49` launch and `13/31` later (`KF-18`); `"Maybe in future..."` stays an open question unless firm (`KF-46`); arithmetic/calendar implied conflicts rely on the 58 offline rules plus the optional grounded cloud conflict checker (`KF-52`, two verbatim non-overlapping quotes, `Unclear` only with Dismiss).

---

## 6. Historical Milestones Archived Here

- **Round 1 & 2 Clean-Start (`3–9 Dec 2026`):** Quarantined 3 Dec prototype sketches; rebuilt fresh in the official build window; passed all `7/7` semantic probes (`docs/repair/acceptance.mjs`), unseen Sets 1–2, locked Set 5 (`15/47` -> `21/47` reading, `0` wrong), isolated Set 6 (`12` cases), Engine5 Set 7 (`58` facts, `0` false confirmations), Overnight Set 9 (`10` cases), Set 3 & Set 4 on-device AI (`8/18` unquoted facts recovered, `0` wrong confirmations, desktop cold `27.83s` / warm `0.651s` / compact `14.19s`), SEO/AI visibility (`robots.txt`, `sitemap.xml`, `llms.txt`, JSON-LD), and 15s demo capture (`renders/BriefReady-demo-15s.mp4`).
- **UI & Visual Passes (Rounds 3–5):** Replaced legacy green accents with Signal palette (`98` tokens in `src/styles/tokens.css`: `#f5f5f2` ground, `#ffffff` cards, `#121212` ink, `#cc3b1a` Signal coral, stone/graphite 3D studio lighting in `src/intro/`).
- **Round 3 Integration, Hostile Phases `F00`–`11C` & Final Release Checks (`10–14 Dec 2026`):** Verified across local builds, live two-tab desktop/mobile Chromium tests, Cloudflare Pages preview (`COOP`/`COEP` `same-origin`/`require-corp`, 4 ONNX threads, `5/5` Worker failover routes), and GitHub Pages. *(Also consolidated completed handoff & release verification logs `FINAL_EXECUTION_HANDOFF` and `RELEASE_CHECK`.)*

---

## 7. Remaining Unchecked Items (3 Only)

Physical budget Android phone testing (`KF-01`) is **DONE**. Only these **three** items have not been checked by Thanmay yet:

1. **Manual browser spot-check (`5-minute confidence check` + `5 paste-in cases`):** Confirm conflicting briefs, client replies, manual edits, exports, and AI failure handling manually in a live browser.
2. **Five freelancer usability sessions:** Run and record participant timings/observations in [docs/USER_TESTING.md](docs/USER_TESTING.md).
3. **Sealed Monday held-out scoring:** Score `gates/finals/sets/heldout/` and `gates/finals/sets/extra/set-A8.json` once at submission freeze (`sha256sum -c gates/finals/sets/SEALS.sha256`).
