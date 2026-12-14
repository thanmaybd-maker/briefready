# BriefReady planning questions and answers

Last updated 14 December 2026. This log covers the original walkthrough, the follow-up questions in the pasted conversation and the choices made in the continuing planning chat. The check numbers refer to the 25 acceptance checks in the implementation prompt. The checks describe planned behavior.

## How to keep this log useful

Before asking a question or starting work, check this file for the latest answer. Record a new question here before asking it in chat. Mark it **Asked** only once the owner has seen it. After a reply, record the answer, date and affected checks in the same entry. Update the brief and implementation prompt where the decision applies.

Keep recommendations separate from the owner’s choices. If a decision changes, keep the earlier answer as superseded and point to the current one. Avoid asking again unless new information changes the decision. This file records the conversation available to the project. Add answers from other chats when they are shared.

## Questions from the earlier conversation

### Q01. What should turn AI readiness green?

**Answered by the owner · Checks 14–15.** All three local models and at least four of the five cloud routes must pass. Optional Chrome AI does not count. Retry missing checks every ten seconds while below the target. The later answer of four cloud routes supersedes the three mentioned in the initial walkthrough.

Local models are MiniLM, DeBERTa and RoBERTa. Cloud routes are Gemini, Gemini second model, Groq, Cloudflare AI and OpenRouter. Three local plus four cloud passes. Two local plus five cloud fails, even though both total seven.

### Q02. How should answers from another device update the owner’s brief?

**Answered by the owner · Checks 01, 05–08.** Automatically apply a clear answer only if the corresponding question is still open and unchanged. Flag conflicting, ambiguous or outdated answers for review. Allow Undo. A clear sign-off can apply while an answer to an old deadline waits for review.

### Q03. When should final outputs appear if issues are unresolved?

**Answered by the owner · Checks 23–25.** Keep asking the client available during review. Unlock Copy brief, Copy as AI prompt, Open in AI and Print or save PDF only after an explicit **Finish review**. Permit finishing with open issues. Show **These issues are not resolved** and list them in the app and every final output. See Q09 for changes after finishing.

### Q04. When the owner edits a shared brief, what should the client see?

