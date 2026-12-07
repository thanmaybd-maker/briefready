# Gates: Round 3 — design, intro, tour, AI reliability, review flow
Scope: Thanmay's 7 Dec 23:04 orders. Every box needs evidence. Branch `round3`, pushed to `main` only when all checks pass.

## A. Design system
- [x] G1: No green left in the product UI. Accent, focus and success are pitch black.
  CHECK: grep -rniE "#126454|#0d4e42|#00382d|#e6f2ee|#46cca4|#3cc39e|#2fa58a|rgb\(70 204 164" src --include=*.css --include=*.ts --include=*.tsx | wc -l
  EXPECT: /^0$/
  EVIDENCE: 0 matches (grep run 8 Dec). Accent/focus/success tokens = #0a0a0a in src/styles/tokens.css.
- [x] G2: The intro's night scenes are pitch black (#000), not dark green.
  CHECK: grep -c "#0b1514" src/intro/intro.css
  EXPECT: /^0$/
  EVIDENCE: 0 matches; intro night scenes use #000 (src/intro/intro.css).
- [x] G3: Text contrast stays AA after the palette change (accent text on the paper and buttons).
  EVIDENCE: Computed WCAG ratios: button text #fafaf6 on #0a0a0a 18.92; ink on paper 18.10; muted #555 on sheet 7.25, on paper-2 6.28; Unclear #4a2800 on #ffeee0 11.64; Missing #444 on #f0f2ef 8.65; ink on confirmed-bg 15.51; control border #767676 on sheet 4.42 (non-text needs 3:1). All pass AA.

## B. Peacock poster wall (zepa.design posterscroll-hero, the reference code)
- [x] G4: The title scene is a Three.js scene ported from the reference: rounded 27x40 posters, 11 cols x 10 rows, camera rotation.x 0.6, PointLight spotlight, rows loop endlessly, the wheel speeds it up, logo centred with a drop shadow, black background.
  CHECK: grep -cE "rotation.x = 0.6|PointLight|ShapeGeometry|loopRows" src/intro/posterWall.ts
  EXPECT: /[4-9]|\d\d/
  EVIDENCE: 8 matches in src/intro/posterWall.ts (rotation.x = 0.6, PointLight, ShapeGeometry, loopRows). loopRows unit-tested in src/intro/intro.test.ts. Screenshot /home/claude/shots/r3-m-01-wall.png: logo centred over the tilted wall on black.
