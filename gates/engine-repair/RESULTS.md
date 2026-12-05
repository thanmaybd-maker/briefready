# Engine repair: independent request sets

Written 5 Dec 2026 by Claude (Opus 5.5) during the Round 2 window. Fresh Claude (Sonnet) subagents wrote both request sets. They had no access to the code, and each recorded its expected facts before any run. No person has tested these results yet.

Reproduce with `node gates/engine-repair/score-unseen.mjs gates/engine-repair/unseen-set-1.json --verbose`, and the same for set 2.

The scorer matches phrases literally. A correct value under a normalised name, such as "Class schedule or timetable" for "class timetable", still counts as lost. So "lost" is an upper bound on misses.

| | Mandatory facts lost | Exclusions missed | Facts not quoted anywhere | Listed must-not phrases confirmed |
| --- | --- | --- | --- | --- |
| **Set 1, 6 requests, 26 facts** | | | | |
| Baseline `97cd382` | 22 | 5 of 6 | 21 | 0 |
| Repaired engine, first run (before set 1 was used for fixes) | 16 | not recorded | not recorded | 0 |
| After fixes (set 1 is no longer unseen) | 2 | 0 of 6 | 1 | 0 |
| **Set 2, 8 requests, 38 facts** | | | | |
| Baseline `97cd382` | 32 | 11 of 12 | 30 | 0 |
| Repaired engine, first run (set 2 never seen before) | 27 | 7 of 12 | 16 | 0 |
| After fixes (set 2 is no longer unseen) | 5 | 2 of 12 | 3 | 0 |

**How to read this.** The honest measure of generalisation is the set 2 first run, made before any set 2 fix. On that run, 27 of 38 facts were lost against 32 for the baseline. Facts not quoted anywhere dropped from 30 to 16. The "after fixes" rows show that the patterns now handle these shapes. They do not show accuracy on new text. A fresh set from a person is still needed (see START-HERE, "Give an independent tester ...").

**False confirmations found by reading the output.** The must-not lists did not cover these. Both the baseline and the first repaired run had all of them. Each one is now fixed and has a regression test in `src/engine/__tests__/repair.test.ts`:

- Supply dates were confirmed as the launch deadline in four cases ("Chef Marco gives the dish descriptions by 3 March", "Meera ... will send the jingle file by 9 Nov", "Dev ... will send the export by 2 Dec", "Ms. Kavita Rao ... shall supply the audited financial tables by 20 February 2027").
- "Photography and translation are excluded from the scope" confirmed *Multiple languages*.
- "online payment nahi chahiye" confirmed *Online payments*.
- "I still think we should add a client login portal" confirmed *User login and accounts*.
- A reference clause ("WhatsApp catalogue ... just for reference") and a data description ("Our CRM export has 48,000 rows") confirmed WhatsApp and CRM.

**Still weak** (also listed in the coordination note):

- Normalised names lose the client's exact words. The quote is kept in the evidence.
- Pronouns stay in the text ("Patients can cancel them up to 2 hours before the slot").
- Hinglish is only partly supported. "sirf cash on delivery" is not read as "cash on delivery only".
- A context clause drops its numbers ("48,000 rows").
- A combined spec such as "A5 size, 8 pages" becomes separate rows.
