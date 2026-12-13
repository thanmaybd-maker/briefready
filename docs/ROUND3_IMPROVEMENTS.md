# Round 3: the three improvements named at Round 2

At Round 2 we named three improvements. This page quotes each promise as written, says what was built, shows where to see it in the live app, and gives the measured result. Numbers come from the files linked next to them. Where a part is not finished, the page says so.

Live app (Round 3 build): https://briefready-finals.pages.dev/ (and synced to `main` at https://thanmaybd-maker.github.io/briefready/)
Source: https://github.com/thanmaybd-maker/briefready (branches `finals` and `main`)

## See all three in two minutes

1. Open the live app and paste this request, then press **Review request**:
   `Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?`
2. On **Your brief**, press **Proceed: see what changed**, then **Proceed: client questions**, and press **Ask the client** on each card.
3. Press **Copy message for the client**. The message numbers the questions and offers lettered replies, for example `2. You wrote "Maybe a blog". Is this needed at launch, later, or not at all?  A) Needed at launch  B) Later, after launch  C) Not needed`.
4. Press **Paste client reply** and paste a reply such as `1B, 2B, 3B` or `1. 20 Dec please` and `3. 45k is final` on two lines. Press **Check reply**.
5. Review the changes beside the original request and the reply (Improvement 1), apply them, and see each sent question marked **Answered** or **Still open**.
6. Press **Open full editor**. The checklist and brief show **Launch scope**, **Later (phase 2)** and **Not included** (Improvement 2).
7. Tap the AI status line, then **Run device check** to measure the on-device models on this device (Improvement 3).

## Improvement 1: merge the client's reply

Round 2 form: "Paste their follow-up and BriefReady shows what it answers, each change backed by a quote, then updates the brief without losing your edits. For the user: the brief stays accurate through the whole conversation, not just the first message."

Round 2 PDF: "Paste a client follow-up message (e.g., WhatsApp or email reply resolving open or conflicting questions), review a proposed diff with message-level verbatim quotes side-by-side against the original request, and apply confirmed answers without losing existing manual draft edits."

What was built:

- Each reply is stored as its own document (Reply 1, Reply 2...), never glued onto the request, so every change quotes the reply character for character.
- The reply engine (`src/engine/reply.ts`) turns a reply into a list of proposed changes: answers, additions, removals, moves to later, corrections, and Unclear items. A hedge ("maybe 45k"), a condition, someone else's idea or a pending item ("logo not sent yet") is shown but never applied.
- Replies are read the way clients write them: numbered answers ("2. 40k"), the lettered replies the message itself suggests ("1A, 2C", "Q1: B", "3A 45k"), the option's own words copied back, free text, WhatsApp exports with names and times, and Hinglish phrases such as "baad mein dekhenge".
- The review shows Original request, Changes and Client reply side by side, with the quote highlighted in both texts; on a phone, Show in request and Show in reply open each text in turn.
- Nothing changes until the person ticks and applies. Unclear changes start unticked. A field the person edited by hand is kept unless they choose "Use client's answer".
- After a merge each sent question shows Answered or Still open, and the next client message asks only what is still open. A second reply merges on top; the same reply pasted twice applies nothing; Undo restores the exact earlier state.

Measured (`gates/finals/R_RESULTS.md`, `gates/finals/GEMINI_RESULTS.md`):

| Check | Round 2 | Round 3 |
|---|---:|---:|
| Held-out set R, first run: expected answers merged under the right decision | 0 of 13 | 8 of 13 |
| Held-out set R: hedges and other people's ideas confirmed by mistake | n/a | 0 of 7 |
| Held-out set R: manual edits lost / quotes not exact | n/a | 0 / 0 |
| Cross-model set G1 (written by Gemini web), first run: answers merged right | 0 of 20 | 13 of 20 |
| Cross-model set G2 (written by Antigravity), first run: answers merged right | 0 of 21 | 11 of 21 |
| Random merge fuzz, 40,000 merges over 4 seeds: invariant faults | n/a | 0 |

Round 2 had no reply merge, so its column is zero by construction. After the first runs, the misses were fixed as patterns; on the same cross-model sets (no longer unseen) the merge now gets 15 of 20 and 14 of 21, with 1 of 17 and 0 of 17 mistaken confirmations. Only the first-run numbers are a claim about new replies.

### Added inside the window (12 Dec)

