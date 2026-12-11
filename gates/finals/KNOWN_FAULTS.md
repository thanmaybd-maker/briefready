# Round 3 known faults

Status on 12 Dec 2026, 00:50 IST, commit `0025756` (branch `finals`). Every row was re-checked against the code, a test run or a result file, not assumed. Faults that cannot be fixed inside the window are declared in the README's known limitations and the final PDF.

| id | Fault | Still reproduces? (how checked) | Owner | Fix or declare |
|---|---|---|---|---|
| KF-01 | On-device AI never measured on a physical phone (Round 2 PDF) | **yes**: the Device check is built and deployed, phone runs pending (`docs/PHONE_RESULTS.md`) | Thanmay (runs), Claude (write-up) | **fix in window**: budget and mid-range phone runs, gates I3.f to I3.i |
| KF-02 | No client-reply merging (Round 2 PDF) | **no**: reply engine and review screen built; held-out set R first run 8 of 13 resolved, 0 wrongly confirmed (`gates/finals/R_RESULTS.md`) | Claude, Antigravity | fixed; remaining misses are KF-17 |
| KF-03 | No separate Later / phase 2 list (Round 2 PDF) | **no**: held-out set L first run lists 18 of 31 later items under Later and shows 0 of 31 as launch scope (`docs/ROUND3_IMPROVEMENTS.md`) | Claude, Antigravity | fixed; remaining misses are KF-18 |
| KF-04 | AI misses implied conflicts, files rescues under no decision, adds noise (Round 2 PDF) | **partly**: blind set A2 first run catches 3 of 12 conflicts (Round 2: 0) and files no finding under no decision (Round 2: 7); noise on clean requests is 2 and 1 on the cross-model sets against Round 2's 1 and 1 | Claude | conflicts and routing fixed; **noise open** (list A6) |
| KF-05 | First-time download of 116 to 241 MB, slow cold start (Round 2 PDF) | **yes**: 115.8 MB compact and 241.1 MB warm measured (`gates/neural-ensemble/BROWSER_RUN.md`) | Claude | **declare**, measure on phones (KF-01); roadmap M2 |
| KF-06 | English-only rules, day-first dates, strict budget cues | **yes**, by design (`chrono-node` with `en-GB`; bare numbers without a budget cue are not budgets) | Claude | **declared** in README known limitations; roadmap M3 |
| KF-07 | Free-tier provider limits for cloud AI | **yes**: mitigated by backup keys, failover and coalescing; rules and on-device AI finish when the cloud is off (`e2e/hostile.spec.ts` failure test) | Claude | **declared** in README |
| KF-08 | Curly apostrophes, zero-width spaces, NBSP and the Devanagari danda broke matching | **no**: `foldPaste` in `src/engine/segment.ts`; guarded by `engine7-patterns.test.ts` | Claude | fixed |
| KF-09 | The compact profile skips the RoBERTa QA model on devices with 4 GB or less | **yes**, intentional (`src/ai/pipeline.ts`); Round 2 and Round 3 Device check settings choose the profile the same way (`src/ai/bench.ts`) | Claude | **declare**; phone runs show the cost |
| KF-10 | Local `npm run dev` and `npm run preview` pass only `GEMINI_*` keys to the local gateway | **yes**: `vite.config.ts` calls `loadEnv(mode, process.cwd(), 'GEMINI_')`; the production Worker is not affected | Claude | **declare**: local development uses Gemini only |
| KF-11 | Quoted email text (`>` lines, "On ... wrote:") read as part of a reply | **not verified**: no dedicated handling found in `src/engine/reply.ts` | Claude | test and fix with list A3 |
| KF-12 | A reload discarded the session | **no**: `src/ui/App.tsx` restores a valid saved session on mount and clears it only when it is invalid | Antigravity | fixed |
| KF-13 | Intro light disposal and resize framing | **no**: `e2e/intro.spec.ts` passed on desktop and mobile in the 12 Dec full run | Antigravity | fixed; keep the test |
| KF-14 | The ONNX runtime file (26.86 MB) is over the 25 MiB Cloudflare Pages limit | **yes**: the preview serves that one file from the identical GitHub Pages copy; since 12 Dec the deploy script refuses a build whose runtime is not that exact file | Claude | **declare**; roadmap M2 |
| KF-15 | First Windows `npm run verify` right after `npm ci` can fail once with `EPERM` while two test files download the same model | **not reproduced** on the 12 Dec Windows fresh clone (model cache copied in, so the race could not occur); seen on 10 Dec | Claude | **declare**: run it again; noted in `docs/TESTING.md` |
| KF-16 | Round 3 gates not yet all checked | **yes**: 26 of 44 gates checked in the team's ledger | All | in progress |
| KF-17 | Reply merge misses | **yes**: held-out set R first run, 5 of 13 expected answers missed or filed under the wrong decision | Claude | list A2 to A4 in the window; roadmap M1 |
| KF-18 | Launch vs later misses | **yes**: held-out set L first run, 20 of 49 launch requirements missed, 13 of 31 later items not listed, 3 of 22 trap phrases shown as launch (Round 2: 2) | Claude | list A5 in the window |
| KF-19 | Brief readiness shows 100% while client questions are still open | **yes** (judge pass, 11 Dec) | Antigravity or Codex | list B1 |
| KF-20 | After a merge there is no way back to the remaining question cards | **yes** (judge pass, 11 Dec) | Antigravity or Codex | list B2 |
| KF-21 | A "Moves to later" change card reads "Before: Menu; Online cake orders - After: Blog" | **yes** (judge pass, 11 Dec) | Antigravity or Codex | list B3 |
| KF-22 | A picked "Online payments" under an integrations question shows as Unclear | **yes** (judge pass, 11 Dec): the payment-evidence rule only counts the features decision | Claude | list A2 |
| KF-23 | Mobile: the "Answered" badge sits right while "Still open" wraps below | **yes** (judge pass, 11 Dec) | Antigravity or Codex | list B5 |
| KF-24 | Only some browser specs fail on a console error; the favicon filter in `e2e/workflow.spec.ts` lacks the same-origin check `e2e/smoke.spec.ts` has | **yes** (judge pass, 11 Dec) | Antigravity or Codex | list B4 |

"List A" and "list B" are the team's work lists: A for Claude, B shared by Antigravity and Codex.
