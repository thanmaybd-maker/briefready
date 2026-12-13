# BriefReady — Consolidated Archive of Finished Work

This document consolidates the completed engineering milestones, evaluation baselines, architecture decisions, design passes, bug closures, and release QA records archived from BriefReady's historical coordination, Round 1–5, engine-repair, neural-ensemble, overnight, critic, and finals ledgers. Live test counts, performance benchmarks, and deployment status belong in [README.md](README.md), [CHANGELOG.md](CHANGELOG.md), [docs/TESTING.md](docs/TESTING.md), and [gates/finals/KNOWN_FAULTS.md](gates/finals/KNOWN_FAULTS.md).

---

## 1. Round 1 & Round 2 Milestones (3–9 December 2026)

### 1.1 Governance & Clean-Start Separation
- **December 3 prototype quarantined:** Early rule/test sketches written on 3 December 2026 prior to the official Round 2 coding window were isolated outside the live app rebuild and documented in [DISCLOSURE.md](DISCLOSURE.md).
- **Round 2 clean rebuild & verification gates:** Built inside the official build window (5–8 December 2026) from a fresh specification with strict TypeScript (`strict: true`, `noUncheckedIndexedAccess`, zero `@ts-ignore`), static security/hygiene enforcement (`scripts/check-static.mjs`), Vite production bundling, and Playwright browser checks across desktop (`1440x900`) and mobile (`375x812`).

### 1.2 Engine Repair & Blind Evaluation Series (Sets 1, 2, 5, 6, 7, 9)
- **Repair probe suite (`docs/repair/acceptance.mjs`):** Resolved all 6 initial semantic failures plus the passing control (`7/7 PASS`), covering wheel reservation duration, custom spreadsheet vs. SaaS exclusion, captioned 1080p film metadata, asset handoff ownership, approver acceptance rules, and per-photo budget caps.
- **Unseen Sets 1 & 2 (`gates/engine-repair/unseen-set-1.json`, `unseen-set-2.json`):** Written by code-blind subagents with pre-recorded expectations. Baseline `97cd382` lost 22/26 mandatory facts on Set 1 and missed 5/6 exclusions; after rule repairs, literal Set 1 losses dropped to 0, false confirmations stayed 0, and Sets 1–2 remained regression-free through later engine passes.
- **Locked Set 5 (`gates/engine-repair/locked-set-5.json`):** 10 requests (47 mandatory facts, 37 must-not-confirm phrases, 11 exclusions) written by a code-blind subagent. First-run rules confirmed 15/47 by reading (4/47 literal) with 3 wrong reading confirmations; after 10 general pattern fixes (`src/engine/__tests__/blind-set5-patterns.test.ts`), reading confirmations rose to 21/47 with 0 wrong confirmations.
- **Isolated Blind Set 6 (`gates/engine-repair/locked-set-6.json`):** 12 fresh requests (59 `mustConfirm`, 44 `mustNotConfirm`, 15 `mustExclude`) scored strictly untouched for first-run generalization measurement (`src/engine/`).
- **Engine5 / Set 7 (`gates/engine5/set7.json`):** 58 facts; first-run surfaced 19 lost and 11 false confirmations (3 listed + 8 by reading), closed via general pattern fixes in `src/engine/__tests__/engine5-patterns.test.ts` reaching `falseConfirm: 0`, `exclusionsMissed: 0`, `spansBad: 0`.
- **Overnight Blind Set 9 (`gates/overnight/set9.json`):** 10 Indian freelance requests across varied formats (Hinglish WhatsApp, formal email, voice transcript, multi-speaker chat, panchayat email) written blind to test false-confirmation discipline.

