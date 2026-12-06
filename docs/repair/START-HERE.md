# BriefReady repair brief for Claude and Gemini

Open the [responsive results reference](results-reference.html) or its [desktop preview](results-reference.png). It demonstrates the proposed layout on one fixed synthetic request. The live product remains the baseline under review. Run `node docs/repair/acceptance.mjs` from the repository root to reproduce six semantic failures and one passing control before implementation.

**Decision:** keep the working browser app. Repair sentence interpretation first and redesign the results screen around the editable brief. Baseline reviewed on 5 December 2026: `97cd382`. The production JavaScript and CSS matched the local build byte for byte.

## What a judge actually sees

| Probe | Observed | Required result |
| --- | --- | --- |
| “We need a website for our pottery studio. Visitors must be able to reserve a wheel for two hours. No online payments. Maybe add a glaze gallery later. Our budget is ₹45,000.” | Website, exclusion and budget recognized. Core features marked Missing. Only one confirmed checklist item. | Include wheel reservations with their two-hour duration. Trace the entire requirement. Keep online payments excluded. Ask whether the gallery belongs in this release. |
| Film request naming an existing website for reference | Website became the project title and a checklist deliverable. Captions and 1080p output were missed. | Film is the deliverable. Keep its stated duration, formats and captions. Treat the reference website as context. |
| Four-page bookstore website control | Seven decisions settled, including pages, budget, deadline and exclusions. | Preserve supported cases while fixing unfamiliar wording. |
| 1024px desktop, fully specified sample | All twelve status labels overflowed their controls. At 375×812 on the pottery case the first editable field started at y1479. | Put an editable field on the first results screen. Move decision details into a disclosure. Measure individual text bounds. |

The existing suite really passed: 118 unit/component tests, 35 browser tests passed and one skipped. Its successful outcomes are worth keeping. Its quote checks prove that a string exists in the request. They cannot prove that a website mentioned as a reference is the commissioned deliverable.

## Claude · repair interpretation

### Acceptance check from the supplied challenge brief

The challenge expressly includes constraints, dates, responsibilities and the definition of done. The original “modern website quickly” example already produces Website, flags both vague words, and asks about the deadline and pages first. Preserve that behavior. The following ordinary website request exposes gaps even within the app’s intended domain:

> Build a website. Mira supplies the product photos by 12 March. Dev signs off after the contact form emails a receipt. Each uploaded photo must be under 2 MB. Launch by 20 March.

On the audited engine the confirmed fields contained Website, Contact form and the 20 March launch date. It flagged “photos by 12 March” as unclear. The generated brief lost Mira’s responsibility, Dev’s sign-off condition and the upload constraint. Reproduce these three checks in `acceptance.mjs`.

| Required fact | Claude’s extraction rule | Gemini’s draft and copy behavior |
| --- | --- | --- |
| Owner and due date | Bind actor, action, object and date together. Distinguish asset delivery on 12 March from launch on 20 March. | Show “Mira supplies the product photos by 12 March” under responsibilities, with a link to the original phrase. |
| Definition of done | Preserve the named approver and the observable acceptance condition as a single obligation. | Show “Dev signs off after the contact form emails a receipt.” Keep it in the copied brief. |
| Constraint | Preserve object, comparator, value and unit. “Under 2 MB” excludes exactly 2 MB. | Attach the limit to uploaded photos. Keep its exact wording in the editable draft and the export. |

For a second run, remove the names, dates or limit. Only stated facts may remain Confirmed. Keep the corresponding unresolved fields **To be confirmed** and ask targeted questions where the decision matters. In the UI use the required labels **Confirmed**, **Unclear** and **Missing**. “Needs your review” can introduce Unclear items. Keep original wording accessible beside the review and allow copying just the prioritized client questions. The challenge explicitly permits a browser-local product with zero external integrations.

1. Start at `src/engine/index.ts`. Preserve `analyze(request, options): Review`, source spans, draft export and storage compatibility. Add a failing test for each row above before changing extraction.
2. In `segment.ts` preserve offsets for sentences, coordinated clauses and speakers. In `extract.ts` identify what each clause is doing before matching familiar nouns. Use a proposed internal `ClauseRole` of `request | exclusion | tentative | context | question | unresolved`. “The existing website is for reference only” is context even though “website” appears in the dictionary.
3. Identify the stated action and object in phrases like “Visitors must be able to …”, “Please deliver …” and “We need …”. Keep quantities, duration, recipient and output format with the action. Copy the source phrase when normalization would lose meaning. Keep independent requirements in separate checklist rows. Match known vocabulary afterward to enrich the result. Never use a recognized noun alone to override the clause's role.
4. Track unmatched meaningful clauses. Display uncertain text under **Needs your review** with an exact quote and an editable clarification. A definite request with an unfamiliar object must never disappear. Missing indicates absent information. Distinguish an explicit exclusion, a later idea and a description of current practice.
5. In `build.ts` generate the first question from the most consequential actual ambiguity. A video editor should see a question about their requested film before any generic fallback. Suppress irrelevant web-specific prompts when the medium is unknown or clearly different. Preserve the 12-decision model for the promised web workflow. Keep unresolved questions out of confirmed scope.
6. In `draft.ts` and `export.ts` verify the resulting checklist, client questions and copied text, including the final keystroke before Copy. Keep edits attached to the correct item after reanalysis. Treat source-text match counts as diagnostics.

