# Locked set 5: blind evaluation of the rules engine (6 December 2026)

- **Set:** `gates/engine-repair/locked-set-5.json`, SHA-256 `96b47073b4dfb436b7141e6ccd67451f89e492ff189a20bac6855172fe7842be`.
- **Written by:** a separate subagent (Claude Sonnet) given only the product promise. It was told not to open the code, the tests, earlier sets or any reports, and it recorded every expected phrase before anything ran. It produced 10 requests: a museum audio guide (formal tender), a farm co-op dashboard (terse chat), a wedding film (Hinglish), a school timetable (multi-speaker chat), clinic PDF forms (bullets), pharmacy data and a Power BI report (hard line breaks), a cafe logo (terse), a dance academy (form answers), a dog-walking app, and a charity explainer video.
- **Scorer:** `node gates/engine-repair/score-unseen.mjs gates/engine-repair/locked-set-5.json [--verbose]`.

## Results

Literal matching counts a fact as lost unless its exact words appear in the Confirmed brief, so "Home, Classes, Teachers, Contact" counts as lost even when all four pages are confirmed. This makes the literal count an upper bound on misses. The "by reading" column judges each expected fact by meaning.

| Row | Facts lost (literal, of 47) | Facts confirmed by reading (of 47) | Wrongly confirmed (literal, of 37) | Wrong confirmations found by reading | Exclusions missed (of 11) | Dropped without a quote | Grounding failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline: engine at the start of 6 Dec | 41 | not read | 1 | not read | 5 | 34 | 0 |
| **First run: the generalisation number** | **43** | **15** | **1** | **3** | **4** | **36** | **0** |
| After fixes (tuned on this set, so no longer unseen) | 38 | 21 | 1 | 0 | 4 | 31 | 0 |

The only generalisation claim is the first run: on 10 never-seen requests, the rules confirmed about a third of the expected facts by meaning. Grounding never failed, so every confirmed item quoted the request exactly.

The baseline loses 2 fewer facts than the first run. On the request with line breaks, the morning's line-break fix joined a sentence that an older rule had happened to read correctly when it was split. The later fixes recovered it.

The one literal "wrong" in every row is "due 5 Sept". It sits inside a correctly confirmed content handoff ("our teacher Meera will write the text, due 5 Sept"), not the deadline, so it is a scorer artifact.

## Wrong confirmations found by reading (none listed by the author)

1. "someone said we should add sms alerts but i dont think we need that" confirmed **Notifications**.
2. "i approve on whatsapp" confirmed a **WhatsApp or chat button** feature.
3. "No in-app chat, they can call" confirmed the feature **"They can call"**.

## Wrong Unclear items found by reading

- "2D style" became an Unclear deadline dated the next day.
- "rs. 3" became an Unclear budget, cut out of "collection numbe**rs. 3** screens".
- "Need it before 1 April, school reopens 8 April" became a false deadline conflict.
- Garbage values: Confirmed exclusions "Waisa" (Hinglish "waisa nahi chahiye") and "To look like that"; hedges "Money" ("business cards later when we have money") and "Not reuse it".

## Pattern fixes, each with a regression test (`src/engine/__tests__/blind-set5-patterns.test.ts`)

1. **Another person's suggestion:** "<someone, my X or a Name> said/thinks/suggested we should …" now makes the items in that clause Unclear, with the reason "Suggested by someone else; the client has not agreed to it yet."
2. **WhatsApp as a channel:** WhatsApp used for approving, sending or messaging is no longer a feature.
3. **Offline fallbacks:** "they can call / visit / pay at the shop" is no longer a capability to build.
4. **Currency inside words:** "rs", "inr", "usd", "eur" and "gbp" must not be the end of a word.
5. **Dimensions:** "2D" and "3D" are never dates.
6. **Other events' dates:** a date led by "<thing> reopens / meets / starts / opens" is not a deadline, unless the same comma segment mentions the launch.
7. **Greetings without a comma:** "hey need a logo", "hii want…" and "bhai …" are read.
8. **Self-introductions:** "we are a water charity and want a …" is read as a commission.
9. **Request leads:** "I would like you to / can you <task verb>" is read as a task. A bare task verb ("clean and merge …") joins the next one, and "clean" there is not a style word.
10. **Day without a month:** "by 15th" becomes an Unclear deadline that asks for the month. "need the poster/video/menu/…" counts as a deadline cue.

None of the fixes special-cases a set-5 sentence.

Regression check after the fixes: unseen sets 1 and 2 and locked set 4 score exactly as before (`lost 2 / 5 / 24`, `wrong 0 / 0 / 2`). `npm test`: 331/331 passed.

## Still weak (seen in this set)

- **Non-website deliverables:**
  - counts: "twelve gallery stops", "3 screens", "one tab per class";
  - formats: "svg and png", "1080p mp4", "Deliver MP4 for web";
  - styles: "2D style", "dark green and cream";
  - voice: "voiceover in English by a female voice";
  - spreadsheets: "timetable … as a spreadsheet".
- **Hinglish:** requests phrased "X chahiye" or "must hai" are not read.
- **Pronoun exclusion:** "What about the clash checker…? Leave that out." is not excluded.
- **Ruled out with "nothing with" or "not to be linked to":** "Nothing with background music" and "not to be linked to ticketing" are not excluded.
- **Event deadlines:** "ready for the board meeting on 22 June" stays in Needs your review instead of becoming the deadline.

The next honest number needs **set 6**, written blind by a person or a fresh agent, and scored before any fix.

## Follow-up update (6 Dec 2026 audit hardening + Locked Set 6)

- After subsequent general non-website, Hinglish, CRLF, and context-accuracy hardening, Set 5 (still tuned, regression check only) scores `lost 18/47` literal, `notExcluded 0/11`, `groundingFailures 0` (`345/345` Vitest tests).
- A fresh, strictly code-blind **Locked Set 6** (12 new cases, zero repo reads) was authored and scored once untouched in `gates/engine-repair/BLIND_SET6.md` (`26/59` / `44.1%` confirmed literal and strict by-reading, `9/15` / `60%` exclusions by reading, `0` grounding failures).
