# BriefReady development disclosure

## Round 1 and earlier work

Claude assisted with research and planning. Gemini / Antigravity reviewed the plan and produced a partial prototype on 3 December 2026. Codex coordinated the review and prepared the Round 1 PDF. The team retained the prototype separately and excluded it from the Round 2 source repository. The Round 1 plan and its acceptance cases inform the new implementation.

## Round 2 implementation

The verified Round 2 build (`5 December 2026`, built strictly inside the Round 2 build window) combines work directed by Thanmay BD with three AI coding assistants:

- **Claude:** Drafted the Round 2 deterministic engine (`src/engine/**`), source-span contract (`src/engine/types.ts`), initial engine/labelled test suites, and conducted an adversarial review against ~85 edge inputs and the live Pages deployment.
- **Gemini / Antigravity:** Built the React application, Newsprint CSS design system, browser boundary utilities (`src/ui/**`, `src/styles/**`, `src/utils/**`), CI/deployment workflow, UI/Playwright E2E test suites, and implemented the engine hardening, accessibility, forced-colors, and Round 2 submission package updates surfaced in review.
- **Codex:** Prepared the initial Round 2 coordination plan, independent build checks, lockfile inventory, and Round 1 PDF.
- **Thanmay BD:** Leads the solo entry, defined workflow rules and priorities, reviewed all decisions, and approves publication and submission.

The implementation carries forward workflow decisions and acceptance cases from Round 1. The archived December 3 prototype is excluded from the judged implementation. Analysis runs in the browser using rules and exact source spans. No AI model or provider runs as part of the product. The app stores the active draft in browser session storage (`briefready:v1`).

## Direct dependencies in the verified lockfile

| Use | Packages and resolved versions |
| --- | --- |
| Interface | `react` and `react-dom` 19.3.1 |
| Date parsing | `chrono-node` 2.10.3 |
| Locally served fonts | `@fontsource/libre-franklin`, `@fontsource/spectral` and `@fontsource/zilla-slab` 5.3.0 |
| Type checking | `typescript` 7.0.2, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 |
| Static build | `vite` 8.4.1 and `@vitejs/plugin-react` 6.3.1 |
| Unit and component tests | `vitest` 5.1.2, `jsdom` 31.0.1, `@testing-library/dom` 10.4.2, `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.14 |
| Browser tests | `@playwright/test` 1.65.2 |

See [the lockfile](package-lock.json) for the complete dependency tree and [verification evidence](gates/EVIDENCE.md) for the scope and results of testing. The repository contains a GitHub Actions workflow for publishing the static bundle to GitHub Pages.