- An example client reply, built from the questions that were actually sent; every line is checked against the real reply engine before it is offered, and the review screen keeps a banner saying it is not from the client (`802aca7` Claude; `a0ce0c7`, `ceb64da` Antigravity).
- A numbered line binds to the question its number points at only when it answers that question. "1. Online payments" under "Who will write the text?" and "2. Sab theek hai, go ahead" are shown as Unclear and leave the question open; "3. Actually add a blog too, and skip UPI" becomes two scope changes; asking for something the request ruled out ("No blog", then "add a blog") is shown as a change of that decision (`be3d35c`, critic audit C6).
- WhatsApp export notices in a reply ("This message was deleted", missed calls, edited markers) change nothing (`26e6052`, C2).
- After a merge the remaining question cards can be reopened, and Brief readiness stays below 100% while questions are open (`1603df3`, `bf90854` Antigravity).
- Checks after these changes: merge fuzz, 10,000 merges with seed 7, 0 invariant faults; the cross-model set G2 (no longer unseen) went from 14 to 15 of 21 with 0 mistaken confirmations; G1 stayed at 15 of 20.
- A fresh blind reply set, R3 (16 cases), was written inside the window by a code-blind agent and scored once per build before anything was changed for it: 29 of 44 resolved at the start of the window (`0025756`), 27 of 44 after the stricter numbered-line reading (`65f0f9b`, `8f6032a`), with 1 of 14 wrongly confirmed throughout. One general fix for misnumbered answers then brought it back to 29 of 44 (`7698888`, no longer unseen). Details: `gates/finals/sets/extra/README.md`.
- Letters, "yes to all" and whole-message acknowledgements (`bb36529`, `65f0f9b` Claude; `6927da9` Codex); choices survive a re-check and an "Online payments" pick keeps its payment evidence (`be71375`, `ed5cdfc` Codex).

## Improvement 2: launch scope vs later phases

Round 2 form: "Split "launch" from "phase 2" across the brief, checklist and exports, measured on 30 fresh labelled requests against the Round 2 baseline. For the user: a clear launch scope and no surprise extras."

Round 2 PDF: "Classify and render distinct Launch (Phase 1) vs Later / Phase 2 lists across the brief, checklist, and Markdown/prompt exports from mixed client requests, measured on a fresh 30-request labelled benchmark comparing missed requirements vs unsupported confirmations against Round 2."

What was built:

- A phase classifier (`src/engine/phase.ts`, `scope.ts`) reads later cues ("phase 2", "after launch", "next year", "if budget allows", "nice to have"), launch cues ("for launch", "MVP", "first version") and headings ("Phase 1:", "Later:"), and avoids traps such as "no later than", "send the logo later" and "pay later".
- The brief, the checklist and every export (Markdown, plain text, AI prompt, client message, SPEC.md, print sheet) show Launch scope, Later (phase 2) and Not included separately. Later items never enter the launch checklist, and the AI prompt says to build only the launch scope.
- The person can move an item between Launch and Later; the move survives a re-check and a reload.
- A client reply can move an item too ("blog later" or picking "Later, after launch").

Measured on a fresh set of 30 labelled requests (15 development, 15 held out, sealed in commit `e09c8b0` before any Round 3 change). Held-out half, first run, Round 2 `d8330d8` against Round 3 `8be4ccb`:

| Check | Round 2 | Round 3 |
|---|---:|---:|
| Unsupported launch confirmations | 6 | 3 |
| Later items shown as launch scope | 4 of 31 | 0 of 31 |
| Later items found and listed under Later | 0 of 31 | 18 of 31 |
| Launch requirements missed | 26 of 49 | 20 of 49 |
| Tentative or trap phrases shown as launch | 2 of 22 | 3 of 22 |
| Labelled phrases quoted by nothing | 48 of 80 | 31 of 80 |
| Grounding failures | 0 | 0 |

One more trap phrase was shown as launch than in Round 2 (3 against 2); it is published as measured. On the two cross-model sets (first run) unsupported launch confirmations went from 4 to 1 and from 4 to 3, and later items listed under Later from 0 of 16 to 9 of 16 and from 0 of 14 to 5 of 14.

### Added inside the window (12 Dec)

- "We never want a blog, not even in phase 2" is an exclusion, never a later item; "Hindi version" and "site in Kannada too" are language requests; "Phase 2 (after Diwali):" lists are read (`678a79f`, critic audit C4).
- "Go live by 1 Feb" is the deadline and never a feature, and a chat timestamp on the next line no longer changes the date (`26e6052`, C3).
- Items move between Launch and Later straight from the Brief, and a "Moves to later" card shows only the item that moves (`39aa240`, `f93ee24` Antigravity).
- A fresh blind launch/later set, L3 (16 cases), was written inside the window by a code-blind agent and scored once per build before anything was changed for it (`9730f4b`): the Round 2 submission missed 21 of 46 launch items and found 0 of 25 later items; the start of the window missed 10, found 20, with 7 unsupported launch confirmations; `0c4c7ee` missed 9, found 21, with 4 (`gates/finals/sets/extra/README.md`).
- Fixes from reading its failures and the spent Gemini sets, each a pattern with its own test in new wording (`71ab079`, `89b1160`): "Version 1:" and Hinglish "chahiye" lists, the last item after "and", bracketed and mid-list phase words, volume and funding triggers ("only after we cross 100 orders", "Once we get funding"), "Later" inside a business name, a "- Phase 2:" bullet that coloured the bullets after it, "Right now launch needs X", and a client handoff that also confirmed a feature. After them (no longer unseen, so not an accuracy claim) L3 misses 0 of 46 launch items and finds 25 of 25 later ones; the spent Gemini sets went from 9 to 14 of 16 (g1-L) and 5 to 12 of 14 (g2-L) later items found, with no floor broken.
- The development half (dev set L, open for tuning) went from 7 to 3 of 50 launch items missed and from 1 to 0 later items shown as launch ("MVP =" lists, "No:" label lines, "X with Y can be considered in phase 2"; `cdaf439`).
- The last item of a launch list is kept when a trailing phrase makes it long ("a free trial milk request form that emails our manager", found on the spent set g1-L): g1-L now misses 0 of 28 launch items, against 5 at the start of the window (`665c127`).

