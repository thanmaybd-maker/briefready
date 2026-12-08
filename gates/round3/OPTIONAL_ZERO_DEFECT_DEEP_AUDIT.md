# Optional Zero-Defect Line-by-Line Deep Audit (Animations, Reloading, Pointing, Matching, Connection, Checking & Single-Line Bugs)

> **EXECUTION ORDER — STRICT RULE FOR CLAUDE ONLY:**
> - **Status: OPTIONAL — DO NOT START THIS BEFORE COMPLETING [CRITIC_AUDIT_FOR_CLAUDE.md](CRITIC_AUDIT_FOR_CLAUDE.md).**
> - Execute these fixes **ONLY AFTER** you have completed and verified all mandatory work from the upper chat ([CRITIC_AUDIT_FOR_CLAUDE.md](CRITIC_AUDIT_FOR_CLAUDE.md), including Section 0 eager 3-model + simultaneous Cloudflare/Gemini/Groq/OpenRouter readiness, plus [EVENT_UPDATE_LUFOLIO.md](EVENT_UPDATE_LUFOLIO.md) deadline **9 December 2026, 10:00 AM IST**).
> - **Audited baseline:** `origin/round4` at commit `4ded980` (`774afcf` + `f234549`).
> - **Zero duplicates:** Every item below is a **brand-new, live-verified defect** NOT covered in `CRITIC_AUDIT_FOR_CLAUDE.md`. Zero praise. Exact `file:line`, offending code, live proof, fix, and gate.

---

## 1. Animation & Loading Concurrency Bugs (`ZD-ANIM-01` – `ZD-ANIM-05`)

### `ZD-ANIM-01` [P1] `withViewTransition()` leaves unhandled `AbortError` / `InvalidStateError` rejections on rapid clicks or hidden tabs
- **Location:** `src/utils/motion.ts:30-37`
- **Offending Code:** `start(() => flushSync(update));`
- **Root Cause & Proof:** `document.startViewTransition()` returns a `ViewTransition` whose `.ready` and `.finished` promises reject with `AbortError` when a rapid second click (e.g. clicking `Up`/`Down` twice in `Questions.tsx:122,131`) interrupts an active transition or when `document.visibilityState === 'hidden'`; calling `flushSync` inside an active React lifecycle or throwing inside `start()` is also uncaught.
- **Fix & Gate:** Guard `document.visibilityState === 'visible'`, wrap `start(...)` in `try/catch` falling back to `update()`, and attach `.ready?.catch(() => {})` / `.finished?.catch(() => {})`. Unit test in `src/utils/motion.test.ts` with a mocked rejecting `startViewTransition` must produce 0 unhandled rejections.

### `ZD-ANIM-02` [P1] `posterWall.ts` has negative first-frame `dt`, 120Hz frame-rate-dependent decay, wrap-step motion loss, and 110 separate geometries
- **Location:** `src/intro/posterWall.ts:22-29, 120-128, 166-181`
- **Offending Code:**
  - `166`: `const dt = Math.min(0.05, (now - last) / 1000);` (missing `Math.max(0, ...)`)
  - `170`: `boost *= 0.85;` (frame-rate dependent: decays 2×–4× faster on 120Hz/240Hz monitors)
  - `22-29`: `loopRows` ignores `moveY` (`step`) on wrap frames (`groupY >= 0`), dropping motion every row wrap
  - `120-121`: Round 4 builds 110 separate `ShapeGeometry` objects & 110 individual draw calls
- **Fix & Gate:** Clamp `dt = Math.max(0, Math.min(0.05, (now - last) / 1000))`; use `boost *= Math.pow(0.85, dt * 60)`; carry excess `groupY + moveY` across the wrap in `loopRows`; dispose lights on `stop()`. Add failing unit tests in `src/intro/intro.test.ts` for `now < last` and wrap remainder preservation.

