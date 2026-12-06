# BriefReady Round 2 Verification Evidence

- **Recorded:** 2026-12-05 ~20:54 IST
- **Node.js:** `v24.20.0` (`npm` `11.19.0`)
- **Preview URL tested locally:** `http://localhost:4173/` (Vite production build with strict CSP)
- **Live deployment target:** `https://thanmaybd-maker.github.io/briefready/` (GitHub repo `https://github.com/thanmaybd-maker/briefready`)

## 1. Automated Verification (`npm run verify`)

- **`npm run typecheck`:** Passed (`tsc -p tsconfig.json --noEmit && tsc -p tsconfig.node.json --noEmit`, TypeScript `7.0.2`, `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, zero `@ts-ignore`).
- **`npm run check:static`:** Passed (`32 source files checked, 0 violations` across `src/` excluding test suites; zero `dangerouslySetInnerHTML`, `innerHTML =`, `eval`, `new Function`, `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, external URLs, `any`, `console.log`, and inline `style={{...}}`).
- **`npm test` (Vitest `5.1.2`):** **6 test files, 118/118 tests passed**:
  - `src/engine/__tests__/gate2.test.ts`: 19/19 passed (Gate 2 cases 1–12 engine checks, pottery rehearsal, Markdown multi-line/marker escaping, blank-row filtering, `[10:15]` & `Dr.` speaker handling, `removeQuestion`, `rebaseDraft` title sync, 50,000-char latency check).
  - `src/engine/__tests__/labelled.test.ts`: 72/72 passed (**`labelled set: 70 inputs, 99 mandatory items, 0 misses, 0 false confirmations`**, including all Round 2 adversarial probes, Claude's 21-case second pass, and Gemini's final pass covering existing Shopify store integrations, lax timing `"No rush, maybe February"`, lowercase pre-`"pages"` lists, and `"about pages"` false-positive guards).
  - `src/utils/motion.test.ts`: 5/5 passed (`prefersReducedMotion` detection, `shakeElement` and `withViewTransition` motion-off guards).
  - `src/utils/utils.test.ts`: 9/9 passed (clipboard resolve/reject/insecure context, deep-validated `sessionStorage` save/load/clear rejecting `[null]` corruption & throwing storage, speaker-preserving `ledgerRuns`, date formatter).
  - `src/ui/state.test.ts`: 8/8 passed (blank error, `50,000`-char freeze guard + `REVIEW_TRUNCATED`, canonical review, edit/reset, `rebaseDraft` preserving edits, stale detection, Clear, question reorder/toggle/add/remove, ARIA tab switching, sample-change confirmation).
  - `src/ui/components.test.tsx`: 5/5 passed (ProofLedger literal `<script>` & shared-span cycling, BriefPanel `Still open (11)` expand/Edit/Reset focus return, ExportBar stale disable & manual fallback, `ReadinessStrip` semantic `<ul><li><button>` with zero `button[role="listitem"]`, zero checkboxes on exclusion rows, App integration).
- **`npm run build` (Vite `8.4.1`):** Clean build (`dist/index.html` `2.09 kB` / `0.86 kB` gzip, JS `383.01 kB` / `116.91 kB` gzip, CSS `30.40 kB` / `5.70 kB` gzip, 10 local `@fontsource` files, plus `public/favicon.svg` and `public/og.png`).

## 2. Hallmark Design & Slop-Lint Check

- **Command:** `node "C:\Users\skc\.agents\skills\hallmark\scripts\sloplint.mjs" src index.html --scope app --genre editorial`
- **Static tier result:** `sloplint: clean. 0 FAIL, 0 REFLEX, 0 WARN across 20 file(s).`
- **Render tier note:** `sloplint --render` does not run locally because `puppeteer-core` is not installed. Runtime DOM layout, CSP, contrast, `>= 44 px` bounding-box target checks, `forced-colors: active` underline differentiation (`solid` vs `dashed`), keyboard Tab order, reduced-motion enforcement, and viewport height checks were verified directly in headless Chromium via Playwright instead.
- **Proof-desk 60/30/10 colour hierarchy:** Updated tokens and theme rules reserve editor red-pencil accent (`--color-accent`) for the single active primary CTA (`Copy brief` / `Review request`), `"Edited by you"` tags, traced findings, and `:focus-visible` keyboard focus rings (suppressing mouse-click focus outlines on programmatic targets), shift `Missing` chips/badges to neutral paper-grey and `P0` tags to bold ink weight, and keep green/amber strictly for `Confirmed`/`Unclear` evidence. All theme pairs meet WCAG AA (`>= 6.2:1` text, `>= 4.6:1` borders).

