# BriefReady Requirement & Audit Verification Matrix

This matrix maps active Round 2 commitments, Round 3 improvements, and the Sunday hostile audit repairs to their concrete implementation files, automated regression tests, live verification evidence, and remaining external deliverables.

Historical Round 1 and early December prototype exploration (archived in ignored local coordination folders) is excluded from active runtime requirements.

## 1. Core Scoping & Engine Integrity (P0 / P1)

| Requirement | Implementation | Regression Tests | Verification Status |
| --- | --- | --- | --- |
| Recover oversized pastes before review and retain exact answers on padded form rows | `src/utils/storage.ts`, `src/engine/extract.ts`, `src/engine/segment.ts` | `src/ui/storage-recovery.test.tsx`, `src/engine/__tests__/soft-wrap.test.ts` | Verified locally |
| Every Confirmed/Unclear item quotes exact client offsets; no ungrounded claims; `reply-*` NLI demotion safety | `src/engine/build.ts`, `src/engine/policy.ts`, `src/ai/stage2-nli.ts`, `src/ai/stage3-qa.ts`, `src/ai/merge.ts` | `src/engine/__tests__/labelled.test.ts`, `src/engine/__tests__/contract-r3.test.ts`, `src/ai/__tests__/hostile-r3-ai.test.ts` | Verified (`npm test`) |
| Contradictory budgets in a reply never confirm together | `src/engine/reply.ts`, `src/engine/scalar.ts` | `src/engine/reply-integrity.test.ts`, `src/engine/hostile-ai-audit.test.ts` | Verified (`npm test`) |
| Negated/rejected money & date amounts (`"Not $4,500, it's $3,600"`, `"40k USD or 50k USD"`, `"cannot afford"`) resolve safely | `src/engine/scalar.ts`, `src/engine/extract.ts`, `src/engine/reply.ts` | `src/engine/reply-integrity.test.ts`, `src/engine/__tests__/hostile-r3-engine.test.ts` | Verified (`npm test`, live Chromium) |
| Currency changes (`₹4,500` vs `$4,500`), per-unit fees, and trailing currency ranges handled safely | `src/engine/scalar.ts`, `src/engine/lexicon.ts`, `src/engine/reply.ts` | `src/engine/reply-integrity.test.ts`, `src/engine/__tests__/hostile-r3-engine.test.ts` | Verified (`npm test`) |
| AI-invented years, changed currencies, turnover misreads, and invalid cloud quotes rejected via `quoteVerdict` | `src/ai/proposal-audit.ts`, `src/ai/cloud.ts`, `src/engine/policy.ts`, `src/engine/scalar.ts` | `src/ai/__tests__/cloud-audit.test.ts`, `src/ai/__tests__/hostile-r3-ai.test.ts`, `src/engine/__tests__/gemini-cross-test.test.ts` | Verified (`npm test`) |
| Non-committing replies (`"Not sure"`, `"Please quote first"`, `"We'll decide"`, `"Let's check"`) stay open | `src/engine/reply.ts`, `src/engine/reply-read.ts`, `src/ui/GuidedReview.tsx`, `src/ui/ReviewSteps.tsx` | `src/engine/__tests__/reply-critic.test.ts`, `src/ui/sunday-integrity.test.tsx`, `src/engine/__tests__/hostile-r3-engine.test.ts` | Verified (`npm test`) |
| 58 requires/excludes dependency rules + on-device NLI implied conflicts (plus optional grounded cloud conflict check `KF-52`) | `src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`, `src/ai/dependency-nli.ts`, `server/gemini-core.ts`, `src/ai/cloud.ts` | `src/engine/__tests__/dependencies.test.ts`, `src/ai/__tests__/dependency-nli.test.ts`, `src/ai/cloud.test.ts`, `src/ui/audit-closure-ui.test.tsx` | Verified (`npm test`, `check-all.mjs`) |
| Final zero-defect closure (CRLF span remap, export fidelity, speaker headers, local multi-provider env `KF-10`, sequential ONNX setup `KF-15`, `UX-04` notice banner, `AI-MERGE-09`, `FE-04`/`13`/`16`, `ZD-RELOAD-04`) | `src/engine/{analyze,export,extract,lexicon,reply,reply-read,segment}.ts`, `scripts/vitest-global-setup.mjs`, `vite.config.ts`, `src/ui/{GuidedReview,ReviewSteps,Findings,AiStatus,guide,state}.tsx`, `src/intro/*`, `src/utils/storage.ts` | `src/engine/__tests__/audit-closure.test.ts`, `src/ai/__tests__/browserAi.test.ts`, `src/ui/audit-closure-ui.test.tsx`, `server/worker-gateway.test.ts` | Verified (`npm run verify`, Node 22 CI, `npm run test:e2e`) |

