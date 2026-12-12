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

## A20 · Rules fixes after A3 was scored (no longer unseen)

12 December 2026, 17:10 to 18:40 IST, Claude (`58f596d`, branch `finals-engine`). A3 had already been scored, so these fixes come after its first run and the numbers below do not measure unseen requests. Each fix is a pattern with its own tests in new wording (`src/engine/__tests__/self-conflicts.test.ts`, written failing first). No A3 sentence is special-cased.

Rules only, without the on-device models:

| Build | Conflicts caught out of 6 | False alarms on 32 clean | Protected phrases flagged out of 115 | Grounding failures |
| --- | ---: | ---: | ---: | ---: |
| 8126bf2, before A20 | 2 | 3 | 5 | 0 |
| 58f596d, after A20 (no longer unseen) | 6 | 0 | 0 | 0 |

| A3 case | What the rules got wrong | Pattern read now |
| --- | --- | --- |
| control-002 | "keep the whole site free of user accounts" asked for accounts; "each tutor must create a personal account" was not read | "free of X" rules X out ("free of charge" does not); someone the product serves creating an account asks for user accounts |
| control-003 | "Leave class booking out of the app" was not an exclusion | "leave X out" rules X out; the stated action around the asked words joins the conflict instead of staying Confirmed |
| control-004 | "require tenants to upload a photo" was not file uploads | someone the product serves uploading a photo, receipt or document asks for file uploads; "I will upload the photos" is a handoff |
| control-006 | neither "automatically email customers" nor "must never send automated emails" was read | automated, confirmation and alert emails are notifications; "never send" rules out the messages that follow |
| noise-015 | the day the blend goes on sale was a second deadline | the day a product goes on sale or hits the shelves is the client's event, not a deadline |
| noise-019 | the rough sketch date was a second deadline | a rough or first sketch, a proof or a preview is a milestone; the final art is the deliverable |
| noise-022 | "no in-app registration" conflicted with signing in with a membership number | signing up and signing in are parts of one item, and so are notification channels: ruling out one part leaves the other |
| noise-001, found while fixing | "We'll collect payment at the counter" was Confirmed as online payments, so "leave online payments out" became a new alarm | payment taken at a counter, desk or shop, in person or in cash, is not an online payment |
| control-006, found while fixing | "whenever they open a ticket" read as open timing once its clause mapped to an item | "whenever" before someone the product serves names a trigger |

Every other set scores the same before and after: A2, dev A, G1-A, G2-A, L3, L2, dev L, G1-L, G2-L, R3, dev R, G1-R and G2-R. The AI rows in the first table were not re-run, because the models run only on the laptop with local weights. Two related faults found while doing this, KF-50 and KF-51 in [KNOWN_FAULTS.md](KNOWN_FAULTS.md), were fixed afterwards (`c7b24a9`, `96fd9c4`); A3 scores the same on both.

```sh
node gates/finals/score-ai.mjs gates/finals/sets/extra/set-A3.json --totals
```

## Verification with local models on ce7bda5

12 December 2026, Windows x64, Node 24.20.0. The A3 seal matched before the checks. This set had already informed the A20 changes. These numbers measure regression coverage only.

| Mode | Conflicts caught / 6 | False alarms on 32 clean | Protected phrases flagged / 115 | AI findings on clean | Grounding failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rules | 6 | 0 | 0 | 0 | 0 |
| Compact | 6 | 0 | 0 | 2 | 0 |
| Warm | 6 | 0 | 0 | 2 | 0 |

Both model profiles produced five AI findings overall. No AI finding was uncategorised. The two checks on clean requests raised no conflict. For fresh results see [the A4 first run](A4_RESULTS.md).
