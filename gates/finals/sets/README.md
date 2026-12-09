# Round 3 blind sets (sealed 10 Dec 2026, 00:48 IST)

Written before any Round 3 change to the engine's behaviour, on top of the submitted Round 2 build `d8330d8`.

| Set | Measures | Cases | Dev half | Held-out half |
|---|---|---:|---:|---:|
| L | Improvement 2: launch vs later (phase 2) vs excluded; traps such as "launch later this month" (a deadline) and "we will send the content later" (a client task) | 30 | odd ids (15) | even ids (15) |
| R | Improvement 1: a request, the numbered questions sent, and the client's reply; which decisions the reply settles, what stays open, what must not be confirmed | 12 | odd ids (6) | even ids (6) |
| A | Improvement 3: implied conflicts written as paraphrases (9), clean consistent requests that must raise no alarm (6), unusual wording that must be filed under the right decision (5) | 20 | odd ids (10) | even ids (10) |

## How they were written

- Each set was written by a separate code-blind agent (a smaller Claude model) that received only a short product promise and the set specification. It was told not to open the repository, reports or earlier sets, and not to search the web for the product. Each agent checked that every labelled phrase is an exact substring of its text before saving.
- Claude (the engine owner) re-checked the files without reading the cases: 0 substring errors, unique ids, set A = 9 conflict / 6 clean / 5 routing.
- Disclosure: the writing agents' short reports named some case themes (for example "a date conflict between two November dates", "a budget written as 2.5L", "a static site with a form service as a decoy"). Claude saw those summaries, not the case texts.

## Rules

- The **held-out halves are not opened** until the final run on Monday 14 Dec. Until then they are only scored as totals, so nobody tunes the engine on them.
- The dev halves may be read and used to find failure patterns. Fixes must be general (a pattern with its own regression test), never a special case for one sentence.
- Scores on a dev half after fixes are labelled "no longer unseen". The only generalisation claim is the first run of the held-out half.
- Matching is literal, so the counts are an upper bound on misses.
- Verify the seal: `cd gates/finals/sets && sha256sum -c SEALS.sha256`
