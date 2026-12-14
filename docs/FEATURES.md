# BriefReady: complete feature list

Every feature below is in the deployed Round 3 build (https://briefready-finals.pages.dev/). Each group names the tests that cover it; [FINISHED_WORK.md](../FINISHED_WORK.md) says how to run them and records the full test counts. Features added after Round 2 (`d8330d8` → `6723463`) are marked **(R3)**.

## 1. Paste a request and get a grounded review

- Paste one client message, email or chat thread (WhatsApp exports with names and times included), import a `.txt`, `.md`, or `.eml` file by picker or drag-and-drop **(R3)**, share text into the installed Android PWA (`share_target`) **(R3)**, or start from a worked example.
- One click (**Review request** or `Ctrl+Enter`) reads it in about a second, in the browser, with no account and no key.
- The request is mapped onto 12 scoping decisions: deliverable, pages, features, integrations, content, assets, platform, hosting, deadline, budget, acceptance and exclusions.
- Each decision is **Confirmed** (the client said it plainly), **Unclear** (hedged, conflicting, conditional, someone else's idea) or **Missing**.
- Every Confirmed or Unclear item quotes the client's exact words at checked character offsets; nothing is confirmed without a quote.
- WhatsApp export lines that are not the client's words ("This message was deleted", media placeholders, the encryption banner, missed calls, edited markers) are ignored, and chat timestamps never change a date **(R3, 12 Dec; `src/engine/__tests__/chat-notices.test.ts`)**.
- Hinglish and Indian commercial cues are read safely: negation after the item ("koi login nahi hona chahiye", "blog ki zaroorat nahi") rules it out, someone else's idea ("cousin ne bola") and "dekh lenge" stay Unclear, "abhi fix nahi" leaves a budget open, and GST qualifiers (`+ 18% GST`, `inclusive of GST`) plus milestone/tax minor-unit arithmetic are checked for mismatches **(R3; `src/engine/__tests__/hinglish-safety.test.ts`, `src/ui/rigorous-qa-fixes.test.tsx`)**.
- The reader handles hedges ("maybe", "if possible"), negations and exclusions ("no blog"), conflicts (two deadlines), dates (day-first, named occasions such as "before Diwali"), budgets (₹, Rs, lakh, k, European `€3.500,00`), lists, soft line wraps, CRLF, emoji and invisible characters.
- Pastes up to 50,000 characters are reviewed in one pass; longer pastes offer **Review trimmed text** recovery **(R3)**.

Tests: `src/engine/__tests__/labelled.test.ts`, `gate2.test.ts`, `engine5-patterns.test.ts`, `engine6-patterns.test.ts`, `engine7-patterns.test.ts`, `critic-audit.test.ts`, `context-accuracy.test.ts`, `list-items.test.ts`, `soft-wrap.test.ts`, `repair.test.ts`, `blind-set5-patterns.test.ts`, `r3-l9-patterns.test.ts`, `r3-l10-hedges.test.ts`, `motion.test.ts`; e2e `smoke.spec.ts`, `workflow.spec.ts`, `composer-upload.spec.ts`, `hostile.spec.ts`.

## 2. Your brief: the guided three steps

- **Your brief** opens on **Brief**, then **What changed**, then **Client questions**, synced with browser Back/Forward history (`useReviewHistory.ts`) and mobile-first ordering so review content appears above export controls **(R3)**.
- On a configured hosted build, **Cloud refinement on · What gets shared** defaults on for new reviews and can be toggled off at any time; restored drafts and incoming replies stay local by default, while local rules and on-device models start immediately and storage errors never revert an opt-out **(R3)**.
- Open points can be answered by hand (including independent answers on custom questions), or with **Let AI decide**. Every AI answer is labelled (for example "Chosen by Gemini, check it"), explains **Why chosen**, keeps proposed defaults separate from confirmed work in client previews and links, and can be undone.
- **Edit with AI** (`IntelligentEdits`) in Brief, Checklist, and **Also spotted** previews wording clarity, missing deposit questions, phase corrections, and grounded additions side-by-side (`Current` vs `Proposed`), with multi-select apply, cross-panel dismissal sync, and grouped Undo **(R3)**.
- **What changed** compares Original vs Updated request, renders centered 3-color **Launch, Later & Not Included** columns, shows `ScopeHistory`, and includes a ready-made mid-project scope reminder (**WhatsApp** / **Gmail** / copy) **(R3)**.
- Brief readiness separates the 12 scoping decisions from open client questions so progress never hits 100% while client questions remain open.

Tests: `src/ui/brief-page.test.tsx`, `src/ui/sunday-integrity.test.tsx`, `src/ui/outgoing-review.test.tsx`, `src/ui/december-ai.test.tsx`, `src/ui/independent-qa-fixes.test.tsx`, `src/ui/brief-continuity.test.ts`, `guide.test.ts`, `guide-flow.test.ts`, `decide.test.ts`, `decide-local-honest.test.ts`, `whyChosen.test.tsx`, `open-points.test.ts`, `useReadiness.test.ts`; e2e `guided-review.spec.ts`, `review-flow.spec.ts`, `readiness.spec.ts`, `sunday-baseline.spec.ts`, `brief-continuity.spec.ts`.

## 3. Trace every line to the client's words

- Click any brief line or finding to highlight the client's exact words in the original request, and click back (`returnLabel`).
- Quote-to-quote navigation, a short trace sweep, and a route back when a filter empties the list.
- Fresh-selection **Point to it** resets selection cleanly per finding without carrying stale offsets across fields, and resolves missing or unclear findings (`Add answer`, `Edit answer`) directly in place **(R3)**.
- After a reply is merged, quotes from each document are labelled `Request`, `Reply 1`, `Reply 2` **(R3)**.

Tests: `src/ui/components.test.tsx`, `src/ui/december-editor.test.tsx`; e2e `editor-interaction.spec.ts`, `workflow.spec.ts`, `reply-merge-real.spec.ts`.

## 4. Full editor

- Four steps: Brief, Checklist, Client questions, Findings, beside the proof ledger.
- Edit any brief field in your own words; a hand edit is never overwritten by a later review or reply unless you choose so, and dirty inline-edit `role="alertdialog"` guards prompt **Save changes & continue**, **Discard edit & continue**, or **Return to editing** before switching steps, exporting, or saving **(R3)**.
- Edit, add, remove and tick checklist items (with left/right completion strikethrough synced across Brief and Checklist); edit, add, reorder and drop client questions; add your own reply choices (D–H) under a question **(R3)**.

Tests: `src/ui/custom-wording-and-editor.test.tsx`, `src/ui/rigorous-qa-fixes.test.tsx`, `src/ui/december-editor.test.tsx`, `checklist-one-line.test.tsx`, `state.test.ts`, `exclusions-every-path.test.ts`, `mutation-propagation.test.tsx`; e2e `editor-calm.spec.ts`, `editor-flow-custom.spec.ts`, `rigorous-qa.spec.ts`, `layout.spec.ts`.

## 5. Ask the client & interactive live links

- Shows all open client questions up front (up to **30**, matching the shared link limit, with overflow held in reserve) **(R3)**.
- A message ready for WhatsApp, Gmail or email: numbered questions with lettered quick replies that fit each question, preselected for open items with a live outgoing preview so the client can answer "1A, 2C" **(R3: replies matched to the question's form)**.
- Unified `ShareDesk` near the top: **Copy message for the client**, **Copy interactive link**, and **WhatsApp**, **Gmail** (web compose), and **Email** (default app) menus offering **Copy questions** or **Interactive link (live data updates)** with verified logos and honest non-delivery notes **(R3)**.
- Live `#live=` links (`PublishedLink` SQLite Durable Object): automatic debounced `800ms` syncing on owner edits (`Synced live · vN`), 14-day TTL from the latest update, explicit **Stop sharing** revocation (HTTP 410), version-grouped `LiveInbox` (`Version 1`, `Version 2`, `Waiting for Version N`), 5-second client follow-up polling & same-tab scope confirmation (`LiveClientView`), client-side reconfirmation of changed questions while preserving unchanged answers, and offline `#client=` fixed-link fallback **(R3)**.
- The message records a versioned sent snapshot (`sentScopeId` and prior sends), asks which message was answered when an unmarked `1A` could match multiple sends, and supports 0-question Launch vs Phase 2 scope confirmation without inventing features **(R3)**.

Tests: `src/ui/changes.test.ts`, `src/ui/client-roundtrip.test.tsx`, `src/ui/liveMerge.test.ts`, `src/ui/ux-seven-fixes.test.tsx`, `src/ui/december-editor.test.tsx`, `src/ui/final-critic-hardening.test.tsx`, `src/engine/__tests__/reply-letters.test.ts`, `src/ui/forged-workflows.test.tsx`, `server/liveShare.test.ts`; e2e `reply-letters.spec.ts`, `forged-workflows.spec.ts`, `client-link.spec.ts`, `live-replies.spec.ts`, `live-follow-ups.spec.ts`, `send-a11y.spec.ts`.

## 6. Merge the client's reply (Improvement 1, R3)

- After copying the message, **Paste client reply** opens a reply box (or live replies flow straight into `LiveInbox` with an incoming-reply toast and focus jump).
- Pasted replies become a list of proposed changes: answers, additions, removals, moves to later, corrections and Unclear items, each quoting the reply exactly.
- Reads numbered answers, lettered picks ("1A, 2C", "3) b", "Q1: B", "2) B", "3A 45k"), multi-pick and comma-separated lines, option words copied back, free text, chat exports, yes/no to the question's item ("we don't need it"), and Hinglish phrases ("baad mein dekhenge", "budget 30k se zyada nahi").
- Hedges, conditions, other people's ideas, pending items ("logo not sent yet") and "quote first" are shown but not applied.
- Live link replies follow `src/ui/liveMerge.ts`: clear answers to unchanged open decisions apply automatically (passing strict calendar, positive budget, and noncommittal validation — blocking `31 February`, ambiguous `03/04/2027`, non-budget bare currencies, and `"I do not know"`), while ambiguous, stale, or conflicting answers stay in `Review required` for the owner.
- A numbered answer closes its question only when it answers it: a line about something else, or one that only agrees ("Sab theek hai, go ahead"), is shown as Unclear and the question stays open; "add a blog too, and skip UPI" becomes two scope changes; asking for something the request ruled out is shown as a change of that decision **(R3, 12 Dec; `src/engine/__tests__/reply-numbered-mismatch.test.ts`)**.
- Side-by-side review: Original request, Changes, Client reply, with the quote highlighted in both texts; on a phone each text opens in turn.
- Accept or reject each change; Unclear changes start unticked; nothing applies without a click.
- Hand-edited fields are kept unless you choose **Use client's answer** (**Keep my wording** is the default, while pure AI guesses never block client answers).
- Each sent question shows **Answered** or **Still open**; the next message asks only what is still open.
- Built-in **Try an example reply** generates a realistic reply from the questions sent, checked against the real reply engine **(R3)**.
- Several replies in a row, duplicate paste detection ("This reply is already merged"), and exact Undo.

Tests: `src/engine/__tests__/reply.test.ts`, `sample-reply.test.ts`, `reply-quality.test.ts`, `reply-critic.test.ts`, `reply-l8.test.ts`, `reply-l10.test.ts`, `reply-letters.test.ts`, `reply-nearcopy.test.ts`, `reply-edits.property.test.ts`, `usability-and-generalization.test.ts`, `contract-r3.test.ts`, `src/ai/__tests__/merge-replies.test.ts`, `src/ui/reply-merge.test.tsx`, `src/ui/brief-continuity.test.ts`; e2e `reply-merge.spec.ts`, `reply-merge-real.spec.ts`, `reply-letters.spec.ts`, `user-testing-session.spec.ts`, `hostile.spec.ts`.

## 7. Launch scope and later phases (Improvement 2, R3)

- Every requested item is classed as Launch or Later from the client's wording ("phase 2", "after launch", "next year", "if budget allows", `v2:`, `wishlist`, MoSCoW headings, markdown tables), with traps such as "no later than" and client handoffs left alone.
- Brief, checklist, **What changed**, client links, and every export show **Launch scope**, **Later (phase 2)** and **Not included**; later items never enter the launch checklist.
- **Move to later** and **Move to launch** on Brief and Checklist items persist across re-check and reload, automatically reopening or closing linked questions and updating `ScopeHistory` **(R3)**.

Tests: `src/engine/__tests__/phase.test.ts`, `export-phase.test.ts`, `contract-r3.test.ts`, `src/ui/launch-later.test.tsx`; e2e `launch-later.spec.ts`.

## 8. Private on-device AI and implied conflicts (Improvement 3, R3)

- Three ONNX models run in a Web Worker on the device, downloading while you type: MiniLM ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2)) routes clauses, DeBERTa-v3 ([nli-deberta-v3-xsmall](https://huggingface.co/Xenova/nli-deberta-v3-xsmall)) checks meaning, RoBERTa-SQuAD2 ([roberta-base-squad2-ONNX](https://huggingface.co/onnx-community/roberta-base-squad2-ONNX)) finds missing answers (compact profile `<= 4 GB` releases RoBERTa after self-test as `verified-unloaded`).
- The models add checks the rules missed, always with the source quote and never as Confirmed.
- **56 requires/excludes rules** (`22` in `src/engine/dependencies.ts`, `19` in `src/engine/data-dependencies.ts`, `15` in `src/engine/production-dependencies.ts`) catch implied conflicts (for example a personal dashboard with "no login"), and on-device NLI catches paraphrased ones; each is shown as Unclear with both quotes and one question **(R3)**.
- Every AI-rescued clause is filed under one of the 12 decisions; a close call says "Filed under X - check" **(R3)**.
- The models run on up to four threads where the site is cross-origin isolated (`https://briefready-finals.pages.dev/`); the GitHub Pages build runs on one thread because GitHub Pages does not send COOP/COEP headers **(R3)**.
- AI status shows what is loaded (`3/3` local + `>= 4/5` cloud readiness). A failed model or gateway check is retried every 10 seconds (respecting rate-limit hints); if the models cannot run, the rules review still completes.

Tests: `src/engine/__tests__/dependencies.test.ts`, `data-dependencies.test.ts`, `production-dependencies.test.ts`, `r3-l7-patterns.test.ts`, `ai-provenance.test.ts`, `src/ai/__tests__/dependency-nli.test.ts`, `merge.test.ts`, `pipeline-selftest.test.ts`, `context-pipeline.test.ts`, `stage3-qa.test.ts`, `local-decide.test.ts`, `local-decide-guards.test.ts`, `engine5-ai.test.ts`, `client-warmup.test.ts`, `src/ui/useLocalAi.test.ts`.

## 9. Device check (Improvement 3, R3)

- From AI status, **Run device check** measures this device with a fixed workload: model download size, cold and warm load, request times, memory and an output hash (the same hash as a laptop means the same answers).
- A Round 2 or Round 3 settings profile, Start cold (clears the model cache), a Wi-Fi notice before the 115.8 MB (compact) or 241.1 MB (warm) download, live progress, Download JSON and Cancel.
- The result names the exact build it ran on (`briefready-production@<commit>`), the threads the models used and whether the page was cross-origin isolated, and copies as JSON or a short summary. Round 2 settings run on one thread, as the Round 2 site had to.
- `scripts/phone-ram.ps1` reads Chrome's memory on an Android phone over USB.

Tests: `src/ai/__tests__/bench-contract.test.ts`, `src/ai/__tests__/bench-threads.test.ts`, `src/ui/device-check.test.tsx`; e2e `device-check.spec.ts`, `isolation.spec.ts`.

## 10. Cloud AI gateway & live client links (optional)

- **Let AI decide**, default-on hosted cloud refinement (`"Cloud refinement on · What gets shared"`, keeping restored drafts & incoming replies local by default), and intelligent edit suggestions (`IntelligentEdits`) use the `briefready-gateway` Cloudflare Worker (`POST /api/refine`); the browser never sees an API key.
- `POST /api/share` stores the published title, scope, proposals, questions, choices and client replies in the `PublishedLink` SQLite Durable Object. The link expires 14 days after the latest publication and can be revoked with **Stop sharing**. This endpoint omits the raw request, private notes and draft history. Cloud refinement sends the current request separately when enabled.
- Failover across Gemini (primary + fallback), Groq, OpenRouter and Cloudflare Workers AI, with backup keys, origin allowlist and request coalescing.
- Any quote or conflict pair (`quoteA`, `quoteB`, dismissed individually) in an AI suggestion must match the request exactly, checked on the server and in the browser; nothing is confirmed without the person.
- Without a gateway the app works locally with rules + on-device AI + copy/paste fallback.

Tests: `server/gemini-core.test.ts`, `ai-chain.test.ts`, `policy-chain.test.ts`, `readiness.test.ts`, `refine.test.ts`, `liveShare.test.ts`, `worker-gateway.test.ts`, `src/ai/cloud.test.ts`, `src/ui/december-ai.test.tsx`, `src/ai/__tests__/browserAi.test.ts`, `src/ai/__tests__/cloud-readiness-timeout.test.ts`; e2e `live-replies.spec.ts`, `live-follow-ups.spec.ts`, `hostile.spec.ts` (cloud 429 and offline).

## 11. Hand it over

- Final exports (`Copy brief`, `Copy as AI prompt`, `Open in AI`, `Print / Save PDF`, `Download .md`) unlock on explicit **Finish review** (or **Finish review & choose AI**) right in Step 3 or **Your brief**, and carry `These issues are not resolved` into every output; `agreementKey` reopens review automatically only for substantive agreement changes (budget, deadline, deliverable, launch scope) while spelling/wording fixes keep exports unlocked **(R3; `src/engine/agreement.ts`, `src/ui/december-finish.test.tsx`)**.
- Copy brief, Copy as AI prompt (build only the launch scope), Copy message for the client, Markdown download, with a manual-copy box when the clipboard is blocked.
- Open the brief in ChatGPT, Claude, Gemini or Grok (with verified brand icons) as a standard prompt or coding-agent `SPEC.md` **(R3)**.
- Print or save a Scope Sign-Off Sheet (marking pre-finish browser prints as drafts) **(R3)**.

Tests: `src/engine/__tests__/export-phase.test.ts`, `src/ui/december-finish.test.tsx`, `src/ui/forged-workflows.test.tsx`, `src/utils/utils.test.ts`; e2e `workflow.spec.ts`, `forged-workflows.spec.ts`, `launch-later.spec.ts`, `live-replies.spec.ts`, `live-follow-ups.spec.ts`.

## 12. Holds up without you

- The session survives a reload; tab-only draft recovery offers explicit Resume / Discard without exposing previous client text on opening, and stale edits pause exports, print, share and Simple view transitions until re-reviewed **(R3)**.
- Saved briefs drawer (`MAX_SAVED_BRIEFS = 12`) preserves distinct projects even with identical input via `projectId`, detects concurrent multi-tab edits with 3-way merge (`SYNC_MERGED_DRAFT`) and field conflict UI, prevents silent eviction at capacity, offers **Undo delete**, and exports/restores 16 MB JSON backups **(R3)**; WhatsApp `.txt`, `.md`, and `.eml` exports import via picker or drag-and-drop **(R3)**.
- `ScopeHistory` timeline of what changed and why **(R3)**; if something fails or a chunk reloads, the error boundary preserves saved drafts so they can be copied **(R3)**.
- Share text into the app from a phone (PWA `share_target`) even when another draft is active **(R3)**.
- Empty input (including the `UX-04` empty-requirements notice banner with `"Update request text"`), whitespace, emoji only, HTML or script text, right-to-left text, storage denial, aborted WASM/ONNX downloads, stale delayed cloud responses, a reply before a request, an empty reply, double clicks, Undo twice, reload mid-merge, offline, a failed model download and a busy cloud all end in a clear state.
- Keyboard-only use, visible focus, 44 px touch targets, 320–1440 px reflow (including 150% text-size and mobile overlay checks), reduced motion, and 0 axe violations on the screens tested.

Tests: `src/ui/state.test.ts`, `src/ui/saved-briefs.test.tsx`, `src/ui/sunday-integrity.test.tsx`, `src/ui/audit-closure-ui.test.tsx`, `src/ui/rigorous-qa-fixes.test.tsx`, `src/engine/__tests__/audit-closure.test.ts`, `src/utils/utils.test.ts`, `src/ui/forged-workflows.test.tsx`; e2e `hostile.spec.ts`, `sunday-baseline.spec.ts`, `workflow.spec.ts`, `forged-workflows.spec.ts`, `saved-briefs.spec.ts`, `composer-upload.spec.ts`, `layout.spec.ts`, `mobile-panels.spec.ts`, `send-a11y.spec.ts`, `motion.spec.ts`.

## 13. Opening and tour

- An interactive Three.js poster wall and a four-scene tour play while the models warm up, with skip, replay, touch swipe, `webglcontextlost` fallback, and a 2D or reduced-motion fallback.

Tests: `src/intro/intro.test.ts`, `src/intro/glyphs.test.ts`, `src/utils/motion.test.ts`; e2e `intro.spec.ts`, `opening.spec.ts`, `motion.spec.ts`.