### `ZD-ANIM-03` [P1] Round 4 `dotField.ts` leaks unresolved `resolve()`/`exit()` promises on `stop()`, has negative-`dt` / 120Hz camera-lean bugs, pre-font atlas draw, and `0×0` resize `NaN`
- **Location:** `src/intro/dotField.ts:198-202, 244-256, 449, 509-510, 522-541, 550-568`; `src/intro/Intro.tsx:174-184, 305`
- **Offending Code:**
  - `dotField.ts:550-568`: `stop()` cancels RAF without calling `anim.done()`, leaking unresolved `resolve()`/`exit()` promises if user presses `Esc` mid-`enterApp` or mid-`startTheTour`.
  - `dotField.ts:449`: `const dt = Math.min(0.05, (now - last) / 1000);` missing `Math.max(0, ...)` (negative `dt` makes `fadeIn < 0`).
  - `dotField.ts:509-510`: `camera.position.x += (lx * 60 - camera.position.x) * 0.06;` (frame-rate dependent).
  - `dotField.ts:539`: `if (mode === 'live') build();` resets `isSettled = false` and explodes settled glyphs back to `z - 60..220` on any mobile URL-bar resize; `W === 0 || H === 0` yields `camera.aspect = NaN` and `wordmarkMask` `size = NaN`.
  - `Intro.tsx:177`: `requestAnimationFrame(start)` handle is never cancelled in effect cleanup (`180-183`), and `Intro.tsx:305` still announces stale Round 3 copy (`"A review of 'Build a modern website quickly': 1 of 12 decisions settled."`) even though Round 4 removed the product window from the dot-matrix screen!
- **Fix & Gate:** Resolve & null `anim` inside `stop()`; clamp `dt >= 0`; use `1 - Math.exp(-dt * 4)` for camera lean; guard `W > 0 && H > 0`; separate in-place `relayout()` from initial `build()`; cancel `start` RAF in `Intro.tsx` cleanup; update `Intro.tsx:305` screen-reader announcement to match Round 4.

### `ZD-ANIM-04` [P0] Round 4 `tour.ts` doubles leaked shadow maps to 2× 2048² + 1024², leaves Stop 1–4 lights global, never reframes on resize, can stick Stop-3 `glass.drag.held`, and draws textures before fonts load
- **Location:** `src/intro/tour.ts:199-215, 411-424, 534-535, 625-635, 704-775, 809-858, 876-925, 971-990`
- **Offending Code:**
  - `tour.ts:203, 415, 628`: Round 4 adds TWO `2048×2048` shadow maps (Stops 1 & 2) PLUS Stop 4's `1024×1024` shadow map — all 3 `DirectionalLight`s and 3 `HemisphereLight`s live simultaneously in one `THREE.Scene` and **none** are disposed in `tour.stop()` (`971-990`), leaking massive GPU FBOs on every replay!
  - `tour.ts:847-855`: `resize()` updates `camera.aspect` but NEVER updates `camera.position` / `look` from `cameraFor(current, ...)`, leaving phone rotation or desktop resize permanently cropped/misframed!
  - `tour.ts:809-841`: If user triggers `ArrowRight`/`ArrowLeft`/`Esc` while dragging the Stop-3 magnifier, `glass.drag.held` stays `true` and pointer capture is not cleared (`goTo()` never resets `glass.drag.held = false`).
  - `tour.ts:534-535, 907`: `lens.position.lerp(..., 0.35)` and `bg.lerp(APP_BG, 0.08)` are frame-rate dependent.
  - `tour.ts:876-886`: Clicking Next during the first `1400 ms` tour open runs `intro` and `move` concurrently; `goTo()` should set `intro.ms = 0`.
  - `tour.ts:750-775`: `flyBridge` allocates 5 `THREE.Vector3` objects per frame via `camera.position.clone()`; `buildRequest`/`buildRules`/`bridge` draw `"Spectral"`/`"Zilla Slab"`/`"Libre Franklin"` canvas textures synchronously without awaiting `document.fonts.ready`.
- **Fix & Gate:** Dispose all lights & PMREM RenderTarget in `stop()`, isolate per-stop lights/shadows, recompute `cameraFor` in `resize()` when `!move && !exitState`, reset `glass.drag.held = false` & clear cursor in `goTo()`, set `intro.ms = 0` when `goTo()` starts, use `dt`-based exponential lerps, reuse scratch `Vector3` in `flyBridge`, and await `document.fonts.ready` before painting textures.

### `ZD-ANIM-05` [P2] `AskPage` `A`-key race during 230ms exit animation, untracked timeout, misleading 100% readiness on Keep/Drop, missing `Esc`/`Ctrl+Enter`
- **Location:** `src/ui/ReviewSteps.tsx:206, 226-229, 241-254, 302-309`
- **Offending Code:**
  - `249`: `else if (k === 'a') { e.preventDefault(); setAnswering(true); }` lacks `if (leaving)` guard — pressing `A` during the 230ms exit animation opens the answer box on the exiting card.
  - `226`: `window.setTimeout(...)` is never cleared on unmount.
  - `206`: `score = Math.round(((settledAtStart + log.length) / inPlay) * 100)` reports `100% Brief readiness` even if the user clicked `Ask the client` (`keep`) or `Drop it` (`drop`) on every single question with 0 decisions settled!
  - `304`: `<textarea id="qcard-answer">` has no `Escape` cancel or `Ctrl/Cmd+Enter` submit handler.
