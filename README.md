# BriefReady

BriefReady is a browser-local project brief review tool for freelancers and small teams. Paste one client chat or email, inspect what is **Confirmed**, **Unclear**, or **Missing** beside the exact original text, edit a draft brief and deliverables checklist built strictly from confirmed facts, and copy up to seven prioritised client questions.

## Quick start

- **Node.js:** `v24.20.0` (requires Node `>=22`)

```bash
npm install
npm run verify      # typecheck + static safety check + unit/UI tests + production build
npm run preview     # serve production build locally at http://localhost:4173
```

Other useful commands:

```bash
npm run dev         # start local Vite dev server
npm test            # run Vitest engine, utility, reducer, and component tests
npm run test:e2e    # run Playwright desktop (1440x900) and mobile (375x812) tests
```

## Architecture

1. **Deterministic rules engine (`src/engine/`):** Segments pasted requests into clauses and speaker handles, extracts items, exclusions, hedges, alternatives, conflicts, and tensions across 12 scoping decisions, and verifies every Confirmed/Unclear span against exact `[start, end]` character offsets (`verifyGrounding`).
2. **Confirmed-only draft (`src/engine/draft.ts`, `src/engine/export.ts`):** Derives editable brief fields (`To be confirmed` when open), a deliverables checklist, and prioritised client questions without ever altering underlying source spans.
3. **Browser boundary (`src/utils/`):** Handles `sessionStorage` (`briefready:v1`), clipboard copy with automatic manual-copy fallback when permissions are denied or insecure, `.md` download, and non-overlapping speaker/quote ledger runs.
4. **Proofing-desk UI (`src/ui/`, `src/styles/`):** React + TypeScript + plain Newsprint CSS tokens with self-hosted `@fontsource` fonts (`Zilla Slab`, `Spectral`, `Libre Franklin`), accessible keyboard navigation, and zero external requests enforced in production by `connect-src 'none'`.

## Known limitations

- **English only:** Rules and vocabulary cover common website, web app, mobile app, and online store requests. Unfamiliar feature wording is left **Missing** rather than guessed as **Confirmed**.
- **Date parsing:** Dates are read day-first (`en-GB`, so `03/04` means 3 April). A date without a year receives the next future year as a secondary reference; relative phrases like `"soon"` or `"next month"` remain **Unclear**.
- **Budget parsing:** Supports currency-marked figures (`₹`, `Rs`, `INR`, `$`, `€`, `£`, e.g. `₹30,000`, `INR 50k`, `₹1.5L`, `$500`). Bare numbers without a currency symbol or code (including bare `50k` or `2 lakhs`) are not read as budgets.
- **Current-state heuristics & page capitalization:** Phrases describing current tools (`"right now everything happens on WhatsApp"`) rely on heuristic cues; bare page names need capitalization or a `"page"`/`"section"` context word to avoid false positives.
- **Templates & later-phase lists:** Client questions use grounded templates citing the client's wording; deferred `"later"`/`"phase two"` items stay out of launch scope without a separate Phase 2 section yet.

## Development disclosure

See [DISCLOSURE.md](DISCLOSURE.md) for the full record of open-source libraries, AI coding assistants, and archived pre-window reference material excluded from this build.
