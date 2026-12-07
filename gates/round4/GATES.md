# Gates: Round 4 UI (Thanmay's 8 Dec orders, restated 04:11)
Scope: finish the UI before any engine work. Branch `round4` off `f234549`; pushed to `main` only when every gate has evidence.

## A. Intro and navigation
- [x] G1: An ordinary refresh never replays the intro and reopens the same view in place (brief, What changed, Client questions or editor).
  EVIDENCE: e2e `intro.spec.ts:103` (desktop + mobile pass): on What changed, reload → still What changed, no intro dialog. Unit: `state.test.ts:237` (reload lands on the saved step; old sessions land on the editor) and `utils.test.ts:72` (saved step kept, unknown step ignored). The guide view restores as Brief. Intro-seen flag stays in sessionStorage.
- [x] G2: Clicking "BriefReady" at the top left reopens the intro over the current work; skipping returns to the same view with focus on the wordmark.
  EVIDENCE: e2e `intro.spec.ts:103` (desktop + mobile pass): the BriefReady button (title "Play the intro again") opens the intro dialog over What changed; Esc closes it; still on What changed with focus on the wordmark button. `mount.tsx` `playing` guard blocks a double mount.
- [x] G3: Start a brief and Skip intro (button and Esc) still work.
  EVIDENCE: e2e `intro.spec.ts`, desktop + mobile, 16/16 pass: "Esc skips straight to a usable app", new "the Skip intro button skips straight to a usable app", "Start a brief flies through the window onto the app", tour walk-through and reduced motion. 0 console errors in each.
- [x] G4: Left on the dot-matrix screen without a choice, the intro completes the reveal by itself after 120 s.
  EVIDENCE: `AUTO_REVEAL_MS = 120_000` in `show.ts`; the effect in `Intro.tsx` runs `enterApp` once the phase is ready. e2e `intro.spec.ts:83` with `page.clock` passes on desktop + mobile: no dialog left after 120 s with no input.

## B. Scroll backdrop
- [x] G5: No repeated phrases on the poster wall: 110 distinct, believable client-request fragments, one per slot (root cause of the repeats found).
  CHECK: npx vitest run src/intro/intro.test.ts 2>&1 | grep -E "Tests "
  EXPECT: /passed/
  EVIDENCE: Root cause: slots reused posters by formula, so a few phrases repeated across the wall. Now `slotPoster(r, c)` gives one of 110 unique requests per slot. CHECK → `Tests 16 passed`, including "has a unique poster for every slot on the wall", "draws every poster from a distinct atlas cell", "never puts the same look side by side", "uses no green". Live wall: see G22.

## C. Dot matrix (Terminal / Hallmark reference)
- [x] G6: A readable "BriefReady" made of text glyphs is part of the field from the first frame (no blank field of points first).
  EVIDENCE: `shots/r4-d-1-first.png` and `r4-m-1-first.png`: "BriefReady" in printed text glyphs (the client request, Unclear words amber) on the very first frame, loose and fading in, never a blank field. `r4-v5.png`: readable at 1440 and 390 wide.
- [x] G7: Rotation (camera lean, well swirl), ripple, space-warp/gravity, pull and push all act on the text glyphs.
  EVIDENCE: `shots/r4-d-3-push.png` (hover push), `r4-d-4-well.png` (press-and-hold well: pull, gravity, swirl), `r4-d-5-ripple.png` (release ripple); the camera leans with the pointer. Same set for phone `r4-m-*`. `stepDot` unit tests (spring home, gravity, push and pull, speed cap) pass.
- [x] G8: Start a brief (or the 120 s timer) resolves the glyphs into the full, solid title with a clean transition, then the app.
  EVIDENCE: `shots/r4-d-6-resolve.png` → `r4-d-7-title.png` → `r4-d-8-app.png`: glyphs ease onto their cells, crossfade into the solid Zilla Slab title cut from the same mask, the title pushes through, the app appears. The 120 s timer takes the same path (G4). `qa/r4dots.mjs`: errors [] on desktop and phone.
- [x] G9: Frame time in the ready state measured (median ≤ 17 ms).
  EVIDENCE: Sandbox has no GPU (2 CPUs, SwiftShader/llvmpipe); an empty WebGL canvas runs at 16.7 ms here. Before: 33.3 ms median. Bisection found the cost: the textured title plane sampled the full-screen mask. Fixes: texture cut to the title box with no mipmaps; on CPU rasterisers only (`softwareGl`, unit tested) draw at 0.75 px ratio; GPUs keep up to 2x. After (`qa/fps.mjs`, `qa/sweep.mjs`): idle median 16.7 / p95 16.8; resting hover 16.7 / 16.8; continuous sweep 16.7 / 33.3 (160 frames in 3 s); press-and-drag 16.7 / 33.3; phone 390x844 sweep and drag 16.7 / 16.8. Not measured on a device with a GPU.

## D. Tour stops 1 and 2
- [x] G10: Stop 1 keeps the single paper: steady (no jitter), sensible tilt and axis, bright coherent palette, clean shadows, readable "Build a modern website quickly".
  EVIDENCE: `shots/r4t-d-1-paper.png`, `r4t-m-1-paper.png`: one sheet, static (no bob), tilt (−0.12, −0.06, 0.03), coral wall `#ff5f3d` with one warm shadow (shadow-catcher, no grey floor), washi tape, Spectral italic quote readable on desktop and phone.