- **Fix & Gate:** Guard `if (leaving)` in `onKey`, clear timeout ref on unmount, label Step 3 progress honestly as `"Questions reviewed"` (or weight only settled decisions in `"Brief readiness"`), and wire `Escape` + `Ctrl/Cmd+Enter` on `#qcard-answer`.

---

## 2. Reloading, Persistence & Lifecycle Bugs (`ZD-RELOAD-01` – `ZD-RELOAD-05`)

### `ZD-RELOAD-01` [P0] `App.tsx` mount effect deletes `sessionStorage` (`clearSession()`) AND strips `?tab=` from the URL BEFORE `RESTORE_SESSION` commits
- **Location:** `src/ui/App.tsx:89-141`
- **Offending Code:**
  - Effect 1 (`89-102`): sets `didRestore.current = true`, reads `loadSession()`, queues `dispatch({ type: 'RESTORE_SESSION', session: data })`.
  - Effect 2 (`116-126`): runs in the **exact same commit** while `state.reviewed` is still `null` -> calls `url.searchParams.delete('tab')` + `replaceState`.
  - Effect 3 (`128-141`): checks `if (!didRestore.current) return;` (already `true`!) -> sees `state.reviewed === null` -> **executes `clearSession()`, wiping `briefready:v1` from `sessionStorage` on every single F5 reload** until Render 2 re-saves it (losing the session permanently if Render 2 fails or user refreshes rapidly)!
- **Fix & Gate:** Hydrate `INITIAL_STATE` synchronously via `useReducer`'s 3rd `init` argument (reading `loadSession()` and `readTabFromUrl()` before the first render!) instead of `useEffect`, so `clearSession()` and `url.searchParams.delete('tab')` NEVER fire on a valid reload. Add failing RTL test spying on `sessionStorage.removeItem` during initial mount with a valid saved session (`expect(removeItem).not.toHaveBeenCalled()`).

### `ZD-RELOAD-02` [P1] `src/ai/worker.ts` leaves `env.allowLocalModels = true`, never guards `caches` `SecurityError` in Private/Incognito mode, and permanently poisons `messageChain` if `postMessage` throws
- **Location:** `src/ai/worker.ts:18-30, 64-67`
- **Offending Code:** `worker.ts:18-30` never sets `env.allowLocalModels = false` (causing Transformers.js to probe local `/models/...` paths first) and never checks if `self.caches` throws `SecurityError` in strict Private/sandboxed browsing (`env.useBrowserCache = false` fallback). Line `66` `messageChain = messageChain.then(() => handleMessage(msg));` has no `.catch(() => {})` tail — if `post()` throws `DataCloneError`, every future Worker message dies silently forever.
- **Fix & Gate:** Set `env.allowLocalModels = false`; probe `self.caches?.open` in `try/catch` and disable `env.useBrowserCache` on `SecurityError`; chain `.catch(() => {})` on `messageChain`. Add unit test verifying recovery if one `handleMessage` rejects outside `try`.

### `ZD-RELOAD-03` [P2] `downloadTextFile()` hardcodes `text/markdown` MIME even for `.txt` and revokes Blob URL after 1,000 ms
- **Location:** `src/utils/download.ts:10, 18`
- **Offending Code:** `new Blob([content], { type: 'text/markdown;charset=utf-8' })` and `window.setTimeout(() => URL.revokeObjectURL(url), 1000);`
- **Fix & Gate:** Infer MIME from filename extension (`text/plain;charset=utf-8` vs `text/markdown;charset=utf-8`) and extend revocation delay to `30_000 ms` (safe for Safari/mobile save sheets).

### `ZD-RELOAD-04` [P1] F5 reload wipes unsaved composer text, `aiEnhanced`, `reviewClarifications`, and `reviewChecklistIds` (creating duplicate checklist rows on re-clarify)
- **Location:** `src/ui/App.tsx:76, 134-139, 506-517`; `src/utils/storage.ts:16-23`
- **Root Cause & Proof:** `saveSession` returns early via `clearSession()` when `!state.reviewed` (losing 100% of typed composer text on F5 before pressing Review), and omits `reviewChecklistIds` + `reviewClarifications` from `StoredSession`. After F5 reload, the user's `"What does this mean?"` box renders empty while its previous checklist row stays in `draft.checklist`; typing again inserts a duplicate `check-user-*` row.
- **Fix & Gate:** Persist draft `composerText` (before review) and `reviewChecklistIds` in `StoredSession`, and derive `"What does this mean?"` text directly from `draft.checklist.find(c => c.id === state.reviewChecklistIds[item.id])?.text`.

