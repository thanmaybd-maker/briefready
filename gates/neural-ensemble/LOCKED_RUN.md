# Locked set 3: the single scored run

Run 5 Dec 2026, 23:33 IST, by Claude (Opus 5.5) in its cloud workspace, on copies of Thanmay's files staged at 23:30. Node 22, ONNX Runtime on CPU, `warm` profile, quantized models downloaded from Hugging Face. Nobody tuned against this set before this run.

**Two cases were replaced before the run.** Case 1's budget wording ("forty grand") and case 2's payment/deposit contradiction matched tuning cases DEV-01 and DEV-02, so they were no longer blind. Both were rewritten at 23:35, before any AI run on the set. Rules-only baseline after the swap: unchanged except 16 (was 17) must-not phrases.

File hashes for this run (first 12 hex characters of SHA-256): `locked-set-3.json` 1532a67a2d6c, `merge.ts` 4ae4d87622d3, `stage2-nli.ts` 47243f026064, `stage3-qa.ts` a08137312b3e, `types.ts` eb1032813ca6, `pipeline.ts` f6e3cada6b89.

## Totals (`benchmark.mjs --locked` and `locked-extra.mjs`)

| Set 3, 12 requests | Rules only | Rules + AI | Pass mark (AI_LAYER_PLAN.md) |
|---|---|---|---|
| Lost facts now quoted and asked about | - | **8** | at least 8: **met, just** |
| New wrong confirmations | - | **0** | 0: **met** |
| AI findings marked Confirmed | - | **0** | 0: **met** |
| Missed exclusions | 7 of 9 | **3 of 9** (4 flagged) | at least 3 flagged: **met** |
| Expected conflict (account vs profile) | missed | **missed** | - |
| AI conflicts that were not the expected one | - | 4 | - |
| Rules-confirmed findings pushed to Unclear | - | 5 | - |
| AI findings added | - | 30 | - |
| Grounding failures | 0 | 0 | 0 |
| Latency per request (Node on CPU, not a browser) | - | avg 498 ms, max 1,038 ms | under 1.5 s laptop: **met in Node**; browser and phone not measured |
| Peak process memory (Node) | - | 878 MB | measure in the browser |

The script reports "8 newly flagged exclusions or conflicts". That number counts the 4 off-target conflicts too; the honest figure is 4 exclusions.

## What the 30 AI findings actually were

The score is spent, so the outputs were read afterwards to judge quality. Set 3 can no longer be called blind; any re-check needs a new set 4.

**Useful (about 14):** exclusions "Don't touch the annual reports section", "no background music", "Integration with the existing ERP is not within the present scope", "Actually scrap the live chat", "Customers should never have to create an account"; rescued requirements "Build a Power BI dashboard ... top 10 products", "learning management system for 1,200 students", "Work must be completed within 120 days of the purchase order", "We definitely need a page listing our treatments", "Launch before Onam would be ideal", "Tanvi is writing the about text"; a correct retraction conflict "Also add a live chat" vs "Actually scrap the live chat".

**Noise that costs question slots (about 11):** the reasons "I won't keep it updated" and "we can't staff it" flagged as exclusions; "I'm a wedding photographer in Jaipur", "you know what I mean" and two greeting lines rescued as requirements; QA picked "cloud" (from "cloud kitchen") and "Rishikesh" as hosting, and "My cousin Tanvi" as sign-off; a supply date ("she'll have it ready by 18 Jan") routed to deadline; the Shopify store routed to assets; three conflicts in the Hinglish request that are not conflicts.

**Harmful (5):** in "Please keep it to four pages: home, albums, about, contact", Stage 2 called the clause background and pushed all five correctly confirmed page findings to Unclear. The safety rule held (nothing false was confirmed), but a correct brief lost its page list.

Questions are capped at 7, so each noisy finding can push out a real question.

## Verdict

The layer meets the written pass mark narrowly and never confirmed anything false. Its useful work is exclusions and rescuing long requirement sentences the rules dropped. Its weak parts are the QA stage (hosting, sign-off), conflicts on fresh text (0 of 1 expected, 4 unexpected) and context demotions.

## Fixes before it ships (tune on the dev sets only, then re-score on a new set 4)

1. Turn off **context** demotions. Keep tentative demotions above 0.94 only.
2. Limit Stage 3 QA to **budget and deadline**, and drop spans of one word.
3. Turn **AI conflicts off** for Round 2, or allow only retractions ("scrap", "actually no", "forget") where both clauses name the same thing.
4. Skip rescues for the first clause when it is a greeting or self-introduction, and for clauses under four words.
5. Do not flag a clause as an exclusion when it is only a reason ("we can't staff it", "I won't keep it updated") following an exclusion.
6. Rank AI findings below rules findings in the 7-question list.
