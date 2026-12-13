# BriefReady

**Turn one messy client message into a project brief you can defend, line by line.**

Freelancers lose time and money when a client's chat or email is read loosely: a "maybe" becomes a promise, a "no blog" gets built anyway, two launch dates go unnoticed. BriefReady reads the message the way a careful project lead would. Every **Confirmed** item in the brief quotes the client's own words, character for character, and everything else is marked **Unclear** or **Missing** with the question to ask next. When the client replies, BriefReady merges the reply into the brief, again with a quote for every change.

- **Round 3 build (branch `finals`, cross-origin isolated):** https://briefready-finals.pages.dev/
- **GitHub Pages release (branch `main`, synced to Round 3):** https://thanmaybd-maker.github.io/briefready/
- **Source:** https://github.com/thanmaybd-maker/briefready

No sign-up and no API key. The rules and the on-device models run in your browser.

![BriefReady desktop workspace reviewing a pottery studio request](docs/briefready-desktop.png)

## Try it in two minutes

1. Open the Round 3 build and paste a client message, or press the worked example. Press **Review request**.
2. **Your brief** walks through *Brief → What changed → Client questions*. Click any line to see the client's exact words highlighted in the request.
3. Press **Copy message for the client**. The questions are numbered with lettered replies, so the client can answer "1A, 2C".
4. Press **Paste client reply**, paste the answer and press **Check reply**. Each proposed change quotes the reply; tick what you accept and apply it.
5. **Open full editor** shows the brief, the checklist (**Launch scope**, **Later (phase 2)**, **Not included**), the client questions and the findings beside the proof.

