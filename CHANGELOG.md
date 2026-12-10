# Changelog

All dates reflect actual commit timestamps following the Round 2 submission (`d8330d8`, 9 Dec 2026).

## Round 3 (`finals` — In Progress, 10 Dec 2026 onward)

### Improvement 1 — Client Reply Merge
- Frozen `Conversation`, `ReplyDoc`, `ReplyChange`, `ReplyAnalysis`, and `EditChoice` contract in `src/engine/types.ts` + stubs in `src/engine/reply.ts` + mock fixture (`src/engine/__fixtures__/reply-mock.ts`). *(Claude, `dfb734b`)*
- Multi-document grounding signature update (`verifyGrounding(docs | DocText, ...)`). *(Claude, `dfb734b`)*
- Shipped reply-merge UI & session persistence (`finals-ui` `aa1b2b8` merged into `finals`): `ReplyPanel`, `ReplyReview` (3-column desktop / mobile tab-and-sheet layout), `Keep my wording` vs `Use client's answer` conflict protection, deep-equal Undo toast, `AskPage` & `Questions` `Client reply` entry + `Answered`/`Still open` status, multi-doc `ProofLedger` chips (`Request`, `Reply 1`, `Reply 2`), `replyRunner.ts`, conditional `sessionStorage` reload persistence, `reply-merge.test.tsx`, `e2e/reply-merge.spec.ts`, and `e2e/hostile.spec.ts` reply-merge cases.

### Improvement 2 — Launch Scope vs Later Phases
- Frozen `ScopeGroup` (`launch | later`), `ChecklistItem.phase`, `movedByPerson`, `BriefField.later`, `moveChecklistItem`, and `src/engine/phase.ts` (`scopeOf`, `splitByScope`). *(Claude, `dfb734b`)*
- Shipped Launch vs Later UI (`finals-ui` `aa1b2b8` merged into `finals`): separated `Launch scope`, `Later (phase 2)`, and `Not included` sections in `ChecklistPanel`, `Move to later` / `Move to launch` controls persisting across reload, `Later (phase 2)` sub-rows with quote trace in `BriefPanel`, separated export verification, `launch-later.test.tsx`, and `e2e/launch-later.spec.ts`.
- Merged Launch vs Later classification engine (`finals-engine` `8be4ccb`, `origin/finals` `813450a` + `dd9352a` deduplicating `laterEntries`): `src/engine/scope.ts`, `phase.ts`, `extract.ts`, `build.ts`, and `export.ts` separating launch vs later across exports (`phase.test.ts` 70 tests, `export-phase.test.ts` 28 tests; Set L Dev `laterFound` `24/27`, `laterInLaunch` `1`, `unsupportedConfirmations` `1`, `groundingFailures` `0`). *(Claude, `8be4ccb` / `dd9352a`)*

### Improvement 3 — Sharper On-Device AI & Physical Phone Proof
- Built real `runBenchmark` device harness and `benchSummary` (`src/ai/bench.ts`, 11 unit tests) measuring cache downloads, cold/warm loads, 3 fixed requests, Chrome heap, and SHA-256 `outputHash`. *(Claude, `c289f25`)*
- Built Android Chrome USB PSS memory sampler (`scripts/phone-ram.ps1`) and shipped `DeviceCheckPanel` + `benchRunner.ts` + `AiStatus` `Run device check` button (`120–250 MB` Wi-Fi notice, `Round 2` / `Round 3` settings toggle, `Start cold` cache clear, live progress/cancel, table & summary/JSON clipboard copy, failure copy fallback, `device-check.test.tsx`, `e2e/device-check.spec.ts`).
- Sealed Set A baseline (`gates/finals/BASELINE.md`). *(Claude, `f1ddeb1`)*

### Reliability, Tooling & Documentation
- Fixed WCAG 2.1 AA contrast & `label-content-name-mismatch` issues found by `@axe-core/playwright` (`ResultsTabs` + `ChecklistPanel` `visually-hidden` labels, `.opening-example__question-label` contrast, `.results-tab` positioning) — `0` Axe violations across Landing, Simple View, and all 4 Full Editor tabs (`e2e/hostile.spec.ts`).
- Verified `53` Vitest files / `739` tests, `77` static files `0` violations, Worker `tsc` clean, and `149` Playwright E2E passes (`9` viewport-scoped skips, `0` failed) on merged `finals`.
- Shipped Phase B workflow & export suite (`finals-ui` `8ddbe12`, `d515887` merged into `finals`): `AiHandoffMenu` (ChatGPT, Claude, Gemini, Grok + `SPEC.md` download via `src/utils/specExport.ts`), direct `WhatsApp` / `Email` question links (`src/utils/handoff.ts`), `@media print` `PrintScopeSheet`, `ScopeHistory`, `ErrorBoundary` raw request copy & reset, `React.lazy` splitting for `ReplyReview` & `DeviceCheckPanel`, PWA `public/manifest.webmanifest` (`GET` `share_target`), `ProofLedger` WCAG 2.5.3 fix, `forged-workflows.test.tsx` (`6` tests), and `e2e/forged-workflows.spec.ts`.
- Re-verified `56` Vitest files / `843` tests, `83` static files `0` violations, Worker `tsc` clean, and `151` Playwright E2E passes (`9` viewport-scoped skips, `0` failed) on merged `finals`.
- Configured Cloudflare Pages preview (`https://briefready-finals.pages.dev` via `scripts/deploy-pages-preview.mjs` + Worker allowlist deploy `ea414389`) while keeping `main` stable on GitHub Pages.
- Published `gates/finals/KNOWN_FAULTS.md`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`, `docs/PHONE_RESULTS.md`, `docs/USER_TESTING.md`, and `ROADMAP.md`.

## Round 2 (`d8330d8` / `c0360ef` / `f8eba3f` — 5–9 Dec 2026)
- Shipped grounded 12-decision scoping engine, Proof Ledger click-to-trace, Guided 3-step & Calm 4-step Full Editor, Three.js studio intro + 4-scene tour, 3-model ONNX browser worker, and 8-secret multi-provider Cloudflare Worker failover.
