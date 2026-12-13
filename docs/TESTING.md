# BriefReady testing

Every number on this page comes from a command you can re-run. The current test counts cover the 13 December paste and form-answer fixes. The development phase gate requires at least 26 of 27 Later items and all 50 Launch items, with no incorrect confirmations, missed exclusions or missing quotes. Earlier benchmark rows retain their original build IDs.

## Run it yourself from a fresh clone

```bash
git clone https://github.com/thanmaybd-maker/briefready.git
cd briefready
git checkout finals
npm ci
npm run verify                       # typecheck + static safety check + unit and UI tests + production build
npx playwright install chromium      # once, for the browser tests
npm run test:e2e                     # desktop 1440x900 and mobile 375x812
```

Checked from a fresh clone of commit `0025756` on 12 Dec, and re-verified on Windows after the 13 Dec Phases 10–11 mutation-propagation and integrity closure (`c0aa49f`):

| Machine | Node, npm | `npm ci` | `npm run verify` |
|---|---|---|---|
| Linux, cloud (no access to huggingface.co) | 22.23.5, 10.9.9 | 154 packages, 7 s | (historical check of `0025756`) 91 files, 0 violations; 1,219 passed, 6 skipped; build; 94 s in all |
| Windows laptop (cached ONNX models locally, final closure) | 24.20.0, 11.19.0 | 12 s | `npm run verify`: 104 static files, 0 violations; 4/4 preview tests; 143 Vitest files / 2,208 tests passed (`BRIEFREADY_SKIP_REAL_MODELS=0`); clean build (Node 22.24.0 CI: `142 passed \| 1 skipped`, `2,201 passed \| 7 skipped`) |

npm 11 warns that the postinstall script of `protobufjs` was not run; every check above passes without it. `scripts/vitest-global-setup.mjs` now sequentially pre-warms all three ONNX models before worker threads run (closing `KF-15`, skipped automatically when `BRIEFREADY_SKIP_REAL_MODELS=1` or `CI=true`).

Node 22 or newer. Seven unit tests run the real ONNX models; the first run downloads about 241.1 MB (warm profile) or 115.8 MB (compact profile) from Hugging Face into `node_modules/@huggingface/transformers/.cache`. With no access to huggingface.co they are skipped (the summary shows them as skipped) and everything else still runs. Set `BRIEFREADY_SKIP_REAL_MODELS=1` to skip them on purpose (as GitHub Actions CI does before deploying `main`).

## Pasted briefs

The review limit is 50,000 characters. A longer request can still be recovered in the same tab and shortened before review. The storage tests check that its last line survives. The form tests check that “Login — No” quotes the answer as well as the label, and that a following “Photo gallery — Maybe” stays open. The large-paste benchmark includes a form with 48,000 padding spaces.

## Test layers

| Layer | Command | Result on the final build |
|---|---|---|
| Type check (app, build config, and Cloudflare Worker) | `npm run typecheck` | 0 errors |
| Static safety check (CSP, no network calls from the engine, no `innerHTML` / `any` / `console.log`, and more) | `npm run check:static` | 104 source files, 0 violations |
| Release bundle & Worker check | `npm run verify` | 4/4 `scripts/preview-build.test.mjs` passed |
| Unit, engine, AI and UI tests (Vitest) | `npm test` | 143 files, 2,208 tests passed (including `audit-closure.test.ts`, `browserAi.test.ts`, `audit-closure-ui.test.tsx`, `phase11-closure.test.ts`, `phase11-closure.test.tsx`, `phase10a-engine-integrity.test.ts`, `phase10b-ui-integrity.test.tsx`, `mutation-propagation.test.tsx`, `hostile-r3-engine.test.ts`, `hostile-r3-ai.test.ts`, `hostile-r3-ui.test.tsx`; on Node 22 CI with `BRIEFREADY_SKIP_REAL_MODELS=1`: `2,201 passed, 7 skipped`) |
| Browser tests (Playwright, desktop and mobile, served cross-origin isolated) | `npm run test:e2e` | 225 passed, 31 skipped, 0 failed (`256` total, including `e2e/phase10-integrity.spec.ts` `page.pdf()` & `webglcontextlost`) |
| Production build | `npm run build` | builds; CSP written into the page |
| Docs check (every path, test and script the docs name exists) | `npm run check:docs` | 17 docs checked, 0 missing references |

The 31 skipped browser checks are intentional viewport-gated tests across `desktop` and `mobile` projects (`layout.spec.ts`, `sunday-baseline.spec.ts`, `judge-path.spec.ts`, `workflow.spec.ts`, `release-journeys.spec.ts`, `responsive-matrix.spec.ts`, `phase10-integrity.spec.ts`). The browser tests run with the cloud gateway switched off (`BRIEFREADY_DISABLE_CLOUD=1`); on a machine without access to Hugging Face the on-device models fail to download, so the same run also proves the journeys complete with the AI off.

## Main journeys covered end to end

