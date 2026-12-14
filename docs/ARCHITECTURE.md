# BriefReady architecture and implementation

BriefReady is a static React and TypeScript web application paired with an optional Cloudflare Worker gateway (`briefready-gateway`). Reading and grounding of pasted client requests happen in the browser: deterministic TypeScript rules first, then three quantized on-device ONNX models in a Web Worker. When cloud refinement or live client links are used, requests go over HTTPS to BriefReady's Worker; without a configured gateway, the app works locally.

## System flow

```mermaid
flowchart LR
  Req["Client request"] --> Seg["Segmenter: lines, clauses, speakers, CRLF and emoji safe offsets"]
  Seg --> Rules["Rules engine: 12 decisions, hedges, exclusions, conflicts, dates, money, launch vs later"]
  Seg --> Dep["Dependency rules: 56 requires/excludes rules"]
  Rules --> Review["Grounded review: every Confirmed or Unclear item quotes exact offsets"]
  Dep --> Review
  Review --> Local["On-device AI worker: MiniLM routing, DeBERTa NLI, RoBERTa QA"]
  Local --> Guard["Merge guard: quotes must match, AI never confirms"]
  Cloud["Optional cloud gateway: Gemini, Groq, OpenRouter, Workers AI"] --> Guard
  Guard --> Draft["Editable draft: brief, checklist (Launch, Later, Not included), up to 30 questions"]
  Draft --> Msg["Client message or #live= link: numbered questions, lettered replies, sent record"]
  Reply["Client reply (Reply N or Durable Object submission)"] --> ReplyEngine["Reply engine or liveMerge: picks, answers, adds, removes, defers, unclear"]
  Msg --> ReplyEngine
  ReplyEngine --> Changes["Proposed changes or auto-applied open updates"]
  Changes -->|"person reviews, accepts or undoes"| Draft
  Draft -->|"Finish review + agreementKey check"| Exports["Exports: brief, AI prompt, Markdown, SPEC.md, Open in AI, print sheet"]
```

## Layers