### `ZD-RELOAD-05` [P2] `Intro.tsx` freezes `mobile = window.innerWidth < 720` permanently at mount
- **Location:** `src/intro/Intro.tsx:96`
- **Offending Code:** `const mobile = useMemo(() => window.innerWidth < 720, []);`
- **Fix & Gate:** Subscribe to `window.matchMedia('(max-width: 719px)')` change events (or update on resize) so rotating a phone/tablet updates both Tour camera geometry and touch/pointer instructions.

---

## 3. Pointing (`Point to it`) & Selection API Bugs (`ZD-POINT-01` – `ZD-POINT-02`)

### `ZD-POINT-01` [P1] `ProofLedger` `Point to it` never clears stale `capturedSelection` on deselection, silently drops drags ending 2px outside `<p>`, lacks `Escape` exit & keyboard pointing, and injects raw unnormalized multi-line text
- **Location:** `src/ui/ProofLedger.tsx:62-74, 97-135, 196-226`
- **Offending Code:**
  - `99-102`: `if (text) setCapturedSelection(text);` — clicking elsewhere to collapse/clear selection NEVER clears `capturedSelection`, leaving `"Use selected text"` enabled with stale unselected text!
  - `70`: `if (anchor && container.contains(anchor) && focus && container.contains(focus))` — releasing a drag 2px past the left/bottom margin of `<p className="proof-text">` into `.proof-well` silently discards the entire selection!
  - `196-219`: Zero `Escape` key handler to cancel pointing mode, and zero keyboard-only way to point to a sentence/clause without a mouse.
  - `133`: `onApplyPointedText(pointingDecision, chosen)` forwards raw `sel.toString()` (including `\r\n`, multi-line breaks, or 5,000+ chars) without whitespace/length normalization or span-offset capture.
- **Fix & Gate:** Clear `capturedSelection` cleanly when selection collapses inside/outside the ledger (preserving it only on pointerdown of `"Use selected text"` via `e.preventDefault()`), intersect `Range` with `textRef.current` instead of rejecting edge-margin focus nodes, add `Escape` cancel + keyboard clause picker fallback, and normalize whitespace/length before applying.

### `ZD-POINT-02` [P1] `handlePointToIt` silently overwrites fields from accidental old selections, destroys existing field text, and `pointingDecision` stays stuck across `CONFIRM_CLEAR` / view switches
- **Location:** `src/ui/App.tsx:104-114, 261-298`; `src/ui/state.ts` (`CONFIRM_CLEAR`)
- **Offending Code & Live Proof:**
  - `App.tsx:270-285`: Clicking `"Point to it"` on a Missing decision immediately reads `window.getSelection()` and calls `handleApplyPointedText(key, selected)` — if the user happened to leave an old text selection in ProofLedger earlier, clicking `"Point to it"` **instantly overwrites the field with that unrelated text** with zero confirmation!
  - `App.tsx:264`: `dispatch({ type: 'EDIT_FIELD', key, value: trimmed })` overwrites existing field text instead of merging/confirming and leaves the `Missing` finding unresolved.
  - Live probe confirmed `CONFIRM_CLEAR` resets `state.reviewSeq` from `1 -> 0`; because `App.tsx:105` guards `if (state.reviewSeq > 0)`, `pointingDecision`, `reviewClarifications`, `composerOpen`, `mobileOriginalOpen`, and `returnBriefFocusId` are NEVER reset on Clear!
- **Fix & Gate:** Always enter explicit pointing mode (pre-filling `capturedSelection` for user confirmation via `"Use selected text"`, never silently overwriting on click), reset local `App` states when `!state.reviewed` or `state.view !== 'editor'`, and add failing tests in `src/ui/components.test.tsx`.

---

## 4. Matching, Span Arithmetic, Grounding, Unicode & ReDoS Bugs (`ZD-MATCH-01` – `ZD-MATCH-04`)

