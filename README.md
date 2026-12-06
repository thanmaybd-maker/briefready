# BriefReady

BriefReady is a browser-local project brief review tool for freelancers and small teams. Paste one client chat or email, inspect what is **Confirmed**, **Unclear**, or **Missing** beside the exact original text, edit a draft brief and deliverables checklist built strictly from confirmed facts, and copy up to seven prioritised client questions.

- **Live app:** https://thanmaybd-maker.github.io/briefready/
- **Public source repository:** https://github.com/thanmaybd-maker/briefready

![BriefReady desktop workspace reviewing a pottery studio request](docs/briefready-desktop.png)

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
4. **Proofing-desk UI (`src/ui/`, `src/styles/`):** React + TypeScript + plain Newsprint CSS tokens with self-hosted `@fontsource` fonts (`Zilla Slab`, `Spectral`, `Libre Franklin`), and accessible keyboard navigation.

## Optional on-device AI

The rules review is available immediately. Select **Enable on-device AI** for an extra pass using models downloaded from Hugging Face. The ONNX Runtime WebAssembly files are served from this site. The request is processed in your browser without an account or API key. AI suggestions keep their source quotes and remain open for review. The compact profile uses two models. The desktop profile uses three.

## Known limitations

- **English only:** Rules and vocabulary cover common website, web app, mobile app, and online store requests. Unfamiliar feature wording is left **Missing** or **Unclear** rather than guessed as **Confirmed**.
- **Date parsing:** Dates are read day-first (`en-GB`, so `03/04` means 3 April). Dates in a future launch year get the next matching year as secondary context; past dates without a historical verb stay **Unclear** for confirmation, and relative durations (`"within 2 weeks"`, `"soon"`) remain **Unclear**.
- **Budget parsing:** Supports currency-marked figures (`₹`, `Rs`, `INR`, `$`, `€`, `£`) as well as bare budget amounts when tied to a budget cue (`"Budget is 50k"`, `"Budget is 50,000"`, `"Budget is 1.5 lakh"`). Bare numbers without a currency or budget cue, business turnover, hosting fees, ticket prices, and order thresholds are excluded.
- **Current-state heuristics & context:** Phrases describing current setups (`"right now everything happens on WhatsApp"`, `"our old site had a blog"`) and polite questions depend on phrasing heuristics.
- **Input size guard:** Single-pass browser review accepts up to `50,000` characters at once so extreme pastes never stall the tab; oversized pastes prompt to trim or review the first `50,000` characters.
- **Optional on-device AI:** A first-time download of 116-241 MB. It has not been measured on a physical phone, files most rescued sentences under Core features even when they concern payment, text or dates, misses implied conflicts (such as "no login" next to a personal dashboard), and roughly a third of its checks are noise the user must dismiss.
- **Templates & later-phase lists:** Client questions use grounded templates citing the client's wording; deferred `"later"`/`"phase two"` items stay out of launch scope without a separate Phase 2 section yet.

## Development disclosure

See [DISCLOSURE.md](DISCLOSURE.md) for the full record of open-source libraries, AI coding assistants, and archived pre-window reference material excluded from this build.
