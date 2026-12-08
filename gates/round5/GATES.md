# Gates: BriefReady round 5 UI (Thanmay, 8 Dec 10:29 IST)
Scope: dot sheet with the glyph title inside; new backgrounds for tour stops 1-2 and the bridge between them; a sharp magnifier; sharp stop-4 cards; push to main when errorless.

Skills used for this round: impeccable (design direction, craft floor), unlazy (this ledger), superpowers (root cause, verify before claiming), caveman (terse reports), built-in-browser (live check). Not used: blind-eval-loop (engine work, not this round), frontend-design (impeccable covers it).

- [x] G1: Intro keeps the round-3 sheet (dotted border, header marks, rain-in under gravity, press-and-hold pulls the sheet) with the BriefReady glyph title printed inside it, on desktop and phone.
  EVIDENCE: Captures `r5-settled-d.png` (1440x900) and `r5-settled-m.png` (390x844): dotted border, top-left and top-right header runs, bottom-left block, title in glyphs inside; `r4-d-5-ripple.png` shows the border bending toward a held pointer. Rain-in from below with gravity kept from round 3 (`dotField.ts` build: sheet dots start at y = H/2 + 20 + rand·H·0.35). No page errors in either capture (`{"errors":[]}`).

- [x] G2: Intro unit tests pass.
  CHECK: npx vitest run src/intro 2>&1 | tail -5
  EXPECT: /Tests\s+\d+ passed/
  EVIDENCE: `Tests  26 passed (26)` (src/intro, 8 Dec 10:56).

- [x] G3: Stop 1 has no orange: a designed studio background (gradient, glow, vignette) with the paper readable and the panel at AA contrast.
  EVIDENCE: `r5-stop1b.png`/`r4t-d-1-paper.png`: stone sweep `#e5dfd5`→`#c8bdad` with glow and vignette; paper samples (241,241,240) on ground (209,203,194) desktop, (237,232,223) phone. Panel ink 18.73, muted 6.53 (5.89 on card), accent 5.29 (4.77 on card), WCAG formula.

- [x] G4: Stop 2 keeps "Build a modern website quickly" and its type blocks, on a new non-blue background; chips and missing sockets readable.
  EVIDENCE: `r4t-d-4-verdicts.png`, `r4t-m-4-verdicts.png`: graphite sweep, five blocks with "Build a modern website quickly", chips Plain/Plain/Unclear/Confirmed/Unclear, four dashed sockets under MISSING FROM THE REQUEST. Panel muted 7.31, Missing chip 8.10.

- [x] G5: The bridge from stop 1 to 2 passes through no pink, magenta or blue; the flying words stay readable on the way.
  EVIDENCE: Blend is straight between neutral tones (`blend()` in tour.ts, no hue path; `lerpHue` removed). Bridge frame `r4t-d-2-bridge-a.png` max channel spread 19 of 255 (neutral). Flying words carry a paper-white halo (`r5-bridge.png`: words readable on graphite).

- [x] G6: No palette in the tour is green or orange-dominant, and every scene keeps its own background.
  CHECK: npx vitest run src/intro/intro.test.ts -t "tour palettes" 2>&1 | tail -4
  EXPECT: /passed/
  EVIDENCE: `Tests 26 passed` includes "keeps stops 1 and 2 in neutral studio tones: no orange, pink or blue" (max channel spread ≤ 36) and the existing no-green test.

- [x] G7: Stop 3 magnifier shows crisp, magnified text inside the lens (no transmission blur), and the lens still follows a held pointer.
  EVIDENCE: `r5-lens-crop3.png`: "ite" of website enlarged and sharp inside the lens, faint colour split at the rim, small glint; transmission material removed (`grep transmission src/intro/tour.ts` → none). Drag still works: capture 6 taken after a pointer drag, cursor reported `grab`.

- [x] G8: Stop 4 card labels and notes are sharp and solid (no washed-out grey), on desktop and phone.
  EVIDENCE: `r5-cards-crop.png`: labels STYLE / ASK FIRST in solid `#5e5e58` mono, values and notes sharp (textures 1280x600, unlit faces). Seal print now reads left to right (`r5-seal.png`).

- [x] G9: Full verify passes (types, lint, static checks, unit tests, build).
  CHECK: npm run verify 2>&1 | tail -6
  EXPECT: /violations: 0|0 violations/
  EVIDENCE: `npm run verify` exit 0: `Static check passed (61 source files checked, 0 violations)`, `Tests  484 passed (484)`, build ok.

- [x] G10: Intro and smoke end-to-end tests pass.
  CHECK: PLAYWRIGHT_BROWSERS_PATH=~/pw npx playwright test e2e/intro.spec.ts e2e/smoke.spec.ts 2>&1 | tail -4
  EXPECT: /\d+ passed/
  EVIDENCE: `22 passed (1.9m)` intro+smoke; full suite `107 passed (3.5m)`, 7 skipped (pre-existing skips).

- [x] G11: Pushed to round4 and main (standing order), and the live site serves the new build.
  EVIDENCE: Pushed `96e3ad2..fc5bdb5` to round4 and main; Pages deploy run 47995314723 `completed success` (50 s). Live check 8 Dec 11:07 IST at 1440x900 (`r5-live-sheet.png`, `r5-live.png`): dot sheet with glyph title, stone stop 1, graphite stop 2, sharp lens stop 3, sharp cards and upright seal stop 4; `{"errors":[]}`.

- [x] G12: Theme prompt written for the user, naming who to ask.
  EVIDENCE: `gates/round5/THEME_PROMPT.md`: ask Google Stitch first (draws the screens), ChatGPT second for a token review; prompt lists current tokens, the hard no's (green, orange, pink, cobalt, burgundy, dark indigo) and asks for three directions with token tables and contrast ratios.
