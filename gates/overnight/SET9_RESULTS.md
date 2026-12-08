# Blind Set 9: results

Set 9 (`gates/overnight/set9.json`, sha256 `cc223d83cf5b1fbd405968d3c2b88c9f5cd86f9a924f63a4d035b284c1259f08`)
was written at 17:20 IST on 8 Dec 2026 by a separate model that was told not to open the code, the reports or
any earlier set, and was given only the product promise and the decision names. It wrote 10 client messages
(WhatsApp with Hinglish, a formal email, a voice-note transcript, a multi-speaker chat, a bulleted list, a
rambling message with a correction, a two-line request, a panchayat email) across ten domains, and listed
what must and must not be Confirmed before anything ran. Its own check passed: every phrase is an exact
substring of its message.

Scored with `node gates/engine5/score-set.mjs gates/overnight/set9.json --detail`.

| Run | Engine | Facts lost | Facts not quoted | False confirmations | Exclusions missed | Quotes not verbatim |
|---|---|---|---|---|---|---|
| First run (the only generalisation number) | `fff2458`, unchanged engine | 18 of 48 | 9 | 5 of 52 traps | 0 of 10 | 0 of 87 |

The first-run detail is kept verbatim in `set9-first-run.txt`. Literal matching is an upper bound on misses:
a finding with the right meaning but a different quote is counted as lost.

## False confirmations in the first run

1. "sec treasurer says add a chatbot": a role named without "my" or "the" was not read as someone else's idea.
2. "Our treasurer's nephew suggests we use WordPress": a possessive chain hid the attribution.
3. "my partner says use AWS": the hosting rule did not check for someone else's idea.
4. "I have no idea about hosting": a statement of not knowing was confirmed as the hosting decision.
5. "The Zilla Panchayat CEO has asked for a dashboard, but I will confirm with the president first":
   "has asked for" was not an attribution verb, and "I will confirm first" was not read as undecided.
