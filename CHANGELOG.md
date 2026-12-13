# Changelog

Times are IST, taken from the commit history. Round 2 was submitted as `d8330d8` on 9 Dec 2026 at 06:36. Commits made on Thanmay's machine by Antigravity or Codex carry the author name "Thanmay BD"; Claude's carry "Claude". See [DISCLOSURE.md](DISCLOSURE.md) for who did what.

## Inside the Round 3 window (from 11 Dec 23:59)

### 14 Dec

- 01:30 IST · Antigravity · Consolidated all completed/tested markdown reports (testing matrix, requirement matrix, Round 3 improvement measurements, physical budget Android phone check marked done by Thanmay closing `KF-01`, and known-faults inventory) into [FINISHED_WORK.md](FINISHED_WORK.md) and removed those redundant tested `.md` files, leaving only the three unchecked human/Monday items open.

### 13 Dec

- 23:30 IST · Antigravity · Final zero-defect closure pass and doc consolidation ([FINISHED_WORK.md](FINISHED_WORK.md)):
  - **Engine (`src/engine/__tests__/audit-closure.test.ts`):** CRLF-safe quote history span remapping (`analyze.ts`), clean plain-text/Markdown exports (`export.ts`: removed extraneous headings, escaped `~`, added `(edited)`, fixed `"Build a a..."` and empty header), `approved ... for this build` budget/acceptance disambiguation (`lexicon.ts`, `extract.ts`), double-negation & indirect-question guards, CRLF soft-break unwrap, speaker/header suppression, case-sensitive `ms.`, thousands-comma split, `[x]` trim, and same-scalar reply reaffirmation guards.
  - **AI & Worker gateway (`scripts/vitest-global-setup.mjs`, `src/ai/__tests__/browserAi.test.ts`, `src/ai/cloud.test.ts`, `server/worker-gateway.test.ts`):** sequential ONNX pre-warm closing `KF-15`, tightened Stage 2 NLI clean-request noise filters (`KF-04`), multi-provider local env loading (`KF-10`: `GEMINI_`, `GROQ_`, `OPENROUTER_`, `CLOUDFLARE_` + `GEMINI_API_KEY_BACKUP`), Limiter expired-key eviction, `PER_IP_PER_MINUTE` clamping, HTTP 200 `{ error }` -> `502`, CRLF-safe cloud quoting, grounded cloud conflict suggestions (`KF-52`), browser AI `AbortSignal` & fenced JSON parsing, and `worker/tsconfig.json` added to `npm run typecheck`.
  - **UI, Intro & accessibility (`src/ui/audit-closure-ui.test.tsx`):** `UX-04` notice banner (`Update request text`), `AI-MERGE-09` filtering in `"Also spotted"`, `FE-04`/`FE-13`/`FE-16`/`ZD-RELOAD-04`, `AiStatus` focus return (`ENG-12`), Three.js `Intro` StrictMode/timer/`webglcontextlost`/`gl_PointSize`/Stop-4 target fixes, `#767670`/`#755b0d` contrast updates, and `<c2pa:manifest>` removal from `public/favicon.svg`.
  - **Docs consolidation:** Consolidated 92 redundant historical/gate `.md` files into [FINISHED_WORK.md](FINISHED_WORK.md) and reconciled all 19 kept docs against live measurements (`npm run verify`: `143` Vitest files / `2,208` passed on Node 24; `142` passed / `1` skipped, `2,201` passed / `7` skipped on Node 22 CI; `104` static files `0` violations; `225` Playwright passed / `31` skipped / `0` failed; `check-all.mjs` all 8 floors PASS).

- 22:00 IST · Antigravity · Final polish pass closing `KF-60` and all remaining engineering items from [the archived QA judge notes](FINISHED_WORK.md): unpunctuated Hinglish chat line boundaries (`src/engine/segment.ts`), bare `v2:` / `Stretch goal for v2:` / `wishlist` scope classification (`src/engine/scope.ts`, raising `set-QL` `laterFound` to `10` of `10`), bounded quantifiers on all 10 remaining `src/engine/` lookbehinds (`src/engine/extract.ts`, `src/engine/lexicon.ts`, `src/engine/scope.ts`), and replacing slow request `user.type` loops in `src/ui/components.test.tsx` with `user.paste`, guarded by `src/engine/__tests__/final-polish-patterns.test.ts`. Re-verified with Node 24 (`140` Vitest files / `2,183` passed), Node 22 CI (`139` passed / `1` skipped, `2,176` passed / `7` skipped), `check-all.mjs`, `check:docs`, and Playwright (`225` passed, `31` skipped).

