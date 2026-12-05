# BriefReady development disclosure

## Round 1 and earlier work

Claude assisted with research and planning. Gemini / Antigravity reviewed the plan and produced a partial prototype on 3 December 2026. Codex coordinated the review and prepared the Round 1 PDF. The team retained the prototype separately and excluded it from the Round 2 source repository. The Round 1 plan and its acceptance cases inform the new implementation.

## Round 2 implementation

The locally verified app at `f427b9b` was built on 5 December 2026 during the Round 2 window. Claude assisted with the rules and grounding engine, the engine tests and the labelled evaluation set. Gemini / Antigravity assisted with the React app, Newsprint interface, browser utilities, build and deployment configuration, and browser verification. Codex prepared the product and acceptance plan, checked the resulting build and documented its provenance. Thanmay leads the entry and decides what to publish and submit.

The implementation carries forward workflow decisions and acceptance cases from Round 1. The archived December 3 prototype is excluded from the judged implementation. Analysis runs in the browser using rules and exact source spans. No AI model or provider runs as part of the product. The app stores the active draft in browser session storage.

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
