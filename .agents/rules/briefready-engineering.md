---
trigger: always_on
description: BriefReady verification, grounding, regex safety, AI invariant, and release hygiene guardrails.
---

# BriefReady Engineering Guardrails

1. **Verify live output, never trust `.md` claims:** Run `git status --short --branch` and live checks (`npm run verify`, `context-audit.mjs`, `playwright`) before reporting release readiness. Never modify submission docs (`README.md`, `GATES.md`, `DISCLOSURE.md`, `ROUND2_FORM_ANSWERS.md`) or rebuild the Round 2 PDF unless the user explicitly asks to update docs.
2. **Regex & newline safety:** Never call `.test()` on a global `/g` `RegExp` (alternating-call parity bug); use non-global regexes for boolean checks and reset `.lastIndex = 0` in match helpers. Never combine case-sensitive proper-noun branches (`[A-Z][a-z]+`) with `/i`. Preserve source offsets across Windows `\r\n` by replacing both `\r` and `\n` on soft breaks so `\r` never breaks `.+?` patterns or leaks into values.
3. **Single parser for speakers vs. field labels:** Never strip capitalized `Word:` prefixes independently in downstream stages. Preserve commercial field labels (`Budget:`, `Turnover:`, `Payment:`, etc.) via the shared `ClauseContext` emitted by `src/engine/`.
4. **Ground semantic relations, not just quotes:** Verbatim span offsets alone do not prove an amount is a project budget, a date is a launch deadline, or a billing term is a product feature. Validate typed semantic roles upstream of `Confirmed` findings.
5. **Preserve AI safety invariants and window locality:**
   - AI must never create or promote a `Confirmed` finding or decision (including indirectly by re-routing an `unclear` finding off a decision that already has a `confirmed` finding). Keep `wouldPromoteOldDecision` in strict parity with `build.ts` (`abstainedCategory` and soft vague exclusions) so guards never crash at runtime.
   - Retain all 3 NLI logits (`entailment`, `neutral`, `contradiction`) instead of dropping `neutral`.
   - Map Stage 3 QA answers to exact offsets strictly inside the selected window, never via whole-document `indexOf`.
6. **Workspace hygiene & Graphify:** Run `node graphify-out/refresh.mjs` after material code changes settle. Never use `git add -A` or `git add .` - stage explicit file paths so untracked scratch directories (`Claude outputs/`, `reels-screens/`) are never committed, and never push without explicit user instruction.