| Layer | Code | What it does |
|---|---|---|
| Rules engine | `src/engine/` (`analyze.ts`, `segment.ts`, `interpret.ts`, `extract.ts`, `build.ts`, `lexicon.ts`, `agreement.ts`, `reviewIssues.ts`) | Pure TypeScript. Segments the request, extracts items, hedges, negations, exclusions, conflicts, GST/arithmetic checks, dates and money for 12 decisions, tracks substantive `agreementKey` changes for `Finish review` reopen checks, and builds the review. `verifyGrounding` checks every span against the source text. |
| Launch vs later | `src/engine/phase.ts`, `scope.ts` | Classes each item as Launch or Later from cues and headings; keeps manual `Move to later` and `Move to launch` overrides across re-checks and reloads; exports split Launch scope, Later (phase 2) and Not included. |
| Implied conflicts | `src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`, `src/ai/dependency-nli.ts` | 56 requires/excludes rules (`22` core + `19` data + `15` production) plus on-device NLI for paraphrases and optional grounded cloud conflict check. Output is always an Unclear tension with both quotes. |
| Draft and edits | `src/engine/draft.ts` | Editable fields, checklist and questions on top of the immutable review; hand edits are kept across re-checks. |
| Client message and options | `src/engine/options.ts`, `src/ui/changes.ts`, `src/ui/clientLink.ts` | Built-in lettered replies chosen by the question's form (plus custom options D–H); `recordSentQuestions` saves `sentQuestionIds` and `sentOptions` for up to 30 open questions. |
| Reply merge | `src/engine/reply.ts`, `reply-read.ts`, `invisible.ts` | Reads a pasted reply into proposed changes; `applyReply` applies only accepted ones and returns new conversation, review and draft (pure, so Undo keeps the old triple). |
| Exports & handoff | `src/engine/export.ts`, `src/utils/specExport.ts`, `src/utils/handoff.ts`, `src/ui/AiHandoffMenu.tsx`, `src/ui/PrintScopeSheet.tsx` | Brief, launch-only AI prompt, Markdown, `SPEC.md`, `Open in AI` (`ChatGPT`, `Claude`, `Gemini`, `Grok`), `ScopeHistory`, and printable `PrintScopeSheet`, carrying `These issues are not resolved` when open items remain. |
| On-device AI | `src/ai/client.ts` → `worker.ts` → `pipeline.ts` → `merge.ts` | Transformers.js with ONNX Runtime Web in a Web Worker ([MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), [DeBERTa-v3-xsmall NLI](https://huggingface.co/Xenova/nli-deberta-v3-xsmall), [RoBERTa-SQuAD2](https://huggingface.co/onnx-community/roberta-base-squad2-ONNX)). Compact profile (`<= 4 GB` RAM) keeps MiniLM and DeBERTa resident and verifies then releases RoBERTa (`verified-unloaded`); warm profile keeps all three loaded. Up to four threads where cross-origin isolated (`src/ai/threads.ts`), otherwise one. |
| Device check | `src/ai/bench.ts`, `src/ui/DeviceCheckPanel.tsx` | Fixed-workload benchmark; result JSON carries download bytes, load and request times, memory, output hash and build commit. |
| Cloud gateway & live sharing | `server/gemini-core.ts`, `server/refine.ts`, `server/liveShare.ts`, `worker/src/index.ts`, `worker/src/share.ts`, `worker/src/shareObject.ts` | Cloudflare Worker with 4-provider failover (Gemini primary/fallback, Groq, OpenRouter, Workers AI) and secrets (`POST /api/refine`), plus the `PublishedLink` SQLite Durable Object serving `#live=` cross-device client links (`POST /api/share`) with 14-day alarm expiry, origin isolation, separate owner/client tokens, and explicit `Stop sharing` revocation (`410`). |
| Interface & storage | `src/ui/`, `src/styles/`, `src/intro/` | React 19, Three.js opening intro, and CSS (`tokens.css`); guided `Your brief` (`Brief` → `What changed` → `Client questions` with browser Back/Forward history), full editor (`ProofLedger`, `Findings`, `BriefPanel`, `ChecklistPanel`), `ShareDesk`, `LiveClientView` (5s follow-up polling & reconfirmation), `LiveInbox` (version-grouped replies & `liveMerge.ts` auto-merge), `IntelligentEdits`, `Finish review` gate, `SavedBriefsDrawer` (`localStorage` up to 12 projects, 3-way multi-tab merge, 16 MB JSON backup/restore), tab-scoped `sessionStorage` draft recovery, and WhatsApp `.txt`/`.md`/`.eml` + PWA `share_target` import. |

## Decisions

**ADR-1: a reply is its own document, never appended to the request.** Each reply is stored as Reply N in a `Conversation`. Every change quotes offsets inside its own reply, so grounding stays exact and the original request never moves. `analyzeReply(conversation, review, draft, text)` returns proposed changes and unmatched text; nothing is dropped silently.

**ADR-2: the person applies; the engine proposes.** `applyReply` applies only the change ids the person ticked. Unclear changes default to unticked. A change that touches a hand-edited field follows the person's choice (`Keep my wording` by default, while pure AI guesses never block client replies). Applying is pure, so Undo restores the exact earlier state, and a duplicate paste applies nothing. Live `#live=` answers use `liveMerge.ts` to auto-apply clear answers only to unchanged open questions while routing conflicts, ambiguities, and stale versions to `LiveInbox`.

**ADR-3: a reply answers the message that was sent.** When the person copies the client message or shares a link, the draft records the question ids in order and the exact lettered options under each (`sentQuestionIds`, `sentOptions`, up to 30 open questions). A reply such as "1A, 2C" is read against that record, never against today's options, so editing a question later cannot change what an old reply meant. A draft recorded by the engine without the interface's options keeps the built-in options plus any custom ones. A draft saved before records existed falls back to the built-in options only for questions that were neither added nor edited, and never for a question whose options touch something the client ruled out, because the interface drops such an option and re-letters the rest; there, letters are not guessed. Each built-in option has a meaning (answer, needed at launch, later, not needed, pending, delegate, unsure, no fixed date or amount, alternatives) that decides the change it makes.

**ADR-4: launch and later are a property of items, not a second review.** Readiness still counts 12 launch decisions. Checklist items and brief values carry a phase; exports split them; a person's move is kept across re-checks and reloads.

**ADR-5: AI can add and warn, never confirm.** On-device and cloud findings keep their source quotes and stay Unclear or Suggested until a person chooses them. Implied conflicts from rules or NLI are always Unclear tensions. A cloud quote that does not match the request exactly is rejected on the server and again in the browser.

**ADR-7: more speed on phones from serving, not from new models.** ONNX Runtime Web can only run on several threads when the page is cross-origin isolated (COOP `same-origin`, COEP `require-corp`). The Cloudflare Pages build (`briefready-finals.pages.dev`) and the local dev and preview servers send those headers; GitHub Pages cannot, so the GitHub Pages build runs every model on one thread. The models, weights and answers are unchanged (same output hash), and every browser test runs under the headers. The Device check's Round 2 settings run on one thread so a phone compares both on the same build.

**ADR-6: evidence names its build.** `vite.config.ts` stamps the commit into the bundle (`-dirty` when tracked files had uncommitted changes). The Device check puts it in its result, so a phone measurement can be traced to the exact build.

## Privacy and security

- Rules and on-device models keep client text in the browser. Model files are public ONNX files downloaded from Hugging Face; the ONNX Runtime WebAssembly file is served from the site.
- With a gateway configured, cloud refinement defaults on (`"Cloud refinement on · What gets shared"`, toggleable off for local-only review) and sends only the current request, brief context, and open decisions to BriefReady's Worker over HTTPS; restored drafts and incoming replies stay local by default. Free-tier upstream providers may log prompts under their terms, which the app states beside the toggle and suggestions.
- Live sharing (`Copy interactive link` or sending an interactive link via WhatsApp, Gmail, or Email) stores only the client-facing published scope, questions, choices, and client replies in the `PublishedLink` Durable Object for up to 14 days from the latest publication (or until `Stop sharing` revokes and deletes the record, returning HTTP 410). Owner edits auto-sync over `800ms` debounce to the same `#live=` URL; original pasted request text, private notes, and draft history never leave the owner's browser via `/api/share`. Anyone holding a working `#live=` URL can view its published scope and submit answers without login.
- A strict Content Security Policy is written into the built page; the only extra origins allowed are the configured gateway and Hugging Face model CDNs.
- No accounts, no cookies, no analytics. The browser never holds an API key.

## Deployment

- `origin/main` auto-builds and publishes the static bundle to GitHub Pages (`https://thanmaybd-maker.github.io/briefready/`) via `.github/workflows/deploy.yml` on every push to `main`.
- The submitted Round 3 application (`6723463`) was verified on both Cloudflare Pages (`https://briefready-finals.pages.dev/`) and GitHub Pages (`67234636c549`). Cloudflare Pages is deployed via `scripts/deploy-pages-preview.mjs` (`_worker.js` adds COOP/COEP headers per ADR-7 and proxies the 26.86 MB ONNX Runtime WASM file from GitHub Pages because Pages caps single static files at 25 MiB; the script aborts if the built runtime file hash mismatches). Note that `origin/finals` (`683bd34`) and `briefready-finals.pages.dev` (`6723463`) are updated separately from documentation commits pushed to `main`.

## Performance

The rules engine reads a normalized copy and maps quotes back to the original text. The [large-paste tests](../FINISHED_WORK.md) include form fields separated by thousands of spaces. Rules analysis works without a download. The browser caches model files after the first download. Earlier measurements recorded 115.8 MB for the compact profile and 241.1 MB for the warm profile by observed content length (archived in [FINISHED_WORK.md](../FINISHED_WORK.md)).