### `ZD-MATCH-01` [P0] Emoji (`No 🛒 online shop`), Zero-Width Space (`No\u200B online payments`), and Devanagari danda (`।` U+0964) break negation & sentence boundaries live
- **Location:** `src/engine/segment.ts:98, 115, 267-299, 432-437`; `src/engine/lexicon.ts:404`; `src/engine/extract.ts:1035-1060`
- **Live Probe Proof (on `4ded980`):**
  - `"🚀 Build a website for 👨‍👩‍👧‍👦 families! No 🛒 online shop. Budget 💰 ₹45,000."` -> **Confirmed `Online store`** (`no(?=\s+[a-z])` failed across `🛒`!).
  - `"Build a web\u200Bsite. No\u200B online payments. Budget is ₹45,000."` -> **Confirmed `Online payments`** (`\u200B` after `No` broke `\bno\b`!).
  - `"हमें एक website चाहिए। Budget ₹50,000 है। No blog। Launch by 20 March 2027."` -> **Excluded `20 March 2027`!!** (`।` U+0964 is missing from `SENTENCE_SEP`, fusing `No blog। Launch by 20 March 2027`!).
  - `"Pages: “Home”, “About”, “Contact”."` -> emitted `“home” page`, `“about” page`, `“contact” page` (curly quotes not stripped!).
  - `"Launch\u00A0on\u00A019\u00A0March."` -> leaked `\u00A0` (NBSP) into `deadline: "on\u00A019\u00A0March (2027-03-19)"`.
- **Fix & Gate:** Map `\u00A0` (NBSP) -> `' '` and `\u200B`/`\uFEFF` -> `' '` on the reading copy (`unwrapForReading()`, preserving 1:1 UTF-16 indices while `restoreQuotes()` restores verbatim source spans); add Devanagari danda `।` (`\u0964`) and CJK/fullwidth punctuation (`。！？`) to `SENTENCE_SEP`; allow optional non-word emoji/symbols between `no` and the negated noun in `NEGATION_PRE_RE`; strip `“”‘’"` in page-list trimming & normalize NBSP in `f.value`. Add failing Vitest suite covering all 5 live repros.

### `ZD-MATCH-02` [P0] `fitsClient()` fails 8 of 9 adversarial hallucination & exclusion probes live (`4K video` -> `$4,000`, `5m` -> `$5M`, ISO/slash dates, `5000 dollars` rejected, excluded `blog`/`WordPress` approved)
- **Location:** `src/ui/guide.ts:128-178`
- **Live Probe Proof (on `4ded980`):**
  1. `fitsClient("Budget of $4,000 for the project.", "We need a 4K video landing page.", "", "budget")` -> **APPROVED `"Budget of $4,000 for the project."`** (`AMOUNT_RE` parsed `4K` as `4000`!).
  2. `fitsClient("Project budget is $5,000,000.", "The exhibition booth is 5m wide.", "", "budget")` -> **APPROVED `"Project budget is $5,000,000."`** (`5m` parsed as `5,000,000`!).
  3. `fitsClient("Launch by 2027-04-01.", "Build a modern website quickly.", "", "deadline")` & `"Launch by 15/04/2027."` -> **BOTH APPROVED** (`DATE_RE` ignores ISO and numeric slash dates!).
  4. `fitsClient("The approved budget is $5,000.", "Our budget is 5000 dollars.", "", "budget")` -> **REJECTED (`null`)** (`AMOUNT_RE` omits `dollars|rupees|pounds|euros` and suffixed currencies!).
  5. `fitsClient("Build on Shopify with Stripe and HubSpot.", "Build a modern website quickly.", "", "platform")` -> **APPROVED** (`SERVICES` check runs ONLY when `decision === 'integrations'`!).
  6. `fitsClient("Add a blog and news section for SEO.", "Build a website. No blog.", "Blog blog", "features")` & `"Build the website on WordPress."` (when `WordPress` excluded) -> **BOTH APPROVED** (only `shop`/`payments` exclusions are checked!).
- **Fix & Gate:** Reject `4K`/`8K` resolution and bare dimension suffixes (`5m`, `10m`) unless paired with currency/money context; extend `DATE_RE` to cover ISO `YYYY-MM-DD`, slash/dash dates, and `Month YYYY`; parse currency words & suffixed currencies (`5000 dollars`, `40k INR`); check invented `SERVICES` across `features`, `platform`, `hosting`, and `integrations`; dynamically check ALL tokens/phrases in `excluded` (blog, login, WordPress, WhatsApp, SMS, CMS, app, etc.) rather than hardcoding only shop/payments. Add all 9 probes as failing unit tests in `src/ui/guide.test.ts`.

