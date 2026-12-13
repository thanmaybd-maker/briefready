# Checks 01–05, 08. Two independent sessions, controlled publication, client reconfirmation, submit once, retention, durable Worker and local Vite.

- [x] Checks 01–05, 08. Two independent sessions, controlled publication, client reconfirmation, submit once, retention, durable Worker and local Vite.
  CHECK: npx vitest run server/liveShare.test.ts
  EXPECT: exit 0, all cases pass
  EVIDENCE: 14 Dec 2026 — exit 0 (`npx vitest run server/liveShare.test.ts`: 13/13 passed; `src/ui/liveMerge.test.ts`: 2/2 passed; `npx playwright test e2e/live-replies.spec.ts`: 4 passed, 2 mobile-project skips).