### 1.3 On-Device 3-Model AI Layer (Sets 3 & 4, Browser Profiling)
- **Tri-stage worker architecture (`src/ai/`):** Built CPU WebAssembly / ONNX pipeline ("Xenova/all-MiniLM-L6-v2" Stage 1 router, "Xenova/nli-deberta-v3-xsmall" Stage 2 NLI gate, "onnx-community/roberta-base-squad2-ONNX" Stage 3 QA extractor) running behind a strict safety merge (`src/ai/merge.ts`) so AI findings can only quote verbatim source spans as `Unclear` suggestions and can never promote anything to `Confirmed`.
- **Locked Set 3 (12 requests, 5 Dec):** First AI benchmark recovered 8 previously unquoted facts (meeting the `>= 8` gate) and surfaced thresholding/noise issues tuned on dev sets before Set 4.
- **Locked Set 4 (14 requests, 5 Dec):** Rules + AI recovered 8 of 18 previously unquoted facts with **0 new wrong confirmations** (0 grounding failures).
- **Laptop Chrome browser benchmark (6 Dec, Ryzen 9 8940HX, Chrome 158):** Measured cold enable-to-ready at `27.83 s` desktop (3 models, `241.1 MB` external model assets) and `14.19 s` compact mobile profile (2 models, `115.8 MB` external model assets), with four warm short requests averaging `0.651 s` worker time.

### 1.4 Skills Pass, SEO/AI Visibility, Demo Film & Visual Evolution (Rounds 3–5)
- **SEO & AI visibility assets:** Added crawlable metadata, `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`, and structured JSON-LD in `index.html`.
- **Demo render & stills:** Captured 15 s production walkthrough (`renders/BriefReady-demo-15s.mp4`, 1920x1080, 30 fps) covering pottery studio paste, scope review, ambiguous date tracing, and brief export.
- **UI & Intro evolution (Rounds 3 -> 4 -> 5):**
  - Replaced legacy emerald/dark-green accents across app and 3D intro scenes.
  - Built the interactive 3D intro in `src/intro/` (streaming `posterWall`, pointer-reactive dot matrix `dotField`, 4-stop Three.js `tour`: The request -> The rules -> The second look -> Your brief) with persistent `sessionStorage` replay suppression (`briefready:intro-seen`), header replay trigger, and `prefers-reduced-motion` support.
  - Adopted the **"Signal" palette** (`src/styles/tokens.css`, 98 CSS custom properties): neutral warm-stone ground `#f5f5f2`, crisp white cards `#ffffff`, near-black ink `#121212`, Signal coral accent `#cc3b1a`, accessible ochre accent `#755b0d`, neutral muted rule ink `#767670`, Zilla Slab / Libre Franklin / Spectral / monospace type hierarchy, and stone/graphite lit studio backdrops in tour stops 1–2.
  - Integrated the always-on Guided Review workflow + multi-provider Cloudflare Worker AI gateway (`server/gemini-core.ts`, `worker/src/index.ts`: primary Gemini + backup keys + Groq + OpenRouter + Cloudflare Workers AI fallback).

---

## 2. Round 3 / Finals Core Engineering Deliverables (`d8330d8` -> `main`)

Three flagship improvements were designed, contracted (`src/engine/types.ts` additive Round 3 types keeping Round 2 sessions compatible), implemented, and verified with dedicated blind evaluation suites (`gates/finals/`):

1. **Improvement 1 — Client Reply Merge (`src/engine/reply.ts`, `src/engine/reply-read.ts`, `src/engine/options.ts`, `src/ui/`):**
   - Tracks sent numbered questions (`draft.sentQuestionIds` / `draft.sentOptions`), accepts client replies (WhatsApp dumps, numbered `1A`/`2C`, Hinglish/prose answers, bare confirmations like `"Yes."` or `"17 May works for us."`, exclusions like `"Yes to reviews, no to the newsletter"`), proposes grounded diff changes with explicit review acceptance, preserves every manual freelancer edit and user-chosen phase, and flags out-of-scope or later-phase items separately.
2. **Improvement 2 — Launch Scope vs. Later Phases (`src/engine/phase.ts`, `src/engine/analyze.ts`, `src/engine/extract.ts`, `src/ui/`):**
   - Separates Launch (`now`), Later (`later`), and Excluded scope across prose cues (`"after we go live"`, `"once we're live"`, `"not part of the first release"`, `"LATER ON"`, Hinglish `"baad mein"` / `"agle mahine"`), headings (`"Could have"`, `"Won't have"`), markdown tables (`| Login | No |`), and sequence/contrast structures, without mistaking launch-date phrases (`"launch later this month"`) or client-delivery tasks (`"we will send content later"`) for Phase 2 scope.
