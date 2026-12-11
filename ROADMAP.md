# BriefReady roadmap

The next three milestones. Each one answers a gap measured in Round 3, and each target is measured the way Round 3 was: a fresh set sealed before the work starts, scored once, published as measured. Owner: Thanmay BD (solo entry), working with AI coding assistants as described in [DISCLOSURE.md](DISCLOSURE.md).

| Milestone | Date | Owner | Measurable target | The gap it answers |
| --- | --- | --- | --- | --- |
| **M1. Replies read right the first time** | January 2027 | Thanmay BD | On a fresh sealed set of 20 reply sequences, first run: at least 16 of 20 expected answers merged under the right decision, 0 hedges or other people's ideas confirmed, 0 manual edits lost. Includes replies that answer several questions in one sentence and replies that name a question by its topic instead of its number. | Round 3 first runs: 8 of 13 on the held-out reply set, 13 of 20 and 11 of 21 on the two cross-model sets ([docs/ROUND3_IMPROVEMENTS.md](docs/ROUND3_IMPROVEMENTS.md#improvement-1-merge-the-clients-reply), KF-17). |
| **M2. Lighter on-device AI for budget phones** | February 2027 | Thanmay BD | Measured with the Device check on the same budget phone: compact-profile download under 60 MB, cold start at least 30% faster than the Round 3 row, same output hash as the laptop. The ONNX runtime file under the 25 MiB Cloudflare Pages limit, so the preview needs no proxy. | Compact download 115.8 MB and warm-profile download 241.1 MB (`gates/neural-ensemble/BROWSER_RUN.md`); runtime file 26.86 MB (KF-05, KF-14); phone rows in [docs/PHONE_RESULTS.md](docs/PHONE_RESULTS.md). |
| **M3. Hinglish and code-mixed requests** | March 2027 | Thanmay BD | On a fresh sealed set of 40 code-mixed WhatsApp requests (Hinglish and Indian English): at least 80% of labelled requirements quoted, 0 false confirmations, every quote exact. | The rules read English only (KF-06); replies understand only a few Hinglish phrases such as "baad mein dekhenge". |

After the freelancer sessions on 13 December, the top issues they hit are added here with dates ([docs/USER_TESTING.md](docs/USER_TESTING.md)).

Later, not yet scheduled: a signed, read-only client approval link for the brief and its reply history, so the client confirms open decisions without copying messages back and forth.
