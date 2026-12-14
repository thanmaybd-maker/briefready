# BriefReady

**Turn a client conversation into a project brief you can defend, line by line.**

*CodeAstra India 2026 · Round 3 final submission · Thanmay BD*

| Round 3 public links | What to check |
| --- | --- |
| **Open the live app**;<br>[https://&#8203;briefready-finals.&#8203;pages.dev/](https://briefready-finals.pages.dev/) | Start a brief without signing in. [Try the two-minute walk&shy;through](#two-minute-walkthrough) with a sample request. |
| **GitHub Pages mirror**;<br>[https://&#8203;thanmaybd-maker.&#8203;github.io&#8203;/briefready/](https://thanmaybd-maker.github.io/briefready/) | Use the same app on GitHub Pages if the main site is slow to load. |
| **Public GitHub repository**;<br>[https://&#8203;github.com&#8203;/thanmaybd-maker/briefready](https://github.com/thanmaybd-maker/briefready) | Inspect the [submitted source code](https://github.com/thanmaybd-maker/briefready/tree/67234636c54910553c8b7f0273658c6b3830ecfd) or [run it locally](#run-locally). |
| [**Final product PDF**](https://drive.google.com/file/d/1Uq612XKFfRQ8aOc_yvHSL8TaP3afPgvf/view?usp=drive_link) | Compare the [three Round 2 commit&shy;ments](#three-promises-we-made-in-round-2) with the [release test results](FINISHED_WORK.md). |

[See a client reply arrive](#after-sending) · [Features](docs/FEATURES.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [The story behind the build](docs/JOURNEY.md)

> Build a modern website quickly.

A freelancer can quote for a website. Can they promise a launch date? Somewhere between a WhatsApp message and a project estimate, *quickly* can become *three weeks*. Both people can walk away believing the other agreed.

BriefReady keeps the client's exact words beside the work. See what belongs at launch, what can wait, what was ruled out and what you still need to ask. When the client answers, the brief updates without losing the original message.

## A note from Thanmay

I spent sleepless hours on an opening I’m perfectly happy for you to skip.

In the [third scene](https://briefready-finals.pages.dev/?intro=1), a magnifying glass moves across that sentence. I wanted you to be able to drag it. Then there was a much smaller decision. What if you’re on a phone and you miss? Touch the word anyway. The glass comes to you.

[![The interactive magnifying glass enlarges “quickly” in the BriefReady tour](docs/briefready-lens.png)](https://briefready-finals.pages.dev/?intro=1)

I think about that little interaction when people ask me what I did with AI. I had three coding assistants and three models running in the browser, and a friend still had to ask me why I was showing him four panels when he’d only given me one sentence.

That question changed the first page. Learning to ask questions like it changed me.

**[Read my story · You don’t have to catch the magnifying glass →](docs/JOURNEY.md)**

---

## Two-minute walkthrough

[**Open the live workspace**](https://briefready-finals.pages.dev/?intro=0) · [Take the interactive tour](https://briefready-finals.pages.dev/?intro=1) · [Use the GitHub Pages mirror](https://thanmaybd-maker.github.io/briefready/?intro=0)

[1. Review the request](#1-review-the-request) → [2. Ask the client](#2-ask-the-client) → [See both screens](#after-sending) → [3. Check the export](#3-check-the-export)

No account or API key is required. **Cloud refinement is on by default** for new hosted reviews. Switch it off before reviewing to keep analysis on your device.

### 1. Review the request

Paste this sample into **Client request** and select **Review request**.

> Build a website for a pottery studio. We need a gallery and a contact page at launch. Add online booking in phase 2. No login.

Choose **Proceed: see what changed → Open full editor → Checklist**. Check that the gallery and contact page are in **Launch scope**, booking is under **Later (phase 2)** and login is under **Not included**. Select **Source** to see the exact words behind a decision.

![The pottery studio checklist separates three launch items, later booking and excluded login beside the original request](docs/briefready-desktop.png)

### 2. Ask the client

Choose **Ask client**. Pick either route below. You can test both without sending a message to anyone.

| To try | Choose | What happens next |
| --- | --- | --- |
| **A pasted reply** | **Paste client reply** | Enter `5 pages please`, select **Check reply**, then **Apply 1 change**. [Check the exported brief](#3-check-the-export). |
| **A live reply** | **Copy interactive link** | Look for **Synced live · v1**. Open the copied link in another browser or on a phone. [Follow the reply below](#after-sending). |

To share with a real client, choose **WhatsApp**, **Gmail** or **Email**, then **Copy questions** or **Interactive link (live data updates)**. Review the message and send it in the chosen app. **Preview as client** lets you check the layout first.

### After sending

| Where to look | What to do | After sending |
| --- | --- | --- |
| **Client’s phone** | Open the copied link, enter `19 March 2027` for the launch date and tap **Submit answers**. | **Answers received** confirms the reply reached the project. |
| **Owner’s workspace** | Keep the original tab open and look for **Client replies**. | **Version 1** shows the date and **1 applied**. **Waiting for Version 2** means the same link now shows the remaining questions. |

| Client view · Enter the deadline | Owner view · Share the link and check the reply |
| :---: | :---: |
| <img src="docs/briefready-client.png" alt="The client enters 19 March 2027 on a phone" width="240"> | <img src="docs/briefready-share.png" alt="Sharing controls with Copy interactive link, Preview as client and Paste client reply" width="520"><br><br><img src="docs/briefready-applied.png" alt="Client replies shows 19 March 2027 applied to version 1, Undo answer and Waiting for Version 2" width="520"> |

A clear answer to an unchanged open question can apply automatically. Ambiguous or conflicting replies wait for review. Anyone with an active client link can view the published scope and reply. Choose **Stop sharing** when you finish testing.

### 3. Check the export

Choose **Finish review → Copy brief**. With the pasted reply, look for **5 pages**. With the live link, look for **19 March 2027**. In either case, booking stays in phase two, login stays excluded and unanswered questions appear under **These issues are not resolved**.

![The original request and the five-page answer on either side of the proposed edit](docs/briefready-reply.png)

[Back to submission links](#briefready) · [Open the public repository](https://github.com/thanmaybd-maker/briefready) · [View the production checks](FINISHED_WORK.md#production-verification)

## Three promises we made in Round 2

The [Round 2 build](https://github.com/thanmaybd-maker/briefready/tree/d8330d8) could start a brief. For the [final submission](https://github.com/thanmaybd-maker/briefready/tree/67234636c54910553c8b7f0273658c6b3830ecfd), we followed the conversation past that first draft.

| What we wanted to improve | What changed | What the release checks showed |
| --- | --- | --- |
| **Understand the reply** | Match “1A, 2C” to the questions and choices the client actually received. Preserve manual edits and let the owner undo changes. | On the R3 reply set, **32 of 44** expected answers matched correctly, **45 of 46** intentionally open answers stayed open and **0** manual edits were lost. |
| **Keep later work out of launch** | Give each item one place across the brief, checklist, client view and exports. | In 30 previously used requests, missed launch requirements fell from **43 to 0** out of 92. Deferred items included at launch fell from **7 to 0** out of 51. Three unsupported launch confirmations remained. |
| **Improve local AI on real devices** | Check implied conflicts, release model memory on smaller devices and let people run a reproducible device check. | The compact profile caught **6 of 6** labelled conflicts in A3. It also added two findings across 32 clean requests. One physical budget Android check is complete. Matched device comparisons remain open. |

These are results on specific test sets. A correct quotation can still be attached to the wrong decision. **Read the evidence before sending the brief.**

<details>
<summary>See the engine changes, scoring details and earlier PDF results</summary>

### 1. Client reply merging (`src/engine/reply.ts`, `src/ui/liveMerge.ts`)

- **Separate reply documents:** Each pasted reply (`Reply 1`, `Reply 2`...) is stored as its own document inside `Conversation` (`src/engine/types.ts`) so original request character offsets never shift.
- **Side-by-side proposed changes:** Shows **Original request**, **Changes**, and **Client reply** together, highlighting quotes in both texts (and stepping cleanly on phones).
- **Numbered, lettered & natural answers:** Parses numbered answers (`2. 40k`), lettered picks (`1A, 2C`, `3) b`, `Q1: B`, `2) B`, `3A 45k`), multi-pick and comma-separated lines, copied option phrases, yes/no responses, bare date acknowledgements, WhatsApp exports, and Hinglish cues (`baad mein dekhenge`, `budget 30k se zyada nahi`).
- **Protection of manual edits:** Owner wording stays protected behind **Keep my wording** by default (while pure AI guesses never block incoming client answers).
- **Duplicate handling, selective apply & Undo:** Detects re-pasted replies (`This reply is already merged`), keeps uncertain changes unticked by default, lets the reviewer tick individual items, and supports exact **Undo**.
- **Versioned interactive client links:** Records `sentQuestionIds` and `sentOptions` per send so replies always resolve against the exact version sent, even if questions are reordered later. On `#live=` links, clear answers to unchanged open decisions apply automatically after strict calendar/amount validation, while conflicting, stale, or ambiguous answers queue in **Client replies** for owner review.

**Recorded R3 reply evaluation (`gates/finals/sets/extra/set-R3.json`, 16 cases):**

| Measure | Verified on `6723463` | Earlier pre-release snapshot (Final PDF) |
| --- | ---: | ---: |
| Expected answers resolved accurately | **32 / 44** | 31 / 44 |
| Intentionally open answers kept open | **45 / 46** | 45 / 46 |
| Manual edits lost | **0** | 0 |
| Source grounding failures | **0** | 0 |

On `6723463`, `4` answers resolved under a different decision key, `1/14` must-not-confirm phrases were wrongly confirmed, `2/3` new items and `3/3` deferred items were captured, and `0` labelled phrases were dropped silently.

### 2. Launch scope vs. later phases (`src/engine/phase.ts`, `src/engine/scope.ts`)

Separates **Launch scope**, **Later (phase 2)**, and **Not included** across prose cues, headings (`Phase 1:`, `Later:`, `Could have`, `Won't have`, `v2:`, `wishlist`), markdown tables, contrast turns, and interactive **Move to later** / **Move to launch** controls. Traps such as *"no later than"* or client handoffs (*"we will send content later"*) remain protected. Brief, checklist, client views, and all exports read from the same canonical assignment.

On **14 December 2026**, we ran a 30-request regression comparison between the Round 2 baseline (`d8330d8`) and the final rules engine (`6723463`) using `gates/finals/score-phase.mjs`:

| Measure across 30 regression requests | Round 2 · `d8330d8` | Final · `6723463` |
| --- | ---: | ---: |
| Missed launch requirements | 43 / 92 | **0 / 92** |
| Unsupported launch confirmations | 13 | **3** |
| Deferred items placed in launch | 7 / 51 | **0 / 51** |
| Deferred items correctly listed under Later | 0 / 51 | **47 / 51** |
| Source grounding failures | 0 | **0** |

*Unsupported launch confirmations* count deferred items placed into launch (`7` → `0`) plus wrongly confirmed tentative or reference-only mentions (`6` → `3`). To reproduce, concatenate all 8 cases from `gates/finals/sets/gemini/g1-L.json`, all 8 from `gates/finals/sets/gemini/g2-L.json`, and the first 14 cases from `gates/finals/sets/extra/set-L3.json` in file order (stored locally at coordination/phase-30.json, SHA-256 `03aeaee200be455e830a1ba490f21cda1bd354850a2130381fb644f5cbc7e94e`) and follow [the reproduction steps](FINISHED_WORK.md#reproduce-the-30-request-comparison). These regression cases have been used before. Independent testing remains on the roadmap.

### 3. On-device AI quality & performance (`src/ai/`, `src/engine/dependencies*.ts`)

- **3-stage Web Worker pipeline:** [MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) routes clauses, [DeBERTa-v3-xsmall NLI](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) runs natural-language inference, and [RoBERTa-SQuAD2](https://huggingface.co/onnx-community/roberta-base-squad2-ONNX) extracts answer spans.
- **56 dependency rules + NLI implied conflicts:** Expanded across `src/engine/dependencies.ts` (`22` core), `src/engine/data-dependencies.ts` (`19` data/business), and `src/engine/production-dependencies.ts` (`15` production/arithmetic constraints) paired with `src/ai/dependency-nli.ts` to catch tensions (such as a personal dashboard alongside *"no login"* or unit prices exceeding a cap) as strictly **Unclear** findings with both verbatim quotes and a single clarifying question.
- **Compact vs. full model profiles:** Devices with `<= 4 GB` RAM use the compact profile (`~115.8 MB`), keeping MiniLM and DeBERTa resident and releasing RoBERTa after self-test (`verified-unloaded`). Warm desktop devices run the full 3-model profile (`~241.1 MB`). Cross-origin isolation (`COOP: same-origin`, `COEP: require-corp`) on Cloudflare Pages enables up to 4 ONNX threads (versus 1 thread on GitHub Pages).
- **Device Check (`src/ai/bench.ts`, `src/ui/DeviceCheckPanel.tsx`):** Fixed-workload benchmark measuring download size, cold/warm/per-model load times, per-request timings, available JS heap memory, output SHA-256 hash parity, cross-origin isolation/thread count, and exact build commit (`briefready-production@<commit>`), with JSON copy/download and `scripts/phone-ram.ps1` USB Chrome memory capture.
- **Compact A3 evaluation (`gates/finals/sets/extra/set-A3.json`):** Caught **6 / 6** labelled conflicts, **0** false conflict alarms (`0/115` protected phrases broken), **0** uncategorised findings, **0** grounding failures, and **2** AI-added findings across **32** clean requests (`aiAddedOnClean: 2`, summarized as **2 / 32** clean cases flagged in the Final PDF).
- **Mobile verification status:** A physical budget Android phone check (`KF-01`) was completed on 14 Dec 2026. A friend also reported successful use on an older Android phone, believed to be an Infinix Hot 20 5G (exact specifications and OS version unconfirmed). Comparable multi-tier Android measurements and independent locked evaluation remain on the [roadmap](ROADMAP.md).

</details>

## From first message to handoff

| Stage | What you can do |
| --- | --- |
| **Start** | Paste a chat, import WhatsApp text, drop a `.txt`, `.md` or `.eml` file, or share text to the installed Android app. |
| **Read the evidence** | Follow a quote to the request or the reply that supplied it. Use **Point to it** to correct a match, or add a missing answer in your own words. |
| **Decide** | Compare the original and updated brief. Move work between launch and later, edit the checklist, inspect **Why chosen**, preview AI edits and undo changes. |
| **Ask** | Send up to 30 questions with lettered options by WhatsApp, Gmail or email. Choose text or a live link. Paste answers, compare versions and keep your wording where it matters. |
| **Save** | Resume a draft, manage up to 12 saved projects, undo a deletion or back up and restore projects as JSON. |
| **Hand off** | Copy the brief or a launch prompt, download Markdown, print a sign-off sheet, save a PDF or open ChatGPT, Claude, Gemini or Grok with a prompt or coding specification. |

[Full feature inventory and test mapping](docs/FEATURES.md)

<details>
<summary>Explore the 218 commits since Round 2 by feature and source file</summary>

Between Round 2 (`d8330d8`) and the final release (`6723463`), **218 commits across 393 files** transformed BriefReady from a local draft generator into a full client-confirmation workflow:

1. **Interactive Cross-Device Live Client Links (`#live=`) & Auto-Sync (`worker/src/shareObject.ts`, `src/ui/useLiveOwner.ts`, `src/ui/LiveClientView.tsx`, `src/ui/LiveInbox.tsx`):**
   - Backed by the `PublishedLink` SQLite Durable Object (`POST /api/share`) with separate 48-hex owner/client capability tokens, origin isolation, **14-day TTL**, explicit **Stop sharing** revocation (HTTP 410), and offline `#client=` compressed hash fallback.
   - **Automatic debounced live-link syncing (`800 ms`):** Owner edits sync to the same `#live=` URL (`Synced live · vN`), with `LiveInbox` grouping incoming answers under **Version 1**, **Version 2**, etc. (`Waiting for Version N`).
   - **Client-side reconfirmation & 5-second follow-up loop:** If the owner updates scope mid-reply, the client page preserves unchanged answers and highlights only changed questions for reconfirmation. After submission, `LiveClientView` polls every 5 seconds in the same tab for follow-up questions or zero-question **Scope confirmation**.
   - **Strict live-merge validation (`src/ui/liveMerge.ts`):** Blocks invalid calendar dates (`31 February`), ambiguous `03/04/2027` splits, non-budget bare currency on wrong fields, and noncommittal replies (*"I do not know"*), auto-applying clear answers only to unchanged open questions and notifying + jumping to `#live-reply-review`.

2. **Smart Rechecking, Stale Guards & `Finish review` Gate (`src/engine/agreement.ts`, `src/engine/reviewIssues.ts`, `src/ui/GuidedReview.tsx`):**
   - Final exports (**Copy brief**, **Copy as AI prompt**, **Open in AI**, **Print / Save PDF**, **Download .md**) unlock on explicit **Finish review** (or **Finish review & choose AI**) and carry **These issues are not resolved** into every output when open items remain.
   - **Substantive change detection (`agreementKey`):** Spelling or wording refinements keep finished exports unlocked, while real changes to budget, deadline, deliverable, or launch scope automatically reopen review.
   - **Dirty inline-edit guards & fresh tracing:** Unsaved field/custom/Q&A edits trigger a `role="alertdialog"` (**Save changes & continue** / **Discard edit & continue** / **Return to editing**) before switching steps, exporting, or saving; **Point to it** starts with a clean selection per field; and **Findings** / **Checklist** edits sync immediately across every tab and export.

3. **Phase Controls, `ScopeHistory` & Up to 30 Open Questions (`src/engine/build.ts`, `src/ui/ReviewSteps.tsx`, `src/ui/ScopeHistory.tsx`):**
   - Interactive **Move to later** / **Move to launch** controls directly on Brief and Checklist rows (persisted across re-checks and reloads, automatically reopening or closing linked questions).
   - Centered 3-color **Launch, Later & Not Included** comparison on **What changed**, expandable `ScopeHistory` audit trail, and a ready-made mid-project scope reminder (**WhatsApp** / **Gmail** / copy).
   - Raised `MAX_QUESTIONS` from 7 to **30** so all open client questions show up front, with adaptive preset options and custom **D–H** reply choices, synced with browser Back/Forward history (`src/ui/useReviewHistory.ts`).

4. **Intelligent Editing, Import, Backups, Exports & Hardening:**
   - **Edit with AI (`src/ui/IntelligentEdits.tsx`):** Previews wording polish, missing deposit questions, phase corrections, and grounded additions side-by-side (`Current` vs `Proposed`) across **Brief**, **Checklist**, and **Also spotted**, with selective apply, cross-panel dismissal sync, and grouped Undo.
   - **WhatsApp & PWA import (`src/ui/Composer.tsx`, `public/manifest.webmanifest`):** Drag-and-drop or pick `.txt`, `.md`, or `.eml` chat exports (ignoring system/media/deleted notices and chat timestamps), share text directly into the installed Android PWA (`share_target`), and trim oversized `> 50,000`-character pastes safely.
   - **Draft recovery & multi-brief workspace (`src/ui/SavedBriefsDrawer.tsx`, `src/ui/savedBriefs.ts`):** Tab-scoped **Resume** / **Discard** draft recovery; **Saved briefs drawer** supporting up to **12** projects (`projectId` identity, 3-way multi-tab conflict merge, explicit Replace/Backup prompt at capacity, **Undo delete**, and 16 MB JSON backup/restore).
   - **Unified `ShareDesk` & branded handoff (`src/ui/ShareDesk.tsx`, `src/ui/AiHandoffMenu.tsx`, `src/ui/PrintScopeSheet.tsx`, `src/utils/specExport.ts`):** **WhatsApp**, **Gmail**, and **Email** each open a 2-option picker (**Copy questions** vs **Interactive link**); **Open in AI** launches **ChatGPT**, **Claude**, **Gemini**, or **Grok** with standard prompts or coding-agent `SPEC.md`; **Print / Save PDF** renders a formatted **Scope Sign-Off Sheet**.
   - **Accessibility and language checks:** Hinglish negations/timings, GST minor-unit arithmetic verification, `Signal` design tokens, `44 px` touch targets, `320–1440 px` and `150%` zoom reflow, no axe violations in the tested flows, strict build-time CSP, and Three.js `webglcontextlost` recovery.

</details>

## How it works

```mermaid
flowchart TD
    A["Client message"] --> B["Browser rules · 12 decisions and 56 dependency checks"]
    A --> C["On-device AI · MiniLM, DeBERTa, RoBERTa"]
    A -->|Cloud refinement enabled| D["Cloudflare Worker and AI providers"]
    C --> E["Check the quoted words against the request"]
    D --> E
    B --> F["Review the brief, evidence and open questions"]
    E --> F
    F --> G["Ask the client by message or live link"]
    G --> H["Match the reply to the questions sent"]
    H --> F
    F -->|Finish review| I["Brief, checklist, PDF, Markdown or AI handoff"]
```

- **In the browser**, React and TypeScript run the review. Rules work without a model download. A Web Worker uses Transformers.js and ONNX Runtime Web to run the three pretrained models. Source references use exact character positions in the original request or a particular reply. If AI is unavailable, the rules still produce a review.
- **With cloud refinement on**, the current request, relevant brief details and open decisions go to a Cloudflare Worker. It can use Gemini, Groq, OpenRouter or Workers AI. Providers may retain prompts. Avoid secrets and confidential identifiers. Restored drafts and incoming replies default to local handling.
- **When you publish a live link**, the Worker stores the client-facing title, scope, proposals, questions, options and replies in a Cloudflare Durable Object. The sharing endpoint omits private notes, draft history and the raw request. Edits sync to the same link. It expires 14 days after the last publication or when you choose **Stop sharing**.
- **When you hand off to another AI**, check the prompt before sharing it. **Open in AI** copies the text and opens the selected assistant, prefilling where supported. Prefilled text is sent to the destination when the page opens.

[Architecture and design decisions](docs/ARCHITECTURE.md) · [Worker setup](worker/README.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Product decisions](docs/QUESTIONS_AND_ANSWERS.md)

## Run locally

Use Node.js 22 or newer, npm and Git.

```bash
git clone https://github.com/thanmaybd-maker/briefready.git
cd briefready
npm ci
npm run dev
```

No credentials are needed for rules, local models or pasted replies. See the [gateway instructions](worker/README.md) for cloud refinement and live sharing.

## Verify the release

Stop the dev server before running browser checks. The preview uses port 4173.

```bash
npm run check:docs
npm run verify
npx playwright install chromium
npm run test:e2e
node gates/finals/check-all.mjs
```

| Recorded on the submitted app revision `6723463` | Result |
| --- | --- |
| TypeScript, static checks and production build | Passed · 117 source files checked · 4 preview tests passed |
| Vitest with model weights | 2,337 passed across 155 files |
| CI configuration with `BRIEFREADY_SKIP_REAL_MODELS=1` | 2,330 passed · 7 real-model tests skipped |
| Playwright desktop and mobile | 268 passed · 44 project-specific skips |
| Finals regression checks | 8 of 8 passed |

The [verification record](FINISHED_WORK.md) separates the earlier PDF results, the final code checks and the live two-browser run with AI disabled. [Cloudflare Pages](https://briefready-finals.pages.dev/) hosts the submitted app. [GitHub Pages](https://thanmaybd-maker.github.io/briefready/) rebuilds on pushes to `main`, including documentation updates. The `finals` branch is maintained separately.

## Limits and next steps

Requests are limited to 50,000 characters. Dates use day-first parsing. BriefReady works primarily in English with some Hinglish support. Mixed-language replies, indirect wording and implied requirements can still be misread. The first local model download is substantial, and cloud services can reach their quotas.

Next we want to watch five independent freelancers use the app, compare physical Android devices, evaluate fresh requests and reduce false positives in mixed-language conversations. The [study plan](docs/USER_TESTING.md) and [roadmap](ROADMAP.md) describe what remains to be measured.

## Who built BriefReady

**Thanmay BD** led this solo entry, set the product direction, made the design and workflow decisions, coordinated the work and verified the release. **Claude**, **Gemini through Antigravity** and **Codex** contributed across the engine, interface, tests, deployments and documentation. The [development disclosure](DISCLOSURE.md) records the work by contributor and round.

[Read Thanmay’s story](docs/JOURNEY.md) · [Browse the changelog](CHANGELOG.md) · [See the submitted source](https://github.com/thanmaybd-maker/briefready/tree/67234636c54910553c8b7f0273658c6b3830ecfd)