## Gemini · rebuild the results hierarchy

**Desktop arrangement:** slim wordmark header; original request in a roughly one-third-width left column; editable **Draft brief** in the remaining column. Put **Copy brief** at the right of the draft heading. Immediately below, show the first editable deliverable and **Next client question**. Follow with the checklist and exclusions. Put secondary exports in **More exports** and the 12 decision details in **Review details**. Keep source links adjacent to the finding they explain.

**Phone arrangement:** on review, move focus to **Draft brief**. Show the first editable deliverable, **Copy brief**, the first real question and a **View original** control. Expand the original inline and return focus to the initiating finding. Keep **Edit request** accessible without leaving the draft. A fresh visit still starts with the paste field and **Review request**.

| Existing component | Change | Acceptance |
| --- | --- | --- |
| `App.tsx`, `ResultsTabs.tsx` | Render the edited draft before diagnostics in DOM reading order. | At 375×812 and 1352×636 the first editable deliverable is visible after review. |
| `ReadinessStrip.tsx` | Collapse the twelve chips into **Review details**; expanded rows pair a wrapping title and status. | At 320, 375, 768, 1024 and 1352px each label fits its own row. Test text bounds and neighboring elements, not only total page width. |
| `BriefPanel.tsx`, `ChecklistPanel.tsx`, `Questions.tsx` | Use **Deliverables**, **Excluded**, **Next client question**. Make source trace, edit and reset available on keyboard and touch. | A judge can read the answer, change it, and find the evidence without opening a diagnostics tab. |
| `ExportBar.tsx`, `ProofLedger.tsx` | One primary copy action. Preserve clipboard-denial fallback and exact trace with return focus. | Paste the output into another field. It includes the edit; the original still contains the client’s wording. |

Use canvas `#F5F5F0`, white draft sheet, ink `#182B2A`, action `#126454`, ambiguity `#81511A`. Georgia or the bundled editorial face for titles; clear sans-serif for inputs, labels and buttons. Desktop gutter 32px, phone 16px, body 16px/1.5, controls at least 44px high. Switch to one column when the two usable columns no longer fit. Use `minmax(0, 1fr)`, wrapping and intrinsic height. Cropping a word to make a screenshot pass is a failure. [W3C reflow guidance](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

## What to borrow from the references

Creative Pulse leads with one obvious input and explains the decision its assessment supports. Borrow that clarity. Its assessment of a creative brief serves a different workflow from turning a raw message into editable scope. Elinfiny's repository makes a useful distinction between suggested and verified checks and links cards to excerpts. Its documented parser expects one deliverable per line. Requiring that format here would defeat the custom-sentence requirement. Use these interaction principles; keep the implementation original. [Creative Pulse](https://thecreativepulse.io/brief-checker) · [Elinfiny’s usage and parser limits](https://github.com/Elinfiny/BriefReady#use)

## Integration and release decision

### Evidence for the applicable stage

Use the Round 2 form for the submission fields. It requires the deployed website, public repository, Drive Viewer PDF, completed features, technology, changes and reasons, known limitations, and exactly three Round 3 improvements. The pasted document lists materials for several possible stages. A separate slide deck, survey or individual entry is not an additional Round 2 field in the supplied form.

For the updated PDF, reuse the Round 1 problem evidence and target-user setting. Add one tested before/after example, the release revision, a short architecture explanation, limitations, and actual contributions. Cross-check the tool, library, template and prior-work inventory against [the disclosure](../../DISCLOSURE.md). Explain how local processing, source quotes, human editing and keyboard access work. Preserve genuine commit history and distinguish automated browser testing from feedback by people. If a freelancer or student teammate is available, have them bring one synthetic request, use the app uncoached, and record the task, what they missed and what changed. Only report a session that occurred. The pasted “Total 100 points” lines supply no individual criterion weights.

Claude owns engine and semantic regressions. Gemini owns interface and layout checks. Both use the current Review contract; agree on additive changes before sharing state. Integrate in a local preview. Preserve the deployed version until Thanmay approves replacement.

Give an independent tester the production preview and a blank editor. Have them write an unseen web request and an unfamiliar real-world assignment, with an explicit action, quantity, exclusion and tentative idea. Record the expected facts before running either. Compare actual deliverables, evidence, exclusions, questions and pasted text. Fail for any invented commitment, lost mandatory item, irrelevant reference promoted into scope, or stale copy. Then rerun the existing suite and browser viewport checks. Record revision, input, expected and observed output, and a screenshot. A green suite alone cannot close this task.