## 3. End-to-End Browser Verification (`npm run test:e2e`)

- **Command:** `npm run test:e2e` (Playwright `1.65.2`, Chromium across `desktop` `1440x900` and `mobile` `375x812`)
- **Result:** **35 passed, 1 skipped** (mobile skips the desktop-only `1440x900` height check):
  - `e2e/smoke.spec.ts` (desktop + mobile): Loads under production CSP with `0` console errors, `0` page errors, and `0` post-load network requests.
  - `e2e/workflow.spec.ts #1`–`#8` (desktop + mobile): Canonical edit→copy, Pottery Studio unseen rehearsal (including `1` Tab stop from `#readiness-heading` to `Copy brief`, zero `button[role="listitem"]`, zero checkboxes on exclusions), clipboard-denied manual fallback, stale guard + Clear → Photographer isolation, blank/unrecognised/tabs/`>= 44×44` hit boxes/`<= 7` questions/`0` overflow at `375px` & `1440px`, Dental Clinic unseen rehearsal, desktop `.pane-results` height `< 1400px`, internal `#proof-ledger` scroll without `window.scrollY` jump, `Back to finding`, corrupted `[null]` `sessionStorage` recovery, conflict `Resolve in brief` guard, sample confirmation, and `60,000`-char non-freezing paste guard + `"Review trimmed text"`.
  - `e2e/motion.spec.ts` (desktop + mobile, 9 specs × 2 viewports = 18): Copy confirmation check swap only after clipboard success (never when denied), directional tab enter (`next`/`prev`), chip stagger on new review without replay on Confirm, ink-sweep trace animation, blank-submit shake with focus retained, question reorder via View Transitions, `og:image` + `twitter:card` meta tags + `/og.png` and `/favicon.svg` served `200`, and `prefers-reduced-motion: reduce` enforcing `<= 1 ms` animation duration across the full journey.

## 4. Browser Timing & Output Benchmark (`http://localhost:4173/`, Desktop `1440x900`)

Measured end-to-end inside Chromium from Review click to rendered `#readiness-heading` and derived draft/questions:

| Synthetic Request | Length (chars) | Browser Review Time | Settled Decisions | Quotes Matched | Results Height | Client Questions |
| --- | --- | --- | --- | --- | --- | --- |
| One-line request (canonical) | 30 | `70.6 ms` | `1 / 12` | `3 / 3` (`0` unsupported) | `1088 px` | `7` |
| Messy chat (sample) | 341 | `60.4 ms` | `2 / 12` | `11 / 11` (`0` unsupported) | `1366 px` | `7` |
| Email with conflicts (sample) | 443 | `46.6 ms` | `5 / 12` | `16 / 16` (`0` unsupported) | `1728 px` | `7` |
| Well-scoped brief (sample) | 553 | `46.3 ms` | `12 / 12` | `21 / 21` (`0` unsupported) | `2153 px` | `0` |
| Pottery studio (unseen rehearsal) | 168 | `43.5 ms` | `2 / 12` | `6 / 6` (`0` unsupported) | `1310 px` | `7` |
| Dental clinic (unseen rehearsal) | 200 | `50.1 ms` | `6 / 12` | `10 / 10` (`0` unsupported) | `1643 px` | `6` |

- **Forced-colors (`forcedColors: 'active'`) verification in Chromium:** `.quote-mark--confirmed` computed `textDecorationStyle: "solid"`, `.quote-mark--unclear` computed `textDecorationStyle: "dashed"`.
- **Evaluation boundary note:** Manual baseline comparison shows a manual pass typically takes several minutes of re-reading and manual list formatting, whereas BriefReady surfaces grounded quotes, exclusions, conflicts, draft, and copyable client questions in under `75 ms` locally (`43.5–70.6 ms` across all 6 benchmark inputs). External human user testing with independent freelancers is planned for Round 3 per the Round 1 PDF milestone schedule.


## 5. Engine Repair UI Integration Pass (`2026-12-05 ~22:34 IST`, Gemini UI/styles/tests only; `src/engine/**` untouched)

