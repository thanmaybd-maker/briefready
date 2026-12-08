# Optional Engine & Verification Restrictions for Claude

> **Status: OPTIONAL.** Per Thanmay's instructions, this file is separate from the mandatory bug-fix audit in [CRITIC_AUDIT_FOR_CLAUDE.md](CRITIC_AUDIT_FOR_CLAUDE.md). Claude may evaluate and adopt any subset of these architectural restrictions, invariants, extra engine rules, and CI gates independently as time permits before **9 December 2026, 10:00 AM IST** (see [EVENT_UPDATE_LUFOLIO.md](EVENT_UPDATE_LUFOLIO.md)).
>
> **Companion optional line-by-line bug sweep (execute ONLY AFTER `CRITIC_AUDIT_FOR_CLAUDE.md`):** See [OPTIONAL_ZERO_DEFECT_DEEP_AUDIT.md](OPTIONAL_ZERO_DEFECT_DEEP_AUDIT.md) for 28 additional zero-duplicate micro-bugs verified on `origin/round4` (`4ded980`) across animations, reloading, pointing (`Point to it`), matching/Unicode/ReDoS, connection/network, checking, and single-line/word defects.

---

## 1. Optional Deterministic Engine Restrictions (`src/engine/`)

1. **Single Input-Canonicalization Contract:** Centralize all 1:1 UTF-16 length-preserving reading normalization (`\r\n`/`\r` -> `\n`, curly apostrophes `U+2018`/`U+2019` -> `'`, NBSP `U+00A0` -> space) strictly inside `unwrapForReading()` (`src/engine/segment.ts`) and forbid downstream modules from invoking legacy `unwrapSoftBreaks()` or writing ad-hoc apostrophe variants.
2. **Hard Complexity & Latency Budget Guardrail:** Enforce a documented max input/clause-count ceiling (`50,000` chars) and eliminate `O(N^2)` scans in `buildReview()` / `extract()` (`findings.filter` inside inner loops, linear `st.clauses.findIndex` instead of binary `rangeAt`) so pathological 50 KB requests finish under `50 ms` on main thread.
3. **Exclusion Polarity Type-Safety Invariant:** Forbid `readExclusions()` / `readExclusionObject()` from ever constructing positive `{ decision: 'features', kind: 'item', label: 'confirmed' }` candidates; assert in `verifyGrounding()` (or a unit gate) that every exclusion-reader candidate carries `kind === 'exclusion'` (or `decision === 'exclusions'`) and `relation.polarity === 'exclude'`.
4. **Local-Window Monetary & Temporal Scoping Invariant:** Forbid `classifyMonetaryRole()` and deadline subject/event checks from reading across clause-level conjunctions separating two distinct figures or dates; require local-window scoping around each matched token's `[start, end]`.
5. **Strict Ambiguity-on-Locale-Conflict Invariant:** Treat every numeric slash/dash date (`DD/MM/YYYY` vs `MM/DD/YYYY`) where both components are `<= 12` and differ, and every relative weekday/week phrase (`"next Friday"`, `"next week"`), as `unclear` by contract rather than assuming UK locale or a fixed calendar day.
6. **Quoted-Reply & Email-Header Firewall:** Strip or lock `role = 'context'` + `phaseCue = 'historical'` on all `>`-quoted lines, `On <date> ... wrote:` blocks, and RFC-5322 headers (`From:`, `To:`, `Cc:`, `Bcc:`, `Sent:`, `Date:`) upstream of extraction so forwarded history can never confirm obsolete scope.
7. **Export Safety & Completeness Invariants:**
   - Dynamic fence lengths in `briefPrompt()` (matching `briefMarkdown()`'s `fence()`) so untrusted client text can never break out of prompt delimiters.
   - Assert every non-empty user-added or user-edited `DraftChecklistItem` appears in `briefPrompt()`.
   - Assert every row in `reviewPackMarkdown()`'s Evidence table has exact pipe count (`6` pipes) and zero embedded newlines.
8. **Draft State-Machine Invariants:**
   - `rebaseDraft()` must be lossless for all `DraftField` metadata (`decidedBy`, `answeredInReview`, `reviewAnswers`) and custom `draft.title`.
   - `saveReviewAnswer()` must never erase prior manual `editField()` text on repeated or multi-question answers.
   - Included questions after `undoDecision()` / `editField()` must never exceed `MAX_QUESTIONS`, and `resetField()` must always reopen `answeredQuestionId`.

---

## 2. Optional On-Device Neural & Multi-Engine Restrictions (`src/ai/`)

1. **Zero-Exemption 3-Model Boot Contract:** Keep `AiBootManager` (`src/ai/boot.ts`) strictly outside React `<StrictMode>` so simulated unmounts never kill the Worker; require all 3 models (`all-MiniLM-L6-v2`, `nli-deberta-v3-xsmall`, `roberta-base-squad2-ONNX`) to load on app open AND Tour click across both desktop and mobile profiles (`executionMode: 'resident' | 'low-memory'`).
2. **Strict Safety Invariant Lock:** Preserve all existing hard invariants in `src/ai/merge.ts:238-274` (zero AI-created/promoted Confirmed findings, zero readiness promotions, 100% verbatim source offsets, strict `wouldPromoteOldDecision` parity with `src/engine/build.ts`, full 3-logit NLI retention, strict window-local Stage 3 QA offsets).
3. **Optional Expanded Engine / Provider Capabilities (if Claude chooses to extend):**
   - **Cache API / OPFS Warm-Boot Persistence Check:** Report cached vs network-downloaded status per model so repeat opens reach 3/3 ready in < 2s.
   - **WebGPU Auto-Opt-In with Safe CPU Fallback:** Keep non-asyncify CPU WASM (`14.26 MB`) as the universal default while optionally enabling WebGPU EP only when `navigator.gpu` adapter probe succeeds and passes a 1-token smoke inference without context loss.
   - **Optional Additional Cloud Fallback Compatibility:** Keep the OpenAI-compatible adapter (`callOpenAiCompatible` in `server/gemini-core.ts`) cleanly parameterized so any additional free-tier OpenAI-compatible provider (e.g., Cerebras / Mistral / Cloudflare Workers AI binding `@cf/...`) can be plugged into the simultaneous health-check + hedged chain without changing the client contract.
4. **Strict CSP Verification Under Production Build:** Because `vite.config.ts:21-32` injects CSP only during `vite build` (`apply: 'build'`), test every eager download, Worker creation, WASM load, and Cloudflare Worker fetch against `npm run build && npm run preview` (not just `npm run dev`).

---

## 3. Optional Cloudflare Worker & Cloud Gateway Restrictions (`worker/`, `server/`)

1. **Zero-Token Health-Check Invariant:** Simultaneous readiness probes (`Cloudflare` + `Gemini` + `Groq` + `OpenRouter`) must ONLY call zero-token metadata/auth endpoints (`GET /v1beta/models/{model}`, `GET /openai/v1/models/{model}`, `GET /api/v1/auth/key`) cached via Cloudflare Cache API (`60s` positive TTL, `10s` negative TTL) + `ctx.waitUntil()` refresh — never burn completion tokens on `GET /api/refine`.
2. **Privacy-Preserving Structured Logging Only:** Every `console.log` / `console.error` in `worker/src/index.ts` must emit structured JSON containing ONLY operational telemetry (`event`, `requestId`, `mode`, `provider`, `status`, `elapsedMs`, `errorKind`) — NEVER log request text, question text, prompts, or API keys.
3. **Zero Hand-Written Worker `Env` or `as unknown as` Casts:** Generate `worker/worker-configuration.d.ts` via `npx wrangler types`, export `satisfies ExportedHandler<Env>`, and keep `tsc -p worker/tsconfig.json --noEmit` inside `package.json` `typecheck` and `.github/workflows/deploy.yml`.
4. **Privacy-Mode Smoke Contract Preservation:** Preserve `e2e/smoke.spec.ts` when `BRIEFREADY_DISABLE_CLOUD=1` or when no keys are configured locally (at most 1 bodiless `GET /api/refine` returning `available: false` and zero outbound calls to external AI hosts).
5. **Single `fetch()` Boundary:** Preserve `scripts/check-static.mjs`'s guardrail that only `src/ai/cloud.ts` may call `fetch()` in browser code, keeping all cloud readiness warm-up and inference calls centralized there.

---

## 4. Optional CI & Static Analysis Gates (`M1`–`M7`)

- **Gate `M1` — Cross-OS Playwright E2E (Windows + Linux CI):** Run `npx playwright test` on both `windows-latest` and `ubuntu-latest` with 0 failures, plus an explicit browser CRLF paste spec (`e2e/crlf-paste.spec.ts`).
- **Gate `M2` — Real-Browser 3-Model ONNX + WebGL Gate:** Add `e2e/real-local-ai.spec.ts` (`localAi: true`, NO `window.Worker` mock) exercising `/?intro=1` -> Tour -> Brief -> Review under strict CSP, and repair `gates/neural-ensemble/browser-benchmark.mjs`.
- **Gate `M3` — Cloudflare Worker CI Gate:** Add `worker/src/index.test.ts` (CORS, streaming 413 byte cap, `GET` schema parity, `request.signal` abort propagation, rate-limiter isolation, `mode: "decide"`) + `tsc -p worker/tsconfig.json --noEmit`.
- **Gate `M4` — Timeout-Budget & Single-Call `decide` Gate:** Assert 11-open-point `"Let AI decide all"` fires `expect(decidePostCount).toBe(1)`, OpenRouter is reachable under worst-case Gemini+Groq slow failures inside client < local < Worker timeouts, `FALLBACK_MODEL` is never double-called on 404+429, and `vite.config.ts` loads `GEMINI_*`, `GROQ_*`, `OPENROUTER_*`.
- **Gate `M5` — Hardened AST/Multi-Line `scripts/check-static.mjs`:** Scan `src/`, `server/`, `worker/`, `index.html`, `vite.config.ts`, `public/`, and built `dist/`:
  - Forbid inline `style={{}}` and `setAttribute('style', ...)` across ALL of `src/` (including `src/intro/`).
  - Forbid `outerHTML`, `insertAdjacentHTML`, `document.write`, `Function(`, `console.(log|warn|error|debug|info)`, `as unknown as`, hardcoded API keys (`AIza`, `gsk_`, `sk-or-v1-`, `ghp_`, `Bearer `).
  - Regex safety lint over `src/engine/**/*.ts`: fail on `/g` `.test()`, `/i` combined with case-sensitive proper nouns/honorifics (`[A-Z][a-z]`, `Dr|Mr|Mrs|Ms|Prof|Rs`), prefix-shadowed alternations (`no` before `no need for`, `hum` before `humein`), bare `,` splitters without `(?<!\d),(?!\d)`, and ASCII-only contraction patterns.
  - Enforce `dist/` CSP parity, JS/WASM bundle budgets (zero Vite `> 500 kB` warnings), zero extensionless Vite config imports, zero undefined CSS custom properties, and clean `public/favicon.svg` (no embedded C2PA manifest).
- **Gate `M6` — Zero-Skip Mobile + Round 3 Layout / Contrast / Touch / Clipboard Gate:** Run mobile layout checks on the real `mobile` Playwright project (`320x568`, `375x667`, `667x375`, `390x844`) across `Intro`, `BriefPage`, `ChangesPage`, and `AskPage` asserting 0 px overflow, `>= 44x44 px` hit targets, manual clipboard fallback on denial, `StrictMode` + `webglcontextlost` + `prefers-reduced-motion` safety, and automated WCAG AA contrast (`scripts/check-contrast.mjs`: `>= 4.5:1` text, `>= 3.0:1` non-text).
- **Gate `M7` — Anti-Vacuous Test & Live-Evidence Gate:** Ban `page.waitForTimeout`, vacuous `expect.any(Number)`, and conditional `if (...) expect(...)` skips in tests; require every script referenced in `gates/round3/GATES.md` to exist in-repo; require `node gates/neural-ensemble/tuple-eval.mjs --strict` to exit `0` with `16/16` cases passed (`8/8` pairs) and p95 latency `<= 1500 ms`.
