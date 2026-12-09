# BriefReady Architecture

BriefReady turns unstructured client chats, emails, and follow-up replies into a grounded project brief, phase-separated deliverables checklist, and prioritised client questions — running deterministic rules and on-device ONNX models directly in the browser, with optional stateless cloud refinement.

## System Flow

```mermaid
flowchart LR
  Req["Original Request + Follow-up Replies"] --> Seg["Parser & Segmenter (CRLF / speaker / quote-safe)"]
  Seg --> Rules["12-Decision Deterministic Rules Engine"]
  Rules --> LocalAI["3-Model On-Device ONNX Worker (MiniLM + DeBERTa-v3 + RoBERTa-SQuAD2)"]
  Rules --> Cloud["Optional Cloudflare Worker Gateway (Gemini, Groq, OpenRouter, Cloudflare AI)"]
  LocalAI --> Guard["Multi-Document Grounding & Safety Verifier"]
  Cloud --> Guard
  Rules --> Guard
  Guard --> Review["Immutable Grounded Review (Launch vs Later + Dependency Checks)"]
  Review --> Diff["Reply Merge Change Set (Manual-Edit Preserving + Undo)"]
  Review --> Draft["User-Editable Draft (sessionStorage briefready:v1)"]
  Diff --> Draft
  Draft --> Exports["Exports (Brief, AI Prompt, Client Message, .md, Manual Copy Backup)"]
```

## Core Architecture Decisions (Round 3)

### ADR-1 · Reply Merging via Separate Documents + Change Sets
- Each follow-up client reply is stored as its own immutable document (`reply-1`, `reply-2`, ...) inside `Conversation`, never concatenated onto `request`.
- `analyzeReply(conv, review, draft, replyText)` aligns numbered answers (`1. yes`), decision cues, and single open questions, returning explicit `ReplyChange` proposals backed by verbatim `SourceSpan` slices from `reply-N` plus an `unmatched` bucket so no client clause is silently dropped.
- `applyReply` applies only user-accepted changes, preserves manual edits via explicit `keep-mine` / `use-client` choices (`touchesEditedField`), blocks duplicate re-applications (`duplicateOf`), and keeps pre-merge snapshots for exact Undo.

### ADR-2 · Launch Scope vs Later Phases (`ScopeGroup`)
- Readiness stays 12 launch decisions; checklist items and brief values carry an optional `phase?: 'launch' | 'later'` tag (backward-compatible with Round 2 sessions).
- Items marked for phase 2 / later never count as launch scope or appear in the launch checklist; exports (`briefMarkdown`, `briefPlainText`, `briefPrompt`, `checklistMarkdown`, `checklistPlainText`, `questionsMessage`) separate **Launch scope**, **Later (phase 2)**, and **Not included**.
- Users can move items between Launch and Later (`moveChecklistItem`) with `movedByPerson` preserved across re-checks and reloads.

### ADR-3 · Reproducible Physical Phone Benchmarking (`bench.ts`)
- `runBenchmark(settings, opts)` executes a fixed 3-request workload (`BENCH_REQUESTS`) under `round2` vs `round3` configurations, measuring cache download bytes, cold/warm model load timings, per-request inference times, browser heap usage, and a SHA-256 `outputHash` verifying answer parity between phones and desktop.
- For true process RAM (TOTAL PSS) beyond browser `performance.memory` limits, [`scripts/phone-ram.ps1`](../scripts/phone-ram.ps1) samples Android Chrome via `adb dumpsys meminfo`.

## Key Modules & Ownership
- `src/engine/` — Pure TypeScript rules, segmentation, reply merge (`reply.ts`), phase splitting (`phase.ts`), draft state transitions (`draft.ts`), exports (`export.ts`), and grounding verifier (`verifyGrounding`).
- `src/ai/` — Web Worker ONNX pipeline (`worker.ts`, `pipeline.ts`, `merge.ts`, `bench.ts`) and cloud gateway client (`cloud.ts`).
- `src/ui/` — React 19 UI (`App.tsx`, `GuidedReview.tsx`, `ReviewSteps.tsx`, `ReplyPanel.tsx`, `ReplyReview.tsx`, `ChecklistPanel.tsx`, `BriefPanel.tsx`, `DeviceCheckPanel.tsx`, `ProofLedger.tsx`).
- `worker/` — Stateless Cloudflare Worker holding 8 encrypted API secrets (`gemini`, `gemini-fallback`, `groq`, `groq-fallback`, `openrouter`, `openrouter-fallback`, `cloudflare`). Note: Cloudflare Pages' `briefready-finals` preview uses `scripts/deploy-pages-preview.mjs` (`_worker.js`) because `onnxruntime-web`'s `25.6 MiB` `.wasm` runtime exceeds Pages' `25 MiB` static-file limit.
