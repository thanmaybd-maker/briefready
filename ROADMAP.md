# BriefReady Product Roadmap (Post-Round 3)

Every planned milestone below traces directly to observed baseline evidence (`gates/finals/BASELINE.md`), physical phone constraints (`docs/PHONE_RESULTS.md`), or freelancer feedback (`docs/USER_TESTING.md`) — no generic wish-list items.

| Milestone & Target Date | Owner | Measurable Target | Traceable Evidence & Motivation |
|---|---|---|---|
| **M1 · Multilingual & Code-Mixed Intake (`Jan 2027`)** | Engine & AI | Expand deterministic + calibrated NLI rules to handle code-mixed Hinglish / Indian English client WhatsApp chats (`>= 90%` recall on a 40-request bilingual holdout, `0` false confirmations). | Observed in `engine5-patterns.test.ts`, Locked Set 4 (`DISCLOSURE.md`), and `KNOWN_FAULTS.md` (`KF-06`): real freelancers receive Hinglish voice-to-text chats that currently fall back to uncategorised AI checks. |
| **M2 · Smaller / Split ONNX WASM Runtime & Adaptive Mobile Cache (`Feb 2027`)** | AI & Build | Reduce initial ONNX WASM asset under `< 15 MiB` (switching away from `25.6 MiB` `ort-wasm-simd-threaded.asyncify.wasm`) so static CDN/Cloudflare Pages hosts deploy natively without edge proxies and cold phone download drops. | Observed live on `finals` Phase 1 preview deploy (`KF-14`, `26,861,777 B > 25 MiB` Cloudflare Pages limit) and cold phone load benchmark (`KF-05`). |
| **M3 · Signed Client Approval Links & Versioned Scope History (`Mar 2027`)** | UI & Protocol | Export URL-safe read-only brief + checklist + reply-diff snapshots so clients can review and confirm open decisions via a zero-account share link that imports directly back into `analyzeReply`. | Eliminates manual copy-paste hops during multi-turn WhatsApp/email threads measured in `USER_TESTING.md` (`U1–U3`) while preserving browser-first privacy. |