*(Superseded on 14 December 2026 by [Q14](#q14-automatic-live-link-updates-unified-sharing-and-all-questions-up-front))*

**Selected on the owner’s behalf · Checks 02–04.** The owner asked for both options to be explained and a selection made. Controlled updates keep the same URL and hold edits privately until **Update shared link**. Automatic updates would show intermediate edits immediately. Controlled updates were selected. Incoming client replies still return automatically.

**Example.** The client sees 19 March while the owner tries 22 March privately. Once the owner publishes 25 March, the existing link shows 25 March. No new message is needed.

### Q05. What should Edit with AI do in Brief, Checklist and Also spotted?

**Answered by the owner · Checks 18–20.** The chosen mode is **Intelligent editing**. Offer clearer wording, missing details, follow-up questions and suggested scope corrections within each section. Leave out a conversational editor. Preserve manual editing. Q08 governs approval.

### Q06. Did the Gmail and Email remark refer to a missing logo or a sign-out action?

**Answered by the owner (14 December 2026) · Check 22.** Official logos + clear Gmail (web compose) vs. Email (default app) labels only — no mail sign-out control. BriefReady delegates account management to Gmail/the device's default mail app and clearly labels each destination.

## Questions settled in the continuing chat

### Q07. What happens when a client is already answering as the owner publishes a change?

**Answered by the owner · Checks 03–05.** Preserve typed answers and selected choices. Highlight changed questions and ask the client to confirm or revise only the affected answers. Leave unchanged answers intact. If the deadline changes, revisit the date answer and keep “Priya” as sign-off.

### Q08. How should AI improvements be applied?

**Answered by the owner · Checks 18–20.** Preview, select and apply suggestions. Show the current value, proposed change, reason and affected sections. Let the owner apply one or several suggestions together and undo the result. Leave unchecked suggestions unapplied. This applies to wording as well as scope. Q02 still governs incoming client answers.

### Q09. When a finished brief changes, should the owner have to finish again?

**Answered by the owner · Checks 23–25.** Require another **Finish review** only for significant changes. A new budget, deadline, deliverable or launch scope pauses final exports until review is finished again. Keep exports available for spelling, formatting and wording fixes that preserve the agreement. Continue to allow client questions and saving.

**Example.** Changing ₹25,000 to ₹25K preserves the amount. Changing it to ₹30,000 alters the agreement. Apply the same rule to manual edits, accepted AI suggestions and applied client replies.

## Walkthrough details worth preserving

These requirements came directly from the owner’s walkthrough. The questions below summarize the topics for lookup. They were not additional interview rounds.

### How should the two AI layers work?

**Owner request · Checks 14–19.** Keep local analysis, enable cloud refinement by default and remove the long opt-in sentence. In Why chosen, show the source and the models that actually contributed to the specific answer. A passing readiness check alone cannot establish contribution. Apply refinement to Also spotted, including payment terms.

### What should the owner see in What changed?

**Owner request · Check 13.** Keep the before-and-after comparison. Improve type size, headings, contrast and spacing. Make additions, removals, edits, changes of phase and exclusions easy to distinguish. Preserve working conflicts, Still open and multiple choice questions.

### How should the sharing controls work?

**Owner request · Checks 01–03, 21–22.** Group Copy, WhatsApp, Gmail, Email and Preview as client near the top. Let each channel send question text or the interactive link. Remove the confusing visible scope code from the sharing panel. Keep one stable link when publishing changes. A phone submission should reach the computer without manual copying.

### What should stay synchronized in the full editor?

**Owner request · Checks 10–13, 18–20.** Reflect changes across Brief, Checklist, Findings and client questions. Checking HubSpot should cross out its matching entry on the left. Keep launch work, later work and exclusions distinct. Suggest the next question when a decision remains unclear.

### Why did Point to it show ₹25K for missing sign-off?

**Code finding and owner request · Checks 09–10.** The current selection can carry over from another field. Start fresh for each field. Add an answer directly when the information is missing. Clarify an ambiguous item such as “portal” in place. Reserve Edit request for source corrections and preserve the distinction between a client quote and an owner answer.

## Settled decisions from 14 December 2026 implementation review

### Q10. Shared link expiry and unsaved brief fallback
**Answered by the owner (14 December 2026) · Checks 02, 08, 21.** Keep a 14-day link expiry from the latest publication, auto-save the brief locally on publish, and keep manual `Paste client reply` available as a fallback.

### Q11. Cloud refinement on restored drafts and incoming replies
**Answered by the owner (14 December 2026) · Check 16.** Keep restored drafts and incoming client replies local by default; show `"Cloud refinement on · What gets shared"` with local review always available.

### Q12. Phone readiness when compact devices unload RoBERTa
**Answered by the owner (14 December 2026) · Checks 14–15.** Count `"Verified, released to save memory"` (`verified-unloaded`) on `<= 4 GB` phones toward `3 of 3` green local readiness.

### Q13. Release & live Worker Durable Object deployment scope
**Answered by the owner (14 December 2026).** Deploy the `PublishedLink` Durable Object Worker (`briefready-gateway`), push `main` and `finals`, deploy Cloudflare Pages and GitHub Pages, and run live end-to-end verification. Both the signed-out live browser verification and the physical budget Android phone check (`KF-01`) were completed on 14 December 2026 ([FINISHED_WORK.md](../FINISHED_WORK.md)).

### Q14. Automatic live-link updates, unified sharing, and all questions up front
**Answered by the owner (14 December 2026) · Checks 01–08, 13, 21–24 (supersedes [Q04](#q04-when-the-owner-edits-a-shared-brief-what-should-the-client-see)).** Based on live testing of the 14 Dec 2026 build, the owner approved seven UX and live-sync decisions:
1. Keep **Your brief** uncluttered by removing `Copy questions for client` and `Paste client reply` from Step 1 (keeping them on Step 3 **Client questions**).
2. Render **Original request** with crisp, smoke-free high-contrast typography (`#121212` on `#ffffff`/`#fafaf7`).
3. Center **Launch, Later & Not Included** on **What changed** with three distinct high-contrast palettes: emerald (**Launch v1**), amber (**Later · Phase 2**), and rose/crimson (**Not included**).
4. Replace the split `Questions as text` / `Interactive link` mode toggle with one unified `ShareDesk` where `WhatsApp`, `Gmail`, and `Email` each open a 2-option menu (`Copy questions` and `Interactive link (live data updates)`).
5. Ensure text-copy + `Paste client reply` cleanly updates brief fields and increases readiness `%` even after **Let AI decide** (pure AI guesses never block client answers behind `Keep my wording`), and parses multi-pick (`1 - A, 2 - A, 3 - 50k`) and comma-separated (`Budget is 40k, deadline 20 March, pages Home About Contact`) replies.
6. Show **all open client questions up front** (raising `MAX_QUESTIONS` from `7` to `30`), supersede Q04's manual `Update shared link` with **automatic debounced live-link syncing** on the same `#live=` URL (`Synced live · v2`), notify and jump straight into `#live-reply-review` on incoming replies, and group replies by **Version 1 / Version 2 / Version 3** with a `Waiting for Version N` prompt (`Based on updated requirements`).
7. Place **Finish review** right at the end of Step 3 **Client questions** so clicking it unlocks `Copy brief`, `Copy as AI prompt`, `Open in AI`, `Print / Save PDF`, and `Download .md` right in place.

## Next entry

Use the next available question number, beginning with Q15. Record the date, exact question, status, answer when available, source and affected checks. If a pending topic becomes a chat question, move it into the numbered log and remove the duplicate here.