- 20:00 to 22:00 IST · Claude (`2dd298c`, `f34afca`, `fd0db40`, `67c442d`, `306a188`) · QA judge pass on synthetic briefs, replies and conflicts ([FINISHED_WORK.md](FINISHED_WORK.md)). It fixed 14 defects, each with a test that failed first:
  - table "No" cells;
  - MoSCoW headings without a colon;
  - after-launch and all-caps later wording;
  - quoted earlier emails;
  - requirements no lexicon entry knows;
  - Hinglish timing;
  - dated additions read as deadlines;
  - "Yes." and "works for us" replies to a proposed date;
  - event-date, audience and login-name conflicts;
  - a Node 22-only slowdown on padded pastes that CI would have hit.

  Every older scoring set is unchanged. Vitest is at 2,175 tests (Node 24) and 2,168 passed with 7 skipped (Node 22); Playwright is at 225 passed with 31 skipped.

- 19:30 IST · Codex (`19f81e9`, `9a581f5`) · Fixed recovery of oversized pastes. Kept short form answers attached to their labels, preserved the original quote and removed repeated scans of long padding between columns.

- 00:37 to 02:19, Antigravity & Codex: B18 brutal critic hardening for Client Scope Link, Device Check, conflict editing, and Print Scope Sheet (`ebf342c`); WhatsApp `#client=` LZ77 `v2` compression & `KF-11`/`KF-36`/`KF-57` engine fixes (`d165fe3`); auto-retry countdown, chunk reload recovery, Gmail/Email zero-domain handoff, Step 2 scope reminder (`0abc3eb`); B20 live two-tab reply and preload reliability fixes (`f0707b2`).
- 03:30 to 05:10, Antigravity (Waves 1–3 & Sunday baseline): money negation/currency identity (`"Not $4,500, it's $3,600"` -> `$3,600`), contradictory reply detection, AI grounding safety (`bbd3f86`); shared Launch/Later scope calculations, separated AI assumptions in Print Scope Sheet, per-brief cloud consent, tab-scoped draft recovery, `projectId` backup identity, 0-question scope confirmation, outgoing question preview, custom-question persistence (`6fb743b`); Cloudflare Worker pre-body rate limit and streaming UTF-8 byte cap (`f77dca5`); upgraded WhatsApp opening example covering Launch + Later + Exclusions + Conflict, readable mobile step labels, review-first mobile order, stale `Simple view` / export guards, `docs/REQUIREMENT_MATRIX.md`, reconciled docs, and synced `finals` to `main`.
- 11:10 to 16:45, Codex (Phases 1–8C integrity & independent hostile audits): closed `F01`–`F19` per-brief consent isolation, `reply-*` NLI demotion safety, unaffordable/rejected scalar & multiplier+currency coordinated negations, >80-char single-clause lead hedge propagation, `'ll`/`Let's check/confirm` reply tentative guards, `without X, and a Y` list exit, `applyReply` `defers` + `editFirst` Launch deliverable isolation, `fetchAdditions` `quoteVerdict` enforcement, `BriefPanel`/`ReadinessStrip`/`GuidedReview`/`ReviewSteps`/`ReplyReview`/`clientLink`/`RESTORE_SESSION` scope & state parity, and Playwright release/responsive journeys (`5708f00`, `1475ab5`, `343ad7c`, `479ef9d`, `d658e24`, `28892d1`, `3aeb73a`, `f0ec056`, `2e1aadd`).
- 17:45 to 18:30, Antigravity (Phases 10A–10D end-to-end `X -> Y -> Z` mutation propagation, undo, reload, print, and polish): fixed `BriefPage` superseded/Later/removed row filtering (`NEW-01`), `ChangesPage` `sp.doc === 'request'` highlight slicing (`NEW-02`), `UNDO_REPLY` clean `reviewed` restoration (`NEW-03`), `editField` and `applyReply` `"Use client's answer"` stale `field-*` checklist pruning (`NEW-04`, `NEW-05`), `saveReviewAnswer` layered edit/cloud/customWording preservation (`NEW-06`), `openChecklistItems` settling `check-open-*` rows (`NEW-07`), clearing settled conflicts from `BriefPage` and `PrintScopeSheet` (`NEW-08`), clean `replyBaseReview` for `UNDO_FINDING` after reply/reload (`P1-01`), post-reply edit + 0-question `scopeConfirmation` reload preservation (`P1-02`, `NEW-09`), semicolon provenance splitting (`P1-03`), non-blank `@media print` on standalone `#client=`/landing/stale views plus multi-page print layout (`P1-04`), `REMOVE_CHECKLIST` & `rebaseDraft` deletion persistence (`P1-05`), `ADD_CUSTOM_WORDING` open-question close & non-committing guard (`P1-06`), editable/undoable `draft.questionAnswers` across BriefPage/BriefPanel/ChangesPage (`NEW-10`), `GuideStep` non-committing guard & clarification close (`NEW-11`), external handoff sent-snapshot recording (`NEW-12`), `SavedBriefs` live settled counts (`NEW-14`), `moveChecklistItem` question reopen/top-up (`NEW-15`), `ScopeHistory`/`ReplyReview`/`AskPage`/`ChecklistPanel` mid-edit mount stability (`NEW-16`), `ReadinessStrip` `AI guess` & `Findings` `AI assumption` provenance (`P2-01`), Indian GST qualifier handling (`+ 18% GST` / `inclusive of GST`), synchronous `AiHandoffMenu` popup launch + Escape focus restoration, reduced-motion scroll parity, 44px mobile touch targets, `webglcontextlost` handling in `src/intro/tour.ts`, ledger focus-return race guard, and exhaustive `src/ui/mutation-propagation.test.tsx` + `e2e/phase10-integrity.spec.ts` (`bb6f5c9`, `bd498b9`, `973e970`, `8592baa`, `c09bada`).
- 19:00 to 19:15, Antigravity (Phase 11 final closure): fixed `resetField`/`editField`/`addChecklistItem`/`applyReply` clearing `removedChecklist`, `editChecklistItem` field sync on synthetic `field-*` rows, keyed `laterEntries` deletion isolation, `moveChecklistItem` Launch -> Later -> Launch re-closing `q-<key>`, whole-part semicolon dedup & `undoDecision` `customWording` preservation, reply GST qualifiers (`+ 18% GST` / `inclusive of GST`) and tax-conflict flagging, `BriefPage` layered AI+manual answer rows, `excludedItemsNorm`, 12/12 custom-question callout & edited checklist sync, `BriefPanel` `Reset` availability after item removal, `CLEAR_AI_REVIEW` post-reply cleanup, `RESTORE_SESSION` rotated `[Scope #...]` replay, and E2E `page.pdf()` + `webglcontextlost` checks (`da92175`, `c0aa49f`: `137` Vitest files / `2,128` tests, `225` Playwright passed / `31` skipped, `Esc skips` x25 `50/50`).