3. **Improvement 3 — Implied Conflicts, Dependencies & Device Check (`src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`, `src/ai/`, `src/ai/bench.ts`, `src/ui/DeviceCheckPanel.tsx`):**
   - Expanded deterministic cross-clause dependency table from 17 initial rules to **58 rules** (24 core + 19 data/availability + 15 production/access/arithmetic rules) paired with Stage 2 NLI contradiction scoring, full-clause Stage 1 decision routing, clean-request false-alarm suppression, and an interactive in-app Device Check benchmark (`src/ai/bench.ts`).

### 2.1 Round 3 / Finals Blind & Cross-Model Evaluation Summary
- **Dev & Held-out Reply Evaluations (`Set R`, `Set R3`, `Gemini g1-R` / `g2-R`):** Verified zero dropped labelled phrases, zero lost manual edits, and zero grounding failures across `gates/finals/score-replies.mjs` runs; `Set R3` (`gates/finals/sets/extra/set-R3.json`) confirmed multi-option numbered replies, reaffirmation handling, and exclusion splits.
- **Launch vs. Later Evaluations (`Set L`, `Set L2`, `Gemini g1-L` / `g2-L`):** Zero missed launch items and zero grounding failures measured by `gates/finals/check-all.mjs` (`dev L`: `0 missed`, `26 later`; `L2`: `0 grounding`).
- **Implied Conflicts & Clean Near-Misses (`Set A` dev, `A2`–`A7`, `G30`, `Gemini g1-A` / `g2-A`):**
  - Evolved from `0/24` first-run implied conflicts caught on un-repaired `A4` (`ce7bda5`) to full deterministic + AI coverage across timing/ordering, data availability, privacy/access, quantities/budgets, and operational/platform prerequisites while keeping false alarms near zero on consistent requests.
  - Sealed held-out evaluation sets remain under `gates/finals/sets/heldout/` and `gates/finals/sets/extra/set-A8.json` for independent Monday verification (`gates/finals/sets/SEALS.sha256` / `gates/finals/sets/extra/SEALS.sha256` verify integrity).

---

## 3. Multi-Wave Audits, Hostile Reviews & Final Closure

Every defect uncovered across the Round 3 critic audits, hostile 3-perspective testing, live QA judge pass, and final full-repo closure pass has been fixed and covered by automated regression tests:

