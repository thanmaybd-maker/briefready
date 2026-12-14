# BriefReady verification record

The first section records release checks for CodeAstra India 2026. Later sections retain earlier evaluations, fixes and open work. Counts from separate runs overlap.

---

## 1. Final Automated Verification Summary (Pre-Release & Generalization Pass)

Run from a full clone of [the repository](https://github.com/thanmaybd-maker/briefready) on `main`.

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
| Static safety & CSP check | `npm run check:static` | `117` source files checked, `0` violations |
| Cloudflare Pages preview release check | `node --test scripts/preview-build.test.mjs` | `4/4` passed |
| Unit, engine, AI and UI with model weights | `npm test` | `2,337` passed across `155` Vitest files on `6723463` (same counts in the pre-release run) |
| Clean-clone verification (`CI` / `BRIEFREADY_SKIP_REAL_MODELS=1`) | `BRIEFREADY_SKIP_REAL_MODELS=1` and `npm run verify` | `2,330` passed, `7` real-model tests skipped, `155` files total. Production build passed. |
| Playwright desktop (1440 × 900) and mobile (375 × 812) | `npm run test:e2e` | `268` passed, `44` project-specific skips across `312` tests (`36` files) on `6723463`; earlier pre-release run recorded `266` passed, `44` skips, plus `43` passed, `11` skips in the focused mobile rerun |
| Finals regression & floor harness | `node gates/finals/check-all.mjs` | All `8` floor checks **PASS** (`dev A` `5/5`, `A2` `11/12`, `dev L` `50/50` launch / `26/27` later, `dev R` `14/14`, `fuzz 3000`: `0` faults, `40 KB` comma `178–266 ms`) |
| Blind reply set R3 (`gates/finals/sets/extra/set-R3.json`) | `node gates/finals/score-replies.mjs` | On `6723463`: `32/44` resolvedRight (`1/14` wronglyConfirmed, `4` resolvedWrongKey), `45/46` stillOpenRight, `2/3` newFound, `3/3` laterFound, `0` dropped, `0` editsLost, `0` duplicateMissed, `0` groundingFailures (earlier pre-release snapshot preserved in the Final PDF recorded `31/44` resolvedRight) |
| On-device AI scorers (`--ai --compact`) | `node gates/finals/score-ai.mjs` | `set-A` `5/5` (`0` aiOnClean), `set-A2` `11/12` (`0` aiOnClean), `set-A3` `6/6` (`0` falseAlarms, `2` AI-added findings across `32` clean requests, summarized as `2/32` clean cases flagged in the Final PDF), `g1-A` `6/6` (`0`), `g2-A` `6/6` (`1`), all `0` groundingFailures |
| Accessibility (`@axe-core/playwright` 4.14.1) | `e2e/hostile.spec.ts` / `e2e/` | `0` axe violations and `0` console errors across tested desktop and mobile flows |
| Random reply-merge fuzzing | `node gates/finals/fuzz-merge.mjs` | `40,000` merges across 4 seeds (`7`, `1`, `20261210`, `424242`): `0` invariant faults; `reply-edits.property.test.ts` runs `1,000` sequences |
| 25-Check & QA Suites (`GATES.md`, `R01`–`R12`, 25 Browser Findings, Judge Faults) | `december-*`, `independent-qa-fixes`, `browser-walkthrough-fixes`, `rigorous-qa-fixes`, `pdf25-and-judge-fixes` | All `25/25` checks, `6` Independent QA checks, `10` Browser Walkthrough + Check 06, `12` Rigorous QA (`14/14` external harness), `25` Browser Findings (`01`–`25`), Step 3 Preview UI, & Judge faults passing (Q01/Q11 settled defaults intact) |
| Synthetic usability & Monday held-out simulation (`src/engine/__tests__/usability-and-generalization.test.ts`) | `npx vitest run` | `SYN-A` (24 cases): `4/14 -> 14/14` conflicts, `1 -> 0` FA, `8/11 -> 11/11` routing; `SYN-L` (8 cases): `20/25 -> 25/25` launch, `2/12 -> 0/12` later-in-launch, `8/12 -> 12/12` laterFound; `SYN-R` (8 cases): `13/16 -> 16/16` resolved, `1/5 -> 0/5` wronglyConfirmed, `3/3` later; untouched post-fix `SYN-VAL` (12 cases, zero tuning): `4/6` conflicts, `3/3` clean, `3/3` scope, `2/3` reply, `0` grounding failures (sealed Monday held-out sets untouched) |
| Local code graph | `node graphify-out/refresh.mjs` | Regenerated locally after evidence updates |
| Production deployment | Public links and two browser sessions | See [production verification](#production-verification) below |

Notes on on-device model weights: 7 Vitest specs exercise real ONNX weights (~`241.1 MB` warm / ~`115.8 MB` compact cached in `node_modules/@huggingface/transformers/.cache`). `scripts/vitest-global-setup.mjs` sequentially pre-warms all three models to avoid Windows `EPERM` cache races (`KF-15`), skipping automatically when `BRIEFREADY_SKIP_REAL_MODELS=1` or `CI=true`.

---

### Production verification

The verified CodeAstra Round 3 code release was `6723463` on `main` (while `origin/finals` sits at `683bd34`, one commit earlier). On 14 December 2026 the public repository opened signed out on `main`. Both the [Cloudflare site](https://briefready-finals.pages.dev/) and [GitHub Pages](https://thanmaybd-maker.github.io/briefready/) returned HTTP 200 and reported the same 12-character build ID, `67234636c549`. The Cloudflare site was cross-origin isolated. Its proxied ONNX runtime returned HTTP 200 with 26,861,777 bytes. The deployed Worker version was `82596b71-6ad3-4f0e-a7e6-2a558b02e2ca`. (Subsequent documentation commits on `main` trigger GitHub Pages via `.github/workflows/deploy.yml`, while Cloudflare Pages stays on `6723463` unless redeployed.)

| Check | Observed outcome |
| --- | --- |
| Live reply, desktop owner and 390 px client in separate signed-out sessions | The client answered **19 March 2027**. The owner saw version 1 advance to 2. The copied brief contained the date. Stop sharing revoked the test link. |
| Paste, edit and export | Moving booking to phase two and applying “5 pages please” produced a copied brief with five pages, booking under Later and blog excluded. |
| Mobile field sizing regression | Before the fix ten fields clipped text. With 180 ms simulated latency at 390 px all eleven fit after the fix. The focused rerun passed 43 tests with 11 skips. This overlaps the full suite. |

The two live workflows exercised rules with local AI and cloud refinement off. The mobile sizing test used a simulated viewport. It is separate from the physical phone check below.

### Reproduce the 30-request comparison

On 14 December 2026, we compared the rules engines on the same 30 previously used requests. Each of the two Gemini files contributed eight cases (`gates/finals/sets/gemini/g1-L.json`, `gates/finals/sets/gemini/g2-L.json`), and `gates/finals/sets/extra/set-L3.json` supplied the first fourteen cases in its original order (also stored locally in coordination/phase-30.json). This is a regression result on previously used cases. It cannot establish accuracy on fresh independent held-out requests.

| Measure | Round 2 · `d8330d8` | Final · `6723463` |
| --- | ---: | ---: |
| Missed launch items | 43 / 92 | 0 / 92 |
| Unsupported launch confirmations | 13 | 3 |
| Deferred items in launch | 7 / 51 | 0 / 51 |
| Deferred items listed under Later | 0 / 51 | 47 / 51 |
| Grounding failures | 0 | 0 |

[The scorer](gates/finals/score-phase.mjs) matches source spans or literal phrases. Unsupported confirmations include deferred items in launch (`7` vs `0`) and wrongly confirmed tentative or reference-only mentions (`6` vs `3`). The final run still had three such confirmations and missed four deferred items. The earlier 15-request first run in section 3.2 used different inputs and an earlier build.

From a fresh full clone after `npm ci`, use Git, Node.js, tar and bash. Run this in a disposable checkout. It creates a local `.phase-check` directory with two copies of `src` and deletes or ignores it before running a project-wide test discovery or committing changes.

```bash
mkdir -p .phase-check/r2 .phase-check/r3
node -e "const fs=require('node:fs'), sets=['gemini/g1-L','gemini/g2-L','extra/set-L3'].flatMap(n=>JSON.parse(fs.readFileSync('gates/finals/sets/'+n+'.json','utf8'))).slice(0,30); fs.writeFileSync('.phase-check/requests.json',JSON.stringify(sets))"
git archive -o .phase-check/r2.tar d8330d8 src
git archive -o .phase-check/r3.tar 6723463 src
tar -xf .phase-check/r2.tar -C .phase-check/r2
tar -xf .phase-check/r3.tar -C .phase-check/r3
ROOT="$(pwd)"
(cd .phase-check/r2 && node "$ROOT/gates/finals/score-phase.mjs" "$ROOT/.phase-check/requests.json" --totals --label d8330d8)
(cd .phase-check/r3 && node "$ROOT/gates/finals/score-phase.mjs" "$ROOT/.phase-check/requests.json" --totals --label 6723463)
```

The expected SHA-256 of the generated JSON is `03aeaee200be455e830a1ba490f21cda1bd354850a2130381fb644f5cbc7e94e`. These commands read the three named regression inputs only.

## 2. Physical budget Android phone check

- **Status:** **Done** (confirmed completed by Thanmay BD on 14 December 2026, closing `KF-01`).
- **Tools available** include Device Check (`src/ai/bench.ts`, `src/ui/DeviceCheckPanel.tsx`) and `scripts/phone-ram.ps1` for Chrome memory over USB. Device Check records timing, download size, output hash, build ID and available memory measurements.
- A friend reported a successful trial on an older Android phone, possibly an Infinix Hot 20 5G. The model and OS are unconfirmed. This informal report does not establish a second device tier. Comparable budget and mid-range measurements remain pending.

---

## 3. Round 3 Three Improvements — Built & Measured

The [two-minute walkthrough](README.md#try-it-in-two-minutes) uses a pottery studio request. The [feature inventory](docs/FEATURES.md) links each workflow to its tests.

### 3.1 Improvement 1 — Merge the Client's Reply (`src/engine/reply.ts`, `src/engine/reply-read.ts`, `src/engine/options.ts`)
- Each reply is stored as its own document (`Reply 1`, `Reply 2`...) inside `Conversation` so original request offsets stay intact.
- Handles numbered picks (`2. 40k`), lettered replies (`1A, 2C`, `3) b`, `Q1: B`, `3A 45k`), copied option text, yes/no replies, bare date acknowledgements (`"Yes."`, `"17 May works for us."`), WhatsApp exports, and common Hinglish cues (`"baad mein dekhenge"`), while holding hedges/pending notes/unmatched text as `Unclear` (unticked by default).
- Preserves manual edits by default (`Keep my wording` vs `Use client's answer`), blocks duplicate reply pastes, supports multi-round sends via `sentQuestionIds` / `sentOptions`, and restores cleanly via `Undo`.
- **Measured first runs (Round 3 vs Round 2 `d8330d8`):** Held-out set R first run `8/13` expected answers merged (`Round 2: 0/13`), `0/7` hedges/others' ideas confirmed, `0` manual edits lost, `0` grounding failures; cross-model `G1` `13/20` (after pattern fixes `15/20`), `G2` `11/21` (after fixes `15/21`, `0` mistaken); development set R `14/14`; blind set `R3` `32/44` resolved right on `6723463` (`45/46` still open right, `0` dropped, `0` edits lost, `0` grounding failures; earlier pre-release snapshot preserved in the Final PDF recorded `31/44`).

- Live answers follow a separate path in `src/ui/liveMerge.ts`. Clear answers to unchanged open questions can apply automatically. Stale, ambiguous and conflicting answers require owner review. Undo preserves later edits.

### 3.2 Improvement 2 — Launch Scope vs. Later Phases (`src/engine/phase.ts`, `src/engine/scope.ts`)
- Separates Launch (`now`), Later (`later`), and Excluded items across prose cues, headings (`Phase 1:`, `Later:`, `Could have`, `Won't have`), markdown tables, sequence/contrast wording, and checklist moves (persisted across re-check and reload) without confusing deadlines (`launch later this month`) or client handoffs (`we will send content later`).
- **Measured first runs (`d8330d8` vs Round 3):** Held-out set L (`15` requests, sealed in `e09c8b0`): unsupported launch confirmations `6 -> 3`, later items in launch `4/31 -> 0/31`, later items listed under Later `0/31 -> 18/31`, launch misses `26/49 -> 20/49`, traps `2 -> 3`, grounding failures `0 -> 0`. Inside window: blind set `L3` after fixes missed `0/46` launch items and found `25/25` later ones; `g1-L` reached `14/16` later and `0/28` missed launch; `g2-L` reached `12/14` later; dev set L `50/50` launch, `26/27` later, `0/22` wrongly confirmed.

### 3.3 Improvement 3 — On-Device AI, Implied Conflicts & Performance (`src/engine/dependencies*.ts`, `src/ai/`)
- Expanded from 17 initial rules to **56 requires/excludes rules** (`22` in `src/engine/dependencies.ts`, `19` in `src/engine/data-dependencies.ts`, `15` in `src/engine/production-dependencies.ts`; earlier Round 3 notes wrote `58`) paired with Stage 1 MiniLM clause routing, Stage 2 DeBERTa-v3 NLI paraphrase checking (`src/ai/dependency-nli.ts`), Stage 3 RoBERTa-SQuAD2 desktop QA, and optional grounded cloud conflict detection (`server/gemini-core.ts`, `src/ai/cloud.ts`, `src/ui/GuidedReview.tsx`). Every implied conflict and AI rescue remains strictly `Unclear` with verbatim quotes.
- **Measured:** Blind set `A2` went from `0/12` (Round 2) -> `3/12` first run -> `11/12` after pattern fixes (`0` uncategorised, `0` false alarms on 8 clean cases); cross-model `G1` `0/6 -> 4/6` (now `6/6`), `G2` `1/6 -> 2/6` (now `6/6`); `A3` compact run caught `6/6` conflicts with `0` false conflict alarms and `2` AI-added findings across `32` clean cases (`aiAddedOnClean` counts findings, summarized as `2/32` clean cases flagged in the Final PDF).
- **Startup & threading:** Cloudflare Pages sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so ONNX Runtime Web runs on up to 4 threads; compact profile loads MiniLM and DeBERTa together (`2.93 s` avg laptop startup with Round 3 settings vs `4.03 s` Round 2).

### 3.4 Additional Post-Round 2 Capabilities (`d8330d8` → `6723463`)
Beyond the three headline improvements, `218` commits across `393` files shipped:
- **Interactive Cross-Device Live Client Links (`#live=`):** `PublishedLink` SQLite Durable Object (`worker/src/shareObject.ts`, `worker/src/share.ts`) with separate owner/client tokens, origin isolation, **14-day TTL**, explicit **`Stop sharing`** revocation (`410`), debounced `800ms` auto-sync on owner edits (`Synced live · vN`), version-grouped `LiveInbox`, client-side reconfirmation preserving unchanged answers, 5-second follow-up polling & same-tab scope confirmation (`LiveClientView`), strict date/budget validation (`liveMerge.ts`), and offline `#client=` link fallback.
- **Smart Rechecking & `Finish review` Reopen Guards:** Final exports unlock on explicit **Finish review**, carry `These issues are not resolved` into every output, and reopen automatically via `agreementKey` (`src/engine/agreement.ts`) only when budget, deadline, deliverable, or launch scope actually changes (keeping exports open for wording fixes), paired with dirty inline-edit `role="alertdialog"` guards, fresh-selection `Point to it`, and immediate cross-view sync.
- **Phase Controls, `ScopeHistory` & Up to 30 Open Questions:** `Move to later` / `Move to launch` directly on Brief & Checklist rows, 3-color **Launch, Later & Not Included** comparison on **What changed**, `ScopeHistory` timeline, ready-made mid-project scope reminder, and `MAX_QUESTIONS = 30` with custom options (`D`–`H`) and guided browser Back/Forward history (`useReviewHistory.ts`).
- **Intelligent Editing, Import, Backups & Handoff:** `IntelligentEdits` (`Edit with AI`) side-by-side preview/select/Undo across Brief, Checklist, and `Also spotted`, default-on hosted `"Cloud refinement on · What gets shared"` with 4-provider failover, WhatsApp `.txt`, `.md`, and `.eml` file import & Android PWA `share_target`, `>50k` char trimmed recovery, tab-scoped Resume/Discard recovery, **Saved briefs drawer** (`MAX_SAVED_BRIEFS = 12`, `projectId` isolation, 3-way multi-tab merge, capacity protection, `Undo delete`, 16 MB JSON backup/restore), unified `ShareDesk`, `Open in AI` (`ChatGPT`, `Claude`, `Gemini`, `Grok`), `SPEC.md`, `PrintScopeSheet`, Hinglish & GST minor-unit arithmetic checks, and WCAG 2.1 AA / `0` axe-violation hardening.

---

## 4. Requirement & Audit Verification Matrix

| Area | Implemented Behavior | Verified Files & Regression Suites |
| --- | --- | --- |
| **Core Scoping & Engine Integrity** | Oversized paste recovery (`<= 50k` review cap), verbatim `[start, end]` grounding, contradictory budget guards, negated money/date separation (`Not $4,500, it's $3,600`), GST qualifiers & minor-unit arithmetic, currency/unit role safety, `quoteVerdict` cloud filtering, non-committing reply protection, 56 dependency rules (`22` core + `19` data + `15` production) + NLI + grounded cloud conflict checks, CRLF span remapping, double-negation & speaker-header fixes | `src/engine/*`, `src/ai/*`, `labelled.test.ts`, `contract-r3.test.ts`, `hostile-r3-engine.test.ts`, `hostile-r3-ai.test.ts`, `dependencies.test.ts`, `data-dependencies.test.ts`, `production-dependencies.test.ts`, `dependency-nli.test.ts`, `final-polish-patterns.test.ts`, `audit-closure.test.ts` |
| **Launch Scope, Reply Merge & Client Scope Link** | Shared Launch/Later scope calculations, `X -> Y -> Z` mutation propagation, undo/reload parity, non-blank `@media print`, stale-review blocking & `agreementKey` reopen guard across all exports/print/share, separated AI assumptions in Print Scope Sheet & live/offline links, custom-question independent answers, zero-question launch vs phase-2 confirmation, versioned sent snapshots (`sentScopeId`), `800ms` `#live=` auto-sync & 5s follow-up polling | `src/engine/{phase,draft,export,agreement}.ts`, `src/ui/{BriefPanel,ChecklistPanel,PrintScopeSheet,ClientCheckView,LiveClientView,LiveInbox,clientLink,liveMerge,useLiveOwner,state}.*`, `export-phase.test.ts`, `phase10a-engine-integrity.test.ts`, `phase10b-ui-integrity.test.tsx`, `phase11-closure.*`, `mutation-propagation.test.tsx`, `brief-continuity.test.ts`, `e2e/phase10-integrity.spec.ts`, `e2e/live-follow-ups.spec.ts` |
| **Privacy, Backups & Cloud Gateway** | Per-brief cloud refinement (on by default for a new review with a configured gateway; restored drafts & replies stay local), local rules + ONNX start immediately, synthetic readiness probe isolated, tab-scoped Resume/Discard recovery, `projectId` backup isolation & 3-way multi-tab merge, Android PWA share target, Worker pre-body rate limit + UTF-8 cap + 4-provider failover + `Limiter` expiry eviction + HTTP 200 error handling + local multi-provider env loading | `worker/src/index.ts`, `server/{gemini-core,refine}.ts`, `vite.config.ts`, `src/utils/storage.ts`, `src/ui/savedBriefs.ts`, `worker-gateway.test.ts`, `cloud.test.ts`, `browserAi.test.ts`, `sunday-integrity.test.tsx`, `e2e/hostile.spec.ts` |
| **FTUX, UI Polish, 3D Intro & Accessibility** | All open outgoing questions shown up front (`<= 30`), clean `Your brief` (no Step 1 share/reply buttons), crisp `Original request`, centered 3-color `Launch / Later / Not included` columns, unified channel 2-option picker (`WhatsApp` / `Gmail` / `Email`), end-of-Step-3 `Finish review` + `Finish review & choose AI` + `Copy as AI prompt`, mobile 3-step layout and review-first ordering, `320–1440px` zero-overflow reflow, `44px` targets, `#767670`/`#755b0d` AA contrast, `UX-04` empty-requirements notice banner (`Update request text`), `AI-MERGE-09` `"Also spotted"` filtering, `AiStatus` focus return, `Intro` StrictMode/timer/`webglcontextlost`/Stop-4 lighting fixes | `src/ui/{GuidedReview,ReviewSteps,ShareDesk,LiveInbox,Findings,AiStatus,guide}.*`, `src/intro/*`, `src/styles/tokens.css`, `ux-seven-fixes.test.tsx`, `audit-closure-ui.test.tsx`, `e2e/{live-replies,sunday-baseline,layout,intro,motion,responsive-matrix,mobile-panels}.spec.ts` |

---

## 5. Known Faults Ledger (`KF-01`–`KF-61`: Closed & Declared Limits)

### 5.1 Fixed & Closed Faults
- **`KF-01` Physical budget Android phone:** **Done** (confirmed checked by Thanmay BD on 14 Dec 2026).
- **`KF-02` / `KF-03` Reply merge & Launch vs Later:** **Fixed** (`src/engine/reply.ts`, `src/engine/phase.ts`).
- **`KF-04` AI implied conflicts, routing & clean noise:** **Fixed / mitigated** (56 rules + NLI + tightened Stage 2 NLI clean-request filters; `0` false conflict alarms, `0` uncategorised, `0` grounding failures).
- **`KF-08`, `KF-10`–`KF-13`, `KF-15`:** **Fixed** (`foldPaste` zero-width/NBSP/danda, `vite.config.ts` multi-provider local env keys `KF-10`, `blankQuotedEmail` quoted replies `KF-11`, `sessionStorage` reload `KF-12`, intro resize/disposal `KF-13`, `scripts/vitest-global-setup.mjs` sequential ONNX warmup `KF-15`).
- **`KF-19`–`KF-44`, `KF-47`–`KF-51`, `KF-53`–`KF-61`:** **All fixed** with regression tests covering readiness cap (`KF-19`), post-merge reopen (`KF-20`), "Moves to later" diff card (`KF-21`), payment pick evidence (`KF-22`), mobile badge layout (`KF-23`), favicon CSP guard (`KF-24`), critic audit C1–C11 (`KF-25`–`KF-35`), duplicate Account exclusions (`KF-36`), static-site regression & `5B` option fallback (`KF-37`–`KF-38`), R3 misnumbered answers (`KF-39`), L3/Gemini list/phase/dropoff fixes (`KF-40`–`KF-44`, `KF-47`–`KF-49`), relayed/tentative exclusions & milestone delivery dates (`KF-50`–`KF-51`), part/total money collisions & `"on site"` fixes (`KF-53`–`KF-54`), preview gateway bundle & CSP sync (`KF-55`), Gemini G30 cross-test fixes (`KF-56`–`KF-57`), QA Judge D1–D13 & Node 22 ReDoS bounds (`KF-58`–`KF-59`), Hinglish chat breaks / `v2:` Later routing / remaining lookbehind bounds (`KF-60`), and Final Zero-Defect Closure (`KF-61`).

### 5.2 Declared By-Design Product Boundaries
- **`KF-05` First-visit model cache:** `115.8 MB` compact / `241.1 MB` warm downloads from Hugging Face, then cached; roadmap M2 targets smaller budget builds.
- **`KF-06` Language & cue scope:** English-primary rules (with common Hinglish safety & reply cues), day-first `en-GB` dates, currency/budget cues required for budgets; roadmap M4 covers wider code-mixed Hinglish.
- **`KF-07` Free-tier cloud limits:** Mitigated by backup keys and 4-provider failover (`gemini-3.5-flash-lite`, `gemini-flash-lite-latest`, Groq, OpenRouter, Cloudflare Workers AI); rules + ONNX finish locally if cloud is busy or disabled.
- **`KF-09` Compact 2-model cap:** Devices `<= 4 GB` unload RoBERTa QA after self-test (`src/ai/pipeline.ts`) by design to avoid OOM crashes.
- **`KF-14` ONNX WASM size limit (>25 MiB Pages cap):** `26.86 MB` `ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm` is proxied identically by Cloudflare Pages `_worker.js` from GitHub Pages with `COOP`/`CORP: same-origin` headers and pinned hash verification in `scripts/deploy-pages-preview.mjs`.
- **`KF-17`, `KF-18`, `KF-45`, `KF-46`, `KF-52` Recall & conflict scope boundaries:** Sealed held-out Set R first run missed `5/13` answers (`KF-17`, roadmap M3); Set L missed `20/49` launch and `13/31` later (`KF-18`); `"Maybe in future..."` stays an open question unless firm (`KF-46`); arithmetic/calendar implied conflicts rely on the 56 offline rules plus the optional grounded cloud conflict checker (`KF-52`, two verbatim non-overlapping quotes, `Unclear` only with Dismiss).

---

## 6. Historical Milestones Archived Here

- **Round 1 & 2 Clean-Start (`3–9 Dec 2026`):** Quarantined 3 Dec prototype sketches; rebuilt fresh in the official build window; passed all `7/7` semantic probes (`docs/repair/acceptance.mjs`), unseen Sets 1–2, locked Set 5 (`15/47` -> `21/47` reading, `0` wrong), isolated Set 6 (`12` cases), Engine5 Set 7 (`58` facts, `0` false confirmations), Overnight Set 9 (`10` cases), Set 3 & Set 4 on-device AI (`8/18` unquoted facts recovered, `0` wrong confirmations, desktop cold `27.83s` / warm `0.651s` / compact `14.19s`), SEO/AI visibility (`robots.txt`, `sitemap.xml`, `llms.txt`, JSON-LD), and 15s demo capture (`renders/BriefReady-demo-15s.mp4`).
- **UI & Visual Passes (Rounds 3–5):** Replaced legacy green accents with Signal palette (`98` tokens in `src/styles/tokens.css`: `#f5f5f2` ground, `#ffffff` cards, `#121212` ink, `#cc3b1a` Signal coral, stone/graphite 3D studio lighting in `src/intro/`).
- **Round 3 Integration, Hostile Phases `F00`–`11C` & Final Release Checks (`10–14 Dec 2026`):** Verified across local builds, live two-tab desktop/mobile Chromium tests, Cloudflare Pages preview (`COOP`/`COEP` `same-origin`/`require-corp`, 4 ONNX threads, `5/5` Worker failover routes), and GitHub Pages.

---

## 7. Open evaluation work

- The signed-out checks above cover two workflows. The broader manual spot-check of conflicting briefs, edited fields and AI failures remains unrecorded.
- [Five structured freelancer sessions](docs/USER_TESTING.md) are planned. Automated journeys and informal trials are separate evidence.
- Comparable measurements across verified phone tiers and an independently authored evaluation remain pending.
- The reserved datasets in `gates/finals/sets/heldout/` and `gates/finals/sets/extra/set-A8.json` remain sealed for future evaluation. Historical first-run scores above are retained as recorded.