### 12 Dec

Claude's commits are on branch `finals-engine`; Antigravity's (author "Thanmay BD") are on `finals-ui`. Both branches merge into `finals` at each merge point (Sat 10:00, Sun 14:00, Mon 12:00).

- 00:05, Claude: real-model unit tests skip cleanly when Hugging Face cannot be reached, so a fresh clone without network passes (1,219 passed, 6 skipped) (`0025756`).
- 00:39 to 00:53, Antigravity: Brief readiness stays below 100% while client questions are open (`bf90854`, B1); after a merge the remaining question cards can be reopened (`1603df3`, B2); a "Moves to later" card shows only the item that moves (`f93ee24`, B3); every browser spec fails on a console error, with one shared same-origin favicon rule (`e53fdf7`, B4); the Answered and Still open badges line up on a phone (`9a52bb1`, B5).
- 00:48, Claude: documentation for clone-and-run. README rewritten; new `docs/FEATURES.md` (every feature with the tests behind it) and `docs/ROUND3_IMPROVEMENTS.md`; ARCHITECTURE, TESTING, PHONE_RESULTS, USER_TESTING, ROADMAP, DISCLOSURE and the known-faults list brought up to date; `scripts/check-docs.mjs` checks that every path, test and script the docs name exists; the preview deploy script refuses a build whose ONNX runtime file is not the one it proxies (`64c00e1`, `58dd19c`, `6db4a20`, `acdfff0`).
- 00:54, Claude: an example client reply built from the questions that were actually sent, every line checked against the real reply engine before it is offered (`802aca7`, Improvement 1).
- 01:01 to 01:17, Antigravity: Download JSON on the Device check (`12f0d5a`, B6); a "Try an example reply" button in the reply panel (`a0ce0c7`, B10); the judge path audited at 375 and 1440 pixels wide, with the mobile fixes it found (`5101aad`, B7); items move between Launch and Later from the Brief (`39aa240`, B8, Improvement 2).
- 01:34 to 02:12, Antigravity (optional extras): implied conflicts shown on the Brief with both quotes (`1311d04`, B11); the example-reply banner stays on the review screen and the printed scope sheet lists answered questions and the change trail (`ceb64da`, B12); a Saved briefs drawer with JSON backup and restore (`d1ea1ef`, B13); import a WhatsApp `.txt` chat export by picker or drag and drop (`232e9b2`, B14); a self-audit hardening pass across the reply panel, composer, saved briefs, print sheet and Device check (`826d613`, B15). Antigravity also wrote a critic audit of the engine with 11 findings (C1 to C11), answered below.
- 04:02, Claude: the site is served cross-origin isolated, so the on-device models run on up to 4 threads; the Device check's Round 2 settings keep the Round 2 single thread, and every result records the thread count and isolation (`a78246b`, `07c18a4`, Improvement 3).
- 04:04, Claude: the docs check matches git's paths on Windows (`ab51fe6`); the preview deploy never caches a failed runtime fetch and needs exactly one runtime file (`8db1c0e`).
- 04:21 to 04:58, Claude, answering the critic audit: WhatsApp export notices (`<Media omitted>`, "This message was deleted", the encryption banner, edited markers) and bidi marks no longer become requirements, and chat timestamps no longer glue onto dates (`26e6052`, C2, C3); "we never want X, even in phase 2" is an exclusion, and language versions and qualified "Phase 2 ...:" lists are read (`678a79f`, C4); the example reply uses the client's own dates and works without a recorded message, and logo questions keep source options (`fe046c1`, C1, C8, C10); Hinglish negation ("nahi hona chahiye", "ki zaroorat nahi"), someone else's idea ("cousin ne bola") and "dekh lenge" never confirm, and two missed implied conflicts now fire (`a887526`, C5, C7); a numbered reply line binds to its question only when it answers it, vague agreement is never a value, and asking for something the request ruled out is a change (`be3d35c`, C6); the Device check never reports an empty model cache when the browser hides file sizes (`fff5ef8`, C11). Each fix has a test that failed first; `node gates/finals/check-all.mjs` was identical to its baseline after every one.
- 05:05 to 06:15, Claude: the critic-audit rows and dated docs (`013a4e8`); KF-22 re-checked with regression tests (`ba36f2e`); letters in question order, "yes to all" and option words with a polite ending (`bb36529`); a bare yes or no to a question that lists several examples picks none of them (`65f0f9b`).
- 08:47 to 11:03, Codex (GPT, working while Claude was at its usage limit; author shown as "Thanmay BD"): the compact profile loads MiniLM and DeBERTa together, and the Device check measures model and runtime cache bytes separately; on a laptop, compact startup averaged 2.93 s with Round 3 settings against 4.03 s with Round 2 settings (`5a972fc`, Improvement 3). Sent letter choices survive a re-check and older drafts fall back to the built-in options; "bina login ke", "Online payments, actually no online payments", compact WhatsApp exports and "Phase-2" headings are read safely (`be71375`); an "Online payments" pick keeps its payment evidence through Apply and export (`ed5cdfc`); acknowledgements are read in the context of the whole message (`6927da9`); Windows separators in documented links (`b54fc76`); reworded deadline questions keep the client's quoted dates and asset questions keep source choices (`8f6032a`).
- 11:35 to 11:42, Claude, re-checking the Codex commits: `be71375` broke a floor on the spent conflict set (a clean static-site request raised a self-editing alarm) and let an older draft read "5B" as the preset "WordPress" after "No WordPress"; both fixed (`95a3268`). The fresh blind reply set R3 was scored once on each build, then one general fix filed misnumbered answers under the one open question they fit (`7698888`); the set and its first runs are in `gates/finals/sets/extra/`.
- 11:50 to 12:40, Claude: a fresh blind launch/later set L3, written by a code-blind agent and scored once on three builds before any change (`9730f4b`); launch/later fixes from its failures and from the spent Gemini sets: unknown list labels and Hinglish lists, the last item after "and", phase words that moved the wrong item, volume and funding triggers, "Later" in a business name, bullet labels that carried too far, items the later reader dropped, and a client handoff that confirmed a feature (`71ab079`, `89b1160`, Improvement 2; 34 new tests). L3 after the fixes: 0 of 46 launch items missed, 25 of 25 later items found.
- 12:50 to 13:30, Claude: development-half launch/later fixes: "MVP =" lists, the first item after "Want a simple X:", items that mention prices, "X with Y can be considered in phase 2", and "No:" label lines as exclusions (`cdaf439`, Improvement 2). Dev set L: launch items missed 7 to 3 of 50 across the day, later items shown as launch 1 to 0. A local trial merge of `finals-ui` and `finals-engine` (`ec5fc91`) passed verify (1,416 tests) and the full e2e (175 passed).
- 16:25 to 17:05, Claude: independent check of `aa5449a` (verify 1,496 tests, check-all within floors, full e2e 179 passed / 9 skipped / 0 failed, fuzz 10,000 merges 0 faults, every set unchanged); one fault found and fixed: a sent question answered by a plain sentence now shows as Answered in the exports, as it does on screen (`8468782`, Improvement 1). The fresh AI set A3 is added to `gates/finals/sets/extra/SEALS.sha256` with the hash its results page publishes.
- 17:10 to 18:40, Claude: implied conflicts the rules missed on the scored set A3, fixed as patterns with new-wording tests (A20, no longer unseen): "keep the app free of X" and "leave X out" rule X out; a served person creating an account or uploading a photo asks for that feature; automated and confirmation emails are notifications; signing up and signing in, and notification channels, are parts that can be ruled out on their own; a rough sketch, proof or preview date is a milestone and a product's on-sale day is not a deadline; payment taken at a counter is not online. A3 rules only: conflicts caught 2 to 6 of 6, false alarms 3 to 0 on 32 clean requests, protected phrases flagged 5 to 0 of 115; every other set unchanged (`58f596d`, Improvement 3).
- 19:00 to 20:10, Claude: a delivery date before a launch date is the deadline, not "two different dates" ("The app launches on 15 May. Send the finished page by 10 May"; `96fd9c4`, KF-51, Improvement 3); the last item of a launch list can run past eight words when a trailing phrase says what it does ("a free trial milk request form that emails our manager"; `665c127`, KF-47, Improvement 2). Spent g1-L launch items missed 1 to 0 of 28; every other set unchanged.
- 20:30 to 21:05, Claude: a tentative or relayed exclusion ("Maybe no login", "Our lawyer says the app must never send automated emails") against a request for the same thing now raises a conflict instead of leaving the request Confirmed beside it (`c7b24a9`, KF-50, Improvement 3). Every set unchanged.