### Changes made
1. **Needs your review (`src/ui/App.tsx`, `src/ui/Findings.tsx`, `src/ui/FindingItem.tsx`, `src/ui/ProofLedger.tsx`, `src/ui/state.ts`, `src/styles/app.css`):** Rendered every `kind === 'review'` finding in a dedicated **Needs your review** block placed directly above `<ResultsTabs>` (never hidden behind a tab or disclosure) and at the top of Findings (`#decision-review`) with its exact quote, two-way source trace button, Confirm/Dismiss controls, and a visible **"What does this mean?"** input that live-adds/updates a checklist row via `addChecklistItem` / `editChecklistItem`.
2. **Missing-decision copy & "Point to it" (`src/ui/FindingItem.tsx`, `src/ui/Findings.tsx`, `src/ui/ProofLedger.tsx`, `src/ui/App.tsx`):** Replaced `"No quote: The request does not mention this."` with `"No <decision title> found in the request"` (e.g. `"No budget found in the request"`) and added a **"Point to it"** action that lets the user select text in **Original request** and apply it via `editField(draft, key, selectedText)` marked `"Edited by you"`, leaving `review.findings` and `spans` untouched.
3. **Checklist grouping & constraint comparator words (`src/ui/ChecklistPanel.tsx`, `src/utils/formatters.ts`):** Grouped rows cleanly into **Deliverables** (`deliverable|page|feature|integration`), **Responsibilities** (`responsibility`), **Limits and checks** (`constraint`, displaying comparator words like `"must be less than 2 MB"` via `formatConstraintWords`), and **Not included** (`exclusion`, zero checkboxes), preserving edit, reset, done, and source trace on every row.
4. **Context clauses (`src/utils/ledgerRuns.ts`, `src/ui/ProofLedger.tsx`, `src/styles/app.css`):** Styled `Review.clauses` entries with `role === 'context'` in muted dotted-underline style (`.ledger-context`) with tooltip `"Mentioned as reference or current state, not scope"` while guarding cleanly when `Review.clauses` is `undefined`.
5. **Layout & E2E portability (`e2e/layout.spec.ts`, `e2e/workflow.spec.ts`, `src/ui/components.test.tsx`):** Verified above-the-fold first editable deliverable at `375x812` and `1352x636`, collapsed `ReadinessStrip` into `Review details`, measured individual text node bounds via `Range.getClientRects()` across `320/375/768/1024/1352px` with zero clipping/overflow, and replaced the hard-coded screenshot path in `e2e/workflow.spec.ts` with `testInfo.outputPath(...)`.

