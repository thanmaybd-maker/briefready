# BriefReady verification

Run at the repository root. See PLAN.md for ownership. Check each outcome with the applicable tests and browser journey.

- [x] 01 · Prove the smallest round trip.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`npx playwright test e2e/live-replies.spec.ts`: 4 passed, 2 desktop-only multi-context tests skipped on mobile; `npx vitest run server/liveShare.test.ts`: 13/13 passed; `src/ui/liveMerge.test.ts`: 2/2 passed).

- [x] 02 · Separate published content from private work.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `server/liveShare.test.ts`: 13/13 passed).

- [x] 03 · Auto-sync updates on the same live link (Q14, superseding manual Q04).
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: desktop+mobile passed; `server/liveShare.test.ts`: 13/13 passed; `src/ui/ux-seven-fixes.test.tsx`: 8/8 passed verifying debounced v2 auto-sync on edits).

- [x] 04 · Preserve answers in progress across automatic updates.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: desktop+mobile passed; `server/liveShare.test.ts`: 13/13 passed).

- [x] 05 · Handle a simultaneous edit and submission.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `server/liveShare.test.ts`: 13/13 passed).

- [x] 06 · Apply only clear, current answers (including strict calendar, numeric, and noncommittal validation).
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/independent-qa-fixes.test.tsx`: 6/6, `src/ui/browser-walkthrough-fixes.test.tsx`: 9/9, `src/ui/liveMerge.test.ts`: 2/2, `e2e/live-replies.spec.ts`: 12 passed, 4 mobile skips).

- [x] 07 · Make review and Undo precise.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `src/ui/liveMerge.test.ts`: 2/2 passed).

- [x] 08 · Recover after the owner leaves.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `server/liveShare.test.ts`: 13/13 passed).

- [x] 09 · Fix Point to it.
  CHECK: npx vitest run src/ui/december-editor.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-editor.test.tsx`: 7/7 passed).

- [x] 10 · Resolve a missing or unclear field in place.
  CHECK: npx vitest run src/ui/december-editor.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-editor.test.tsx`: 7/7 passed).

- [x] 11 · Update related fields immediately.
  CHECK: npx vitest run src/ui/december-editor.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-editor.test.tsx`: 7/7 passed).

- [x] 12 · Keep completion separate from scope.
  CHECK: npx vitest run src/ui/december-editor.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-editor.test.tsx`: 7/7 passed).

- [x] 13 · Make What changed readable.
  CHECK: npx vitest run src/ui/december-editor.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-editor.test.tsx`: 7/7 passed).

- [x] 14 · Use one readiness rule.
  CHECK: npx vitest run src/ui/december-ai.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-ai.test.tsx`: 6/6 passed; `src/ui/useReadiness.test.ts`: 9/9 passed).

- [x] 15 · Recover every ten seconds.
  CHECK: npx vitest run src/ui/december-ai.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-ai.test.tsx`: 6/6 passed; `src/ui/useReadiness.test.ts`: 9/9 passed).

- [x] 16 · Keep local analysis, keep restored briefs local across re-reviews, and preserve storage-failed cloud opt-outs.
  CHECK: npx vitest run src/ui/december-ai.test.tsx src/ui/independent-qa-fixes.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`december-ai.test.tsx`: 6/6, `independent-qa-fixes.test.tsx`: 6/6, `e2e/live-replies.spec.ts`: 10 passed, 2 mobile skips).

- [x] 17 · Explain each decision honestly.
  CHECK: npx vitest run src/ui/december-ai.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-ai.test.tsx`: 6/6 passed; `whyChosen.test.tsx`, `decide-local-honest.test.ts`, `server/ai-chain.test.ts` all passed in `vitest run`).

- [x] 18 · Suggest improvements where the owner is working.
  CHECK: npx vitest run src/ui/december-ai.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-ai.test.tsx`: 6/6 passed).