## Before the window: 10 and 11 Dec, after Round 2

### Improvement 1: merge the client's reply

- 10 Dec 00:56 `dfb734b` Round 3 contract frozen: conversation, reply documents, reply changes, multi-document grounding (Claude).
- 10 Dec 01:03 `0bcca08` Round 2 baseline scored on sealed set R (Claude).
- 10 Dec 02:21 `aa1b2b8` Reply-merge interface: reply panel, side-by-side review (three columns on desktop, a sheet on phones), Keep my wording or Use client's answer, Undo, Answered and Still open, Request and Reply chips in the proof (Thanmay BD).
- 10 Dec 12:17 `3c2db4d` Reply engine: numbered and free-text answers, scope changes, hedges and pending items (Claude).
- 10 Dec 12:31 `8e820e1` End-to-end test of the reply merge with the real engine (Claude).
- 11 Dec 03:22 `0c7e70c` Reply-merge fuzzing widened to 65 requests and hostile replies (Claude).
- 11 Dec 03:53 `b8dc5ae` Yes-to and no-to answers, phase labels and date picks in replies (Claude).
- 11 Dec 13:04 `fa2d589` Held-out set R, first run: 8 of 13 resolved, 0 wrongly confirmed (Claude).
- 11 Dec 13:35 to 13:54 `ac8fdb7`, `9d30831`, `612d89b`, `2855107` Two cross-model blind sets written by Gemini and Antigravity sealed, scored on first run, then their misses fixed as patterns (Claude).
- 11 Dec 14:00 `919cd35` Local doubt, later cues, undecided wording, option picks and several answers in one line (Claude).
- 11 Dec 18:57 `6a6b370` Doubt what the engine still confirmed, from a critic, a tester and a cross-model re-score (Claude).
- 11 Dec 19:27 `4cc7677` Answered badges, highlights in both texts, Unclear changes start unticked (Thanmay BD).
- 11 Dec 23:34 `17c3a9f` Lettered replies ("1A, 2C") read against the options that were sent; built-in replies that fit each question (Claude).
- 11 Dec 23:57 `e952645` Typed answers close to an option read as the client meant (Claude).

