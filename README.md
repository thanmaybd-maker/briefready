# BriefReady

**Turn one messy client message into a project brief you can defend, line by line.**

Freelancers lose time and money when a client's chat or email is read loosely: a "maybe" becomes a promise, a "no blog" gets built anyway, two launch dates go unnoticed. BriefReady reads the message the way a careful project lead would. Every **Confirmed** item in the brief quotes the client's own words, character for character, and everything else is marked **Unclear** or **Missing** with the question to ask next.

- **Live Round 2 release (`main`):** https://thanmaybd-maker.github.io/briefready/ (no sign-up, no API key)
- **Round 3 preview (`finals`):** https://briefready-finals.pages.dev/ (merged Round 3 UI + multi-provider Cloudflare Worker gateway)
- **Public source repository:** https://github.com/thanmaybd-maker/briefready

![BriefReady desktop workspace reviewing a pottery studio request](docs/briefready-desktop.png)

## Three engines that check each other

BriefReady is evidence-first, not a chatbot wrapper. AI suggests; the client's words confirm.

| Engine | Where it runs | What it does | What it can never do |
| --- | --- | --- | --- |
| **1. Grounding engine** | Your browser, instantly, no network | Deterministic TypeScript pipeline (segment → interpret → extract → build → verify) maps the request onto 12 scoping decisions and reads hedges, negations, exclusions, conflicts, dates and budgets. | Confirm anything that is not an exact quote at verified `[start, end]` offsets. |
| **2. On-device AI** | A Web Worker on your device | Three quantized ONNX models: MiniLM routes sentences, DeBERTa-v3 checks meaning (entails, neutral, contradicts), RoBERTa-SQuAD2 finds missing answers. They preload while you type. | Send client text off the device, or confirm a finding. |
| **3. Cloud AI gateway** | A stateless Cloudflare Worker | Routes **Let AI decide** and suggestions to Gemini, Groq, OpenRouter and Workers AI (Llama 3.3 70B) with backup keys and automatic failover. | Expose a key to the browser, or show an AI quote that does not match the request. |

If the cloud is busy, the on-device models and the rules still finish the review. If the models are still downloading, the rules answer immediately.

## What you can do with it

- **Paste and review:** one click turns a chat, email or thread into **Your brief** (*Brief → What changed → Client questions*), with copyable output in about a second.
- **See the proof:** click any line to highlight the client's exact words in the original request, and click back.
- **Settle what is open:** answer the prioritised questions yourself, or use **Let AI decide**. Every AI answer is labelled (*Chosen by Gemini · check it*), explained (*Why chosen*) and undoable.
- **Work in detail:** the calm 4-step Full Editor (*Brief → Checklist → Client questions → Findings*) keeps one highlighted way forward on every step.
- **Round 3 UI workflows (`finals`):**
  - **Client reply merge:** paste client replies after copying questions, inspect proposed changes side by side (`Original request` · `Changes` · `Client reply`), protect manual edits (`Keep my wording` / `Use client's answer`), submit with `Ctrl+Enter` / `Cmd+Enter`, select/clear all in bulk, undo cleanly, and block duplicate pastes.
  - **Launch scope vs Later (phase 2):** L5 engine + UI separate `Launch scope`, `Later (phase 2)`, and `Not included` across Checklist, Brief, `.md` / agent `SPEC.md` / brief copies, and move deliverables between phases across reload.
  - **On-device AI device check:** open from AI status (`120–250 MB` Wi-Fi notice), run the 3-request local benchmark across Round 2/Round 3 profiles, and copy `BenchResult` JSON + human summary.
  - **AI handoff, client send & print sign-off:** launch ChatGPT, Claude, Gemini, or Grok with copy-ready brief prompts (`Open in AI`) or download `SPEC.md`, send questions directly via WhatsApp / Email (`Recorded as sent`), print/save an ink-friendly Scope Sign-Off Sheet (`Print / Save PDF`), inspect `ScopeHistory`, recover raw text from errors (`ErrorBoundary`), and share text into BriefReady via PWA `share_target`.
- **Send it:** Copy brief, Copy as AI prompt, Copy message for the client (WhatsApp, Discord or email) and Markdown / `SPEC.md` download, with a manual-copy fallback if the clipboard is blocked.
- **Get oriented fast:** an interactive 3D studio intro and tour plays while the models warm up (skip, replay, touch swipe, reduced-motion fallback).

### Feature-to-Test Traceability (Gate C1 · see [docs/TESTING.md](docs/TESTING.md))

| Capability | Verified Suites & Evidence |
| --- | --- |
| 12-decision grounded engine, exclusions, soft wraps, conflicts | `src/engine/__tests__/labelled.test.ts` (`72` tests, `0` misses), `gate2.test.ts`, `engine5/6/7-patterns.test.ts`, `critic-audit.test.ts` |
| 3-model ONNX local AI & safety/abstention guards | `src/ai/__tests__/local-decide.test.ts`, `stage3-qa.test.ts`, `context-pipeline.test.ts`, `merge.test.ts` |
| Multi-provider Worker failover (Gemini / Groq / OpenRouter / Cloudflare AI) | `server/gemini-core.test.ts`, `server/ai-chain.test.ts`, `server/worker-gateway.test.ts` |
| Client reply merge UI, edit preservation, Undo & duplicate blocking | `src/ui/reply-merge.test.tsx`, `e2e/reply-merge.spec.ts` |
| Launch scope vs Later (phase 2), L5 phase engine & 5 export paths | `src/engine/__tests__/phase.test.ts` (`70` tests), `export-phase.test.ts` (`28` tests), `src/ui/launch-later.test.tsx`, `e2e/launch-later.spec.ts` |
| External AI handoff (`SPEC.md`), print sign-off, history & PWA share target | `src/ui/forged-workflows.test.tsx` (`6` tests), `e2e/forged-workflows.spec.ts` |
| Device benchmark contract & Device check UI | `src/ai/__tests__/bench-contract.test.ts` (`11` tests), `src/ui/device-check.test.tsx`, `e2e/device-check.spec.ts` |
| Hostile journeys (`25+` cases), `320px` overflow, `44px` hit boxes & WCAG AA | `e2e/hostile.spec.ts` (`@axe-core/playwright`, `0` violations) |
| Full desktop (`1440×900`) & mobile (`375×812`) flows | `e2e/*.spec.ts` (`151 passed, 9 viewport-scoped skips, 0 failed`) |

