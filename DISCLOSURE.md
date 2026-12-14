# BriefReady development disclosure

[Thanmay’s account of the build](docs/JOURNEY.md) was drafted with Codex from his own reflections, earlier project conversations and recorded decisions. The first-person narrative is edited prose. The roles below describe the implementation work.

BriefReady uses published pretrained model weights. The project work includes browser inference, model orchestration, calibration, source checks and evaluation. The [teacher loop](gates/teacher/teacher-loop.mjs) generates and scores test cases for human review. It does not update model weights.

## Round 1 and earlier work

Claude assisted with research and planning. Gemini / Antigravity reviewed the plan and produced a partial prototype on 3 December 2026. Codex coordinated the review and prepared the Round 1 PDF. The team retained the prototype separately and excluded it from the Round 2 source repository. The Round 1 plan and its acceptance cases inform the new implementation.

## Round 2 implementation

The Round 2 build (submitted as `d8330d8` on 9 December 2026, 06:36 IST) combines work directed by Thanmay BD with three AI coding assistants:

- **Claude:** Drafted the Round 2 deterministic engine (`src/engine/**`), source-span contract (`src/engine/types.ts`), initial engine/labelled test suites, and conducted an adversarial review against ~85 edge inputs and the live Pages deployment. For the optional on-device AI, Claude reviewed the merge safety rules, wrote the clause answer key and locked evaluation sets 3 and 4, ran the scored evaluations, moved the ONNX Runtime files from the jsDelivr CDN to the site, and updated the Round 2 PDF and form answers. On 6 December Claude merged the visual mockup into the interface, then tested the interaction pass as an independent QA and judge and fixed what it found: mid-sentence line breaks splitting a requirement, a wrong online-shop exclusion, deadlines tied to named occasions, quote layout in the original request on phones, phone tab labels and AI download labels (QA notes kept in the team's coordination archive). Later on 6 December, from the guided-review handoff, Claude built the guided review (`src/ui/GuidedReview.tsx`, `src/ui/guide.ts`, the reducer views), the shared Gemini core with fallback and quote checks (`server/gemini-core.ts`), the Cloudflare Worker gateway (`worker/`), the browser client (`src/ai/cloud.ts`), the motion and 3D rules, and the teacher loop (`gates/teacher/`), with unit and browser tests for each. On 7 December Claude replaced the summary and editor-first flow with the single **Your brief** page and the simpler guide, made the on-device models load while typing and run on every review, added **Let AI decide**, **Copy as AI prompt** and Undo, and fixed engine defects found on the live site (duplicate exclusions, unrecognised galleries and price lists, mismatched asset and budget wording). In the final check Claude found and fixed three more: open points past the seven-question cap that never appeared, guided answers that overwrote facts the client had confirmed, and default answers that ignored the client's own words ("around 40k", "no 3D model") or claimed facts about the client.
- **Gemini / Antigravity:** Built the React application, Newsprint CSS design system, browser boundary utilities (`src/ui/**`, `src/styles/**`, `src/utils/**`), Three.js WebGL intro & 3D tour (now in `src/intro/`: `Intro.tsx`, `tour.ts`, `posterWall.ts`, `dotField.ts`), CI/deployment workflow, UI/Playwright E2E test suites, on-device AI layer (`src/ai/**`) and browser benchmark, independent engine audit fixes (Windows CRLF soft-wrap offset mapping, first-person attribution guards, commercial field-label handling, AI `wouldPromoteOldDecision` parity, 3-way NLI calibration, fresh Set 6/7/8/9 holdouts, and 20,000-message fuzz sweeps), and on 8–9 December hardened the mobile Calm 4-step editor layout, Proof Ledger height stability, 10s model/gateway auto-retry, multi-provider Worker failover across encrypted Gemini/Groq/OpenRouter primary+backup keys and Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`), request coalescing, and Step 2/3 manual-copy fallback (`702` Vitest tests, `137` Playwright E2E checks, and live production gate suites).
- **Codex:** Prepared the initial Round 2 coordination plan, independent build checks, lockfile inventory, and Round 1 PDF. On 6 December Codex implemented the interaction and motion pass (opening composer and example, offset-based quote tracing with quote-to-quote navigation, the 320 ms trace sweep, the empty-filter route back, and guards against superseded AI worker events) with its browser tests.
- **Thanmay BD:** Leads the solo entry, defined workflow rules and priorities, reviewed all decisions, and approves publication and submission.

The implementation carries forward workflow decisions and acceptance cases from Round 1. The archived December 3 prototype is excluded from the judged implementation. The review works in three layers. The first is deterministic rules with exact source spans, run in the browser. The second is the three on-device ONNX models (described below). The third, when the site's gateway is configured, is a multi-provider Cloudflare Worker AI gateway routing with primary/backup failover across **Google Gemini** (`gemini-3.5-flash-lite` and `gemini-flash-lite-latest`), **Groq** (`openai/gpt-oss-120b`), **OpenRouter** (`openrouter/free`), and **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`), which suggests requirements the rules missed and answers to open questions. All provider keys reside strictly as encrypted Worker secrets (`GEMINI_API_KEY`, `GEMINI_API_KEY_BACKUP`, `GROQ_API_KEY`, `GROQ_API_KEY_BACKUP`, `OPENROUTER_API_KEY`, `OPENROUTER_API_KEY_BACKUP`, `CLOUDFLARE_AI_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) — zero secrets reach the browser, and no account is required. Upstream free-tier providers may retain or log submitted prompts per their terms, so avoid pasting confidential secrets. AI suggestions are never auto-saved or auto-confirmed without a person choosing them. The on-device models run on every review: they start downloading public ONNX model files from Hugging Face while the person types, run in a Web Worker, and keep text inside the browser.

## Round 3 implementation (10 to 14 December 2026, `finals` and `main`)

### Timeline (IST)

Every date below can be checked in the git history, which is kept exactly as committed: no rebase, squash, amended pushed commit or force-push.

- **9 Dec 06:36:** Round 2 submitted with build `d8330d8` (later synced to the verified Round 3 build on `main` on 13 Dec after Cloudflare preview verification passed).
- **10 Dec 00:48:** Round 3 work began by sealing three fresh blind test sets (`e09c8b0`) before any Round 3 change, then recording the Round 2 baselines on them.
- **10 to 11 Dec:** the three improvements were built on separate branches (`finals-engine` and `finals-ui`, merged into `finals`): 71 commits between the Round 2 deadline (9 Dec 10:00) and the opening of the Round 3 window.
- **11 Dec 23:59:** the Round 3 window opened. Work from this point is listed by date in `CHANGELOG.md` under "Inside the Round 3 window".
- **12 Dec 00:15:** we asked the organisers whether work committed between the Round 2 deadline and the window opening counts. Their answer: the overall project and the commitments made are considered, and all work since the problem statement was shared on 3 Dec is part of the hackathon. For each improvement, [FINISHED_WORK.md](FINISHED_WORK.md) therefore shows what was built on 10 and 11 Dec and what was added inside the window.
- **13 Dec:** Phases 1–11 integrity, hostile-audit, end-to-end mutation-propagation hardening, and final zero-defect closure (`KF-04`, `KF-10`, `KF-15`, `KF-52`, `KF-60`, `UX-04`, `AI-MERGE-09`, `FE-04`/`FE-13`/`FE-16`, `ZD-RELOAD-04`, plus consolidation of redundant markdown files into `FINISHED_WORK.md`) landed on `main` and `finals`.
- **14 Dec:** Final UX/live-sync improvements (`Q14`, debounced `800ms` `#live=` auto-sync, version-grouped `LiveInbox`, 30 open questions up front), 12 Rigorous QA (`R01`–`R12`) & 25 Browser Findings closures (`683bd34` on `finals` and `main`), and final continuity/follow-up/handoff/mobile reflow hardening (`6723463` on `main`), followed by physical budget Android verification, signed-out two-browser live verification, deployment of Cloudflare Pages (`briefready-finals.pages.dev`) and Worker version `82596b71-6ad3-4f0e-a7e6-2a558b02e2ca`, and documentation reconciliation on `main`.

### Who did what

- **Claude (Anthropic), branch `finals-engine`:** the sealed blind sets, Round 2 baselines and scorers (`gates/finals/`); the reply-merge engine (`src/engine/reply.ts`, `src/engine/options.ts`, `src/engine/draft.ts`); the launch-vs-later classifier (`src/engine/phase.ts`, `src/engine/scope.ts`); the dependency rules (`src/engine/dependencies.ts`, expanded to 56 rules across `dependencies.ts`, `data-dependencies.ts`, and `production-dependencies.ts`; earlier Round 3 notes wrote 58) and on-device NLI for implied conflicts (`src/ai/dependency-nli.ts`); the Device check benchmark (`src/ai/bench.ts`); the 11 Dec judge pass (lettered replies, replies that fit each question, typed answers close to an option, keyboard access to the message preview, the build stamp in the Device check); and the Round 3 documentation.
- **Gemini / Antigravity, with Codex until 11 Dec, branch `finals-ui`:** the Round 3 interface (`ReplyPanel`, `ReplyReview`, the multi-document `ProofLedger`, the Launch vs Later views in `ChecklistPanel` and `BriefPanel`, `DeviceCheckPanel`, `ShareDesk`, `LiveClientView`, `LiveInbox`, `IntelligentEdits`, `SavedBriefsDrawer`, `ScopeHistory`, `PrintScopeSheet`, conditional `sessionStorage` persistence); the Cloudflare Pages preview (`https://briefready-finals.pages.dev/`) and `PublishedLink` Durable Object Worker; `scripts/phone-ram.ps1`; the `reply-merge`, `launch-later`, `device-check`, `live-replies`, `rigorous-qa`, `pdf25-and-judge-fixes`, and `hostile` browser suites; WCAG 2.1 AA contrast and `label-content-name-mismatch` fixes; and cross-model test set G2.
- **Gemini (web, without access to the code):** wrote cross-model test set G1.
- **Thanmay BD:** leads the solo entry, sets priorities, reviews every decision, completed the physical budget Android phone check and signed-out live verification, and owns the post-submission usability study and independent evaluation roadmap ([ROADMAP.md](ROADMAP.md)).

From 12 Dec the open work is split into one list for Claude and one list shared by Antigravity and Codex, one item per commit, merged into `finals` at fixed points after the full test run.

## Direct dependencies in the verified lockfile

| Use | Packages and resolved versions |
| --- | --- |
| Interface | `react` and `react-dom` 19.3.1; `three` 0.187.0 (opening poster wall & 3D tour) |
| Cloud AI refinement | Multi-provider Worker gateway (`server/gemini-core.ts` & `worker/`) supporting Gemini, Groq, OpenRouter, and Cloudflare Workers AI |
| On-device inference (every review) | `@huggingface/transformers` 4.3.2 and `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0 (the version Transformers.js pins; its WebAssembly runtime is served from the site) |
| Date parsing | `chrono-node` 2.10.3 |
| Locally served fonts | `@fontsource/libre-franklin`, `@fontsource/spectral` and `@fontsource/zilla-slab` 5.3.0 |
| Type checking | `typescript` 7.0.2, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 |
| Static build | `vite` 8.4.1 and `@vitejs/plugin-react` 6.3.1 |
| Unit and component tests | `vitest` 5.1.2, `jsdom` 31.0.1, `@testing-library/dom` 10.4.2, `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.14 |
| Browser tests & accessibility | `@playwright/test` 1.65.2, `@axe-core/playwright` 4.14.1 (`axe-core` 4.14.1) |

## Model files (downloaded while typing)

- [MiniLM L6 v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) routes clauses and shortlists clause pairs for implied conflicts.
- [DeBERTa v3 xsmall NLI](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) checks candidate requirements, exclusions and implied conflicts.
- [RoBERTa SQuAD 2](https://huggingface.co/onnx-community/roberta-base-squad2-ONNX) extracts source spans in the desktop profile. The compact profile uses only the first two models.

See [the lockfile](package-lock.json) for the complete dependency tree and [FINISHED_WORK.md](FINISHED_WORK.md) for consolidated test and verification records. The repository contains a GitHub Actions workflow for publishing the static bundle to GitHub Pages.
