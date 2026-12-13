---
name: judge-qa-pass
description: Run a strict pre-release judge QA pass for BriefReady covering live git hygiene, Windows verification (typecheck, static check, Vitest, Playwright), unseen and blind holdout scoring, CRLF and quote-trace browser checks, Graphify refresh, and post-deploy smoke verification. Use when the user asks for a judge QA pass, release readiness audit, pre-deploy check, or full verification of BriefReady before or after pushing to GitHub Pages. Do not use for routine single-file edits, initial feature prototyping, or non-BriefReady repositories.
---

# BriefReady Judge QA Pass

Run an end-to-end, evidence-first verification pass on BriefReady so every claim in release notes, checklists, and judge reviews matches fresh live execution rather than stale markdown numbers.

## When to Use

- Before committing or pushing a BriefReady release to GitHub Pages (`main`).
- When verifying a multi-file pass or handoff report from another session or agent.
- When running an adversarial QA check on the pottery judge journey, Windows CRLF pastes, CSP zero-egress behavior, or blind holdout generalization.
- After deploying to `https://thanmaybd-maker.github.io/briefready/` to confirm the live bundle matches the tested local build.

## Workflow

### 1. Audit Workspace State First

1. Run `git status --short --branch` and `git diff --shortstat` to inspect every modified and untracked path before trusting any markdown summary.
2. Verify whether submission documents (`README.md`, `DISCLOSURE.md`, `docs/REQUIREMENT_MATRIX.md`, `FINISHED_WORK.md`) carry uncommitted edits. Confirm explicit user intent before modifying, committing, or reverting them.
3. Check for forbidden untracked scratch directories (`Claude outputs/`, `reels-screens/`, temporary PNG/WebM captures). Never recommend or execute `git add -A` or `git add .`.

### 2. Run Automated Core Suites on the Target OS

1. Run `npm run verify` and capture exact fresh outputs:
   - TypeScript typecheck error count (must be `0`).
   - Static security/hygiene check file count and violation count (must be `0 violations`).
   - Vitest test file count and passed/failed totals (`0` failed).
   - Vite production bundle sizes (`dist/index.html`, main JS, lazy AI worker).
2. Run `npx playwright test` against the built preview and capture exact passed, skipped, and failed totals (`0` failed). Confirm every skipped test is an intentional viewport-scoped skip.
3. Verify static SEO and AI visibility files exist in `dist/`:
   - `dist/llms.txt`
   - `dist/robots.txt`
   - `dist/sitemap.xml`
   - `dist/og.png`

### 3. Run Engine Grounding, Holdout, and Context Audits

1. Verify zero grounding failures and zero regressions across historical regression sets:
   - `node gates/engine-repair/score-unseen.mjs gates/engine-repair/unseen-set-1.json`
   - `node gates/engine-repair/score-unseen.mjs gates/engine-repair/unseen-set-2.json`
   - `node gates/neural-ensemble/locked-extra.mjs` or `node gates/engine-repair/score-unseen.mjs gates/neural-ensemble/locked-set-4.json`
2. Run semantic context and AI safety checks:
   - `node gates/neural-ensemble/context-audit.mjs`
   - `node gates/neural-ensemble/tuple-eval.mjs` on `minimal-pairs.json`
3. Probe Windows CRLF (`\r\n`) soft-wrap fidelity: confirm a CRLF-wrapped multi-line request produces identical confirmed findings to its LF version with zero `\r` characters leaked into brief values or Markdown exports, while keeping every quote span verbatim against `original.slice(start, end)`.
4. Never tune on a locked holdout set and still report its post-fix score as an unseen accuracy claim. Any new accuracy claim requires a fresh, code-blind locked set written without reading `src/`, tests, or prior sets, scored once before any fixes.

### 4. Verify the Built App in a Real Browser

1. Start `npm run preview` locally and inspect the rendered production build in Chrome DevTools / browser automation (never rely solely on unit tests or curl).
2. Execute the full judge journey on the wrapped pottery request:
   - Confirm the opening headline `"Turn a client request into a brief"` and underlined `"quickly"` example render cleanly.
   - Paste the pottery request with mid-sentence line breaks and verify Core features confirms `"Visitors can reserve a wheel for two hours"` and Deadline shows an Unclear conflict (`Unclear (2)`).
   - Open Findings -> Unclear -> click `"on 19 March"`. Confirm both dates are highlighted without focus rings overlapping adjacent punctuation (`March;`), `"Quote 1 of 2"` and `"Quote 2 of 2"` navigate cleanly, and `"Back to finding"` restores focus to the exact pill.
   - Edit Deliverable, click `"Copy brief"`, and verify the copied export contains the edit while the original source ledger stays untouched.
3. Verify browser console and network invariants:
   - Zero console errors, zero uncaught exceptions, zero CSP violations (including with JSON-LD structured data).
   - Zero unexpected outbound network requests when no cloud gateway is configured (local ONNX weights load from Hugging Face or local cache in the Web Worker while typing).

### 5. Refresh Graphify, Commit Safely, and Smoke-Test Live Deploy

1. After all code and evidence updates settle, run `node graphify-out/refresh.mjs` from the repository root.
2. Stage only explicit, vetted file paths (never `git add -A`) and confirm `git diff --cached --stat` excludes `Claude outputs/`, `reels-screens/`, and temporary scratch outputs.
3. Only after explicit user approval, push `main` and wait for `.github/workflows/deploy.yml` build and deploy jobs to pass.
4. Run the same browser smoke test against `https://thanmaybd-maker.github.io/briefready/` in a fresh browser session and confirm `HTTP 200` on `/briefready/llms.txt`, `/briefready/sitemap.xml`, and `/briefready/og.png`.
5. Record the verified deploy commit hash and fresh numbers in `docs/TESTING.md` and `FINISHED_WORK.md`.

## Gotchas

- **Stale preview builds:** Always run `npm run build` before taking screenshots, rendering demo videos, or inspecting `npm run preview`; stale `dist/` assets cause misleading badge counts (`Unclear (3)` vs `Unclear (2)`).
- **Windows CRLF vs Unix LF:** Unit tests using LF string literals can pass while real Windows clipboard pastes (`\r\n`) fail `.+?` patterns if `\r` is left in the reading copy. Always test CRLF explicitly.
- **Emulated mobile is not hardware proof:** Playwright `375x812` emulation proves layout and zero overflow, not physical touch targets, mobile OS keyboard behavior, native 200% browser zoom, or real mobile WASM memory limits. Always state hardware limits honestly.
- **GitHub Project Pages `robots.txt`:** `/briefready/robots.txt` is served for completeness, but crawlers only honor `/robots.txt` at the domain root; never claim subpath `robots.txt` enforces crawler rules.
- **Spent holdout sets:** Once a locked set has been read and fixed against, mark every subsequent score on it as `tuned` (regression check only), never as a generalization claim.