### `ZD-MATCH-03` [P1] `ruleAnswer()` false-triggers on ordinary domain nouns (5/5 live failures including built-in `sample:chat`), and `settledContext(review)` ignores user edits in `draft.fields`
- **Location:** `src/ui/guide.ts:86-95, 117-125`; `src/ui/decide.ts:54-60`
- **Live Probe Proof (on `4ded980`):**
  - `"Hi, we run a small bakery in Mysuru and want a website."` (built-in `sample:chat`!) -> `ruleAnswer('pages', ...)` returns `"A single page with sections..."` because of `"small"` in `"small bakery"`!
  - `"We sell fresh flowers and organic honey."` -> `ruleAnswer('assets', ...)` returns `"A clean, modern look..."` because of `"fresh"`!
  - `"We need a fast loading website"` & `"Quick question: can you build..."` -> `ruleAnswer('deadline', ...)` returns `"Launch within two to three weeks..."`!
  - `"We have 5 full-time dentists."` -> `ruleAnswer('pages', ...)` returns 6-page layout because of `"full"` in `"full-time"`!
  - `src/ui/decide.ts:54-60`: `settledContext(review)` reads only `review.findings`, completely ignoring manual edits/answers already saved in `draft.fields` before clicking `"Let AI decide all"`.
- **Fix & Gate:** Restrict `VAGUE` fallback matching when `!quoted` so adjectives must modify scope/design/timeline nouns (rejecting `small bakery/business/team`, `fresh flowers/food`, `fast loading`, `quick question`, `full-time`), and pass settled `draft.fields` into `settledContext(review, draft)` so AI respects user edits.

### `ZD-MATCH-04` [P1] Main-thread performance spikes (`418 ms` on 50 KB brief × 3 = `1.25 s`; `172.7 ms` on 9 KB comma-numbers) & `verifyGrounding()` blind spots
- **Location:** `src/engine/build.ts:405-428`; `src/engine/extract.ts`; `src/engine/interpret.ts`
- **Live Probe Proof (on `4ded980`):**
  - `50k_words` (`51,450` chars): **`418 ms`** per `analyze()` call (and `App` runs `analyze()` 3× per review -> **1.25 s freeze**). `5k_commas_numbers` (`9,019` chars): **`172.7 ms`**.
  - `verifyGrounding('Build a website.', unclearNoSpans, [])` -> **`ok: true`** (spanless `unclear` findings pass!).
  - `verifyGrounding('Build a website.', missingOnly, briefFromMissing)` -> **`ok: true`** (`brief` row holding `"$999,999"` backed only by a `missing` finding passes!).
- **Fix & Gate:** Eliminate `O(N²)` clause/finding inner scans (`st.clauses` lookup via binary search + pre-grouped findings map) targeting `< 50 ms` on 50 KB; in `verifyGrounding()` reject non-missing findings with `spans.length === 0`, duplicate finding IDs, and `brief` rows referencing `missing`/`dismissed`/`unclear` findings.

---

## 5. Connection, Network & Protocol Bugs (`ZD-CONN-01` – `ZD-CONN-03`)

### `ZD-CONN-01` [P1] `server/refine.ts` risks `ERR_HTTP_HEADERS_SENT` crash, drains malicious uploads via `req.resume()`, parses before rate-limiting, and omits `Vary: Origin` on `403`
- **Location:** `server/refine.ts:39, 42-45, 74, 83-84, 99-101`
- **Offending Code:**
  - `99`: `if (res.destroyed) return;` omits `|| res.writableEnded || res.headersSent` — an error after headers flush calls `res.writeHead(502)` and crashes the Vite dev/preview server.
  - `39`: `fail` calls `req.resume()` (draining an arbitrarily large malicious upload) instead of `req.destroy()` after writing `413`.
  - `83-84`: `readInput(req)` runs BEFORE `limiter.take()`.
  - `42-44`: `chunk.length` assumes `Buffer` (safe with default encoding, safer via `Buffer.byteLength(chunk)`).
- **Fix & Gate:** Guard `if (res.destroyed || res.writableEnded || res.headersSent) return;`, move `limiter.take()` before `readInput(req)`, destroy oversized request streams, add `Vary: Origin` on `403`, and add unit tests in `server/refine.test.ts`.

