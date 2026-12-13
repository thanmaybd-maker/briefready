# BriefReady: complete feature list

Every feature below is in the live Round 3 build (https://briefready-finals.pages.dev/). Each group names the tests that cover it; [FINISHED_WORK.md](../FINISHED_WORK.md) says how to run them and records the full test counts. Features added after Round 2 are marked **(R3)**.

## 1. Paste a request and get a grounded review

- Paste one client message, email or chat thread (WhatsApp exports with names and times included), or start from a worked example.
- One click (**Review request**) reads it in about a second, in the browser, with no account and no key.
- The request is mapped onto 12 scoping decisions: deliverable, pages, features, integrations, content, assets, platform, hosting, deadline, budget, acceptance and exclusions.
- Each decision is **Confirmed** (the client said it plainly), **Unclear** (hedged, conflicting, conditional, someone else's idea) or **Missing**.
- Every Confirmed or Unclear item quotes the client's exact words at checked character offsets; nothing is confirmed without a quote.
- WhatsApp export lines that are not the client's words ("This message was deleted", media placeholders, the encryption banner, missed calls, edited markers) are ignored, and chat timestamps never change a date **(R3, 12 Dec; `src/engine/__tests__/chat-notices.test.ts`)**.
- Hinglish is read safely: negation after the item ("koi login nahi hona chahiye", "blog ki zaroorat nahi") rules it out, someone else's idea ("cousin ne bola") and "dekh lenge" stay Unclear, and "abhi fix nahi" leaves a budget open **(R3, 12 Dec; `src/engine/__tests__/hinglish-safety.test.ts`)**.
- The reader handles hedges ("maybe", "if possible"), negations and exclusions ("no blog"), conflicts (two deadlines), dates (day-first, named occasions such as "before Diwali"), budgets (₹, Rs, lakh, k), lists, soft line wraps, CRLF, emoji and invisible characters.
- Pastes up to 50,000 characters are reviewed in one pass; longer pastes ask to trim.

Tests: `src/engine/__tests__/labelled.test.ts`, `gate2.test.ts`, `engine5-patterns.test.ts`, `engine6-patterns.test.ts`, `engine7-patterns.test.ts`, `critic-audit.test.ts`, `context-accuracy.test.ts`, `list-items.test.ts`, `soft-wrap.test.ts`, `repair.test.ts`, `blind-set5-patterns.test.ts`, `r3-l9-patterns.test.ts`, `r3-l10-hedges.test.ts`, `motion.test.ts`; e2e `smoke.spec.ts`, `workflow.spec.ts`, `hostile.spec.ts`.

## 2. Your brief: the guided three steps

- **Your brief** opens on Brief, then **What changed**, then **Client questions**, with one highlighted way forward at each step; on phones all three step labels stay visible and review content appears above export controls **(R3)**.
- A per-brief **Allow cloud AI checks for this brief** toggle controls optional cloud checks; local rules and on-device models start immediately while synthetic readiness checks run independently **(R3)**.
- Open points can be answered by hand (including independent answers on custom questions), or with **Let AI decide**. Every AI answer is labelled (for example "Chosen by Gemini, check it"), explains **Why chosen**, and can be undone.
- Anything the review spotted outside the 12 decisions is listed under **Also spotted**.
- Brief readiness separates the 12 scoping decisions from the 7-question message limit so progress never hits 100% while client questions remain open.

Tests: `src/ui/brief-page.test.tsx`, `src/ui/sunday-integrity.test.tsx`, `src/ui/outgoing-review.test.tsx`, `guide.test.ts`, `guide-flow.test.ts`, `decide.test.ts`, `decide-local-honest.test.ts`, `whyChosen.test.tsx`, `open-points.test.ts`, `useReadiness.test.ts`; e2e `guided-review.spec.ts`, `review-flow.spec.ts`, `readiness.spec.ts`, `sunday-baseline.spec.ts`.

## 3. Trace every line to the client's words

- Click any brief line or finding to highlight the client's exact words in the original request, and click back.
- Quote-to-quote navigation, a short trace sweep, and a route back when a filter empties the list.
- After a reply is merged, quotes from each document are labelled Request, Reply 1, Reply 2 **(R3)**.

Tests: `src/ui/components.test.tsx`; e2e `editor-interaction.spec.ts`, `workflow.spec.ts`, `reply-merge-real.spec.ts`.

## 4. Full editor

- Four steps: Brief, Checklist, Client questions, Findings, beside the proof ledger.
- Edit any brief field in your own words; a hand edit is never overwritten by a later review or reply unless you choose so.
- Edit, add, remove and tick checklist items; edit, add, reorder and drop client questions; add your own reply choices (D, E...) under a question.

Tests: `src/ui/custom-wording-and-editor.test.tsx`, `checklist-one-line.test.tsx`, `state.test.ts`, `exclusions-every-path.test.ts`; e2e `editor-calm.spec.ts`, `editor-flow-custom.spec.ts`, `layout.spec.ts`.

## 5. Ask the client

- Up to seven client questions, ranked by priority, each citing the client's own wording.
- A message ready for WhatsApp, Gmail or email: numbered questions with lettered quick replies that fit each question, preselected for open items with a live outgoing preview so the client can answer "1A, 2C" **(R3: replies matched to the question's form)**.
- Send the questions straight to WhatsApp, Gmail (web compose), or Email (default mail app), or share a live `#live=` link (`PublishedLink` Durable Object, 14-day TTL, controlled **Update shared link**, explicit **Stop sharing**, offline fixed-link `#client=` / manual copy fallback) **(R3)**.
- Unified `ShareDesk` controls near the top (`Questions as text` vs. `Interactive link`) with verified official logos and honest non-delivery notes **(25-check update)**.
- The message records a versioned sent snapshot (`sentScopeId` and prior sends), asks which message was answered when an unmarked `1A` could match multiple sends, and supports 0-question Launch vs Phase 2 scope confirmation without inventing features **(R3)**.

Tests: `src/ui/changes.test.ts`, `src/ui/client-roundtrip.test.tsx`, `src/ui/liveMerge.test.ts`, `src/ui/december-editor.test.tsx`, `src/ui/final-critic-hardening.test.tsx`, `src/engine/__tests__/reply-letters.test.ts`, `src/ui/forged-workflows.test.tsx`; e2e `reply-letters.spec.ts`, `forged-workflows.spec.ts`, `client-link.spec.ts`, `live-replies.spec.ts`, `send-a11y.spec.ts`.

## 6. Merge the client's reply (Improvement 1, R3)

- After copying the message, **Paste client reply** opens a reply box.
- The reply becomes a list of proposed changes: answers, additions, removals, moves to later, corrections and Unclear items, each quoting the reply exactly.
- Reads numbered answers, lettered picks ("1A, 2C", "3) b", "Q1: B", "3A 45k"), option words copied back, free text, chat exports, yes/no to the question's item ("we don't need it"), and Hinglish phrases ("baad mein dekhenge").
- Hedges, conditions, other people's ideas, pending items ("logo not sent yet") and "quote first" are shown but not applied.
- A numbered answer closes its question only when it answers it: a line about something else, or one that only agrees ("Sab theek hai, go ahead"), is shown as Unclear and the question stays open; "add a blog too, and skip UPI" becomes two scope changes; asking for something the request ruled out is shown as a change of that decision **(R3, 12 Dec; `src/engine/__tests__/reply-numbered-mismatch.test.ts`)**.
- Side-by-side review: Original request, Changes, Client reply, with the quote highlighted in both texts; on a phone each text opens in turn.
- Accept or reject each change; Unclear changes start unticked; nothing applies without a click.
- Hand-edited fields are kept unless you choose **Use client's answer** (**Keep my wording** is the default).
- Each sent question shows **Answered** or **Still open**; the next message asks only what is still open.
- No client at hand? An example reply built from the questions that were sent merges cleanly and leaves some questions open **(R3)**.
- Several replies in a row, duplicate paste detection ("This reply is already merged"), and exact Undo.

Tests: `src/engine/__tests__/reply.test.ts`, `sample-reply.test.ts`, `reply-quality.test.ts`, `reply-critic.test.ts`, `reply-l8.test.ts`, `reply-l10.test.ts`, `reply-letters.test.ts`, `reply-nearcopy.test.ts`, `reply-edits.property.test.ts`, `usability-and-generalization.test.ts`, `contract-r3.test.ts`, `src/ai/__tests__/merge-replies.test.ts`, `src/ui/reply-merge.test.tsx`; e2e `reply-merge.spec.ts`, `reply-merge-real.spec.ts`, `reply-letters.spec.ts`, `user-testing-session.spec.ts`, `hostile.spec.ts`.

## 7. Launch scope and later phases (Improvement 2, R3)

- Every requested item is classed as Launch or Later from the client's wording ("phase 2", "after launch", "next year", "if budget allows"), with traps such as "no later than" left alone.
- Brief, checklist and every export show **Launch scope**, **Later (phase 2)** and **Not included**; later items never enter the launch checklist.
- **Move to later** and **Move to launch** on any checklist item; the move survives a re-check and a reload.

Tests: `src/engine/__tests__/phase.test.ts`, `export-phase.test.ts`, `contract-r3.test.ts`, `src/ui/launch-later.test.tsx`; e2e `launch-later.spec.ts`.

## 8. Private on-device AI and implied conflicts (Improvement 3, R3)

- Three ONNX models run in a Web Worker on the device, downloading while you type: MiniLM routes clauses, DeBERTa-v3 checks meaning, RoBERTa-SQuAD2 finds missing answers (phones use the first two).
- The models add checks the rules missed, always with the source quote and never as Confirmed.
- **58 requires/excludes rules** (`src/engine/dependencies.ts`, `src/engine/data-dependencies.ts`, `src/engine/production-dependencies.ts`) catch implied conflicts (for example a personal dashboard with "no login"), and on-device NLI catches paraphrased ones; each is shown as Unclear with both quotes and one question **(R3)**.
- Every AI-rescued clause is filed under one of the 12 decisions; a close call says "Filed under X - check" **(R3)**.
- The models run on up to four threads where the site is cross-origin isolated, as the Round 3 site is; the Round 2 site on GitHub Pages could only use one **(R3)**.
- AI status shows what is loaded. A failed model or gateway check is retried every 10 seconds, up to six times (15 seconds after a rate limit); if the models cannot run, the rules review still completes.

Tests: `src/engine/__tests__/dependencies.test.ts`, `r3-l7-patterns.test.ts`, `ai-provenance.test.ts`, `src/ai/__tests__/dependency-nli.test.ts`, `merge.test.ts`, `pipeline-selftest.test.ts`, `context-pipeline.test.ts`, `stage3-qa.test.ts`, `local-decide.test.ts`, `local-decide-guards.test.ts`, `engine5-ai.test.ts`, `client-warmup.test.ts`, `src/ui/useLocalAi.test.ts`.

## 9. Device check (Improvement 3, R3)

- From AI status, **Run device check** measures this device with a fixed workload: model download size, cold and warm load, request times, memory and an output hash (the same hash as a laptop means the same answers).
- A Round 2 or Round 3 settings profile, Start cold (clears the model cache), a Wi-Fi notice before the 115.8 MB (compact) or 241.1 MB (warm) download, live progress, Download JSON and Cancel.
- The result names the exact build it ran on (`briefready-production@<commit>`), the threads the models used and whether the page was cross-origin isolated, and copies as JSON or a short summary. Round 2 settings run on one thread, as the Round 2 site had to.
- `scripts/phone-ram.ps1` reads Chrome's memory on an Android phone over USB.

Tests: `src/ai/__tests__/bench-contract.test.ts`, `src/ai/__tests__/bench-threads.test.ts`, `src/ui/device-check.test.tsx`; e2e `device-check.spec.ts`, `isolation.spec.ts`.

## 10. Cloud AI gateway & live client links (optional)

- **Let AI decide**, default-on cloud refinement (`"Cloud refinement on · What gets shared"`, keeping restored drafts & incoming replies local by default), and intelligent edit suggestions (`IntelligentEdits`) use the `briefready-gateway` Cloudflare Worker (`POST /api/refine`); the browser never sees an API key.
- `POST /api/share` stores only published client-facing scope, questions, choices, and client replies in the `PublishedLink` SQLite Durable Object (`14`-day alarm TTL, origin-isolated, revocable via `Stop sharing`). Private request text, notes, and draft history never leave the browser.
- Failover across Gemini (primary + fallback), Groq, OpenRouter and Cloudflare Workers AI, with backup keys, origin allowlist and request coalescing.
- Any quote or conflict pair (`quoteA`, `quoteB`, dismissed individually) in an AI suggestion must match the request exactly, checked on the server and in the browser; nothing is confirmed without the person.
- Without a gateway the app works locally with rules + on-device AI + copy/paste fallback.

Tests: `server/gemini-core.test.ts`, `ai-chain.test.ts`, `policy-chain.test.ts`, `readiness.test.ts`, `refine.test.ts`, `liveShare.test.ts`, `worker-gateway.test.ts`, `src/ai/cloud.test.ts`, `src/ui/december-ai.test.tsx`, `src/ai/__tests__/browserAi.test.ts`, `src/ai/__tests__/cloud-readiness-timeout.test.ts`; e2e `live-replies.spec.ts`, `hostile.spec.ts` (cloud 429 and offline).

## 11. Hand it over

- Final exports (`Copy brief`, `Copy as AI prompt`, `Open in AI`, `Print / Save PDF`) unlock on explicit **Finish review** and carry `These issues are not resolved` into every output; significant agreement edits reopen review while wording fixes keep finished exports unlocked (`src/ui/december-finish.test.tsx`).
- Copy brief, Copy as AI prompt (build only the launch scope), Copy message for the client, Markdown download, with a manual-copy box when the clipboard is blocked.
- Open the brief in ChatGPT, Claude, Gemini or Grok (with verified brand icons), or download SPEC.md for a coding agent **(R3)**.
- Print or save a Scope Sign-Off Sheet (marking pre-finish browser prints as drafts) **(R3)**.

Tests: `src/engine/__tests__/export-phase.test.ts`, `src/ui/december-finish.test.tsx`, `src/ui/forged-workflows.test.tsx`, `src/utils/utils.test.ts`; e2e `workflow.spec.ts`, `forged-workflows.spec.ts`, `launch-later.spec.ts`, `live-replies.spec.ts`.

## 12. Holds up without you

- The session survives a reload; tab-only draft recovery offers explicit Resume / Discard without exposing previous client text on opening, and stale edits pause every export, print, share and Simple view transition until re-reviewed **(R3)**.
- Saved briefs drawer preserves distinct projects even with identical input via `projectId` and exports/restores JSON backups cleanly **(R3)**; WhatsApp `.txt` chat exports import via picker or drag-and-drop **(R3)**.
- Scope history of what changed and why **(R3)**; if something fails or a chunk reloads, the error boundary preserves saved drafts so they can be copied **(R3)**.
- Share text into the app from a phone (PWA share target) even when another draft is active **(R3)**.
- Empty input (including the `UX-04` empty-requirements notice banner with `"Update request text"`), whitespace, emoji only, HTML or script text, right-to-left text, storage denial, aborted WASM/ONNX downloads, stale delayed cloud responses, a reply before a request, an empty reply, double clicks, Undo twice, reload mid-merge, offline, a failed model download and a busy cloud all end in a clear state.
- Keyboard-only use, visible focus, 44 px touch targets, 320–1440 px reflow, reduced motion, and 0 axe violations on the screens tested.

Tests: `src/ui/state.test.ts`, `src/ui/saved-briefs.test.tsx`, `src/ui/sunday-integrity.test.tsx`, `src/ui/audit-closure-ui.test.tsx`, `src/engine/__tests__/audit-closure.test.ts`, `src/utils/utils.test.ts`, `src/ui/forged-workflows.test.tsx`; e2e `hostile.spec.ts`, `sunday-baseline.spec.ts`, `workflow.spec.ts`, `forged-workflows.spec.ts`, `saved-briefs.spec.ts`, `composer-upload.spec.ts`, `layout.spec.ts`, `send-a11y.spec.ts`, `motion.spec.ts`.

## 13. Opening and tour

- An interactive Three.js poster wall and a four-scene tour play while the models warm up, with skip, replay, touch swipe and a 2D or reduced-motion fallback.

Tests: `src/intro/intro.test.ts`, `src/intro/glyphs.test.ts`, `src/utils/motion.test.ts`; e2e `intro.spec.ts`, `opening.spec.ts`, `motion.spec.ts`.
