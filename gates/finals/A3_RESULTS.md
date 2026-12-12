# A6 · Fewer unnecessary checks on clear requests

12 December 2026, IST. A separate writer with no access to the code or earlier examples wrote [A3](sets/extra/set-A3.json). It contains 32 consistent requests and six positive controls with conflicts. The writer verified the exact phrases and sealed the file before evaluation. Development used only new examples and tests. No A3 case informed a change. This set has now been scored.

SHA-256 of the original UTF-8 Git blob (LF) is `590122ba164159d1f85455ec695dbacf7e94729cee43975f82e086c9ba29b88e`.

## First runs

Each row reports compact / warm, once per profile with the same scorer and local ONNX weights. Noise counts live AI findings across the 32 clean cases. False alarms count tension or conflict findings in those cases and may overlap with the noise count.

| Engine | AI checks on clean | Conflicts caught out of 6 | False alarms | Protected phrases flagged out of 115 | Uncategorised AI | Grounding failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Round 2, d8330d8 | 5 / 5 | 1 / 1 | 3 / 3 | 5 / 5 | 5 / 5 | 0 / 0 |
| Finals, d744208 | 4 / 4 | 3 / 3 | 3 / 3 | 5 / 5 | 0 / 0 | 0 / 0 |
| A6 in this commit, based on 1063db7 | 4 / 4 | 3 / 3 | 3 / 3 | 5 / 5 | 0 / 0 | 0 / 0 |

Finals raised one fewer AI check than Round 2. A6 tied the pre-change build. Three false alarms remain and three of six conflicts were missed. The sample gives limited evidence. The official held-out comparison remains pending.

## What changed

On development examples the AI repeated a confirmed website request when it ended in “for us”. It also treated a description of opening several tools manually as a new feature. Both are now filtered at generation and merge. A request that adds work, such as a calendar or a booking flow, stays eligible. The tests cover those distinctions. Development set A still has zero AI findings on clean cases.

## Reproduction

Use `gates/finals/score-ai.mjs` from d744208 with a working directory containing the target revision’s source and the same installed dependencies. The historical runs used archived source, so the scorer’s automatic Git label reflected the enclosing checkout. The table identifies the source archive used. The A6 run used the changed source before commit. Some runs printed a Vite development websocket port warning. All six returned full totals for 38 cases.

```sh
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A3.json --ai --compact --totals
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A3.json --ai --totals
```
