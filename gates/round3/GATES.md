# Gates: Round 3 — design, intro, tour, AI reliability, review flow
Scope: Thanmay's 7 Dec 23:04 orders. Every box needs evidence. Branch `round3`, pushed to `main` only when all checks pass.

## A. Design system
- [ ] G1: No green left in the product UI. Accent, focus and success are pitch black.
  CHECK: grep -rniE "#126454|#0d4e42|#00382d|#e6f2ee|#46cca4|#3cc39e|#2fa58a|rgb\(70 204 164" src --include=*.css --include=*.ts --include=*.tsx | wc -l
  EXPECT: /^0$/
  EVIDENCE: pending
- [ ] G2: The intro's night scenes are pitch black (#000), not dark green.
  CHECK: grep -c "#0b1514" src/intro/intro.css
  EXPECT: /^0$/
  EVIDENCE: pending
- [ ] G3: Text contrast stays AA after the palette change (accent text on the paper and buttons).
  EVIDENCE: pending

## B. Peacock poster wall (zepa.design posterscroll-hero, the reference code)
- [ ] G4: The title scene is a Three.js scene ported from the reference: rounded 27x40 posters, 11 cols x 10 rows, camera rotation.x 0.6, PointLight spotlight, rows loop endlessly, the wheel speeds it up, logo centred with a drop shadow, black background.
  CHECK: grep -cE "rotation.x = 0.6|PointLight|ShapeGeometry|loopRows" src/intro/posterWall.ts
  EXPECT: /[4-9]|\d\d/
  EVIDENCE: pending
- [ ] G5: Posters are BriefReady's own generated artwork (no TMDB, no API key, no network), so the strict CSP still passes.
  CHECK: grep -ciE "themoviedb|api_key" src/intro/*.ts
  EXPECT: /^0$/
  EVIDENCE: pending

## C. Interactive dot matrix
- [ ] G6: The dots fall in under gravity and settle into the product's real layout, with depth (z spread, perspective, size attenuation).
  EVIDENCE: pending
- [ ] G7: The dots react to the pointer (repel on hover, gravity well on press, spring back on release) and to touch.
  CHECK: grep -cE "pointermove|pointerdown|pointerup" src/intro/dotField.ts
  EXPECT: /[3-9]/
  EVIDENCE: pending
- [ ] G8: Esc / Skip intro still work, reduced motion still cuts, and it stays at 60 fps (frame time measured on desktop).
  EVIDENCE: pending

## D. Tour
- [ ] G9: The tour is not rooms. Four distinct scenes along a camera path, each with its own object, palette, lighting and depth.
  EVIDENCE: pending
- [ ] G10: Each scene's palette is chosen on purpose and recorded with its reason in gates/round3/PALETTES.md.
  CHECK: test -f gates/round3/PALETTES.md && grep -c "^## " gates/round3/PALETTES.md
  EXPECT: /[4-9]/
  EVIDENCE: pending

## E. AI must not fail
- [ ] G11: "Let AI decide all" asks for every open point in ONE gateway call (mode "decide"), not one call per point.
  CHECK: npx vitest run server src/ai 2>&1 | tail -4
  EXPECT: /passed/
  EVIDENCE: pending
- [ ] G12: Fallback chain: Gemini batch, then a second Gemini model, then any extra provider key the gateway has (Groq / OpenRouter), then Chrome's built-in AI when present, then the improved local rules. Every open point always gets an answer.
  EVIDENCE: pending
- [ ] G13: No flicker. Answers land in one state update with a single progress indicator.
  EVIDENCE: pending
- [ ] G14: With the network cut off, "Let AI decide all" still answers every point (e2e).
  EVIDENCE: pending
- [ ] G15: Local rules give request-aware answers ("quickly" leads to a near launch window; "modern" leads to a clean, modern design), not generic blanks.
  EVIDENCE: pending

## F. Review flow
- [ ] G16: After the brief there is a clear "Proceed" path: Brief, then What changed, then Client questions, then Send. "Open full editor" is no longer the main exit.
  EVIDENCE: pending
- [ ] G17: AI or user decisions are applied everywhere: findings, the brief and checklist, and the editor all show the decided value and who decided it.
  EVIDENCE: pending
- [ ] G18: An "Updated request" sits beside the original request and is rebuilt live from the decisions.
  EVIDENCE: pending
- [ ] G19: Client questions come last, one card at a time, with a progress meter and a readiness score that rises as you go. Fast, keyboard and touch friendly.
  EVIDENCE: pending
- [ ] G20: "Copy questions for client" gives a ready-to-send message with numbered questions and quick-reply options (the client can answer "1A 2C").
  EVIDENCE: pending
- [ ] G21: One source of truth. Editing a decision anywhere updates the brief, the findings, the updated request, the questions and the copies at once (unit test).
  EVIDENCE: pending

## G. Release
- [ ] G22: npm run verify passes.
  CHECK: npm run verify 2>&1 | grep -E "Tests|Static check|built in"
  EXPECT: /passed/
  EVIDENCE: pending
- [ ] G23: The full e2e suite passes (desktop and mobile).
  EVIDENCE: pending
- [ ] G24: Pushed to main, the deploy run is green, and the live site was checked with no console errors.
  EVIDENCE: pending
