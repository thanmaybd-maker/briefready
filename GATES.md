# BriefReady Verification Gates

Gates 1–5 are the team's development checks. Gate 6 tracks the organiser's submission requirements. Mark a check complete only after observing the result on the relevant build.

## Gate 1: Static Type Safety
- Command: `npm run typecheck`
- Pass condition: Exit code 0 with zero TypeScript errors (`strict: true`, zero `@ts-ignore`, zero unjustified `any`).

## Gate 2: Grounded review and workflow regression tests

- **Status:** Planned for Round 2. No results from the December 3 prototype carry forward.
- **Check:** Run `npm test` for engine, grounding and export cases, then the browser acceptance checks for rendering and interaction.
- **Pass condition:** All twelve checks pass in the in-window implementation. Retain test output and browser evidence.

1. `Build a modern website quickly` gives 1 Confirmed (deliverable), 2 Unclear (visual assets and brand, deadline), 9 Missing and readiness 1/12. Ask deadline then pages, and mark every open brief field `To be confirmed`.
2. `Probably 4-5 pages, maybe a blog later` leaves pages and blog Unclear, with zero Confirmed decisions.
3. `3-page website with a contact form, but no login or payments needed; blog is not needed` confirms three pages and a contact form. Login, payments and blog are Confirmed exclusions and stay out of the feature checklist.
4. `Launch by 10 Dec ... actually we need it by end of month` flags the deadline Unclear, displays both exact spans and leaves the brief deadline `To be confirmed`.
5. `Simple website ASAP with user login, booking calendar, Stripe checkout, and admin dashboard; haven't written copy yet` gives separate scope and schedule tension findings, each with two exact spans.
6. `<script>alert("xss")</script> Build a modern website quickly` renders as literal text. Highlight partitions reconstruct the input exactly, and the stored evidence offsets still resolve to the quoted spans.
7. Across at least 15 pre-labelled, varied inputs, including empty and whitespace-only requests, a long email, a chat transcript, a terse line and a well-scoped brief, every Confirmed and Unclear span matches the original and every generated brief field is supported or marked open. Missing findings have zero spans. Require zero unsupported confirmations and every hand-labelled mandatory deliverable in the checklist.
8. `We need a homepage and maybe a blog` confirms the homepage and leaves the blog Unclear. The hedge applies to its own phrase.
9. `WordPress or Webflow` and `3 or 4 pages` keep platform and page count Unclear. The alternative is recognised without `either`.
10. `Launch by 10 Dec ... end of January` yields one Unclear deadline decision displaying both spans, with zero confirmed dates.
11. Chat prefixes such as `sarah:` and `Sarah Chen:` are recognised as speakers, and source spans still select the exact content.
12. Browser check: every button has a hit target of at least 44 px, and the default selection contains at most seven client questions.

**Copy and export check:** Plain text, Markdown, checklist, questions and the full review pack preserve `To be confirmed`. User edits appear only in the draft and exports and leave source evidence intact.

## Gate 3: Production Bundle Build
- Command: `npm run build`
- Pass condition: Exit code 0, clean `dist/` assets generated, fresh bundle metrics recorded.

## Gate 4: Hallmark App-Screen Design & Slop-Lint Gate
- With the Hallmark skill installed, run its `scripts/sloplint.mjs` using Node and arguments `src index.html --scope app --genre editorial --render --url http://localhost:4173/` against the local production preview.
- Pass condition: Floor `0 FAIL`, `0` unanswered `REFLEX` findings, all Finish checks read and answered, Newsprint tokens/typography/rules respected, contrast verified.

## Gate 5: Live End-to-End Browser Verification
- Pass condition: Live running app inspected in Chrome across desktop (1440x900) and mobile (375x812); verified:
  - Reviewing a pasted request updates the original quote view, findings, brief, checklist and client questions together. Editing the composer afterward visibly marks the displayed result out of date.
  - Clicking/hovering findings highlights exact source spans in the Original Request pane and vice versa.
  - Inline editing of brief fields, checklist items, and questions works with Undo/Reset and survives refresh in browser session storage. Clear removes the current session draft.
  - Empty, loading, error (blank submit), and full states render cleanly without layout shift or horizontal overflow.
  - Copy and `.md` download actions work cleanly; zero console errors or page errors.

### Private-window judge test

Run once against the submitted URL in a fresh private window. Paste this as a new request from the empty screen.

> Build a website for our pottery studio. Include a workshop calendar. No online payments. Maybe add a shop later. Launch by 12 March. Our flyer says 19 March for launch.