### Live verification evidence
- **`node docs/repair/acceptance.mjs`:** **7 PASS, 0 FAIL**
- **`npm run typecheck`:** Passed (`tsc -p tsconfig.json --noEmit && tsc -p tsconfig.node.json --noEmit`, `0` errors)
- **`npm run check:static`:** Passed (`33 source files checked, 0 violations`)
- **`npm test` (Vitest `5.1.2`):** **7 test files, 164/164 tests passed** (`state.test.ts` 8, `repair.test.ts` 42, `labelled.test.ts` 72 / `70 inputs, 99 mandatory items, 0 misses, 0 false confirmations`, `gate2.test.ts` 19, `motion.test.ts` 5, `utils.test.ts` 9, `components.test.tsx` 9)
- **`npm run build` (Vite `8.4.1`):** Clean build (`dist/index.html` `2.09 kB` / `0.86 kB` gzip, JS `431.88 kB` / `132.00 kB` gzip, CSS `33.54 kB` / `6.12 kB` gzip)
- **Hallmark `sloplint`:** `0 FAIL, 0 REFLEX, 1 WARN across 21 file(s)` (the 1 `WARN 41` is from unimported `src/styles/theme.css`)
- **`npx playwright test`:** **43 passed, 7 skipped, 0 failed** (`0` console errors across desktop and mobile; `smoke.spec.ts`, `workflow.spec.ts` #1–#9, `motion.spec.ts`, and 5-viewport `layout.spec.ts`)


## 6. Opt-In On-Device Neural Ensemble & Real Chromium Production Benchmark (`2026-12-06 ~04:27 IST`, `src/ai/**` + `src/ui/**` + `vite.config.ts`; `src/engine/**` untouched)

### Architecture & Safety Guarantees
- **Opt-in only (OFF by default):** Zero bytes of `@huggingface/transformers`, ONNX Runtime WASM, or model weights are fetched on default page load or Stage 0 rules review (verified `0` external bytes and `0` console errors in `e2e/smoke.spec.ts` and `gates/neural-ensemble/browser-benchmark.mjs`).
- **3 specialized `q8` quantized ONNX models running locally in a dedicated Web Worker (CPU WASM, zero WebGPU, zero API key, user text never leaves the tab):**
  - Stage 1 (Router): `Xenova/all-MiniLM-L6-v2` (`23.0 MB`)
  - Stage 2 (NLI Clause Role, Missed Exclusions & Retraction Conflicts): `Xenova/nli-deberta-v3-xsmall` (`87.2 MB`)
  - Stage 3 (Unanswerable-Aware Budget/Deadline Span QA): `onnx-community/roberta-base-squad2-ONNX` (`125.3 MB`; skipped in `compact` mobile profile)
- **Safety invariants encoded in `src/ai/merge.ts` and tested in `src/ai/__tests__/merge.test.ts` (10 tests):** AI never creates a `confirmed` finding, never raises `readiness.confirmed`, never overrides Stage 0 `context`/`tentative`/`exclusion` clauses, drops any span that fails `request.slice(start, end) === text`, ranks AI questions below Rules P0 and Rules Unclear findings in the 7-question cap, and rejects any attempt to merge onto an already-merged AI review.

### Blind Holdout Evaluation (`gates/neural-ensemble/LOCKED_RUN_SET4.md`, run by Claude on Node CPU)
- **Locked Set 4 (14 unseen requests):** **8** lost facts newly quoted and asked about (pass mark `>= 8`), **0** new wrong confirmations, **0** AI findings marked Confirmed, **0** rules-confirmed findings demoted (down from `5` on Set 3), missed exclusions **`3/7 -> 0/7`**, **0** fake conflicts, **0** grounding failures, Node CPU avg **`263 ms`** (`max 399 ms`).

### Real Production Browser Measurements (`node gates/neural-ensemble/browser-benchmark.mjs`, Chromium headless against built `dist/` under strict CSP)

| Metric (measured in Chromium on Thanmay's Windows laptop) | Desktop (`warm`, 3 models) | Mobile UA (`compact`, 2 models, laptop CPU) |
|---|---:|---:|
| Pre-enable external network bytes | `0 B` | `0 B` |
| Console / CSP / page errors | `0` | `0` |
| Cold first-time model download (`Hugging Face CDN`) | `235.5 MB` (+ `5.5 MB` worker/WASM) | `110.2 MB` (+ `5.5 MB` worker/WASM) |
| Cold download + init wall time | `29.04 s` | `12.46 s` |
| Warm cached reload time (`Cache API`, `0.0 MB` network) | `2.98 s` | `2.30 s` |
| Per-request browser WASM inference (avg / max across 4 requests) | **`632 ms` / `783 ms`** | `426 ms` / `512 ms` *(laptop CPU)* |
| Main-thread JS heap (CDP `JSHeapUsedSize`) | `11.2 – 14.2 MB` | `10.3 – 14.2 MB` |
| Peak single tab renderer + WASM worker process RAM (Working Set / Private) | **`948.5 MB` / `888.8 MB`** | **`860.4 MB` / `820.3 MB`** |
| Peak full Chromium 12-process tree Working Set (incl. browser, GPU, Cache API) | `2,373.8 MB` (baseline `247.4 MB`) | `1,878.6 MB` (baseline `231.4 MB`) |
| Clean worker shutdown on "Turn off" | Verified (`true`) | Verified (`true`) |

- **Honest mobile boundary (from real browser RAM above):** Desktop/laptop Chrome (8 GB+ RAM) runs `warm` cleanly at **`0.63 s` avg** (`0.78 s` max, well below the `< 1.5 s` target). However, single-tab WASM worker RAM in Chromium measured **`860.4 MB` Working Set (`820.3 MB` private)** even in `compact` 2-model mode — safe for 8 GB+ Android phones, tight near iOS Safari's ~1 GB per-tab OOM limit on 4–6 GB phones. Physical phone timing and stability still need to be measured directly on Thanmay's phone before claiming mobile latency.

### Runtime source fix and re-check (`2026-12-06 ~10:40 IST`, Claude)
- Found in a headless Chromium run that the ONNX Runtime JavaScript and WebAssembly files were fetched from `cdn.jsdelivr.net` at runtime (Transformers.js default), while the bundled 26.86 MB WASM went unused. `src/ai/worker.ts` now sets `env.backends.onnx.wasm.wasmPaths` to the bundled files, `onnxruntime-web` is pinned as a direct dependency, and `cdn.jsdelivr.net` is removed from `script-src` and `connect-src`.
- Re-check (headless Chromium, production preview, strict CSP): runtime files served from the site; external hosts only `huggingface.co` and `us.aws.cdn.hf.co`; desktop 235.5 MB of models, phone profile 110.3 MB; 0 errors; 0 external requests before opt-in. `npm run verify`: 175/175 tests, 0 static violations, build clean. Playwright: 43 passed, 7 skipped.
- `NeuralAiClient.dispose()` now rejects pending AI requests instead of leaving them unresolved.

### Interaction pass QA and fixes (`2026-12-06 ~13:15 IST`, Claude)
- Scope and full results: `coordination/CLAUDE_QA_JUDGE.md`. Headless Chromium against the production preview; the phone is an emulated `375x812` viewport, not a physical device.
- `npm run typecheck`: 0 errors. `npm run check:static`: 43 files, 0 violations. `npm test`: **13 files, 321/321 passed** (20 new engine regression tests in `src/engine/__tests__/soft-wrap.test.ts`). `npm run test:e2e`: **69 passed, 7 skipped, 0 failed**.
- The brief's judge request, pasted with its mid-sentence line breaks, now confirms "Visitors can reserve a wheel for two hours" (before the fix the reservation fell to Needs your review). The strengthened e2e check fails on the previous engine and passes on the fixed one.
- Engine regression check only (sets 3 and 4 are spent, so no new accuracy claim): unseen sets 1 and 2 and locked set 4 score identically before and after the engine changes.
- Real models: cold download with file-labelled progress; "Completed · 1 extra suggestion, marked Unclear for you to confirm (915 ms, desktop profile)"; a request replaced mid-run showed no text from the first request. Failure was tested by blocking Hugging Face; other AI states used controlled worker events.

### Blind set 5 and skills pass (`2026-12-06 ~15:45 IST`, Claude)
- Locked set 5 (10 cases, written by a separate agent with no code access): the rules engine's first run confirmed 15 of 47 expected facts by meaning (literal scoring: 4/47), with 3 wrong confirmations found by reading and 0 grounding failures. After 10 pattern fixes (tuned, so no longer unseen): 21/47 and 0 wrong confirmations. Unseen sets 1 and 2 and locked set 4 are unchanged. Details: `gates/engine-repair/BLIND_SET5.md`.
- `npm run verify`: typecheck 0, static check 0 violations, **331/331** tests, build clean. `npx playwright test`: **69 passed, 7 skipped, 0 failed**.
- SEO and AI visibility files (`llms.txt`, `robots.txt`, `sitemap.xml`, JSON-LD) load with 0 console errors under the strict CSP.

### Deep Audit Hardening, Blind Set 6, and Pre-Release Verification (`2026-12-06 ~17:50 IST`, Antigravity)
- **P0/P1 remediations verified:** Windows CRLF soft-wrap offset-mapped `unwrapForReading` (`src/engine/segment.ts`, `src/engine/index.ts`), case-sensitive proper-noun attribution guards (`src/engine/lexicon.ts`), form-label negated exclusion + unique `ProofLedger` keys (`src/engine/extract.ts`, `src/ui/ProofLedger.tsx`), `wouldPromoteOldDecision` parity with `build.ts` (`src/ai/merge.ts`), 3-way NLI calibration (`src/ai/stage2-nli.ts`), non-website/Hinglish/deadline/context-accuracy expansions, single-finding duplicate status chip removal (`src/ui/FindingItem.tsx`), inline form `id`/`name` polish (`src/ui/ChecklistPanel.tsx`, `src/ui/Questions.tsx`), and `index.html` / `public/llms.txt` metadata sync (`theme-color: #f5f5f0`, 153-char description, `"BriefReady by Thanmay BD"` attribution).
- **Isolated Blind Set 6 (untouched first-run generalization, zero tuning, SHA-256 `5397ffa1...`):** `26/59` (`44.1%`) confirmed literal and strict by-reading (`28/59` with partials), `8/15` (`9/15` / `60%` by reading) exclusions, **`0` grounding failures** across all 12 fresh cases including CRLF emails (`gates/engine-repair/BLIND_SET6.md`).
- **Regression & neural benchmarks (real ONNX, Node CPU):**
  - `unseen-set-1.json`: `lost 2/26, wrong 0/11, missedExcl 0/6, groundingFailures 0`
  - `unseen-set-2.json`: `lost 5/38, wrong 0/17, missedExcl 2/12, groundingFailures 0`
  - `locked-set-4.json` (`benchmark.mjs --locked`, warm): `rescuedAsUnclearTotal: 9 >= 8`, `newWrongConfirmations: 0`, `aiConfirmedViolations: 0`, `rulesConfirmedDemoted: 0`, `missedExclusionsAfterFlagging: 0/7`, `groundingFailures: 0`, avg `188 ms` / max `251 ms`
  - `minimal-pairs.json` (`tuple-eval.mjs`): `15/16` pass, `0/20` wrong commitments, `0/24` wrong bindings, **`0` AI noise**, `100%` quote grounding
  - `gates/neural-ensemble/blind-set-5.json` (`tuple-eval.mjs`, tuned): `0/31` wrong commitments, `0/18` wrong bindings, `84.5%` (rules) / `86.6%` (compact/warm) decision coverage, `100%` quote grounding
  - `context-audit.mjs`: `7/7` cases `grounding.ok: true`, `0` invented facts, `0` invalid relations
  - `docs/repair/acceptance.mjs`: `7 PASS, 0 FAIL`

### Final Automated Suite Verification (Windows, Fresh Run)
- **`npm run typecheck`:** Passed (`0` errors)
- **`npm run check:static`:** Passed (`43 source files checked, 0 violations`)
- **`npm test` (Vitest `5.1.2`):** **14 test files, 345/345 tests passed** (`labelled set: 70 inputs, 99 mandatory items, 0 misses, 0 false confirmations`; `16` AI invariant tests in `src/ai/__tests__/merge.test.ts`; `16` real-ONNX QA locality tests in `src/ai/__tests__/stage3-qa.test.ts`; `30` pipeline tests in `src/ai/__tests__/context-pipeline.test.ts`)
- **`npm run build` (Vite `8.4.1`):** Clean in `531 ms` (`dist/index.html` `3.87 kB` / `1.44 kB` gzip, main JS `524.44 kB` / `161.19 kB` gzip, CSS `38.45 kB` / `6.90 kB` gzip, lazy worker `638.51 kB`, self-hosted WASM `26.86 MB` / `6.76 MB` gzip)
- **`npx playwright test`:** **69 passed, 7 skipped (viewport-specific), 0 failed** in `11.4 s` (`0` console/CSP errors, `0` outbound network calls on default load)
- **Local preview Chrome DevTools QA:** Passed (`0` console errors, `0` CSP violations, `0` external network requests; wrapped pottery trace ring clear of trailing `;`; single-finding duplicate status badges removed; `/llms.txt`, `/sitemap.xml`, `/robots.txt` return HTTP `200`).
- **Live GitHub Pages deploy & smoke test (`fb88f54`, Actions run `47648849792` — `build` + `deploy` succeeded):** Verified live at `https://thanmaybd-maker.github.io/briefready/` with `ignoreCache: true` — **`0` console errors, `0` uncaught errors, `0` CSP errors, `0` DevTools autofill/form issues, `0` external requests before AI opt-in** (12/12 strictly `thanmaybd-maker.github.io/briefready/*` HTTP `200`). Confirmed wrapped pottery journey (`Visitors can reserve a wheel for two hours`, `Online payments` excluded, `Unclear (2)`, dual highlight ring clear of `;`, `Quote 1 of 2`, `Back to finding`, Deliverable edit + `Brief copied` with untouched ledger), canonical link, `#f5f5f0` `theme-color`, `SoftwareApplication` JSON-LD (`"BriefReady by Thanmay BD"`), and HTTP `200` on `/briefready/llms.txt`, `/briefready/sitemap.xml`, `/briefready/robots.txt`, and `/briefready/og.png` (`1200x630`).
