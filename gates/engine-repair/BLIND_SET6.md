# Locked set 6: isolated blind evaluation of the rules engine (6 December 2026)

- **Set:** `gates/engine-repair/locked-set-6.json`, SHA-256 `5397ffa18822425fcbade97ea03aced74bf38c9bd4fb4bf11033343499ce0699`.
- **Written by:** a strictly isolated subagent (`DeepInvestigator`) given only the BriefReady product promise and JSON schema. It read, searched, listed, and opened **zero workspace files** and ran **zero shell commands**, and `locked-set-6.json` was not written into the workspace until after all engine fixes were complete.
- **Zero tuning policy:** No code or pattern changes were made after scoring Set 6. Every number below is an untouched, first-run generalization measurement.
- **Scorer:** `node gates/engine-repair/score-unseen.mjs gates/engine-repair/locked-set-6.json --verbose`.

## Composition (12 fresh cases)

`s6-01` cold-chain Android tablet app (CRLF soft-wrapped email), `s6-02` spice brand packaging relaunch (Hinglish), `s6-03` orthodontics fillable PDF intake form (key-value form), `s6-04` solar Power BI dashboard (multi-speaker chat), `s6-05` ergonomic chair launch reel (unpunctuated voice transcript), `s6-06` architectural acoustics Webflow site, `s6-07` hydraulic valve print catalog (formal RFP), `s6-08` urban transit podcast editing (email), `s6-09` vet diagnostics referral portal (scoping memo), `s6-10` hydroponic Google Sheets + Apps Script workbook (multi-speaker chat), `s6-11` botanical festival WordPress site (key-value form), and `s6-12` board-game Kickstarter pre-launch kit (CRLF wrapped email).

Total expectations: **59 `mustConfirm`**, **44 `mustNotConfirm`**, **15 `mustExclude`**.

## First-run generalization results (untouched, rules-only)

| Metric | Literal (`score-unseen.mjs`) | By reading (human audit) | Comparison vs Set 5 first run |
| --- | ---: | ---: | --- |
| Confirmed facts | **26 / 59** (`44.1%`) | **26 / 59** strict (`28 / 59` with partial hits) | Up from `4 / 47` (`8.5%`) literal / `15 / 47` (`31.9%`) by reading |
| Facts lost | `33 / 59` | `33 / 59` strict | Down from `43 / 47` (`91.5%`) literal |
| Quoted anywhere (Confirmed or Unclear) | `32 / 59` (`54.2%`) | `32 / 59` (`54.2%`) | Up from `11 / 47` (`23.4%`) |
| Wrong confirmations (of `mustNotConfirm`) | `6 / 44` (`5` real + `1` content-handoff scorer artifact) | `13` total across all findings (including non-listed false positives) | Detailed honestly below |
| Exclusions confirmed | **8 / 15** (`53.3%`) | **9 / 15** (`60.0%`, `s6-03` `Online payments` excluded cleanly) | Up from `7 / 11` (`63.6%`) across harder non-website exclusions |
| Grounding failures | **0** | **0** | **0** (100% verbatim offsets, including CRLF cases) |

## Case-by-case highlights

- **Strongest generalization:**
  - `s6-11-botanical-festival-site`: **5/5 confirmed, 0 lost, 0 wrong, 2/2 exclusions, 0 unquoted** (`WordPress`, `Speaker schedule`, `Eventbrite`, `$5,400`, `10 February`; ticket prices `$38`/`$15` and photo date `22 January` kept out of Confirmed; `Community forum` and `Live Chat` excluded).
  - `s6-09-vet-diagnostics-portal`: **4/5 confirmed**, `1/1` exclusion (`Pet owner logins`), legacy `FileMaker Pro` ignored.
  - `s6-07-valve-print-catalog`: **4/5 confirmed** (plus partial `48 pages` + `A4`), **2/2 exclusions** (`Interactive web flipbook`, `Studio product photography`), separate print budget `£4,900` kept Unclear.
  - `s6-06-architectural-acoustics-site`: **3/5 strict** (`4/5` counting `$12,500` in confirmed acceptance), **1/1 exclusion** (`online booking calendar`), legacy `Drupal 7` ignored.
  - `s6-03-ortho-intake-pdf`: **3/4 confirmed** (`£1,400`, `19 September`, `Dr. Hannah Patel`), `Online payments` cleanly excluded (no form-label self-conflict!).
  - `s6-02-spice-packaging-relaunch` (Hinglish): confirmed `print-ready CMYK files` and `before Diwali`, and cleanly excluded both `Hindi typography` and `e-commerce website`.

## Honest blind failure modes observed (left untouched for future work)

1. **`"approved"` budget sentences routed to `acceptance`:** Clauses like `"Our monthly telematics bill runs $6,400, so ops approved a budget of..."` (`s6-01`), `"we did $9.4M in turnover... finance approved $7,200"` (`s6-04`), and `"lease already costs $4,800 a month, and partners approved $12,500"` (`s6-06`) matched `acceptance`, sweeping adjacent non-budget numbers into confirmed acceptance text.
2. **CRLF breaks before numbers or capitalized words:** Because `isSoftBreak` only joins lines starting with a lowercase letter (`\p{Ll}`), email wraps like `"budget of\r\n$18,500"`, `"goes live by\r\n15 November"`, and `"ahead of Gen Con on\r\n31 July"` (`s6-01`, `s6-12`) stayed split across clause boundaries.
3. **Negated integrations & questions:** `"must not be linked to Tally"` (`s6-10`) still confirmed `Tally` as an integration; `"curious whether SMS alerts to pet owners would even comply..."` (`s6-09`) confirmed `Notifications`; `"might later commission a Spanish rulebook translation"` (`s6-12`) confirmed `Multiple languages`.
4. **Hinglish & non-website tail:** Hinglish `"WhatsApp pe ping kar dena"` (`s6-02`) confirmed `WhatsApp or chat button`, `"Humein final print files..."` clipped `"Hum"` -> `"Ein"`, and audio/podcast/video/spreadsheet deliverables (`audio editing`, `Buzzsprout`, `Apps Script`, `45-second vertical launch reel`, `fillable PDF intake packet`) still miss domain-specific nouns outside web builds.
5. **Unpunctuated run-on voice notes & anaphoric drops:** Run-on spoken notes (`s6-05`) and wrapped/novel anaphoric drops (`"Cut that from scope."`, `"Drop that from scope completely."`, `"drop that completely"`) still miss exclusions or confirm `"Cut that from scope"` literally (`s6-04`).
