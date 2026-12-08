# BriefReady agent handoff

Start with the [Graphify report](graphify-out/GRAPH_REPORT.md) or [interactive graph](graphify-out/graph.html). The graph indexes the working tree, including changes beyond its Git commit. Use `git status --short --branch` before editing or reporting release status.

## Hosted Graphify

The [pesitm BriefReady graph](https://app.graphify.com/pesitm/graph?repo=briefready) indexes GitHub `main`. Agents on another machine can connect their MCP client to `https://api.graphify.com/mcp`, sign in with Graphify OAuth, and select `pesitm`. For work in this checkout, use the local graph and check `git status` for edits ahead of the hosted index. [Graphify client setup](https://graphify.com/mcp)

| Area | Entry points | Evidence |
| --- | --- | --- |
| Rules and grounding | `src/engine/index.ts`, `interpret.ts`, `extract.ts`, `build.ts` | [Completed ledgers](COMPLETED.md), [unseen inputs](gates/engine-repair/RESULTS.md), [Locked Set 6](gates/engine-repair/BLIND_SET6.md) |
| Optional on-device AI | `src/ai/client.ts` → `worker.ts` → `pipeline.ts` → `merge.ts` | [Locked Set 4](gates/neural-ensemble/LOCKED_RUN_SET4.md), [browser measurements](gates/neural-ensemble/BROWSER_RUN.md) |
| Editing, evidence and copy | `src/ui/App.tsx`, `src/ui/state.ts`, `src/engine/export.ts` | `e2e/workflow.spec.ts`, `e2e/layout.spec.ts` |
| Release and submission | `.github/workflows/deploy.yml`, `vite.config.ts` | [Release checklist](GATES.md#gate-6-round-2-submission-package), [disclosure](DISCLOSURE.md) |

The on-device models load while the person types and run on every review; Gemini refinement runs through the Worker gateway when one is configured. If either fails, the rules workflow still completes with no visible error and no key. Sets 4 and 5 are spent; Set 6 (`gates/engine-repair/BLIND_SET6.md`) is locked and untouched (scored once with zero tuning) — use a fresh labelled set 7 for any future accuracy claim. The compact laptop measurements and physical Android status are documented separately in the browser report. Leave existing uncommitted work in place. The historical prototype lives in the ignored coordination archive.

Round 3 records written on 8 Dec and kept only on the laptop until 9 Dec are in `gates/round3/` (`CRITIC_AUDIT_FOR_CLAUDE.md`, `OPTIONAL_ENGINE_RESTRICTIONS.md`, `OPTIONAL_ZERO_DEFECT_DEEP_AUDIT.md`, `EVENT_UPDATE_LUFOLIO.md`); they describe `f234549` and `round4`, so check an item against the current code before acting on it. The 9 Dec final pass is in [gates/final/GATES.md](gates/final/GATES.md).

Run `node graphify-out/refresh.mjs` from the repository root after material code or evidence changes. Use `graphify query "optional on-device AI" --depth 2` or `graphify explain "NeuralEnsemblePipeline"` from the same directory for targeted context.

