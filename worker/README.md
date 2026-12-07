# BriefReady gateway (Cloudflare Worker)

Lets the public site use one Gemini key for every visitor without ever sending the key to a browser.

```
browser (GitHub Pages) --POST /api/refine--> Worker (key as secret) --x-goog-api-key--> Gemini
```

## Deploy

```bash
cd worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY     # paste the key; Cloudflare stores it encrypted
npx wrangler secret put GROQ_API_KEY       # optional fallback (console.groq.com/keys)
npx wrangler secret put OPENROUTER_API_KEY # optional fallback (openrouter.ai/keys)
npx wrangler deploy                        # prints the Worker URL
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
| `ALLOWED_ORIGINS` | Pages site plus localhost 4173/5173 | Only these origins may call the Worker (403 otherwise). |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Then `gemini-flash-latest` (its own free quota) when the first is busy, failing or retired. |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Used only when `GROQ_API_KEY` is set. Low reasoning effort, reasoning left out of the reply. |
| `OPENROUTER_MODEL` | `openrouter/free` | Used only when `OPENROUTER_API_KEY` is set. Free models only. |
| `PER_IP_PER_MINUTE` | `30` | Requests per caller IP per minute, per isolate (best effort). |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | secrets | Never in `wrangler.toml`, never in git, never in the site. |

The chain is Gemini, the second Gemini model, Groq, then OpenRouter, 12 s each; a provider that hangs is
skipped rather than retried. If every one fails, the site answers with Chrome's built-in AI or its rules.

## What it accepts

- `GET /api/refine` returns `{ "available": true|false, "providers": [...] }` (names only, never keys); nothing is sent to any AI.
- `POST /api/refine` with `{ mode: "decide", request, context, questions }` answers up to 16 open points in one call.
- `POST /api/refine` with `{ request, question, decision, currentValue }` returns up to three `suggestions`.
- `POST /api/refine` with `{ mode: "review", request, context }` returns `additions`, each kept only if its
  quote occurs in the request word for word.

Unknown fields, non-JSON bodies, bodies over 512 KB and oversized text are refused before any Gemini call.
The Worker never logs request text or the key. The Gemini free-tier quota is the hard ceiling; when it is
used up, visitors see "Gemini quota is busy" and the rules review keeps working.

## Before going live

- Google's Gemini API terms say that on the unpaid quota Google may use submitted text to improve its
  products and human reviewers may read it. The app states this beside every suggestion.
- Apps offered to users in the EEA, Switzerland or the UK must use paid services.
- Check `npx tsc -p worker/tsconfig.json` passes after any change to `server/gemini-core.ts`.
