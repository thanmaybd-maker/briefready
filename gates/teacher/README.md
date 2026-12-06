# Teacher loop

BriefReady's rules get better the way a careful reviewer gets better: by seeing many new requests and
checking each mistake. This folder automates the first half. Gemini writes and labels fresh client
requests; the rules engine is scored against them; every disagreement lands in a report for a person.

```
Gemini writes + labels requests  ->  verbatim check  ->  rules engine scores them  ->  disagreement report
                                                                                            |
                                     person: rule wrong / label wrong / unsure  <-----------+
                                                  |
                     rule wrong -> pattern-level fix + paraphrase test + counterexample
```

## What this is not

It is not model training or distillation. No model learns from Gemini's output. Gemini's text is only
test input for a deterministic rules engine, and people write every rule change. Google's Gemini API
terms forbid using the service to develop models that compete with Gemini; this loop builds none.

## Run it

```bash
# Fresh set from Gemini (key from the environment only; never commit it)
GEMINI_API_KEY=... node gates/teacher/teacher-loop.mjs --count 8 --focus "3D, animation and scroll effects"

# Offline: score any existing set in the blind-set format
node gates/teacher/teacher-loop.mjs --from gates/engine-repair/unseen-set-1.json
```

Outputs: the generated set in `sets/` and a report in `reports/`. `reports/example-offline-unseen-set-1.md`
shows the format. Its two "lost" phrases are literal-matching misses ("A5 size, 8 pages" is confirmed as
two separate items), which is the kind of call the verdict column exists for.

## Rules for using the results

- A Gemini label is a claim, not ground truth. Read the request before changing anything.
- Fix patterns, never sentences. Each fix gets a paraphrase test and a counterexample
  (see `src/engine/motion.test.ts`).
- After any rule change, re-run the four blind sets and compare with the last recorded numbers.
  Teacher-loop numbers are never a generalisation claim; only a first run on a code-blind set is.
- `score-lib.mjs` matches `gates/engine-repair/score-unseen.mjs` exactly (checked on sets 1 and 6),
  so totals from both compare.