### Improvement 2: launch scope vs later phases

- 10 Dec 00:51 `cc13edf` Round 2 baseline scored on sealed set L (Claude).
- 10 Dec 02:21 `aa1b2b8` Launch scope, Later (phase 2) and Not included in the checklist and brief; Move to later and Move to launch kept across reload (Thanmay BD).
- 10 Dec 11:49 `e83464b`, `a352703`, `8be4ccb` Phase cues and traps in the extraction rules; every export split into launch and later; tests for both (Claude).
- 10 Dec 12:04 `dd9352a` The interface reads later work from the engine, so nothing shows twice (Claude).
- 10 Dec 12:08 `2f321fb` A contrast ends a sentence-opening later cue (Claude).
- 10 Dec 12:23 `483fe5d` Extra blind set L2 with first-run scores (Claude).
- 10 Dec 12:26 `d4004b0` SPEC.md and the print sheet take their later lists from the engine (Thanmay BD).

### Improvement 3: sharper on-device AI, on real phones

- 10 Dec 01:02 `f1ddeb1` Round 2 baseline scored on sealed set A (Claude).
- 10 Dec 01:07 `c289f25` Device check benchmark: download, load, requests, memory and an output hash (Claude).
- 10 Dec 01:51 and 01:53 `f22bb47`, `804793d` Cloudflare Pages preview deployer, `scripts/phone-ram.ps1` and the known-faults inventory (Thanmay BD).
- 10 Dec 02:21 `aa1b2b8` Device check screen (Thanmay BD).
- 11 Dec 03:37 `f6c1705` Implied conflicts from a requires/excludes table of 17 rules (Claude).
- 11 Dec 03:48 `6cddd93` On-device NLI catches paraphrased implied conflicts; close calls are filed under a decision with "check" (Claude).
- 11 Dec 03:53 `50629ee`, `032a332` Blind set A2 sealed and scored before any fix (Claude).
- 11 Dec 12:54 `514a5a7` 20 dependency rules (22 by the end of the day), clearer ruling-out quotes, negation scope (Claude).
- 11 Dec 23:10 `ecc2d25` The Device check names the commit it was built from (Claude).

