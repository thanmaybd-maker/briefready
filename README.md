# BriefReady

BriefReady turns one client chat or email into a grounded project brief for freelancers and small teams. It works in three layers: deterministic rules in the browser mark what is **Confirmed**, **Unclear** or **Missing** beside the exact original words; small on-device models, which start loading while you type, look for anything the rules missed; and Google Gemini refines the result and suggests answers. You get one plain page, **Your brief**, with **Copy brief**, **Copy as AI prompt** (for app builders such as Lovable or Cursor) and the open points, which you can answer one by one or hand to **Let AI decide**.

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
5. **Your brief and the guide (`src/ui/GuidedReview.tsx`, `src/ui/guide.ts`):** After **Review request** the person lands on one page: what the client wants (each item with its quote), anything **Also spotted** to accept or drop, and what is **Still open**. Each open point can be answered (**Answer one by one** walks through them with tap-to-use suggestions) or settled by **Let AI decide**, which is marked *Chosen by AI · check it* and can be undone. An answer is added after what the client already confirmed for that field, never in place of it. The client message holds at most seven questions; further open points wait and move up as earlier ones are settled, so every field ends up decided or asked. An answer that reads like another field (a "3.js animation" typed for Visual assets) is filed where it belongs, with a note and a way to keep it where it was. **Open full editor** keeps the detailed editor for experts; **Simple view** returns.
6. **Gemini gateway (`server/gemini-core.ts`, `server/refine.ts`, `worker/`):** The browser never holds the Gemini key. Locally, `npm run dev` and `npm run preview` serve `/api/refine` on loopback only. In production, a Cloudflare Worker holds the key as a secret, allows only the site's origin, and limits each visitor to 10 requests a minute.

## Three layers: rules, local models, then Gemini

1. **Rules (always, in the browser).** Every Confirmed or Unclear item carries an exact quote by character offset.
2. **Local models (always).** Downloading starts on the first keystroke (about 235 MB on desktop, 110 MB on phones, cached after the first visit). They run on every review in a Web Worker and add what they find under **Also spotted** for the person to accept. If a device cannot run them, the rules result stands and nothing is shown as broken.
3. **Gemini refinement (always on when a gateway is configured).** After the local check (or a 12-second wait on a first visit), Gemini looks for requirements still missing. A suggestion appears under **Also spotted** only when its quote occurs in the request word for word (checked on the server and in the browser) and does not repeat something already confirmed. Gemini also supplies the suggested answers and **Let AI decide** choices. Nothing it suggests is saved or confirmed until the person chooses it.

**What is sent:** the request text and the current question (for suggestions), or the request and a list of what the rules found (for the extra check). Nothing else, and no account. On Gemini's free tier Google may keep and review submitted text to improve its products, so do not paste confidential material. Apps offered to users in the European Economic Area, Switzerland or the United Kingdom must use a paid key.

**Without a gateway** (for example a plain GitHub Pages build with no `VITE_REFINE_URL`), the app makes no API calls at all and the guided review still works with local example answers.

### Set up Gemini

Local, for development:

```bash
echo "GEMINI_API_KEY=your-key" > .env.local   # read by the dev/preview server only, never bundled
npm run dev
```

Live site, with the key shared by every visitor through a Worker:

```bash
cd worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY        # paste the key when asked; it is stored by Cloudflare, not in git
npx wrangler deploy                           # prints https://briefready-gateway.<you>.workers.dev
# then build the site with:  VITE_REFINE_URL=https://briefready-gateway.<you>.workers.dev/api/refine npm run build
```

The build adds that Worker origin, and nothing else, to the page's Content Security Policy. See `worker/README.md` for limits and origin settings.

### Teacher loop

`gates/teacher/` asks Gemini to write and label fresh test requests, scores the rules against them, and writes a disagreement report for a person to judge. No model is trained; people write every rule fix. See `gates/teacher/README.md`.

## Local models

The on-device models run with every review (`src/ui/useLocalAi.ts` → `src/ai/client.ts` → `worker.ts` → `pipeline.ts` → `merge.ts`). They download from Hugging Face; the ONNX Runtime WebAssembly files are served from this site, and the text they read stays in the browser. Their suggestions keep their source quotes and stay open until accepted. The compact profile (phones and devices with 4 GB of memory or less) uses two models; the desktop profile uses three.

## Known limitations

- **English only:** Rules and vocabulary cover common website, web app, mobile app, and online store requests. Unfamiliar feature wording is left **Missing** or **Unclear** rather than guessed as **Confirmed**.
- **Date parsing:** Dates are read day-first (`en-GB`, so `03/04` means 3 April). Dates in a future launch year get the next matching year as secondary context; past dates without a historical verb stay **Unclear** for confirmation, and relative durations (`"within 2 weeks"`, `"soon"`) remain **Unclear**.
- **Budget parsing:** Supports currency-marked figures (`₹`, `Rs`, `INR`, `$`, `€`, `£`) as well as bare budget amounts when tied to a budget cue (`"Budget is 50k"`, `"Budget is 50,000"`, `"Budget is 1.5 lakh"`). Bare numbers without a currency or budget cue, business turnover, hosting fees, ticket prices, and order thresholds are excluded.
- **Current-state heuristics & context:** Phrases describing current setups (`"right now everything happens on WhatsApp"`, `"our old site had a blog"`) and polite questions depend on phrasing heuristics.
- **Input size guard:** Single-pass browser review accepts up to `50,000` characters at once so extreme pastes never stall the tab; oversized pastes prompt to trim or review the first `50,000` characters.
- **Gemini layer:** Needs a configured gateway and a working quota; when Gemini is busy or unavailable the app says so and the rules review continues unchanged. Gemini's suggestions can be wrong, which is why none of them is saved or confirmed without a person choosing it. The free tier's data use is described above.
- **Motion and 3D wording:** Scroll effects ("rotate as I scroll", parallax), Three.js (including the "3.js" misspelling), WebGL and 3D viewers are recognised as Core features; a library named as someone else's example ("like their Three.js intro") is treated as a reference. Other unfamiliar but definite instructions go to **Needs your review**.
- **Local models:** A first-time download of 116-241 MB. It has not been measured on a physical phone, files most rescued sentences under Core features even when they concern payment, text or dates, misses implied conflicts (such as "no login" next to a personal dashboard), and roughly a third of its checks are noise the user must dismiss.
- **Templates & later-phase lists:** Client questions use grounded templates citing the client's wording; deferred `"later"`/`"phase two"` items stay out of launch scope without a separate Phase 2 section yet.

## Development disclosure

See [DISCLOSURE.md](DISCLOSURE.md) for the full record of open-source libraries, AI coding assistants, and archived pre-window reference material excluded from this build.
