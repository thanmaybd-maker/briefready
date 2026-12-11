# Changelog

Times are IST, taken from the commit history. Round 2 was submitted as `d8330d8` on 9 Dec 2026 at 06:36. Commits made on Thanmay's machine by Antigravity or Codex carry the author name "Thanmay BD"; Claude's carry "Claude". See [DISCLOSURE.md](DISCLOSURE.md) for who did what.

## Inside the Round 3 window (from 11 Dec 23:59)

### 12 Dec

- Real-model unit tests skip cleanly when Hugging Face cannot be reached, so a fresh clone without network passes (1,219 passed, 6 skipped) (`0025756`, Claude).
- Documentation for clone-and-run: README rewritten; new `docs/FEATURES.md` (every feature with the tests behind it) and `docs/ROUND3_IMPROVEMENTS.md`; ARCHITECTURE, TESTING, PHONE_RESULTS, USER_TESTING, ROADMAP, DISCLOSURE and KNOWN_FAULTS brought up to date; `scripts/check-docs.mjs` checks that every path, test and script the docs name exists; the preview deploy script refuses a build whose ONNX runtime file is not the one it proxies (Claude).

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