A worked request and reply that show all three Round 3 improvements: [FINISHED_WORK.md](FINISHED_WORK.md#3-round-3-three-improvements--built--measured).

## Run it locally

You need Git and Node.js 22 or newer (npm comes with it). No accounts, keys or `.env` file are needed.

```bash
git clone https://github.com/thanmaybd-maker/briefready.git
cd briefready
git checkout finals          # or main (both point to the verified Round 3 build)
npm ci                       # installs the exact locked dependencies
npm run dev                  # open the address Vite prints, usually http://localhost:5173
```

Check it:

```bash
npm run verify               # typecheck + static safety check + unit and UI tests + production build
npx playwright install chromium   # once, downloads the browser for the end-to-end tests
npm run test:e2e             # builds, serves on http://localhost:4173, runs desktop 1440x900 and mobile 375x812
npm run preview              # serve the production build at http://localhost:4173
```

Seven unit tests run the real ONNX models. The first run downloads about 241 MB from Hugging Face into `node_modules/@huggingface/transformers/.cache`; without access to huggingface.co those seven are skipped and the rest still run. Set `BRIEFREADY_SKIP_REAL_MODELS=1` to skip them on purpose.

Checked on Linux (Node 22, npm 10) and Windows (Node 24, npm 11). Results are in [FINISHED_WORK.md](FINISHED_WORK.md).

## What you can do with it

- **Review a request:** one click maps a chat, email or thread onto 12 scoping decisions (deliverable, pages, features, integrations, content, assets, platform, hosting, deadline, budget, acceptance, exclusions), each **Confirmed**, **Unclear** or **Missing**.
- **See the proof:** every Confirmed or Unclear line quotes the client at checked character offsets; click it to highlight the words in the request.
- **Settle what is open:** answer the questions yourself, or use **Let AI decide**; every AI answer is labelled, explained (**Why chosen**) and undoable.
- **Ask the client:** up to seven ranked questions, ready for WhatsApp, Gmail or email, with lettered quick replies that fit each question and a shareable Client Scope Link.
- **Merge the client's reply (Round 3):** answers, additions, removals, moves to later and corrections, each quoting the reply, shown beside the request and the reply; nothing applies until you tick it, and your own edits are kept.
- **Launch scope and later phases (Round 3):** later items ("phase 2", "after launch", "if budget allows") are kept out of the launch checklist and every export.
- **On-device AI (Round 3):** implied conflicts (a member dashboard with "no login") are flagged with both quotes; the models run on up to four threads on the Round 3 site; a Device check measures them on your own phone or laptop.
- **Hand it over:** copy the brief, an AI prompt, Markdown or SPEC.md, open it in ChatGPT, Claude, Gemini or Grok, or print a scope sign-off sheet.

The complete list, with the tests that cover each feature: [docs/FEATURES.md](docs/FEATURES.md).

## How it works

| Engine | Where it runs | What it does | What it can never do |
| --- | --- | --- | --- |
| **1. Rules** | Your browser, instantly, no network | TypeScript pipeline (segment → interpret → extract → build → verify): hedges, negations, exclusions, conflicts, dates, budgets, launch vs later, 58 requires/excludes rules, and the reply reader. | Confirm anything that is not an exact quote at verified `[start, end]` offsets. |
| **2. On-device AI** | A Web Worker on your device | Quantized ONNX models: MiniLM routes clauses, DeBERTa-v3 checks meaning and implied conflicts, RoBERTa-SQuAD2 finds missing answers (phones and devices with 4 GB of memory or less load the first two). | Send client text off the device, or confirm a finding. |
| **3. Cloud AI gateway & live links (optional)** | A Cloudflare Worker (`briefready-gateway`) | **Let AI decide**, default-on cloud refinement, and live `#live=` client links via `PublishedLink` Durable Objects with 14-day alarm cleanup and explicit revoke. | Expose a key to the browser, leak private request text onto client links, or confirm a finding without a quote. |

If the cloud is busy, the rules and the on-device models still finish the review, and manual `Copy` / `Paste client reply` always work as fallbacks. While the models download, the rules answer immediately. Without a gateway (no `VITE_REFINE_URL` at build time) the app makes no external API calls at all.

**What is sent:** with a gateway configured, `"Cloud refinement on · What gets shared"` is enabled by default (and can be switched off at any time), sending only the current request and open decisions to BriefReady's Worker over HTTPS; restored drafts and incoming replies stay local by default. Free-tier providers may log prompts under their own terms, so do not paste secrets. When you explicitly create a **live `#live=` link**, only the published client-facing scope, questions, choices, and client answers are held in the `PublishedLink` Durable Object for up to 14 days (or deleted immediately on **Stop sharing**). Rules and on-device models keep all request text in the browser.

Design and decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Round 3: the three improvements named at Round 2

| Improvement | First run on sets not seen before | Details |
| --- | --- | --- |
| **1. Merge the client's reply** | Sealed reply set: 8 of 13 expected answers merged under the right decision (Round 2: no reply merge); 0 of 7 hedges or other people's ideas confirmed; 0 manual edits lost. | [FINISHED_WORK.md](FINISHED_WORK.md) |
| **2. Launch scope vs later phases** | Sealed set of 15 requests: unsupported launch confirmations 6 → 3; later items shown as launch scope 4 of 31 → 0 of 31; later items listed under Later 0 of 31 → 18 of 31. | [FINISHED_WORK.md](FINISHED_WORK.md) |
| **3. Sharper on-device AI, on real phones** | Blind set A2: implied conflicts caught 0 of 12 → 3 of 12 (11/12 after fixes); AI findings filed under no decision 7 → 0; physical budget Android phone check completed. | [FINISHED_WORK.md](FINISHED_WORK.md) |

What is not met yet is listed on that page, as measured.

## Tests

- `npm run verify`: 0 type errors (app, node, and worker); static check over 116 source files, 0 violations; 4 preview-build release tests passed; 149 Vitest test files with 2,270 tests passed (2,263 passed and 7 skipped with `BRIEFREADY_SKIP_REAL_MODELS=1` or without Hugging Face access); production build.
- `npm run test:e2e`: 231 passed, 33 skipped, 0 failed across desktop (1440x900) and mobile (375x812) (including `e2e/live-replies.spec.ts` two-context cross-device live reply checks and `e2e/user-testing-session.spec.ts` automating T1–T6; repeatability check: `e2e/intro.spec.ts` `Esc skips` x25 -> 50 passed). The 33 skips are project- or viewport-scoped tests that run on their matching target.
- Blind sets sealed before any Round 3 change, random-merge fuzzing (`node gates/finals/fuzz-merge.mjs`: 10,000 merges per seed, 0 faults), large-paste timing and the axe accessibility scan: [FINISHED_WORK.md](FINISHED_WORK.md).

## Known limitations

- **English only.** Replies also understand a few common Hinglish phrases ("baad mein dekhenge"). Unfamiliar wording is left **Missing** or **Unclear** rather than guessed as **Confirmed**.
- **Dates** are read day-first (`en-GB`, so `03/04` is 3 April). Relative durations ("within 2 weeks", "soon") stay **Unclear**.
- **Budgets** need a currency mark (`₹`, `Rs`, `INR`, `$`, `€`, `£`) or a budget cue ("Budget is 50k", "1.5 lakh"). Bare numbers, turnover, hosting fees, ticket prices and order thresholds are not read as the budget.
- **Current setup:** phrases such as "right now everything happens on WhatsApp" rely on phrasing heuristics.
- **Size:** one pass reviews up to 50,000 characters; longer pastes ask to trim or to review the first 50,000.
- **Reply merge:** on the sealed reply set, 5 of 13 expected answers were missed or filed under the wrong decision on the first run. Nothing applies without a click, and Unclear changes start unticked.
- **Launch vs later:** on the sealed request set, 20 of 49 launch requirements were missed and 13 of 31 later items were not listed under Later on the first run.
- **On-device AI:** the first visit downloads 115.8 MB on the compact profile or 241.1 MB on the warm profile (then cached). On clean requests it raises as many checks to dismiss as Round 2, or one more. Physical budget Android phone check is completed ([FINISHED_WORK.md](FINISHED_WORK.md)).
- **Cloud AI** needs a configured gateway and quota, and its suggestions can be wrong, which is why none is saved or confirmed without a person choosing it.

Full verification & declared limits ledger: [FINISHED_WORK.md](FINISHED_WORK.md).

## Documentation

- [Features and the tests behind them](docs/FEATURES.md)
- [Architecture and implementation](docs/ARCHITECTURE.md)
- [Finished & tested work (verification, improvements, faults & phone check)](FINISHED_WORK.md)
- [User testing (pending)](docs/USER_TESTING.md)
- [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Development disclosure](DISCLOSURE.md) · [Design system](docs/DESIGN_SYSTEM.md)

## Optional: the cloud AI gateway

For development, put a key in `.env.local` (read by the dev and preview server only, never bundled):

```bash
echo "GEMINI_API_KEY=your-key" > .env.local
npm run dev
```

For a live site, deploy the Worker and build against it:

```bash
cd worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY        # stored by Cloudflare, not in git; other provider keys: worker/README.md
npx wrangler deploy                           # prints https://briefready-gateway.<you>.workers.dev
# then, from the repository root:  VITE_REFINE_URL=https://briefready-gateway.<you>.workers.dev/api/refine npm run build
```

The build adds that Worker origin, and nothing else, to the page's Content Security Policy. Limits and origin settings: `worker/README.md`.

`gates/teacher/` asks Gemini to write and label fresh test requests, scores the rules against them and writes a disagreement report for a person to judge. No model is trained; people write every rule fix.

## Development disclosure

Which AI tools and libraries were used, who built which part, and when each change was made: [DISCLOSURE.md](DISCLOSURE.md).
