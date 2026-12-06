# BriefReady Verification Gates

Gates 1–5 are the team's development checks. Gate 6 tracks the organiser's submission requirements. Mark a check complete only after observing the result on the relevant build.

## Gate 1: Static Type Safety
- Command: `npm run typecheck`
- Pass condition: Exit code 0 with zero TypeScript errors (`strict: true`, zero `@ts-ignore`, zero unjustified `any`).

## Gate 2: Grounded review and workflow regression tests

- **Status:** Verified cleanly in Round 2 (local production preview + test suite). Zero code from the December 3 prototype is included.
- **Check:** Run `npm test` for engine, grounding and export cases, then `npm run test:e2e` for browser rendering and interaction across desktop (`1440x900`) and mobile (`375x812`).
- **Pass condition:** All twelve checks pass in the in-window implementation. Retain test output and browser evidence in [gates/EVIDENCE.md](gates/EVIDENCE.md).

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

- [x] **Working project link.** Published at `https://thanmaybd-maker.github.io/briefready/` via `.github/workflows/deploy.yml` (push to `main` redeploys automatically). Local production preview verified across desktop (`1440x900`) and mobile (`375x812`) with all 12 Gate 2 cases, pottery rehearsal, dental clinic rehearsal, clipboard-denied fallback, and `0` console/network/CSP errors.
  - Pending manual step before form submission: re-open `https://thanmaybd-maker.github.io/briefready/` in a signed-out private window + physical phone over HTTPS after pushing the latest commit.
- [x] **Public source-code repository link.** Public repository at `https://github.com/thanmaybd-maker/briefready` on `main`. Excludes `/coordination/`, `/BRIEFREADY_COORDINATION.md`, and `/test-results/`. Builds cleanly from `README.md` via `npm ci` and `npm run verify`.
- [ ] **Updated project PDF.** Generated locally at `coordination/BriefReady - CodeAstra Round 2 Submission.pdf` (visually inspected across all pages with embedded screenshots of the final tested revision, links, changes from Round 1, limitations, provenance, and the three Round 3 commitments).
  - Pending manual step: Thanmay reviews the Role / Part Built box, uploads the PDF to Google Drive with **Anyone with the link: Viewer**, and tests the exact Drive URL in a private window.
- [x] **Completed features.** All core Round 2 workflow features implemented and verified in Vite build and Playwright (`BriefReady` composer + sample menu, 3 finding labels, Original request proof ledger with two-way click-to-trace, editable Confirmed-only brief + Still open list, deliverables checklist + exclusions, up to 7 prioritised client questions, copy/download `.md` actions, manual fallback, stale guard, session persistence, `50,000`-char paste guard). Ready-to-paste lines prepared in `coordination/ROUND2_FORM_ANSWERS.md`.
- [x] **Technology and implementation details.** Verified against `package.json`, `package-lock.json`, `vite.config.ts`, `DISCLOSURE.md`, `README.md`, and `gates/EVIDENCE.md`. Exact form wording prepared in `coordination/ROUND2_FORM_ANSWERS.md`.
- [x] **Changes from the original plan.** Every Round 1 PDF promise audited against the tested build and documented identically in the Round 2 PDF and `coordination/ROUND2_FORM_ANSWERS.md`.
- [x] **Three major Round 3 improvements.** Finalised word-for-word identically in both the Round 2 PDF and `coordination/ROUND2_FORM_ANSWERS.md`:
  1. **Merge a client reply into the brief.** Paste a client follow-up reply resolving an open or conflicting decision, review the proposed diff with message-level source quotes beside the original request, and apply it without losing existing manual draft edits.
  2. **Separate launch scope from later phases.** Render distinct launch scope and later-phase lists across the brief, checklist, and exports from mixed requests, and measure missed requirements vs. unsupported confirmations against the Round 2 baseline on a separate 30-request labelled benchmark.
  3. **Make the on-device AI precise and proven on phones.** File each AI-found sentence under the right decision, detect implied conflicts such as "no login" next to a personal dashboard, cut noisy checks, measure download, speed and memory on real budget and mid-range Android phones, and score the result on a fresh locked set written by someone who has not seen the code.

  Changed 6 Dec 2026 by Claude: the original Improvement 3 (optional AI with a client-supplied key) shipped early in Round 2 as the opt-in on-device check.

- [x] **What does NOT work yet?** Honest limitations documented identically in `README.md`, `coordination/BriefReady - CodeAstra Round 2 Submission.pdf`, and `coordination/ROUND2_FORM_ANSWERS.md`.
- [ ] Confirm CodeAstra India, exact Round 1 team name (`BriefReady`), leader name (`THANMAY BD`), same Round 1 email and roster. Check the posted form for Role and "Part you built" fields and fill both in Thanmay's own words per event rules.
- [ ] Open the exact app, public source and Drive PDF links copied into the form in a signed-out private window (plus test clipboard copy on phone over HTTPS). Check all five confirmations against observed results and read the ownership declaration.
- [ ] Thanmay submits one entry as leader before **Tuesday, 8 December 2026, 10:00 IST**. Save the confirmation.

## Round 3 documentation

If selected, use `docs/ROUND3_FINAL_REPORT.md` to verify the three submitted commitments and report evidence and disclosures for the final build.