| Journey | Spec |
|---|---|
| Paste, review, trace a line to the client's words, copy the brief | `workflow.spec.ts`, `editor-interaction.spec.ts` |
| Your brief: what changed, client questions, Let AI decide, Undo | `guided-review.spec.ts`, `review-flow.spec.ts`, `readiness.spec.ts` |
| Full editor: edit fields, custom wording, checklist and questions | `editor-calm.spec.ts`, `editor-flow-custom.spec.ts` |
| Ask the client, paste a reply, review side by side, apply, Undo, duplicate paste | `reply-merge.spec.ts`, `reply-merge-real.spec.ts` |
| Reply in the message's own format ("1B, 2B, 3B") | `reply-letters.spec.ts` |
| Launch vs later in checklist, brief and exports; move an item and reload | `launch-later.spec.ts` |
| Device check: notice, settings, start, cancel, copy JSON and summary | `device-check.spec.ts` |
| AI handoff, SPEC.md, WhatsApp and email links, print sheet, history, share target | `forged-workflows.spec.ts` |
| End-to-end mutation propagation, post-reply BriefPage/reload, Undo, non-blank print media, mid-edit checklist | `phase10-integrity.spec.ts` |
| Opening, tour and motion, with reduced-motion fallback | `opening.spec.ts`, `intro.spec.ts`, `motion.spec.ts` |
| Layout at 320 px, 375 px, 390 px, 768 px, 1024 px and 1440 px, 44 px targets, storage denial, aborted WASM/ONNX, stale cloud guard | `layout.spec.ts`, `hostile.spec.ts`, `sunday-baseline.spec.ts` |
| Production CSP: the default page sends nothing anywhere | `smoke.spec.ts` |

## Bad input and repeated actions

`e2e/hostile.spec.ts` has three long hostile tests, each run on desktop and mobile:

- text edge inputs: CRLF, HTML and script text, 50,000 characters, emoji and right-to-left text, with 0 console errors;
- reply merge: a reply before a request, an empty reply, a reply with no answers, a duplicate reply, a contradicting reply, a double click on Apply, Undo twice and a reload in the middle of a merge;
- failure: offline, a failed model download and a cloud 429 must still complete the rules journey, at 320 px with no overflow, 44 px targets, a keyboard-only journey and an axe audit.

Random merges: `node gates/finals/fuzz-merge.mjs --n 10000 --seed 7` merges random replies into random requests and checks invariants after each merge (exact quotes, unmatched text exact, no Confirmed change without a quote, every clause covered, hand edits kept unless "Use client's answer" was chosen). 40,000 merges over seeds 7, 1, 20261210 and 424242: 0 faults. `src/engine/__tests__/reply-edits.property.test.ts` runs 1,000 random edit-and-reply sequences.

Run `node gates/finals/perf-large.mjs` to time seven large pastes. The script reports the median of three runs per input. On the Windows development machine, `node gates/finals/check-all.mjs` measured the form with 48,000 padding spaces at `33 ms` on Node 24 (`38 ms` on Node 22), with all eight floor checks passing. These timings cover rules analysis on this computer only.

## Accessibility

axe-core 4.14.1 (`@axe-core/playwright`, all rules except color-contrast-enhanced) found 0 violations and the browser console showed 0 errors in these states, desktop 1440 and mobile 375: landing, Your brief, what changed, a question card, Ready to send, reply paste, reply review (and the mobile sheet), after a merge, the full editor tabs, and Device check. Keyboard: the hostile failure test runs the main journey by keyboard only, and `e2e/send-a11y.spec.ts` checks that the client-message preview can take focus. A full manual keyboard pass over every control is not recorded yet. Automated scans cover only part of WCAG.

## Blind test sets

Three fresh labelled sets were written and sealed in git (commit `e09c8b0`, 10 Dec) before any Round 3 change, each split into a development half (used while building) and a held-out half (scored once, on frozen code, and published as measured). `gates/finals/sets/SEALS.sha256` proves the held-out halves are unchanged. Two more sets were written by other models (Gemini web and Antigravity) to check that the rules generalise; their first run is the claim, and later runs are marked as no longer unseen.

| Set | What it checks | Scorer |
|---|---|---|
| R (12 reply sequences) | Reply merge: answers under the right decision, mistaken confirmations, edits lost, grounding | `node gates/finals/score-replies.mjs <set>` |
| L (30 requests) | Launch vs later: unsupported launch confirmations, missed launch items, later items listed | `node gates/finals/score-phase.mjs <set>` |
| A (20 requests) | Implied conflicts, false alarms, AI noise on clean requests, routing | `node gates/finals/score-ai.mjs <set> --ai` |

All archived baseline and first-run tables are consolidated in [FINISHED_WORK.md](../FINISHED_WORK.md), alongside live matrices in [ROUND3_IMPROVEMENTS.md](ROUND3_IMPROVEMENTS.md) and [REQUIREMENT_MATRIX.md](REQUIREMENT_MATRIX.md). Re-run every development check at once with `node gates/finals/check-all.mjs` (add `--ai` for the model runs, `--verify` for the full verify).

## Not covered yet

- Physical phones: the Device check runs on the deployed build; budget and mid-range Android results go into `docs/PHONE_RESULTS.md` as measured.
- The held-out half of set A (final ensemble) is scored once on the frozen final build.
- Sessions with freelancers who did not build the app are recorded in `docs/USER_TESTING.md`.
