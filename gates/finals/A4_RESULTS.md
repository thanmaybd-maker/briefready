# A4 · First evaluation of implied conflicts

**12 December 2026 · BriefReady · CodeAstra Round 3**

The deployed build `ce7bda5` caught **0 of 24** labelled conflicts. It flagged **1 of 16** clean requests. Adding the on-device models changed neither result. These are the original results from a deliberately challenging set. They do not estimate accuracy on all client requests.

## Where the reader struggled

- **Fresh-010, timing.** A finished reel must be shown at 6 pm. It must contain footage of the 8 pm trophy lift on the same day. A useful follow-up would ask whether the client wants a teaser first and the completed reel later.
- **Fresh-001, available data.** A dealer needs an exact live stock count, but the factory only shares a nightly spreadsheet. The question to ask is whether a nightly count is acceptable or a live source is available.
- **Fresh-031, access.** The client wants every article searchable by the public while keeping the full text behind a staff login. The brief needs a decision on what may be published.
- **Fresh-034, false alarm.** A badminton club can display free and busy slots publicly and restrict names and contact details to a signed-in secretary. One finding flagged two protected phrases even though the requirements are compatible.

The independent check of all three deployed-build logs found no live conflict or tension findings on the 24 positive requests. Changing the overlap threshold would not recover the misses. The immediate engineering opportunity is to check the relationship between a requested outcome and the time, data or permissions it requires.

## First-run counts

Each cell below shows **rules / compact AI / warm AI** in that order. A detection requires one conflict or tension finding to quote both labelled spans. A partial match quotes only one side. A false alarm is a finding on a clean request. The clean AI column counts all AI findings on those requests, even if they raise no conflict.

| Source | Both sides / 24 | One side only | False alarms / 16 clean briefs | Protected phrases flagged / 53 | AI findings on clean briefs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Round 2 `d8330d8` | 0 / 0 / 0 | 0 / 0 / 0 | 1 / 1 / 1 | 2 / 2 / 2 | 0 / 5 / 5 |
| Finals window start `0025756` | 0 / 0 / 0 | 0 / 0 / 0 | 1 / 1 / 1 | 2 / 2 / 2 | 0 / 6 / 6 |
| Before A20 `8126bf2` | 0 / 0 / 0 | 0 / 0 / 0 | 1 / 1 / 1 | 2 / 2 / 2 | 0 / 6 / 6 |
| Deployed `ce7bda5` | 0 / 0 / 0 | 0 / 0 / 0 | 1 / 1 / 1 | 2 / 2 / 2 | 0 / 6 / 6 |

All 12 runs reported zero grounding failures. Both AI profiles produced 13 findings on each build. AI checks on clean inputs rose from five in Round 2 to six on the deployed version. The fresh comparison provides no evidence of reduced noise. A4 contained no routing labels. The official held-out set remains separate.

## How the test was kept blind

1. An independent writer started with no conversation history. The assignment described implied incompatibilities, compatible near-misses, varied client work and the JSON format. The writer saw no repository code, prior examples, prompts, scores or datasets.
2. The writer sealed [40 original requests](sets/extra/set-A4.json) at 18:21:00 IST. Each conflict has one labelled pair. The 16 clean controls have 53 protected phrases. All 101 labels were verified as exact, unique, non-overlapping substrings before scoring. The [SHA-256 seal](sets/extra/SEALS.sha256) was committed in `49dd126` before evaluation.
3. The unmodified [scorer](score-ai.mjs) ran once per build and profile between 20:54 and 20:56 IST, starting with the clean deployed revision. The runner checked the dataset hash before and after every run. No changes to the engine, labels or scoring rules were made. Results were checked from saved output without repeating inference.
4. The historical builds used Git archives of the listed revisions, verified by archive commit ID, with the same scorer, installed dependencies and model cache as the current build. The historical scorer's automatic Git label is the enclosing evidence checkout `49dd126`. The [run record](A4_FIRST_RUN.json) identifies the actual source SHA, profile, timestamps in UTC, totals and case IDs. The archive comparison isolates source changes and does not recreate every historical dependency version.

SHA-256 of the UTF-8 Git blob with LF line endings

`0519b875d70850b07856bf232a7472f94a3f86a89555cd72d08963af199f7969`

## Reproduction after the first run

Run from a checkout with the tested source, this extra dataset and the scorer from `ce7bda5`. Each subsequent run is a regression check. The clock inside the scorer is fixed at 10 December 2026, noon IST. The environment was Windows x64 with Node 24.20.0. Compact uses MiniLM and DeBERTa. Warm also loads the question-answering model. These are local inference runs. No cloud provider or physical phone participated.

```sh
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A4.json --verbose
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A4.json --verbose --ai --compact
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A4.json --verbose --ai
```

See [the separate A3 regression check](A3_RESULTS.md) for the previously examined cases. Those examples had already informed A20.