### Engine, interface and tooling

- 10 Dec 01:45 `0b60545` Windows baseline, axe-core for Playwright, Pages origin allowlisted (Thanmay BD).
- 10 Dec 02:28 `c838c75` Hostile browser suite expanded; all five launch and later export paths covered (Thanmay BD).
- 10 Dec 12:12 `8ddbe12` Open the brief in ChatGPT, Claude, Gemini or Grok; SPEC.md download; WhatsApp and email links; print sheet; scope history; error recovery; share target (Thanmay BD).
- 11 Dec 13:10 `a6e7edd` Festival deadlines (Akshaya Tritiya, Dhanteras), "Need by <date>" (Claude).
- 11 Dec 13:34 `6100807` Critic-review fixes, listed requirements, linear-time large pastes (Claude).
- 11 Dec 13:58 `dae8124` More list introducers ("For now just put", "v1 must ship:") (Claude).
- 11 Dec 13:59 `8dc8559` `llms.txt` and the page's structured data describe the Round 3 features (Claude).
- 11 Dec 20:01 `d85a543` The client-message preview is reachable from the keyboard (Claude).

## Round 2 (5 to 9 Dec)

Grounded 12-decision scoping engine, click-to-trace proof, the guided **Your brief** page and the 4-step full editor, Three.js poster wall and 4-scene tour, 3-model ONNX worker, and the multi-provider Cloudflare Worker gateway. Submitted as `d8330d8`.