1. Find the website and workshop calendar in the draft and deliverables. Payments belong under exclusions. The possible shop stays Unclear. Neither becomes a deliverable.
2. Trace the deadline finding to both dates in the original. The draft deadline stays `To be confirmed`. Budget is Missing and has no quote. The client questions ask which launch date applies.
3. Edit the calendar deliverable to `Workshop calendar with Saturday classes`. Copy the edited result and paste into a blank text field. Check the new wording and verify the original still says “workshop calendar”. If the browser blocks clipboard access, provide selectable edited text and a manual Copy instruction. Show success only after the clipboard write succeeds.
4. Clear the first request and paste `Build a portfolio website for a photographer.` Run the review and copy it. The pottery studio, Saturday edit and both dates must be absent from the second result.

Record the tested URL, revision, browser, pasted result and any failure. During the same run, check the Round 1 privacy promise by opening the browser network log before pasting. Inspect outgoing requests through edit and copy for client text. Use synthetic input.

## Gate 6: Round 2 submission package

Deadline from the invitation: **Tuesday, 8 December 2026, 10:00 IST**. The supplied form gives the exact fields. Build and test locally first. Public release and submission follow Thanmay's later approval.

- [ ] **Working project link.** Open the deployed app in a private browser window. Paste a vague request, view its exact text, check Confirmed/Unclear/Missing, inspect the deliverables and client questions, edit the draft and verify the copied result. Record the URL and build revision.
  - Evidence: The local production build at f427b9b passed 15 Playwright tests, with the desktop-only height test skipped on mobile. The public HTTPS URL and signed-out run remain pending.
- [ ] **Public source-code repository link.** Open the public repository while signed out. Verify that the checked-out release builds using its README and that it contains the source for the deployed revision.
  - Local Git initialized on `main` on 5 December. No remote or public source link yet. The pre-window materials are excluded by `.gitignore`.
- [ ] **Updated project PDF.** Upload the verified PDF to Google Drive with Anyone with the link as Viewer. Review the pages and open the exact link in a private window. Include working product and source links, implementation details, changes from Round 1, known limitations, tool and code provenance, and the three Round 3 commitments.
  - Evidence: The workspace contains the Round 1 PDF. The Round 2 PDF needs verified build and release details.
- [ ] **Completed features.** List one finished feature per line, each exercised on the live release. Include the pasted request, three finding states, original quote, editable draft, deliverables checklist, client questions and copy action.
  - Evidence: The local workflow passed on desktop and mobile viewports. See gates/EVIDENCE.md. The required live feature check remains pending.
- [ ] **Technology and implementation details.** Verify stack and versions against the manifest and lockfile. Describe how extraction, source matching, editing, storage and deployment work. Disclose significant AI tools, libraries and any reused work.
  - Evidence: DISCLOSURE.md records the Round 2 contributors and lockfile versions. README.md and gates/EVIDENCE.md describe the implementation and tests. Carry these details into the updated PDF.
- [ ] **Changes from the original plan.** Compare the tested release with the Round 1 PDF. For each promise, record what shipped, how a judge can verify it, and why anything changed or was deferred. Use the same account in the PDF and form.
  - Evidence: The Round 1 PDF establishes the baseline. The comparison awaits the tested release.
- [ ] **Three major Round 3 improvements.** Choose three commitments for the PDF and form. These proposed acceptance examples make the Round 1 candidates concrete.
  1. **Merge a client reply.** Paste a reply that settles a disputed deadline. Show the resolved date, link it to the reply and keep the original message available for comparison.
  2. **Separate launch scope from later phases.** Generate distinct launch and later lists from mixed requests. Compare the Round 2 and improved classifiers on the same 30 labelled requests, with separate examples for tuning. Report missed requirements and unsupported confirmations.
  3. **Offer optional AI-assisted review.** With explicit consent, surface a requirement the rules missed and show its matching source text for review. Reject a suggestion with an invalid quote. If the provider is unavailable, the local review still works.
  - Evidence: Candidates recorded in the Round 1 PDF. Round 2 commitments remain open.

- [ ] **What does NOT work yet?** Report known bugs and unfinished behavior from the tested build, including what a judge may encounter. Use “Nothing known” only if accurate.
- [ ] Confirm CodeAstra India, exact Round 1 team name, leader name, same Round 1 email and roster. The supplied form has no separate role field.
- [ ] Open the exact app, public source and Drive PDF links copied into the form in a signed-out private window. Check all five confirmations against observed results and read the ownership declaration.
- [ ] Thanmay submits one entry as leader before the deadline. Save the confirmation.

## Round 3 documentation

If selected, use `docs/ROUND3_FINAL_REPORT.md` to verify the three submitted commitments and report evidence and disclosures for the final build.
