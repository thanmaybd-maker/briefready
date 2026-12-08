# Round 5 tour palettes

Thanmay's notes on round 4: stop 1's coral was the worst contrast; the coral-to-pink-to-cobalt bridge was the worst pink and the worst blue, not professional. Stops 1 and 2 now sit in a lit studio instead of flat saturated colour. Stops 3 and 4 keep their colours.

## The studio backdrop (stops 1 and 2)
A full-screen sweep drawn behind every scene: a vertical gradient (light falls from above), a soft glow behind the object, a vignette, and a one-step dither so the gradient never bands. Its colours skip tone mapping, so they are exactly the values below. Fog starts past the phone camera's distance, so the paper is never washed out on a phone.

## Stop 1 — The request (stone studio)
- Sweep top `#e5dfd5`, bottom `#c8bdad`, glow `#f0ebe2` behind the sheet, vignette 0.32.
- Paper `#fffdf8` with a little self-light, so it is the whitest thing on screen (renders ~`#f1f1f0` on a `#d1cbc2` ground). Shadow warm umber `#3a2f24` at 36 %, never a cold grey.
- Panel: white card, ink `#121212` (18.7:1), muted `#5e5e58` (6.5:1; 5.9:1 on its inner card), accent deep ochre `#846810` (5.3:1; 4.8:1 on its inner card).

## Stop 2 — The rules (graphite studio)
- Sweep top `#2b2f37`, bottom `#111317`, glow `#3e4450` behind the blocks, vignette 0.55.
- Type faces `#fbf8f2` (Unclear words `#fff3cc`), letters `#14171f`; composing stick graphite steel `#4a505c`; shadows `#050608` at 50 %.
- Chips: Unclear `#ffc247` with `#2b1d00`, Confirmed `#14171f` with white and a light edge, Plain outlined white. Missing sockets dashed warm white with white labels.
- Panel: the same white card lifted harder off the dark; muted `#55565c` (7.3:1), ochre accent as stop 1. The Missing legend chip is a dashed outline (`#4a4a45` on its card, 8.1:1), matching the dashed sockets.

## The bridge (stop 1 to 2)
- A straight blend of neutral tones only: no hue swing, so no pink, magenta or blue. The studio keeps its stone light while the words lift off and hang in front of you, then dims to graphite as they land, so the in-between grey lasts only a moment.
- The flying words carry a paper-white halo, so the ink reads on stone, on the in-between grey and on graphite.
- A unit test fails if any stop 1 or 2 tone has more than 36 between its strongest and weakest channel (that is, if it drifts towards orange, pink or blue).

## Accent thread
Ochre `#846810` (stops 1 and 2 panels), Unclear amber `#ffc247` (stops 2 and 3), the gold seal `#c9a227` (stop 4): one highlighter-gold line through the tour. Stop 3's "quickly" moved from orange `#f2aa55` to the same Unclear amber.
