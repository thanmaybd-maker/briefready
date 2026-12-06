# Locked set 4: the scored run on the fixed AI layer

Run 5 Dec 2026, 23:58 IST, by Claude (Opus 5.5) in its cloud workspace, on copies of Thanmay's files staged at 23:58. Node 22, ONNX Runtime on CPU, `warm` profile. `locked-set-4.json` was byte-identical to the file Claude wrote at 23:45, so nobody had edited it. `src/engine/**` was unchanged (same modification times as before the AI work). Unit tests on this copy: 143/143 (engine + AI).

File hashes (first 12 hex characters of SHA-256): `locked-set-4.json` 50e1dfd12f8b, `merge.ts` 013330b86db5, `stage2-nli.ts` 48b2fb464a4c, `stage3-qa.ts` 3b2625e7e010, `types.ts` 4cafe2b8dd5f, `pipeline.ts` f6e3cada6b89.

## Totals

| Set 4, 14 requests | Rules only | Rules + AI | Pass mark |
|---|---|---|---|
| Lost facts now quoted and asked about | - | **8** (of 18 not quoted) | at least 8: **met** |
| New wrong confirmations | - | **0** | 0: **met** |
| AI findings marked Confirmed | - | **0** | 0: **met** |
| Rules-confirmed findings pushed to Unclear | - | **0** | - |
| Missed exclusions | 3 of 7 | **0 of 7** | all 3 flagged: **met** |
| Expected conflict ("no login" vs personal dashboard) | missed | missed | - |
| AI conflicts that were not the expected one | - | **0** | - |
| AI findings added | - | 26 | - |
| Grounding failures | 0 | 0 | 0 |
| Latency (Node on CPU, not a browser) | - | avg 263 ms, max 399 ms | under 1.5 s: met in Node |
| Peak process memory (Node) | - | 826 MB | measure in the browser |

Re-run of spent set 3 on the same code, to check Antigravity's report: 11 lost facts newly quoted, 4 exclusions flagged, 1 conflict, 0 demotions, 0 wrong confirmations, avg 293 ms. This matches what Antigravity reported, apart from latency, which depends on the machine.

## What the 26 AI findings were (read after scoring; set 4 is now spent)

**Useful (about 18):** the missed exclusions "It must work without any login", "New feature development is outside the scope of this contract"; requirement sentences the rules dropped, including all three Hinglish ones (booking app, time-slot booking, staff login), "make it work in Gmail and Outlook", "One long scrolling page with my case studies", "A downloadable PDF resume button is a must", "Members book classes and see trainer availability", "annual maintenance of its existing intranet portal"; deadline wording "The page must be live by 22 January", "Diwali se pehle chalu ho jaye", "20 January" (registration close, worth asking about).

**Noise (about 8):** a supply date ("My son will click the design photos this Sunday"), payment terms ("Payment shall be made quarterly", "We'll pay 50% upfront"), "The work order will be issued by the Deputy Director", "The script is final and attached", a reason ("we partner with a nutritionist for that"), a style reference ("feel like Cult.fit") and "don't copy their features" flagged as an exclusion. All are Unclear questions, never facts.

**Harmful: none.** No demotions, no fake conflicts.

**Weak spots that remain:** most rescued sentences are filed under Features even when they are about payment, content or deadlines. The implied clash between "no login" and a personal dashboard is still not detected.

## Verdict

Pass. Ship the AI layer for Round 2 as an opt-in switch, off by default. Before submitting, measure it in Chrome on the laptop and on Thanmay's phone (download time, seconds per request, memory), because every number above comes from Node, not a browser. Better routing of rescued sentences and implied conflicts are Round 3 work. A future re-check needs a new set 5.
