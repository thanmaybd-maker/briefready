# BriefReady gateway (Cloudflare Worker)

Lets the public site use one Gemini key for every visitor without ever sending the key to a browser.

```
browser (GitHub Pages) --POST /api/refine--> Worker (key as secret) --x-goog-api-key--> Gemini
```

## Deploy

```bash
cd worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY            # primary Gemini key (encrypted Cloudflare secret)
npx wrangler secret put GEMINI_API_KEY_BACKUP     # optional backup Gemini key
npx wrangler secret put GROQ_API_KEY              # optional fallback
npx wrangler secret put GROQ_API_KEY_BACKUP       # optional backup
npx wrangler secret put OPENROUTER_API_KEY        # optional fallback
npx wrangler secret put OPENROUTER_API_KEY_BACKUP # optional backup
npx wrangler secret put CLOUDFLARE_AI_TOKEN       # optional Workers AI token
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID     # optional Workers AI account ID
npx wrangler deploy                               # prints the Worker URL
```

Then build the site with the Worker URL (it is public, not a secret):

```bash
VITE_REFINE_URL=https://briefready-gateway.<account>.workers.dev/api/refine npm run build
```

In GitHub Actions, set `VITE_REFINE_URL` as a repository variable and pass it to the build step. The build
adds the Worker origin to the page's `connect-src` and nothing else.

## Settings (`wrangler.toml`)

| Variable | Default | Meaning |
|---|---|---|
| `ALLOWED_ORIGINS` | GitHub Pages, `briefready-finals.pages.dev` (plus `finals` / `verify-r3` preview aliases), localhost 4173/5173 | Only these origins may call the Worker (403 otherwise). |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Primary model, falling back to `gemini-flash-lite-latest` (separate free quota) when busy, failing or retired. |
| `GROQ_MODEL` | `"openai/gpt-oss-120b"` | Used only when `GROQ_API_KEY` is set. Low reasoning effort, reasoning excluded from output. |
| `OPENROUTER_MODEL` | `"openrouter/free"` | Used only when `OPENROUTER_API_KEY` is set. Free models only. |
| `CLOUDFLARE_AI_MODEL` | `"@cf/meta/llama-3.3-70b-instruct-fp8-fast"` | Used when `CLOUDFLARE_AI_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. |
| `PER_IP_PER_MINUTE` | `30` | Requests per caller IP per minute, per isolate (best effort, clamped `>= 1`). |
| `GEMINI_API_KEY`, `*_BACKUP`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `CLOUDFLARE_AI_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secrets | Never in `wrangler.toml`, never in git, never in the site. |

The chain runs Gemini primary and fallback (`gemini-flash-lite-latest`) across primary and backup keys, then Groq, OpenRouter, and Cloudflare Workers AI, at `6.5 s` per provider inside a `28 s` Worker timeout. A provider that hangs moves cleanly to the next lane. Local Vite dev/preview (`server/refine.ts`) loads `GEMINI_`, `GROQ_`, `OPENROUTER_`, and `CLOUDFLARE_` keys via `vite.config.ts`. If every provider fails, the app continues with Chrome's built-in AI or the deterministic rules.

## What it accepts

- `GET /api/refine` returns `{ "available": true|false, "providers": [...] }` (names only, never keys); nothing is sent to any AI.
- `GET /api/refine?check=1` runs a live canary check across configured providers and returns `{ available, providers, checks, checkedAt }`.
- `POST /api/refine` with `{ mode: "decide", request, context, questions }` answers up to 16 open points in one call.
- `POST /api/refine` with `{ request, question, decision, currentValue }` returns up to three `suggestions`.
- `POST /api/refine` with `{ mode: "review", request, context }` returns `{ additions, conflicts? }`, keeping only `additions` and non-overlapping conflict quote pairs (`quoteA`, `quoteB`) that match `request` verbatim.
- `POST /api/share` manages live cross-device `#live=` client links via the `PublishedLink` SQLite Durable Object (`[[durable_objects.bindings]]` + `v1-published-links` migration in `worker/wrangler.toml`): `create`, `read`, `publish`, `submit`, `replies`, and `revoke`. Links are isolated by request `Origin`, separate `ownerKey` and `clientKey` tokens, expire via Durable Object `alarm()` 14 days after the latest publication (or delete immediately on `revoke`, returning `410`), and store only the published scope, questions, choices, and client replies — never the original request text, private notes, or draft history.

Unknown fields, non-JSON bodies, bodies over 512 KB and oversized text are refused before any AI call.
The Worker never logs request text or keys. When every provider quota is exhausted, visitors see `"Every AI provider is busy. Try again in a minute."` and the rules review keeps working.

## Before going live

- Google's Gemini API terms say that on the unpaid quota Google may use submitted text to improve its
  products and human reviewers may read it. The app states this beside every suggestion.
- Apps offered to users in the EEA, Switzerland or the UK must use paid services.
- Check `npm run typecheck` (which runs `tsc -p worker/tsconfig.json --noEmit`) passes after any change to `server/gemini-core.ts` or `worker/`.
