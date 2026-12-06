# BriefReady development disclosure

## Round 1 and earlier work

Claude assisted with research and planning. Gemini / Antigravity reviewed the plan and produced a partial prototype on 3 December 2026. Codex coordinated the review and prepared the Round 1 PDF. The team retained the prototype separately and excluded it from the Round 2 source repository. The Round 1 plan and its acceptance cases inform the new implementation.

## Round 2 implementation

The verified Round 2 build (`5 December 2026`, built strictly inside the Round 2 build window) combines work directed by Thanmay BD with three AI coding assistants:

- **Claude:** Drafted the Round 2 deterministic engine (`src/engine/**`), source-span contract (`src/engine/types.ts`), initial engine/labelled test suites, and conducted an adversarial review against ~85 edge inputs and the live Pages deployment. For the optional on-device AI, Claude reviewed the merge safety rules, wrote the clause answer key and locked evaluation sets 3 and 4, ran the scored evaluations, moved the ONNX Runtime files from the jsDelivr CDN to the site, and updated the Round 2 PDF and form answers. On 6 December Claude merged the visual mockup into the interface, then tested the interaction pass as an independent QA and judge and fixed what it found: mid-sentence line breaks splitting a requirement, a wrong online-shop exclusion, deadlines tied to named occasions, quote layout in the original request on phones, phone tab labels and AI download labels (see `coordination/CLAUDE_QA_JUDGE.md`). Later on 6 December, from the guided-review handoff (`docs/repair/GUIDED-REVIEW-AND-GEMINI.md`), Claude built the guided review (`src/ui/GuidedReview.tsx`, `src/ui/guide.ts`, the reducer views), the shared Gemini core with fallback and quote checks (`server/gemini-core.ts`), the Cloudflare Worker gateway (`worker/`), the browser client (`src/ai/cloud.ts`), the motion and 3D rules, and the teacher loop (`gates/teacher/`), with unit and browser tests for each. On 7 December Claude replaced the summary and editor-first flow with the single **Your brief** page and the simpler guide, made the on-device models load while typing and run on every review, added **Let AI decide**, **Copy as AI prompt** and Undo, and fixed engine defects found on the live site (duplicate exclusions, unrecognised galleries and price lists, mismatched asset and budget wording). In the final check Claude found and fixed three more: open points past the seven-question cap that never appeared, guided answers that overwrote facts the client had confirmed, and default answers that ignored the client's own words ("around 40k", "no 3D model") or claimed facts about the client.
- **Gemini / Antigravity:** Built the React application, Newsprint CSS design system, browser boundary utilities (`src/ui/**`, `src/styles/**`, `src/utils/**`), CI/deployment workflow, UI/Playwright E2E test suites, implemented the engine hardening, accessibility, forced-colors, and Round 2 submission package updates surfaced in review, built the optional on-device AI layer (`src/ai/**`), its opt-in UI and its browser benchmark, and on 6 December ran an independent deep audit and remediation pass fixing Windows CRLF soft-wrap offset mapping, first-person attribution guards, form-label exclusion self-conflicts, Proof Ledger keys, AI `wouldPromoteOldDecision` parity, 3-way NLI calibration, non-website/Hinglish/context-accuracy expansions, single-finding badge deduplication, SEO metadata sync, and a fresh isolated code-blind Set 6 evaluation (`gates/engine-repair/BLIND_SET6.md`).
- **Codex:** Prepared the initial Round 2 coordination plan, independent build checks, lockfile inventory, and Round 1 PDF. On 6 December Codex implemented the interaction and motion pass (opening composer and example, offset-based quote tracing with quote-to-quote navigation, the 320 ms trace sweep, the empty-filter route back, and guards against superseded AI worker events) with its browser tests.
- **Thanmay BD:** Leads the solo entry, defined workflow rules and priorities, reviewed all decisions, and approves publication and submission.

The implementation carries forward workflow decisions and acceptance cases from Round 1. The archived December 3 prototype is excluded from the judged implementation. The review works in three layers. The first is rules with exact source spans, run in the browser. The second is on-device models (described below). The third, when the site's gateway is configured, is Google Gemini (`gemini-3.5-flash-lite` by default, `gemini-flash-latest` as fallback), which suggests requirements the rules missed and answers to open questions. For Gemini, the request and the current question are sent to Google through BriefReady's own gateway (a local loopback route or a Cloudflare Worker that holds the key as a secret); the key never reaches the browser, and no account is required. On Gemini's free tier Google may keep and review that text, as the README states. Gemini suggestions are never saved or confirmed without a person choosing them. The on-device models run on every review: they start downloading public ONNX model files from Hugging Face while the person types, run in a Web Worker, and keep that text in the browser. AI suggestions remain open for human review. The app stores the active draft in browser session storage (`briefready:v1`).

## Direct dependencies in the verified lockfile

| Use | Packages and resolved versions |
| --- | --- |
| Interface | `react` and `react-dom` 19.3.1 |
| Gemini refinement | Gemini API (`generateContent`, JSON schema output) through `server/gemini-core.ts`; Cloudflare Workers for the live gateway (`worker/`) |
| On-device inference (every review) | `@huggingface/transformers` 4.3.2 and `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0 (the version Transformers.js pins; its WebAssembly runtime is served from the site) |
| Date parsing | `chrono-node` 2.10.3 |
| Locally served fonts | `@fontsource/libre-franklin`, `@fontsource/spectral` and `@fontsource/zilla-slab` 5.3.0 |
| Type checking | `typescript` 7.0.2, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 |
| Static build | `vite` 8.4.1 and `@vitejs/plugin-react` 6.3.1 |
| Unit and component tests | `vitest` 5.1.2, `jsdom` 31.0.1, `@testing-library/dom` 10.4.2, `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.14 |
| Browser tests | `@playwright/test` 1.65.2 |

## Model files (downloaded while typing)

- [MiniLM L6 v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) routes clauses.
- [DeBERTa v3 xsmall NLI](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) checks candidate requirements and exclusions.
- [RoBERTa SQuAD 2](https://huggingface.co/onnx-community/roberta-base-squad2-ONNX) extracts source spans in the desktop profile. The compact profile uses only the first two models.

See [the lockfile](package-lock.json) for the complete dependency tree and [verification evidence](gates/EVIDENCE.md) for the scope and results of testing. The repository contains a GitHub Actions workflow for publishing the static bundle to GitHub Pages.