## 2. Launch Scope, Reply Merge & Client Scope Link (P0 / P1)

| Requirement | Implementation | Regression Tests | Verification Status |
| --- | --- | --- | --- |
| Single shared Launch vs Later scope calculation, `X -> Y -> Z` mutation propagation, undo/reload parity, and non-blank print media across all views and exports | `src/engine/phase.ts`, `src/engine/draft.ts`, `src/engine/export.ts`, `src/ui/BriefPanel.tsx`, `src/ui/ChecklistPanel.tsx`, `src/ui/ReadinessStrip.tsx`, `src/ui/GuidedReview.tsx`, `src/ui/ReviewSteps.tsx`, `src/ui/clientLink.ts`, `src/ui/PrintScopeSheet.tsx`, `src/styles/app.css` | `src/engine/__tests__/export-phase.test.ts`, `src/engine/__tests__/phase10a-engine-integrity.test.ts`, `src/engine/__tests__/phase11-closure.test.ts`, `src/ui/phase10b-ui-integrity.test.tsx`, `src/ui/phase11-closure.test.tsx`, `src/ui/mutation-propagation.test.tsx`, `src/ui/launch-fidelity.test.tsx`, `src/ui/hostile-r3-ui.test.tsx`, `e2e/launch-later.spec.ts`, `e2e/release-journeys.spec.ts`, `e2e/phase10-integrity.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Stale review blocks every export, Simple View switch, sharing, and print route until re-review | `src/ui/App.tsx`, `src/ui/ExportBar.tsx`, `src/ui/GuidedReview.tsx`, `src/ui/state.ts` | `src/ui/sunday-integrity.test.tsx`, `src/ui/launch-fidelity.test.tsx` | Verified (`npm test`) |
| AI assumptions stay separated from Confirmed Launch Scope in Brief and Print Sign-Off | `src/ui/PrintScopeSheet.tsx`, `src/engine/export.ts`, `src/ui/GuidedReview.tsx` | `src/ui/launch-fidelity.test.tsx`, `src/ui/custom-wording-and-editor.test.tsx` | Verified (`npm test`) |
| Custom questions store answers independently by question ID and undo cleanly | `src/engine/draft.ts`, `src/engine/types.ts`, `src/ui/state.ts` | `src/ui/final-critic-hardening.test.tsx`, `src/ui/hostile-eng-audit.test.tsx` | Verified (`npm test`) |
| Zero-question Client Scope Link confirms Launch vs Phase 2 explicitly without inventing features | `src/ui/ClientCheckView.tsx`, `src/ui/ReplyReview.tsx`, `src/engine/reply.ts` | `src/ui/final-critic-hardening.test.tsx`, `src/ui/sunday-integrity.test.tsx` | Verified (`npm test`) |
| Prior sent-question snapshots preserved; ambiguous `1A` asks which message was answered | `src/engine/types.ts`, `src/ui/ReplyPanel.tsx`, `src/ui/state.ts` | `src/ui/sunday-integrity.test.tsx`, `src/ui/client-roundtrip.test.tsx` | Verified (`npm test`) |

## 3. Privacy, Recovery, Backups & Cloud Gateway

| Requirement | Implementation | Regression Tests | Verification Status |
| --- | --- | --- | --- |
| Per-brief cloud control; local analysis starts immediately; synthetic readiness checks run independently | `src/ui/state.ts`, `src/ui/GuidedReview.tsx`, `src/ai/cloud.ts` | `src/ui/sunday-integrity.test.tsx`, `e2e/readiness.spec.ts`, `e2e/sunday-baseline.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Tab-scoped draft recovery offers explicit Resume / Discard without exposing prior text on load (including `#client=` exit) | `src/utils/storage.ts`, `src/ui/App.tsx` | `src/ui/sunday-integrity.test.tsx`, `src/ui/hostile-r3-ui.test.tsx`, `e2e/hostile.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Saved briefs backup/restore preserves separate projects sharing identical request text via `projectId` | `src/ui/savedBriefs.ts`, `src/utils/storage.ts` | `src/ui/sunday-integrity.test.tsx`, `e2e/saved-briefs.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Incoming Android share target preserves text safely even when another draft is active | `src/ui/App.tsx`, `src/utils/handoff.ts` | `src/ui/forged-workflows.test.tsx`, `e2e/forged-workflows.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Worker pre-body rate limit, UTF-8 byte cap, and ordered fallback timeouts | `worker/src/index.ts`, `server/gemini-core.ts` | `server/worker-gateway.test.ts`, `src/ai/__tests__/cloud-readiness-timeout.test.ts` | Verified (`npm test`, live Worker probes) |

## 4. First-Time User Experience & Resilience

| Requirement | Implementation | Regression Tests | Verification Status |
| --- | --- | --- | --- |
| Outgoing questions preview before copy/send and preselect open items (`<= 7` cap vs `12` decisions) | `src/ui/ReviewSteps.tsx`, `src/ui/Questions.tsx` | `src/ui/outgoing-review.test.tsx`, `src/ui/review-steps.test.tsx`, `e2e/review-flow.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| Mobile FTUX shows readable all-3 step labels and places review content ahead of export actions | `src/ui/GuidedReview.tsx`, `src/styles/app.css` | `e2e/sunday-baseline.spec.ts`, `e2e/layout.spec.ts` | Verified (`npm run test:e2e`) |
| Opening messy WhatsApp example demonstrates Launch, Later, Exclusions, and Implied Conflict | `src/engine/samples.ts`, `src/ui/App.tsx` | `src/engine/__tests__/samples-coverage.test.ts`, `src/ui/client-roundtrip.test.tsx`, `e2e/sunday-baseline.spec.ts` | Verified (`npm test`, `npm run test:e2e`) |
| 320/375/390/768/1024/1440/1920px reflow, storage denial, aborted downloads, stale cloud response, keyboard flow | `src/styles/app.css`, `src/utils/storage.ts`, `src/ui/App.tsx` | `e2e/sunday-baseline.spec.ts`, `e2e/hostile.spec.ts`, `e2e/layout.spec.ts`, `e2e/responsive-matrix.spec.ts` | Verified (`npm run test:e2e`) |

## 5. Remaining External / Scheduled Items

| Item | Current Status | Where Recorded |
| --- | --- | --- |
| Budget and mid-range physical Android phone Device Check JSONs (`C1` / `A7`) | Pending physical device capture on deployed `finals` build | `docs/PHONE_RESULTS.md` |
| Five external freelancer usability sessions (`C2` / `C3`) | Pending participant sessions | `docs/USER_TESTING.md` |
| Held-out Set A (final ensemble) & blind Set A8 one-time freeze scoring (`A8` / `A9`) | Sealed (`gates/finals/sets/SEALS.sha256`), untouched until Monday freeze | `docs/TESTING.md`, `gates/finals/sets/SEALS.sha256` |
| Pending registrar/submission administrative steps (`A9` / `C4` / `C6`) | Pending registrar checkout and submission window | Local team checklist (outside repo) |
| Dedicated server-side NLI endpoint experiment (`C7`) | Not deployed in v1 browser-only runtime (optional future server path) | `ROADMAP.md` |