## Improvement 3: sharper on-device AI, proven on real phones

Round 2 form: "Catch implied conflicts (like "no login" next to a personal dashboard), measure speed, download size and memory on budget and mid-range Android phones, and score it on a fresh blind test set. For the user: faster, more accurate private AI on the phones freelancers actually use."

Round 2 PDF: "Route every AI-rescued clause to its exact decision category, detect implied cross-feature conflicts (e.g., "no login" alongside a personal customer dashboard), cut false-positive noise checks, benchmark download size/latency/RAM on real budget and mid-range Android devices, and score the final ensemble on a fresh blind holdout set."

What was built:

- 22 requires/excludes rules (`src/engine/dependencies.ts`), for example a member dashboard needs a login, online payments need checkout, a newsletter needs an email list, booking needs availability, admin editing needs a CMS. Each conflict is shown as Unclear with both quotes and one question; it is never confirmed.
- On-device NLI (`src/ai/dependency-nli.ts`): MiniLM shortlists clause pairs and DeBERTa-v3 checks whether they contradict, so paraphrased conflicts are caught too. Its findings are always labelled "Found by on-device AI, please confirm".
- Every clause the AI rescues is filed under one of the 12 decisions; a close call says "Filed under X - check".
- An in-app Device check (`src/ai/bench.ts`) runs a fixed workload and records model download size, cold and warm load times, request times, memory, an output hash (the same hash on a phone and a laptop means the same answers) and the exact build commit. `scripts/phone-ram.ps1` reads Chrome's memory over USB.

Measured (`gates/finals/A2_RESULTS.md`, `gates/finals/GEMINI_RESULTS.md`), first runs on sets not seen before:

| Check | Round 2 | Round 3 |
|---|---:|---:|
| Blind set A2: implied conflicts caught, both sides quoted (rules + AI) | 0 of 12 | 3 of 12 |
| Blind set A2: AI findings filed under no decision | 7 | 0 |
| Cross-model set G1: implied conflicts caught (rules + AI) | 0 of 6 | 4 of 6 |
| Cross-model set G2: implied conflicts caught (rules + AI) | 1 of 6 | 2 of 6 |
| AI findings on clean requests (noise), G1 / G2 | 1 / 1 | 2 / 1 |

After pattern fixes, set A2 (no longer unseen) reaches 11 of 12 with 0 false alarms on its 8 clean cases.

Not met yet, stated plainly:

- **Fewer noise checks than Round 2.** Noise on clean requests is equal to Round 2 or one higher on the fresh sets. We claim "no more noise than Round 2" only where the numbers show it.
- **Real phones.** The Device check is built and deployed on the exact final build, and it records the build commit in its result. The budget-phone and mid-range-phone runs are being done now; their raw results go into `docs/PHONE_RESULTS.md` as measured, including if Round 3 is not faster.
- **Final blind score.** The held-out half of set A is sealed and will be scored once on the frozen final build; the first-run numbers will be published unchanged in `gates/finals/A_RESULTS.md`.

### Added inside the window (12 Dec)

