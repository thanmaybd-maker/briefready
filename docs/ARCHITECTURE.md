# BriefReady architecture and implementation

BriefReady is a static web app. All reading of client text happens in the browser: deterministic rules first, then three on-device ONNX models in a Web Worker. An optional Cloudflare Worker gateway adds cloud AI suggestions; the app works fully without it.

## System flow

```mermaid
flowchart LR
  Req["Client request"] --> Seg["Segmenter: lines, clauses, speakers, CRLF and emoji safe offsets"]
  Seg --> Rules["Rules engine: 12 decisions, hedges, exclusions, conflicts, dates, money, launch vs later"]
  Seg --> Dep["Dependency rules: 58 requires/excludes rules"]
  Rules --> Review["Grounded review: every Confirmed or Unclear item quotes exact offsets"]
  Dep --> Review
  Review --> Local["On-device AI worker: MiniLM routing, DeBERTa NLI, RoBERTa QA"]
  Local --> Guard["Merge guard: quotes must match, AI never confirms"]
  Cloud["Optional cloud gateway: Gemini, Groq, OpenRouter, Workers AI"] --> Guard
  Guard --> Draft["Editable draft: brief, checklist (Launch / Later / Not included), questions"]
  Draft --> Msg["Client message: numbered questions, lettered replies, sent record"]
  Reply["Client reply (its own document)"] --> ReplyEngine["Reply engine: picks, answers, adds, removes, defers, unclear"]
  Msg --> ReplyEngine
  ReplyEngine --> Changes["Proposed changes, each quoting the reply"]
  Changes -->|"person ticks and applies"| Draft
  Draft --> Exports["Exports: brief, AI prompt, Markdown, SPEC.md, print sheet"]
```

## Layers

| Layer | Code | What it does |
|---|---|---|
| Rules engine | `src/engine/` (`analyze.ts`, `segment.ts`, `interpret.ts`, `extract.ts`, `build.ts`, `lexicon.ts`) | Pure TypeScript. Segments the request, extracts items, hedges, negations, exclusions, conflicts, dates and money for 12 decisions, and builds the review. `verifyGrounding` checks every span against the source text. |
| Launch vs later | `src/engine/phase.ts`, `scope.ts` | Classes each item as Launch or Later from cues and headings; exports split Launch scope, Later (phase 2) and Not included. |
| Implied conflicts | `src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`, `src/ai/dependency-nli.ts` | 58 requires/excludes rules; on-device NLI for paraphrases (plus optional grounded cloud conflict check). Output is always an Unclear tension with both quotes. |
| Draft and edits | `src/engine/draft.ts` | Editable fields, checklist and questions on top of the immutable review; hand edits are kept across re-checks. |
| Client message and options | `src/engine/options.ts`, `src/ui/changes.ts` | Built-in lettered replies chosen by the question's form; `recordSentQuestions` saves the question ids and the exact options sent. |
| Reply merge | `src/engine/reply.ts`, `reply-read.ts`, `invisible.ts` | Reads a reply into proposed changes; `applyReply` applies only accepted ones and returns new conversation, review and draft (pure, so Undo keeps the old triple). |
| Exports | `src/engine/export.ts`, `src/utils/specExport.ts` | Brief, checklist and message in Markdown, plain text and AI-prompt form; SPEC.md. |
| On-device AI | `src/ai/client.ts` → `worker.ts` → `pipeline.ts` → `merge.ts` | Transformers.js with ONNX Runtime Web in a Web Worker. Compact profile (phones, 4 GB or less) loads two models, warm profile three. Up to four threads where the page is cross-origin isolated (`src/ai/threads.ts`), otherwise one. |
| Device check | `src/ai/bench.ts`, `src/ui/DeviceCheckPanel.tsx` | Fixed-workload benchmark; result JSON carries download bytes, load and request times, memory, output hash and build commit. |
| Cloud gateway & live sharing | `server/gemini-core.ts`, `server/refine.ts`, `server/liveShare.ts`, `worker/` | Cloudflare Worker with provider failover and secrets (`POST /api/refine`), plus the `PublishedLink` SQLite Durable Object (`worker/src/shareObject.ts`, `worker/src/share.ts`) serving `#live=` cross-device client links (`POST /api/share`) with 14-day alarm expiry, origin isolation, separate owner/client tokens, and explicit revocation. |
| Interface | `src/ui/`, `src/styles/` | React 19 and plain CSS; guided Your brief, full editor (`ProofLedger`, `Findings`, `BriefPanel`, `ChecklistPanel`), `ShareDesk` text/link sharing, `LiveClientView`, `IntelligentEdits`, `Finish review` gate with `IssueSummary`, reply review, device check. Session state in `sessionStorage` and saved projects in `localStorage`. |