- [x] 19 · Refine Also spotted (preserving decimal payment terms such as 12.5% and ₹2,500.50).
  CHECK: npx vitest run src/ui/december-ai.test.tsx src/ui/independent-qa-fixes.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`december-ai.test.tsx`: 6/6, `independent-qa-fixes.test.tsx`: 6/6).

- [x] 20 · Preview, select, apply, and share dismissals across Also spotted, Brief, and Checklist AI panels.
  CHECK: npx vitest run src/ui/december-ai.test.tsx src/ui/independent-qa-fixes.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`december-ai.test.tsx`: 6/6, `independent-qa-fixes.test.tsx`: 6/6, `e2e/live-replies.spec.ts`: 10 passed, 2 mobile skips).

- [x] 21 · Make one place to ask the client.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `src/ui/outgoing-review.test.tsx`, `src/ui/client-roundtrip.test.tsx`, `src/ui/reply-version.test.tsx` all passed).

- [x] 22 · Clarify destinations.
  CHECK: npx playwright test e2e/live-replies.spec.ts
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips; `src/ui/whyChosen.test.tsx` SVG/brand assertions passed).

- [x] 23 · Make Finish review the explicit unlock.
  CHECK: npx vitest run src/ui/december-finish.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-finish.test.tsx`: 17/17 passed).

- [x] 24 · Carry unresolved issues into every output.
  CHECK: npx vitest run src/ui/december-finish.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`src/ui/december-finish.test.tsx`: 17/17 passed; `src/engine/__tests__/sent-exports.test.ts`: 7/7 passed).

- [x] 25 · Reopen review only for significant changes (blocking wording shortcut on scope additions, responsibility swaps, and quantity changes).
  CHECK: npx vitest run src/ui/december-finish.test.tsx src/ui/independent-qa-fixes.test.tsx
  EXPECT: exit 0 and behavior demonstrated
  EVIDENCE: 14 Dec 2026 — exit 0 (`december-finish.test.tsx`: 17/17, `independent-qa-fixes.test.tsx`: 6/6, `e2e/live-replies.spec.ts`: 10 passed, 2 mobile skips).

- [x] Integrated build, automated tests, responsive browser review and Graphify refresh.
  CHECK: npm run verify, npm run check:docs, npm run test:e2e, node graphify-out/refresh.mjs
  EXPECT: successful commands with no failed checks
  EVIDENCE: 14 Dec 2026 — all exited 0: Node 24 `npm run verify` (`typecheck` 0 errors, `check:static` 116 files/0 violations, `preview-build.test.mjs` 4/4, `vitest run` 154 files/2330 tests passed, `vite build` 401 modules/871ms); `node gates/finals/check-all.mjs` (8/8 floors pass); Node v22.24.0 CI parity (`BRIEFREADY_SKIP_REAL_MODELS=1`: `typecheck`, `check:static`, `preview-build` 4/4, `vitest run` 153 passed/1 skipped of 154 & 2323 passed/7 skipped of 2330, `check-all.mjs` 8/8 floors pass, `vite build` 794ms); `npm run check:docs` (0 missing refs); `npm run test:e2e` (262 passed, 44 skipped across 306 desktop & mobile tests, 0 failed); external regression harness (14/14 R01-R12 cases passing with `pypdf`); `pdf25-and-judge-fixes.test.tsx` (26/26) & `e2e/pdf25-and-judge-fixes.spec.ts` (5 passed/3 skips); `node graphify-out/refresh.mjs` (3655 nodes, 10588 edges, 151 communities).

- [ ] Physical phone to laptop proof and live service test.
  EVIDENCE: 14 Dec 2026 — Worker DO (`briefready-gateway`, `PublishedLink` v `539b1a9d-a621-4fea-951a-d3f63e3ae2bb`) deployed & `/api/refine?check=1` (`5/5` ready) + `/api/share` (`create`->`read`->`publish`->`submit`->`replies`->`revoke`->`410`) verified live; deploying Cloudflare Pages + GitHub Pages & running live two-context Playwright check next. Physical handheld phone check ready for owner verification on `https://briefready-finals.pages.dev/`.