### `ZD-CONN-02` [P1] Uncaught `await response.json()` on captive-portal / proxy HTML 200 responses misclassifies parse failures as network hangs in `callAi`
- **Location:** `server/gemini-core.ts:346, 408, 444-459`
- **Live Probe Proof:** Feeding `new Response('<html>502 Bad Gateway</html>', { status: 200 })` into `callAi()` throws an uncaught `SyntaxError` out of `callGemini()`/`callOpenAiCompatible()`, hitting line `447` (`!(last instanceof GatewayError)`) and mislabeling non-JSON upstream responses as network hangs with zero structured `non_json_response` status.
- **Fix & Gate:** Wrap `await response.json()` in `try/catch` in both `callGemini` and `callOpenAiCompatible`, throwing `new GatewayError(502, ...)` with a typed `cause: 'non_json'`. Add unit test in `server/ai-chain.test.ts`.

### `ZD-CONN-03` [P2] CSP `connect-src` fragility on non-`*.hf.co` CDN redirects + `index.html` / `vite.config.ts` mismatch risk
- **Location:** `vite.config.ts:21-32`
- **Root Cause:** Production CSP restricts `connect-src` to `https://huggingface.co https://*.huggingface.co https://*.hf.co`. If Hugging Face's Xet/LFS bridge redirects a model weight through an alternate signed CDN domain or if a corporate proxy/offline state interrupts downloads, failures are silently swallowed without surfacing a CSP/network diagnostic.
- **Fix & Gate:** Add a `securitypolicyviolation` listener in `src/ai/boot.ts` to surface clear diagnostic telemetry when any CSP block occurs on model or Worker requests, and assert 0 CSP violations in the real-browser `e2e/real-local-ai.spec.ts` gate.

---

## 6. Checking Pipeline & Single-Line / Single-Word Defects (`ZD-CHECK-01` – `ZD-SINGLE-06`)

### `ZD-CHECK-01` [P1] `StatusBanners` `"Copy my text"` and `Composer` manual copy are completely dead when `!review` or `view !== 'editor'`
- **Location:** `src/ui/StatusBanners.tsx:33`; `src/ui/App.tsx:320-325, 358-363, 449-457`
- **Root Cause & Proof:** Clicking `"Copy my text"` in `StatusBanners` (shown when analysis crashes with `!review`) or manual-copy fallback in `Composer` dispatches `SET_COPY_FEEDBACK` — which is **ONLY rendered inside `<ExportBar mode="feedback" />` at `App.tsx:449` inside the `state.view === 'editor'` branch!** When `!review` or `view !== 'editor'`, clicking `"Copy my text"` produces **zero clipboard write and zero visible fallback textarea**.
- **Fix & Gate:** Try `copyText(state.composerText)` first, and render the `copyFeedback` status + manual-copy fallback box at the top of `<main>` whenever `state.copyFeedback.kind !== 'idle'` (independent of `review` or `view`). Add RTL test in `src/ui/components.test.tsx`.

### `ZD-CHECK-02` [P2] `Composer` `"Copy typed text"` gives zero feedback on success, and `ExportBar` double-click doesn't reset flash timer
- **Location:** `src/ui/Composer.tsx:79-84, 106`; `src/ui/ExportBar.tsx:53-57, 70-79`
- **Offending Code:**
  - `Composer.tsx:79-84`: `if (res === 'manual') onManualCopyText(composerText);` — does nothing when `res === 'copied'`! Also `Composer.tsx:106` prints hardcoded `"Ctrl+Enter to review"` on macOS despite supporting `e.metaKey`.
  - `ExportBar.tsx:53-57`: Clicking the same Copy button twice within 1.5s keeps `flashKey` identical, so `useEffect([flashKey])` never resets the timeout; awaiting `copyText()` doesn't check if `isStale` changed before setting `flashKey`.
- **Fix & Gate:** Dispatch `SET_COPY_FEEDBACK({ kind: 'copied', ... })` on `Composer` copy success, track `flashSeq` alongside `flashKey` in `ExportBar`, and guard against stale flip after `await`.

### `ZD-CHECK-03` [P2] `ChecklistPanel` allows blank `""` exclusion rows to stay in `draft.checklist` and leak into exports
- **Location:** `src/ui/ChecklistPanel.tsx:168-171`
- **Offending Code:** `onEditChecklist(item.id, raw.trim() ? 'Not included: ' + raw : '');`
- **Fix & Gate:** Prevent blank exclusion rows from leaking into `checklistMarkdown()`/`checklistPlainText()` (skip whitespace-only items on export, or prompt removal when cleared) and strip any user-typed duplicate `Not included:` prefix.

