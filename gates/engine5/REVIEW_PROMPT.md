# Independent review prompt (engine5)

Paste into ChatGPT (Sol, High) and into Antigravity (Gemini, highest effort). Do not paste API keys or real client messages. Bring back each reviewer's findings as they wrote them.

---

Act as a hostile senior reviewer of BriefReady (public repo: https://github.com/thanmaybd-maker/briefready, branch main). It turns a messy client message into a brief. Every requirement it marks Confirmed must be quoted verbatim from the client's own words; vague words are Unclear; decisions nobody mentioned are Missing. Optional AI (three on-device models, then Gemini through a Cloudflare Worker, falling back to Groq and OpenRouter) may only suggest; it must never turn a guess into a Confirmed requirement.

Review these files: `src/engine/policy.ts`, `src/ai/merge.ts`, `src/ai/pipeline.ts`, `server/gemini-core.ts`, `worker/src/index.ts`, `src/engine/extract.ts`, `src/engine/interpret.ts`.

Find, with a file and line for each and a concrete input that triggers it:
1. Any path where an AI answer reaches Confirmed without a verbatim quote of the client's words.
2. Any path where client text could be sent during the readiness check, or a key could reach the browser or a response.
3. Requirements the rules drop or invent (a date that is not the deadline, a price that is not the budget, a reference site taken as scope, a retracted request kept).
4. Provider failures that could block the workflow or show an error to the user.
5. Inconsistent rules between providers (one prompt allows what another forbids).

For each finding give: severity (critical / major / minor), the triggering input (invented, not a real client), what happens, and what should happen. Skip style comments.