- On the compact profile the two resident models now load together; on a laptop Chromium with local model files, compact startup averaged 2.93 s with Round 3 settings against 4.03 s with Round 2 settings, with identical output (`5a972fc` Codex). Phones are still to be measured (Thanmay, after the next deploy).
- The site is served cross-origin isolated, so the on-device models run on up to 4 threads where the Round 2 site had one; the Device check's Round 2 settings keep one thread, so the two can be compared on the same phone, and every result records the thread count (`a78246b`).
- The Device check saves its result as a JSON file, and its model-cache size no longer reads as zero when a browser hides file sizes (`12f0d5a` Antigravity; `fff5ef8`, C11).
- Two implied conflicts that were missed now fire: "a static HTML site with zero admin panel or CMS" against "staff log in and update gold rates themselves", and "patients see past visits without signing up" in one sentence; clinic records (visits, prescriptions, reports) count as personal data (`a887526`, C7). Implied conflicts are shown on the Brief with both quotes (`1311d04` Antigravity).
- The preview deploy refuses a build whose ONNX runtime is not the one it serves, and never caches a failed fetch of it (`64c00e1`, `8db1c0e`, C9).
- The rules now catch all six conflicts on the scored set A3, against two before, and raise no false alarm on its 32 consistent requests, against three. These fixes came after A3's first run, so they are no longer unseen; each is a pattern with tests in new wording ("free of user accounts" against "each tutor must create a personal account", "leave class booking out", uploads, automated emails, sign-in versus registration, sketch and on-sale dates) (`58f596d`, [A3 results](../gates/finals/A3_RESULTS.md#a20--rules-fixes-after-a3-was-scored-no-longer-unseen)).
- A delivery date before a launch date is read as the deadline rather than raised as two different dates ("The app launches on 15 May. Send the finished page by 10 May"); a delivery date after the launch still conflicts (`96fd9c4`).
- A tentative or relayed exclusion ("Maybe no login", "Our lawyer says the app must never send automated emails") against a request for the same thing is raised as a conflict, so the request is no longer shown as Confirmed beside it (`c7b24a9`).

## Other work after Round 2

- Client handoff: open the brief in ChatGPT, Claude, Gemini or Grok, download SPEC.md, send questions by WhatsApp or email, print a scope sign-off sheet, see the scope history, recover the request after an error, and share text into the app from a phone (PWA share target).
- Judge pass on 11 Dec: lettered replies ("1A, 2C") now merge; built-in replies fit each question (the blog question offered "Just a contact form" before); typed answers close to an option are read as meant; the message preview is reachable by keyboard; the Device check names its build.
- Accessibility: 0 axe violations and 0 console errors on every main screen tested, desktop and mobile (see `docs/TESTING.md`).
- Inside the window, 12 Dec: Hinglish requests are read more safely. "Koi login ya account nahi hona chahiye" rules login out (it was read as a request for login); "Mere cousin ne bola chatbot lagwa lo, dekh lenge baad mein" is someone else's idea that the client has not decided, never a confirmed chatbot; "abhi fix nahi" leaves a budget open (`a887526`, critic audit C5). A Saved briefs drawer with JSON backup and WhatsApp `.txt` import were added (`d1ea1ef`, `232e9b2` Antigravity).
- Inside the window, 13 Dec: Sunday hostile-audit hardening and Phases 1–11B causality/integrity repairs (`5708f00`, `1475ab5`, `343ad7c`, `479ef9d`, `d658e24`, `28892d1`, `3aeb73a`, `f0ec056`, `2e1aadd`, `bb6f5c9`, `bd498b9`, `973e970`, `8592baa`, `c09bada`, `da92175`, `c0aa49f`) closed remaining engine/AI/UI edge cases across coordinated negative budgets/dates, Indian GST qualifiers (request + reply merge), long single-clause hedges, `'ll`/`Let's check` reply deferrals, `reply-*` NLI demotion safety, `fetchAdditions` `quoteVerdict` filtering, `BriefPage` superseded/Later/removed/layered-AI filtering, `ChangesPage` `request`-only highlight slicing, clean `UNDO_REPLY` & post-reply `UNDO_FINDING`/reload/`CLEAR_AI_REVIEW` preservation, `ChecklistPanel` mid-edit persistence, `field-*` sync & `removedChecklist` restoration, non-blank multi-page `page.pdf()` `@media print`, `webglcontextlost` recovery, editable/undoable custom question answers, and `X -> Y -> Z` mutation propagation (`137` Vitest files / `2,128` tests, `225` Playwright E2E passed / `31` skipped, `Esc skips` x25 `50/50`, `tuple-eval` `16/16` across `rules`/`compact`/`warm`).

## Timeline

- Round 2 was submitted with build `d8330d8` (9 Dec, 06:36 IST); Round 2 closed at 10:00 that day.
- Round 3 work began on 10 Dec at 00:48 IST by sealing three fresh blind test sets before any Round 3 change, then recording the Round 2 baselines on them.
- 10 and 11 Dec: the work described in "What was built" above (71 commits between the Round 2 deadline and the window opening).
- The Round 3 window opened on 11 Dec at 23:59 IST. On 12 Dec at 00:15 we asked the organisers whether the earlier work counts; their answer was that the overall project and the commitments made are considered, and all work since the problem statement was shared on 3 Dec is part of the hackathon.
- Inside the window, each change is listed by date in `CHANGELOG.md` under "Inside the Round 3 window", and each improvement above gets an "Added inside the window" list as its work lands. The git history is kept exactly as committed, so every date can be checked.