### `ZD-SINGLE-01` [P1] `BriefPanel` `"Source"` button on `"Next client question"` traces the WRONG (`Confirmed`) finding instead of the `Unclear` finding
- **Location:** `src/ui/BriefPanel.tsx:101-103`
- **Offending Code:** `review.findings.find((f) => f.decision === firstQuestion.decision && !f.dismissed && f.spans.length > 0)?.id`
- **Live Probe Proof:** On the pottery request (`Core features` has Confirmed wheel reservation + Unclear `"Maybe add a glaze gallery later"`), the Next client question asks about the glaze gallery, yet `nextQuestionFindingId` resolved to **`features-item-42` (`confirmed`: `"Visitors can reserve a wheel for two hours"`)**!
- **Fix & Gate:** Prefer `f.label === 'unclear' && !f.userConfirmed` (or match `firstQuestion.quotes[0]`) before falling back to any cited finding on that decision. Add failing RTL test in `src/ui/components.test.tsx`.

### `ZD-SINGLE-02` [P2] `BriefPanel` `"All questions (...)"` displays total count when 0 questions are included (`||` vs `??`)
- **Location:** `src/ui/BriefPanel.tsx:223`
- **Offending Code:** `All questions ({includedQuestionsCount || draft.questions.length})`
- **Fix & Gate:** Render `All questions ({includedQuestionsCount})` (or `${includedQuestionsCount} of ${draft.questions.length}`), never silently replacing `0` with `draft.questions.length`.

### `ZD-SINGLE-03` [P1] `BriefPanel` lies `"(year inferred from today)"` even when client explicitly wrote the year (`2027`), and double-prints ISO dates
- **Location:** `src/ui/BriefPanel.tsx:136-139, 184, 191`
- **Live Probe Proof:** On `"Launch by 15 January 2027."`, `value` is `"15 January 2027 (2027-01-15)"` — `<textarea>` displays `"15 January 2027 (2027-01-15)"` AND line 191 prints `"Calendar reference: 2027-01-15 (year inferred from today)"`!
- **Fix & Gate:** Check `!/\b20\d{2}\b/.test(dateMeta.primary)` before claiming `(year inferred from today)`, and display `dateMeta.primary` cleanly when unedited (or avoid duplicating the ISO suffix).

### `ZD-SINGLE-04` [P1] `ReadinessStrip` shows stale Stage-0 `review.readiness.confirmed` ignoring settled `draft` edits/AI answers
- **Location:** `src/ui/ReadinessStrip.tsx:18-30, 50-68`; `src/ui/App.tsx:607-611`
- **Fix & Gate:** Pass `draft` into `ReadinessStrip` and report both client-confirmed and currently settled decisions accurately (and update chip status when a decision has been decided/edited in `draft`).

### `ZD-SINGLE-05` [P2] `Questions.tsx` drops `Cites:` quotes on reserve-promoted questions, and `draft.ts` `Date.now()` IDs can collide under fake timers / fast add-remove
- **Location:** `src/ui/Questions.tsx:31, 80`; `src/engine/draft.ts:122-145`
- **Offending Code:** `Questions.tsx:31` indexes only `review.questions` (omitting `review.laterQuestions ?? []`); `draft.ts:122-145` uses module-level `let added = 0` + `Date.now()` (which resets across page reloads — on reload, adding a new item within the same timestamp/module counter can collide with restored `check-user-*` IDs if not checking existing `draft.checklist`/`draft.questions` IDs!).
- **Fix & Gate:** Index `[...review.questions, ...(review.laterQuestions ?? [])]` in `Questions.tsx:31`, and use `crypto.randomUUID()` (with collision-checked monotonic fallback) in `draft.ts:125, 143`.

### `ZD-SINGLE-06` [P2] Round 4 `posters.ts` stamps identical `"C"` for both `Confirmed` and `Conflict`, and mislabels a confirmed content owner as `Missing`
- **Location:** `src/intro/posters.ts:70, 306`
- **Offending Code:**
  - `306`: `const letter = d.verdict[0]!;` -> renders `"C"` for BOTH `Confirmed` AND `Conflict` in `'frame'` layout!
  - `70`: `['WHO WRITES IT?', 'our marketing person will provide all the text', 'M']` -> the quote explicitly names who writes the text (`Confirmed`), contradicting `'M'` (`Missing`) and title `'WHO WRITES IT?'`.
- **Fix & Gate:** Use distinct glyph `'!'` or `'×'` for `Conflict` (`d.verdict === 'Conflict' ? '!' : d.verdict[0]!`), and fix line `70` quote to an actual missing-owner snippet (e.g. `'we have not figured out who writes the copy yet'`).