**Verified (`finals`):** `0` TypeScript errors (`app`, `node`, `worker`), `83` static files checked (`0` violations), **`56` Vitest files / `843` tests passed** (including 70-input labelled set `0` misses / `0` false confirmations), and **`151` Playwright checks passed (`9` viewport-scoped skips, `0` failed)** on desktop and mobile.

## Quick start (proven on Windows)

- **Node.js:** `v24.20.0` (requires Node `>=22`)

```bash
npm ci
npm run verify                   # typecheck + static safety check + unit/UI tests + production build
npx playwright test --workers=6  # full desktop (1440x900) and mobile (375x812) E2E + axe WCAG AA suite
npm run preview                  # serve production build locally at http://localhost:4173
```

## Documentation & Round 3 Records

- [Architecture diagram & ADRs](docs/ARCHITECTURE.md)
- [Test pyramid & blind-set scorers](docs/TESTING.md)
- [Physical phone benchmarks](docs/PHONE_RESULTS.md)
- [Freelancer user testing log](docs/USER_TESTING.md)
- [Known faults inventory](gates/finals/KNOWN_FAULTS.md)
- [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Development disclosure](DISCLOSURE.md)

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
5. **Your brief, guide & 4-step Calm Full Editor (`src/ui/GuidedReview.tsx`, `src/ui/guide.ts`, `src/ui/Intro.tsx`, `src/ui/ReviewSteps.tsx`):** Opening BriefReady launches an interactive Three.js poster wall & 4-scene 3D tour (with skip, replay, touch swipe, and 2D/reduced-motion fallback) while ONNX weights warm up. After **Review request** the person lands on **Your brief** (*Brief -> What changed -> Client questions*) with verified cards, anything **Also spotted**, and **Still open** questions answerable manually or via **Let AI decide** (marked *Chosen by AI* and undoable). **Open full editor** opens the 4-step working sheet (*1. Brief -> 2. Checklist -> 3. Client questions -> 4. Findings*) beside the clickable proof ledger.
6. **Multi-provider AI gateway (`server/gemini-core.ts`, `server/refine.ts`, `worker/`):** The browser never holds any API keys. Locally, `npm run dev` and `npm run preview` serve `/api/refine` on loopback only. In production, a stateless Cloudflare Worker holds 8 encrypted secrets across **Gemini** (primary + backup), **Groq** (primary + backup), **OpenRouter** (primary + backup), and **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` with strict `json_schema` output), enforces origin allowlisting, coalesces burst status checks, serves cached readiness under load, and allows only explicit frontend origins.

## How the three engines work, in detail

1. **Rules (always, in the browser).** Every Confirmed or Unclear item carries an exact quote by character offset.
2. **Local models (always, with 10s auto-retry).** Downloading starts on the first keystroke (~235 MB desktop, ~110 MB mobile, cached after first visit). All three models (`MiniLM`, `DeBERTa-v3-xsmall`, `RoBERTa-SQuAD2`) run in a Web Worker and add grounded checks without ever auto-confirming findings. If a device cannot run them, the rules result stands cleanly.
3. **Multi-provider cloud refinement (always on when a gateway is configured).** Runs through BriefReady's Worker gateway with automatic provider + backup-key failover across Gemini, Groq, OpenRouter, and Cloudflare Workers AI. Every suggestion citing client text must match the request verbatim (checked server-side and in the browser) and never creates or promotes a Confirmed finding without human action. If cloud providers are offline or throttled, rules + on-device ONNX still complete cleanly.

**What is sent:** Only the current request text and open decision/existing-findings context to BriefReady's stateless HTTPS gateway when cloud refinement runs; rules and ONNX keep text inside the browser. Free-tier upstream providers may log API prompts under their respective terms, so avoid pasting confidential secrets.

**Verification scope (`finals`):** `843 / 843` Vitest tests (`56` files, including the 70-input labelled suite and L5 `phase` / `export-phase` suites), `151` Playwright Chromium E2E checks across desktop and mobile (`9` viewport-scoped skips, `0` failed, `@axe-core/playwright` `0` WCAG AA violations), and two Round 2 `10,000`-message fuzz sweeps (`0` safety faults). Sealed Round 3 `L5` launch-vs-later is merged; `L3` reply matching and `L7` implied conflicts remain pending on `finals-engine`.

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
- **Templates & later-phase lists:** Client questions use grounded templates citing the client's wording; deferred `"later"`/`"phase two"` items are separated into dedicated `Later (phase 2)` sections across Checklist, Brief, and exports in `finals` (`1` dev Set L unsupported confirmation and `1` later-in-launch leak remain under Claude's ongoing `finals-engine` refinement).

## Development disclosure

See [DISCLOSURE.md](DISCLOSURE.md) for the full record of open-source libraries, AI coding assistants, and archived pre-window reference material excluded from this build.