- **Critic Engine & Script Fixes (C1–C11):** Fixed `analyzeReply()` and `sampleReply()` fallback when `draft.sentOptions` is absent, corrected reply-to-question binding, eliminated ReDoS/quadratic scans on padded inputs (reducing 48 KB form-padded input latency from `8–17 s` on Node 22 down to `~18 ms`), and hardened `scripts/check-docs.mjs` and `scripts/deploy-pages-preview.mjs`.
- **QA Judge Pass (D1–D14 + `KF-60`, `672a4a8`):** Fixed markdown table `"No"` exclusions, `"Won't have"` / `"Could have"` headings, `"after we go live"` / `"LATER ON"` / Hinglish `"baad mein"` timing cues, quoted email suppression, unknown-feature candidate retention, future-addition date separation, bare `"Yes."` / `"17 May works for us."` reply matching, opening-party deadline clashes, member login audience clashes vs. guest-only non-clashes, and Node 22 regex backtracking.
- **Final Zero-Defect Closure Pass (across Engine, AI, Gateway, UI, Intro & Accessibility):**
  - **Engine (`src/engine/__tests__/audit-closure.test.ts`):** Unified CRLF/invisible-char normalization and span remapping inside `holdQuotedHistory()`; removed trailing `"NOT INCLUDED"` / `"TO BE CONFIRMED"` noise in `plainChecklist()`, escaped `~` in Markdown export, added `(edited)` labels in plain-text briefs, eliminated `"Build a a..."` and empty `"Requirements"` headers in `briefPrompt()`; tightened `acceptance` regex vs. explicit approved-budget phrases (`approved ... for this build`); guarded double negations (`Do not remove...`) and `"Exclude hosting..."`; added indirect-question hedging; fixed CRLF soft-break unwrap, email/form header speaker suppression, case-sensitive `ms.` boundaries, thousands-comma splits, `[x]` trim leakage, and same-scalar reply reaffirmation guards.
  - **AI & Cloud Gateway (`src/ai/__tests__/browserAi.test.ts`, `src/ai/cloud.test.ts`, `server/worker-gateway.test.ts`):** Added sequential ONNX test global setup (`scripts/vitest-global-setup.mjs`, skipped automatically when `BRIEFREADY_SKIP_REAL_MODELS=1` or `CI=true`); tightened Stage 2 NLI clean-request noise filters (`EXTRA_SCOPE_IN_DELIV_RE`, bare conditionals, Hinglish self-intros); added expired-key eviction in `Limiter.take()` (replacing global `.clear()`); clamped `PER_IP_PER_MINUTE`; handled HTTP 200 `{ error }` envelopes as `502` `GatewayError`; preserved CRLF offsets in cloud verbatim slicing; added grounded `CloudConflict` (`KF-52`) detection and dismissible conflict rendering alongside offline `dependencies.ts` rules; added `AbortSignal` forwarding and code-fence JSON stripping in `browserAi.ts`; added `worker/tsconfig.json` to `npm run typecheck`; fixed `loadServerEnv()` provider key prefixes (`GEMINI_`, `GROQ_`, `OPENROUTER_`, `CLOUDFLARE_`) and relative `VITE_REFINE_URL` handling in `vite.config.ts`.
  - **UI, Intro & Accessibility (`src/ui/audit-closure-ui.test.tsx`):** Added `UX-04` notice banner (`"Update request text"`) when no specific project requirements are spotted; filtered `conflict`/`tension`/`hedge`/`exclusion` out of `"Also spotted"` (`AI-MERGE-09`); sanitized `manual-*` checklist IDs; updated `#brief-cloud-details` privacy copy; restored focus to `summary` on `AiStatus` collapse (`ENG-12`); fixed trailing approximations and freelancer-verb `\byou\b` pronoun rewriting in `fitsClient()` (`FE-13`); persisted `reviewChecklistIds` across reload (`ZD-RELOAD-04`); surfaced reserve-promoted questions when `!hasAppliedReplies` (`FE-04`); applied active filter to dismissed findings (`FE-16`); hardened Three.js `Intro` StrictMode cleanup, `ended.current` timer guards, `appRoot.inert = false` + fallback focus on reveal, `gl_PointSize` clamp, pointer-up reset, `webglcontextlost` recovery, Stop 4 `sun.target` mounting, `--t-accent: #755b0d` and `--color-missing-rule: #767670` contrast tokens; stripped `<c2pa:manifest>` metadata from `public/favicon.svg`.

---

## 4. Remaining Human & Hardware Checks Only

Zero code, test, build, gateway, or documentation engineering work remains open. Only physical/external human actions that require a real person or real external device remain for Thanmay:

1. **Physical budget Android phone run (`<= 4 GB` RAM, `KF-01`):** Run the in-app Device Check on a physical low-RAM Android phone and record timing/memory under `gates/finals/phones/`. (Simulated mobile Chromium passes, and warm/desktop profiles are measured.)
2. **Manual spot-check of the 5 paste-in cases:** Confirm the rendered visual flow in a live browser session (conflicting briefs, client replies, manual edits, export, and AI failure fallback).
3. **External 5-freelancer usability sessions:** Collect and log real user feedback in [docs/USER_TESTING.md](docs/USER_TESTING.md).
4. **Sealed Monday held-out evaluation scoring:** Score the sealed `gates/finals/sets/heldout/` and `gates/finals/sets/extra/set-A8.json` files when ready (`sha256sum -c gates/finals/sets/SEALS.sha256`).
