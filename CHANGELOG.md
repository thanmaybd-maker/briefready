# Changelog

All dates reflect actual commit timestamps following the Round 2 submission (`d8330d8`, 9 Dec 2026).

## Round 3 (`finals` — In Progress, 10 Dec 2026 onward)

### Improvement 1 — Client Reply Merge
- Frozen `Conversation`, `ReplyDoc`, `ReplyChange`, `ReplyAnalysis`, and `EditChoice` contract in `src/engine/types.ts` + stubs in `src/engine/reply.ts` + mock fixture (`src/engine/__fixtures__/reply-mock.ts`). *(Claude, `dfb734b`)*
- Multi-document grounding signature update (`verifyGrounding(docs | DocText, ...)`). *(Claude, `dfb734b`)*
- *Upcoming (`finals-ui` + `finals-engine`):* Client reply paste/review screens (3-column desktop / stacked mobile), `Keep my wording` / `Use client's answer` conflict protection, deep-equal Undo, duplicate reply detection, and rule/property tests.

### Improvement 2 — Launch Scope vs Later Phases
- Frozen `ScopeGroup` (`launch | later`), `ChecklistItem.phase`, `movedByPerson`, `BriefField.later`, `moveChecklistItem`, and `src/engine/phase.ts` (`scopeOf`, `splitByScope`). *(Claude, `dfb734b`)*
- *Upcoming (`finals-engine` + `finals-ui`):* Phase cue classification, Launch scope / Later (phase 2) Brief & Checklist UI + Move controls, separated export sections, and Set L scoring vs `d8330d8`.

### Improvement 3 — Sharper On-Device AI & Physical Phone Proof
- Built real `runBenchmark` device harness and `benchSummary` (`src/ai/bench.ts`, 11 unit tests) measuring cache downloads, cold/warm loads, 3 fixed requests, Chrome heap, and SHA-256 `outputHash`. *(Claude, `c289f25`)*
- Built Android Chrome USB PSS memory sampler (`scripts/phone-ram.ps1`). *(Codex)*
- Sealed Set A baseline (`gates/finals/BASELINE.md`). *(Claude, `f1ddeb1`)*

### Reliability, Tooling & Documentation
- Created clean `finals` worktree, pushed tag `r2-baseline` (`d8330d8`), installed `@axe-core/playwright`, and recorded clean Windows baseline (`702` Vitest / `137` Playwright pre-merge; `731` Vitest post-contract merge). *(Codex)*
- Configured Cloudflare Pages preview (`https://briefready-finals.pages.dev` via `scripts/deploy-pages-preview.mjs` + Worker allowlist deploy `ea414389`) while keeping `main` stable on GitHub Pages. *(Codex)*
- Published initial `gates/finals/KNOWN_FAULTS.md`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`, `docs/PHONE_RESULTS.md`, `docs/USER_TESTING.md`, and `ROADMAP.md`. *(Codex)*

## Round 2 (`d8330d8` / `c0360ef` / `f8eba3f` — 5–9 Dec 2026)
- Shipped grounded 12-decision scoping engine, Proof Ledger click-to-trace, Guided 3-step & Calm 4-step Full Editor, Three.js studio intro + 4-scene tour, 3-model ONNX browser worker, and 8-secret multi-provider Cloudflare Worker failover.