- [x] G5: Posters are BriefReady's own generated artwork (no TMDB, no API key, no network), so the strict CSP still passes.
  CHECK: grep -ciE "themoviedb|api_key" src/intro/*.ts
  EXPECT: /^0$/
  EVIDENCE: 0 matches. Posters drawn on a canvas atlas by src/intro/posters.ts; no network, CSP unchanged; static check passed.

## C. Interactive dot matrix
- [x] G6: The dots fall in under gravity and settle into the product's real layout, with depth (z spread, perspective, size attenuation).
  EVIDENCE: src/intro/intro.test.ts covers stepDot gravity fall, spring settle and speed cap; dotField DEPTH layers (frame 0 to accent 46, field to z -700) with gl_PointSize size attenuation. Screenshot r3-m-04-ready.png shows the product window rebuilt in dots with the amber Unclear block raised.
- [x] G7: The dots react to the pointer (repel on hover, gravity well on press, spring back on release) and to touch.
  CHECK: grep -cE "pointermove|pointerdown|pointerup" src/intro/dotField.ts
  EXPECT: /[3-9]/
  EVIDENCE: 6 matches (pointermove/pointerdown/pointerup). Repel, well and release unit-tested via stepDot. Phone prompt reads "Touch and drag the dots".
- [x] G8: Esc / Skip intro still work, reduced motion still cuts, and it stays at 60 fps (frame time measured on desktop).
  EVIDENCE: qa/fps.mjs at 1440x900 on swiftshader CPU GL (no GPU in the sandbox): idle median 16.7 ms (60 fps), p95 33.3 ms; pointer moving median 16.7 ms, p95 33.4 ms. Esc removed the intro in 397 ms. e2e/intro.spec.ts Esc, Start a brief, tour and reduced-motion tests pass.

## D. Tour
- [x] G9: The tour is not rooms. Four distinct scenes along a camera path, each with its own object, palette, lighting and depth.
  EVIDENCE: Four scenes in src/intro/tour.ts: curled paper on a night desk, type blocks in a composing room, a glass lens over a constellation, extruded brief cards in daylight; the camera flies quadratic arcs between them. Phone camera refit 8 Dec so scene 1 is not cropped on portrait screens (m-tour.png).
- [x] G10: Each scene's palette is chosen on purpose and recorded with its reason in gates/round3/PALETTES.md.
  CHECK: test -f gates/round3/PALETTES.md && grep -c "^## " gates/round3/PALETTES.md
  EXPECT: /[4-9]/
  EVIDENCE: 4 sections in gates/round3/PALETTES.md, each with its reason.

## E. AI must not fail
- [x] G11: "Let AI decide all" asks for every open point in ONE gateway call (mode "decide"), not one call per point.
  CHECK: npx vitest run server src/ai 2>&1 | tail -4
  EXPECT: /passed/
  EVIDENCE: server + src/ai: 7 files, 92 tests passed (8 Dec). ai-chain "answers from Gemini when it works" asserts one gateway call for all points; src/ui/decide.test.ts asserts one batch call.
- [x] G12: Fallback chain: Gemini batch, then a second Gemini model, then any extra provider key the gateway has (Groq / OpenRouter), then Chrome's built-in AI when present, then the improved local rules. Every open point always gets an answer.
  EVIDENCE: server/ai-chain.test.ts, 9 tests: Gemini OK; primary Gemini 429 then a second Gemini model (own free quota) answers; Gemini busy then Groq junk then OpenRouter; a hung Gemini skips its second model and goes to Groq (1 Google call, proven failing without the skip); 429 when all busy, 503 when none set. Client src/ui/decide.ts: batch, then per-question on an old gateway (400, or 200 without answers), then Chrome AI, then rules, which always answer.
- [x] G13: No flicker. Answers land in one state update with a single progress indicator.
  EVIDENCE: Live check 8 Dec found a second cause: a click before the AI availability check finished skipped the AI entirely; now the click waits for it (max 4 s), e2e proves pass with the fix and fail without. First cause: answering 7 points opened 4 waiting ones, so decide-all dispatched twice (open list 7 to 4 to 0). Fix: rounds run on a local draft copy, one DECIDE_MANY at the end. e2e/review-flow.spec.ts records the open list with a MutationObserver: [7, 0] on desktop and mobile.
- [x] G14: With the network cut off, "Let AI decide all" still answers every point (e2e).
  EVIDENCE: e2e/review-flow.spec.ts aborts every /api/refine call; all open points still answered, labelled "Chosen by BriefReady’s rules · check it". Passes desktop + mobile.
- [x] G15: Local rules give request-aware answers ("quickly" leads to a near launch window; "modern" leads to a clean, modern design), not generic blanks.
  EVIDENCE: src/ui/decide.test.ts: "ASAP" gives a two-to-three-week launch window, "premium" the premium look, "cheap" a tight budget. Bug found in screenshots 8 Dec: the "modern" line also answered Core features and Platform. Failing test added; style readings now answer only Visual assets; platform answer is "Recommend the platform that fits the budget".

## F. Review flow
- [x] G16: After the brief there is a clear "Proceed" path: Brief, then What changed, then Client questions, then Send. "Open full editor" is no longer the main exit.
  EVIDENCE: Stepper Brief / What changed / Client questions on every step; primary buttons "Proceed: see what changed", then "Proceed: N client questions", then Send. "Open full editor" is a quiet secondary button. e2e/review-flow.spec.ts walks the path.
- [x] G17: AI or user decisions are applied everywhere: findings, the brief and checklist, and the editor all show the decided value and who decided it.
  EVIDENCE: Findings tab: black "Decided" badge plus "Now: value / who decided / Was unclear in the client’s words" (qa/steps2.mjs counted 11 decided badges). Brief rows, What changed and the updated request read the same draft.
- [x] G18: An "Updated request" sits beside the original request and is rebuilt live from the decisions.
  EVIDENCE: ChangesPage: original request with verdict marks beside the updated request (rows with who decided, "Still to confirm with the client" list, Copy). Screenshot crop-d08.png.
- [x] G19: Client questions come last, one card at a time, with a progress meter and a readiness score that rises as you go. Fast, keyboard and touch friendly.
  EVIDENCE: AskPage: one card, progress pips, readiness ring (38% to 100%), streak badge ("2 in a row" asserted in e2e), K/A/D keys, Ctrl+Z and Undo last (undo e2e passes), tap-a-reply buttons, card motion with a reduced-motion off switch. Desktop and 390px screenshots checked, 0 px horizontal overflow, 0 console errors.
- [x] G20: "Copy questions for client" gives a ready-to-send message with numbered questions and quick-reply options (the client can answer "1A 2C").
  EVIDENCE: clientMessage: numbered questions, A/B/C quick replies, "Reply with the number and a letter, like “1A, 2C”". Asserted in src/ui/changes.test.ts and e2e (clipboard equals the preview; answered and dropped points left out).
- [x] G21: One source of truth. Editing a decision anywhere updates the brief, the findings, the updated request, the questions and the copies at once (unit test).
  EVIDENCE: src/ui/changes.test.ts: an AI pick, a person answer and an editor edit all reach updatedRequestText, decisionChanges, openQuestions, clientMessage and briefPlainText; undo puts the question back everywhere. 4 tests pass.

## G. Release
- [x] G22: npm run verify passes.
  CHECK: npm run verify 2>&1 | grep -E "Tests|Static check|built in"
  EXPECT: /passed/
  EVIDENCE: npm run verify 8 Dec (after the click-race fix): static check passed (60 files, 0 violations); 28 files, 467 tests passed; built in 1.28 s.
- [x] G23: The full e2e suite passes (desktop and mobile).
  EVIDENCE: npx playwright test 8 Dec (after the click-race fix): 99 passed, 0 failed, 7 skipped (desktop-only layout and height specs, skipped on the mobile project by design).
- [ ] G24: Pushed to main, the deploy run is green, and the live site was checked with no console errors.
  EVIDENCE: main at 67e7ac1; deploy run 47894402829 success (58 s). Live check 8 Dec (qa/live3.mjs, 1440x900 and 390x844): decide-all answers all 11 points ("decided by AI, BriefReady’s rules"), What changed shows 12 rows, Client questions reaches "Ready to send", 0 page errors. OPEN: the console still logs 400/429/502 network statuses from the old deployed Worker (no decide mode, 10/min limit). Closes when the owner runs `npx wrangler deploy` in worker/; this sandbox has no Cloudflare login.