## Decisions

**ADR-1: a reply is its own document, never appended to the request.** Each reply is stored as Reply N in a `Conversation`. Every change quotes offsets inside its own reply, so grounding stays exact and the original request never moves. `analyzeReply(conversation, review, draft, text)` returns proposed changes and unmatched text; nothing is dropped silently.

**ADR-2: the person applies; the engine proposes.** `applyReply` applies only the change ids the person ticked. Unclear changes default to unticked. A change that touches a hand-edited field follows the person's choice (Keep my wording by default). Applying is pure, so Undo restores the exact earlier state, and a duplicate paste applies nothing.

**ADR-3: a reply answers the message that was sent.** When the person copies the client message, the draft records the question ids in order and the exact lettered options under each (`sentQuestionIds`, `sentOptions`). A reply such as "1A, 2C" is read against that record, never against today's options, so editing a question later cannot change what an old reply meant. A draft recorded by the engine without the interface's options keeps the built-in options plus any custom ones. A draft saved before records existed falls back to the built-in options only for questions that were neither added nor edited, and never for a question whose options touch something the client ruled out, because the interface drops such an option and re-letters the rest; there, letters are not guessed. Each built-in option has a meaning (answer, needed at launch, later, not needed, pending, delegate, unsure, no fixed date or amount, alternatives) that decides the change it makes.

**ADR-4: launch and later are a property of items, not a second review.** Readiness still counts 12 launch decisions. Checklist items and brief values carry a phase; exports split them; a person's move is kept across re-checks and reloads.

**ADR-5: AI can add and warn, never confirm.** On-device and cloud findings keep their source quotes and stay Unclear or Suggested until a person chooses them. Implied conflicts from rules or NLI are always Unclear tensions. A cloud quote that does not match the request exactly is rejected on the server and again in the browser.

**ADR-7: more speed on phones from serving, not from new models.** ONNX Runtime Web can only run on several threads when the page is cross-origin isolated (COOP `same-origin`, COEP `require-corp`). The Round 3 preview and the local dev and preview servers send those headers; GitHub Pages cannot, so the Round 2 site ran every model on one thread. The models, weights and answers are unchanged (same output hash), and every browser test runs under the headers. The Device check's Round 2 settings run on one thread so a phone compares both on the same build.

**ADR-6: evidence names its build.** `vite.config.ts` stamps the commit into the bundle (`-dirty` when tracked files had uncommitted changes). The Device check puts it in its result, so a phone measurement can be traced to the exact build.

## Privacy and security

- Rules and on-device models keep client text in the browser. Model files are public ONNX files downloaded from Hugging Face; the ONNX Runtime WebAssembly file is served from the site.
- With a gateway configured, cloud refinement defaults on (`"Cloud refinement on · What gets shared"`, toggleable off for local-only review) and sends only the current request and open-decision context to BriefReady's Worker over HTTPS; restored drafts and incoming replies stay local by default. Free-tier upstream providers may log prompts under their terms, which the app says.
- Live sharing (`Create live link` / `Update shared link`) stores only the client-facing published scope, questions, choices, and client replies in the `PublishedLink` Durable Object for up to 14 days from the latest publication (or until `Stop sharing` revokes and deletes the record); original pasted request text, private notes, and draft history never leave the owner's browser via `/api/share`.
- A strict Content Security Policy is written into the built page; the only extra origin allowed is the configured gateway.
- No accounts, no cookies, no analytics. The browser never holds an API key.

## Deployment

- `main` builds to GitHub Pages through `.github/workflows/deploy.yml` (synced to the verified Round 3 release).
- The Round 3 build (`finals`) is on Cloudflare Pages (`briefready-finals.pages.dev`) through `scripts/deploy-pages-preview.mjs`. Its `_worker.js` adds the cross-origin isolation headers to every response (ADR-7); `BRIEFREADY_PAGES_BRANCH` deploys a trial to another branch alias. Pages caps one file at 25 MiB and the ONNX Runtime WebAssembly file is 26.9 MB, so the script serves that one file through a small `_worker.js` from the identical file on GitHub Pages; the script stops if the build's runtime file is not that exact file.

## Performance

The rules engine reads a normalized copy and maps quotes back to the original text. The [large-paste tests](../FINISHED_WORK.md) include form fields separated by thousands of spaces. Rules analysis works without a download. The browser caches model files after the first download. Earlier measurements recorded 115.8 MB for the compact profile and 241.1 MB for the warm profile by observed content length (archived in [FINISHED_WORK.md](../FINISHED_WORK.md)).
