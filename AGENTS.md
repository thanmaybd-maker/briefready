# BriefReady agent handoff

Start with the [Graphify report](graphify-out/GRAPH_REPORT.md) or [interactive graph](graphify-out/graph.html). The graph indexes the working tree, including changes beyond its Git commit. Use `git status --short --branch` before editing or reporting release status.

## Hosted Graphify

The [pesitm BriefReady graph](https://app.graphify.com/pesitm/graph?repo=briefready) indexes GitHub `main`. Agents on another machine can connect their MCP client to `https://api.graphify.com/mcp`, sign in with Graphify OAuth, and select `pesitm`. For work in this checkout, use the local graph and check `git status` for edits ahead of the hosted index. [Graphify client setup](https://graphify.com/mcp)

| Area | Entry points | Evidence |
| --- | --- | --- |
| Rules and grounding | `src/engine/index.ts`, `interpret.ts`, `extract.ts`, `build.ts` | [Finished & tested work](FINISHED_WORK.md) |
| Optional on-device AI | `src/ai/client.ts` → `worker.ts` → `pipeline.ts` → `merge.ts` | [Finished & tested work](FINISHED_WORK.md) |
| Editing, evidence and copy | `src/ui/App.tsx`, `src/ui/state.ts`, `src/engine/export.ts` | `e2e/workflow.spec.ts`, `e2e/layout.spec.ts` |
| Release and submission | `.github/workflows/deploy.yml`, `vite.config.ts` | [Finished & tested work](FINISHED_WORK.md), [disclosure](DISCLOSURE.md) |

The on-device models load while the person types and run on every review; Gemini/multi-provider refinement runs through the Worker gateway when one is configured. If either fails, the rules workflow still completes with no visible error and no key. Sets 4 and 5 are spent; Set 6 (`gates/engine-repair/locked-set-6.json`) and held-out Round 3 sets (`gates/finals/sets/heldout/`, `gates/finals/sets/extra/set-A8.json`) remain sealed/untouched as documented in [FINISHED_WORK.md](FINISHED_WORK.md). Leave existing uncommitted work in place unless executing an explicit task.

All completed Round 1–5 ledgers, testing/matrix/improvement/fault reports, the completed physical budget Android phone check, and pre-release / release verification records for `6723463` are consolidated into [FINISHED_WORK.md](FINISHED_WORK.md). Post-submission open work (broader manual spot-checks, [five structured freelancer sessions](docs/USER_TESTING.md), comparable multi-tier phone measurements, and sealed held-out scoring) is tracked in [ROADMAP.md](ROADMAP.md) and [FINISHED_WORK.md](FINISHED_WORK.md#7-open-evaluation-work). Note that pushes to `main` redeploy GitHub Pages via `.github/workflows/deploy.yml`, while Cloudflare Pages (`briefready-finals.pages.dev`) and `origin/finals` (`683bd34`) are deployed/updated separately.

Run `node graphify-out/refresh.mjs` from the repository root after material code or evidence changes. Use `graphify query "optional on-device AI" --depth 2` or `graphify explain "NeuralEnsemblePipeline"` from the same directory for targeted context.

