# G30: Gemini's adversarial cross-test of `2603166`

Written 12 Dec 2026, 22:50 IST, by Claude.

## What it is

Gemini was asked to break the newest engine rules (A25 to A27 on `finals-engine` `2603166`). It could not read the repository or run code. From the rule names alone it wrote 30 realistic Indian freelancer requests:

- 15 that should raise a budget, page, deadline or dependency question but might not (FN);
- 15 ordinary requests that should stay clean but might get a wrong question, conflict or confirmation (FP).

The requests are in [probes-G30.json](sets/extra/probes-G30.json). This is a probe set, not a sealed unseen set: its author knew the rule names, though not the code.

## How it was run

- Claude ran all 30 through `analyze()` on `2603166`, which is also the `finals` build now on the preview. The first run was recorded before any change.
- After fixes, the same 30 ran again.
- Logs are in the ignored `coordination/finals/claude-run/` folder: `gemini-probes-2603166.json` (first run) and `gemini-probes-after.json` (after fixes).

## Verdicts on the 15 that should stay clean

At `2603166`, 8 of the 15 were wrong. After the fixes, 2 minor ones remain.

| # | Request (short) | Wrong at `2603166` | After |
|---|---|---|---|
| 16 | walkthrough video of our villa site; site photos | Website confirmed | fixed |
| 17 | on-site photographer for our SaaS summit | Web app confirmed | fixed |
| 21 | 6 sections on a 1-page site | "Pricing page", "FAQ page" confirmed beside "1 page" | **open**, minor |
| 23 | WordPress brochure site for a winery | Brochure (print) confirmed beside Website | **open**, minor |
| 26 | "No backend, CMS, or login" … "Netlify login ready" | conflict: User login and accounts | fixed |
| 28 | 2,000 words total; fee ₹16,000 | conflict "2,000 or ₹16,000" | fixed, ₹16,000 confirmed |
| 29 | Fixed fee ₹1,25,000, delivery 30 Jan 2027 | budget **missing** | fixed, ₹1,25,000 confirmed |
| 30 | pitch deck redesigned in Figma | Website redesign confirmed | fixed |

The other 7 (#18, #19, #20, #22, #24, #25, #27) were clean at `2603166` and stayed clean.

## Verdicts on the 15 that should raise a question

- **Fixed:** two wrong confirmations. "₹3,500 a pop" (#1) and "$40 hourly" (#2) were confirmed as the project budget; they are now rates.
- **Open:**
  - #5: a "5-page" site that lists 9 pages raises no question.
  - #9: "photographer sends raw pics mid-Feb" before a 28 Feb launch is framed as "28 Feb 2027 or Feb", two deadlines, instead of material arriving late.
- **Not judged one by one:** the other 11 expect dependency questions (GST and KYC before launch, Tally sync, a password migration). They fall under KF-52, implied conflicts beyond known shapes. Each case gets the engine's general open questions, but no verdict was recorded per case.

## Root causes and fixes

Each fix has tests that were seen failing first (`src/engine/__tests__/gemini-cross-test.test.ts`, 13 failing before, 6 guards).

1. `PRICE_CONTEXT_RE` treated any "delivery" or "shipping" in a clause as a shop's delivery charge. It now does so only when no date follows, so "delivery 30 Jan", "delivery by …" and "delivery in 3 weeks" are dates. This bug dates from Round 2 (5 to 6 Dec), so the judged `main` site has it too: "Budget ₹40,000, delivery by 30 Jan" loses the budget there.
2. A rate written as "hourly" or "a pop" after the amount is a rate.
3. A number followed by words, slides, posts, emails, visitors and similar units is not money.
4. A tool's own login (Netlify, cPanel, WordPress and others) handed over, or "login ready / will be shared", is access, not a login feature. Social logins such as Google are untouched.
5. A redesign of a deck, menu, logo, brochure or other print or slide work is not a Website redesign, unless a web noun follows.
6. "SaaS" before summit, conference, event, community, founders and similar words is not a Web app to build.
7. "site" after villa, plot, farm, venue, shoot, location and similar words, or before photos, footage, drawings, walkthrough and similar words, is a place.
8. A verbless "from us" handoff needs a real date word: "from us on Monday" is a handoff, "from us on Instagram" is not.

## Regression

- After the fixes, A3 6/6, A4 24/24, A5 10/10, A6 1/10 and A7 1/10 are unchanged, all with 0 false alarms. `check-all` is identical.
- The first version of fix 1 dropped bare "delivery" altogether. That made A5 clean case qa-004 ("£80 including delivery") a second budget. The date-only rule replaced it, and a guard test keeps that shape.

## Top 5 by how often a real brief would hit them

1. A delivery date beside the budget drops the budget (#29). Very common, and present since Round 2.
2. An hourly or per-item rate is confirmed as the project budget (#1, #2).
3. A tool login handed over raises a login conflict with "no login" (#26).
4. A count with "total" is read as money (#28).
5. A redesign of a deck, menu or logo is read as a website redesign (#30).
