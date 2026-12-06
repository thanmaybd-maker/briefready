# BriefReady build handoff · Guided review and Gemini

Use this Markdown as the implementation prompt for Claude, Gemini or Codex. Build locally first. This is a proposal and acceptance specification. The server and browser-test edits already in the checkout are partial work and need verification.

## What the judge should experience

A freelancer pastes “Build a portfolio for my pottery. I want the vase to turn as visitors scroll. I have photos but no 3D model.” Within the first review they should see the requested interaction, their existing photos and the exact words behind both. The first useful question is “Who will create or supply the 3D model?” The freelancer can type an answer, get help, leave it for the client, or open the draft immediately. When they copy the brief, their saved answer and the remaining questions travel with it.

Ship this sequence first. It addresses the two biggest risks in the current design. The tabbed editor asks a newcomer to choose which artifact to inspect, and “no assets found” sounds like a fact about the client when it may only describe what the engine recognized. Google can help phrase an answer. Only the source text or a human decision can establish a requirement.

## 1. Build one path through the existing editor

| Stage | On screen | Behavior |
| --- | --- | --- |
| Request | **Client request**, **Review request**, **Help me get started** | Put focus in the text area. The helper asks “What are you making, who is it for, and what should they be able to do?” It inserts an editable starting point on request. Keep existing input intact. |
| Review | A short draft summary, a quoted requirement, and **Clarify next decision** | Lead with the highest-impact open decision. Keep **Open full editor** available from here onward. When there are zero open questions, go directly to the editable brief. |
| Clarify | One question, its reason, the relevant quote if available, an editable answer, **Help me answer**, **Save and continue**, **Ask client later**, **Back** | Show real progress through the queue. Skipping advances while retaining the client question. Back restores the answer. Once the queue is exhausted, display the draft even if some decisions remain open. |
| Draft | Editable brief, deliverables checklist, remaining client questions and **Copy brief** | The copied text includes the current edits. Put original request and detailed findings in accessible disclosures. Keep **Back to guided review** for revisiting decisions. |

Use `src/ui/App.tsx` for routing between these states, `src/ui/state.ts` for state transitions, and the existing draft/export functions for the final text. Use stable decision and finding IDs so going Back or reordering questions preserves edits. Key pending suggestions by review revision and decision. Discard late responses after editing the request or advancing. Offer the existing keep-edits choice on reanalysis.

Give each step a single primary action. On mobile stack the quote, answer and controls vertically. Move the on-device model switch into **Local analysis options**. Keep downloads opt-in and let the first review run immediately. Use a brief opacity transition between questions, move keyboard focus to the new question heading, announce save/copy results and respect reduced motion. This workflow needs no 3D rendering dependency.

## 2. Ground the answer before asking a model

Start in `src/engine/interpret.ts`, `extract.ts` and `build.ts`. Preserve the existing distinction between a request, exclusion, reference, tentative idea and missing decision. Keep exact quote offsets relative to the untouched input. Check the surrounding clause for who owns an asset, when it is needed and whether the user actually committed to it.

| Input or edit | Required interpretation |
| --- | --- |
| “Build a Three.js animation.” | Record the requested feature and named technology. Asset supply stays open. Recognize “3.js” as a possible spelling in this context. Preserve the original spelling in the quote. |
| “Make the vase rotate as I scroll.” | Capture the interaction even without a library keyword. Leave the technology undecided. |
| “I like their Three.js intro. Ours should be static.” | Preserve the reference and the static requirement. An animated deliverable would contradict the request. |
| “I’ll send a GLB Friday. Launch date is undecided.” | Record the model, owner and handoff date. Keep the launch date open. |
| Under the assets question, the user types “add a 3.js animation.” | Offer **Add as a feature** and **Edit answer**. After explicit acceptance, add the feature and keep the asset question open. |
| An unfamiliar but definite requirement has no matching category. | Retain the exact clause under **Needs your review** and let the user assign it. Silent omission fails the review. |

Use “The request doesn’t say who supplies the model” where that is the gap. Distinguish “I have no model” from silence. For a contradiction, quote both sides and ask which governs. Prioritize questions that change scope, dependencies, cost or acceptance before generic questions about brand or hosting. Generate questions only where relevant to this project.

## 3. Make “Help me answer” useful with and without Gemini

First show editable, contextual options drawn from the decision and known details. For the pottery example, offer “I’ll supply a model”, “Please quote for creating one”, and “I need advice on whether my photos are enough”. The third choice can become a client question. Do not turn uncertainty into a completed decision. Selecting an option fills the input. **Save and continue** commits it. Mark saved answers **Added during review** and keep the original quote intact. Update the field, checklist and outstanding questions together. Saving twice must produce one checklist item.

For deeper help, offer **Get Gemini suggestions** when a configured service is available. Before sending, show the text that will leave the browser and name Google Gemini. Send only on that action. Give Gemini the active decision, question, user-entered answer, relevant source clauses and pertinent confirmed constraints. Prefer that excerpt over the entire raw request. The schema can return up to three short, editable answer options. No model response may write into the draft automatically.

Implement a same-origin server endpoint at `/api/refine`. The server reads `GEMINI_API_KEY`; anything prefixed `VITE_` is unsuitable for a secret. Validate request and response shape, limit sizes, bound response time, and avoid recording client text or credentials in logs. Treat pasted text as quoted data. On a missing key, timeout, malformed response or quota error, keep the typed answer and offer local help immediately. Static GitHub Pages needs a separate server to offer cloud suggestions. Keep the complete local review usable on Pages. Describe the architecture accurately as local rules, optional on-device inference, and optional cloud answer refinement. [Google API key guidance](https://ai.google.dev/gemini-api/docs/api-key) · [Structured output](https://ai.google.dev/gemini-api/docs/structured-output)

Use a short set of team-authored examples in the server prompt. Include an explicit requirement, a negation, a reference, and a missing fact. Pair each with the acceptable suggestion and the assumption it must avoid. For example, “Tickets cost ₹500; budget undecided” can yield “Please quote separately for design and development.” A ₹500 project budget is unsupported. This is few-shot prompting. Evaluate examples against fresh, separately labelled requests before making an accuracy claim. Set 4 has already been used.

## 4. Split implementation and prove the result

1. **Claude · engine and decisions.** Trace the six cases above through extraction, grounding, question ranking and draft export. Fix the underlying clause or state logic. Include a paraphrase and a counterexample for each new rule.
2. **Gemini / Antigravity · interface.** Build the four stages in the existing React app. Reuse the full editor and its copy implementation. Test short, long, empty, stale and entirely resolved reviews with keyboard and narrow screens.
3. **Codex · integration and judge pass.** Inspect the partial server and browser tests before extending them. Wire local suggestions first, then the optional server. Run `npm run verify` and `npm run test:e2e`. Report actual commands, observed results and remaining limitations. Distinguish a mocked provider test from a real Gemini request.

**Final judge rehearsal.** Start in a fresh browser session with an original, unseen request and no key. Review it, verify one quote character for character, answer one question, defer another, edit a deliverable, then paste **Copy brief** into an empty text area. The pasted brief must contain the edit, identify the saved answer and retain the deferred question. Repeat with a conflicting request and a slow Gemini response arriving after changing questions. Confirm the previous suggestion never appears under the new question. Check the browser network log for zero cloud requests before explicit consent. Record each failure with its input, expected output and actual output.

**Round 2 handoff.** List only features observed in the eventual public deployment. If cloud refinement is local-only at submission, disclose it in the limitations field. Keep the updated PDF, technology description and changes since Round 1 consistent with that evidence. Treat the three Round 3 commitments as a separate team decision.