- [x] G11: Stop 2 "Every word gets a verdict": even blocks, the right typeface fitted with spacing, each word's verdict shown, the missing decisions labelled, whole line in frame (desktop and phone); checked against the screenshot.
  EVIDENCE: `shots/r4t-d-4-verdicts.png`, `r4t-m-4-verdicts.png`: five equal-height blocks, one Spectral type size fitted to each block width, chips Plain / Plain / Unclear / Confirmed / Unclear under the words, "MISSING FROM THE REQUEST" with Pages, Budget, Launch date, Features; the whole line in frame on both. Compared with the user's stop-2 screenshot (uneven blocks, wrong face, nothing missing shown).
- [x] G12: The jump from stop 1 to 2 has a deliberate bridge: the client's words lift off the paper and fly into the blocks.
  EVIDENCE: Time-dilated capture (`qa/r4bridge3.mjs`; `shots/final-bridge.png`, `r4e-1..8.png`): the words lift off the paper, fly in a row toward the camera and land on the blocks; the background goes coral → red → pink → magenta → violet → cobalt (short hue path, no green).
- [x] G13: Panels for stops 1 and 2 use bright colours with AA text contrast; palettes and reasons in gates/round4/PALETTES.md.
  EVIDENCE: Recomputed with the WCAG formula on 8 Dec: stop 1 panel ink 18.06, muted 7.61, accent 5.68 (5.23 on its card); stop 2 panel ink 17.00, muted 7.66, accent 6.78 (6.02 on its card); chips 17.92 / 10.22 / 5.77. Reasons in `gates/round4/PALETTES.md`.

## E. Tour stops 3 and 4
- [x] G14: Stop 3's magnifier can be dragged with mouse or touch; the rest of stop 3 unchanged.
  EVIDENCE: `qa/r4lens.mjs` desktop and phone: `{"hover":"grab","grabbingDuringDrag":true}`; `shots/r4l-d-a/b/c.png`, `r4l-m-a/b/c.png` show the lens following the pointer and staying after release. A press anywhere on the stop-3 scene brings the lens to the pointer. Stop-3 panel, palette and camera unchanged (the `cameraFor` change is limited to desktop stops 1–2).
- [x] G15: Stop 4 and Open BriefReady unchanged.
  CHECK: diff <(git show f234549:src/intro/tour.ts | sed -n "/^function buildBrief/,/^}/p") <(sed -n "/^function buildBrief/,/^}/p" src/intro/tour.ts) && echo SAME
  EXPECT: SAME
  EVIDENCE: CHECK → `SAME` (85-line `buildBrief`). Also unchanged against `f234549`: `src/intro/content.ts` (stop-4 copy and Open BriefReady; `git diff` empty), `TOUR_PALETTES[2..3]`, `cameraFor` for stops 3–4. `shots/r4t-d-7-brief.png` matches.

## F. Main workspace theme
- [x] G16: Bright, coherent theme with Terminal restraint (not dark indigo, not burgundy, no green), tokens only; reasons in gates/round4/THEME.md.
  EVIDENCE: `shots/theme-d-start.png`, `steps-d-*`, `theme-m-start.png`, `steps-m-*`: page `#f5f5f2`, white cards with a soft lift, ink `#121212`, one coral `#cc3b1a` action per screen, mono labels. No indigo, burgundy or green tokens. Reasons and the round-3 critique in `gates/round4/THEME.md`.
- [x] G17: Every text pair AA (computed); shadows and backgrounds critiqued.
  EVIDENCE: Recomputed 8 Dec: ink 18.73 on cards / 17.15 on page; ink-2 12.69; muted 6.53 / 5.97 / 5.46 on `#ebebe6`; control borders 3.47 (non-text); white on coral 4.99; coral text 4.57 on page / 4.99 on cards; Unclear 8.77 (rule 3.27, non-text); Confirmed 16.13; Missing 8.16; error 5.78. Every text pair ≥ 4.5. THEME.md corrected (Unclear rule was stated 3.7, measured 3.27). Shadows: hard offsets replaced by `--shadow-card`.
- [x] G18: Screens checked at 1440 and 390 wide: start, brief, What changed, Client questions, editor; 0 horizontal overflow, 0 console errors.
  EVIDENCE: Re-run on the final build: `qa/start.mjs`, `steps.mjs`, `steps2.mjs` at 1440x900 and 390x844 → overflow 0 and errors [] on start, Brief, What changed, Client questions, Send and editor findings; decide-all left 11 decided. Shots `theme-{d,m}-start.png`, `steps-{d,m}-01..09.png`.

## G. AI note
- [x] G19: Backup providers are Groq and OpenRouter (after Gemini); live gateway lists them.
  EVIDENCE: Live `GET https://briefready-gateway.thanmaybd-maker.workers.dev/api/refine` with the site origin → `{"available":true,"providers":["gemini","groq","openrouter"]}`. Source: Gemini, `FALLBACK_MODEL`, Groq `openai/gpt-oss-120b`, then OpenRouter. `server/ai-chain.test.ts` 11 passed. No keys in code or the browser.

## H. Release
- [x] G20: npm run verify passes.
  EVIDENCE: `npm run verify` exit 0: static check 61 files, 0 violations; 29 test files, 483 tests passed; build ok.
- [x] G21: Full e2e suite passes (desktop and mobile).
  EVIDENCE: Final run with the Skip-button test: 112 tests, 105 passed, 7 skipped (project-conditional `test.skip` in the layout and workflow specs, by design), 0 failed, 3.2 min.
- [ ] G22: Committed, pushed to main, deploy green; live wall shows distinct posters; live decide-all with a clean console.
  EVIDENCE: partial. Committed `774afcf` on `round4` and pushed that branch. BLOCKED: the push to `main` (which deploys Pages) was refused by the session's auto-mode check and needs the owner's approval; the live wall and live decide-all checks wait on that deploy.
