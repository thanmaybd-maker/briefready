// Teacher loop: Gemini writes and labels fresh client requests, the rules engine is scored against them,
// and every disagreement goes into a report for a person to judge. Nothing is trained. Gemini's output is
// only test input; people decide whether a disagreement means a rule is wrong or the label is wrong, and
// people write any rule change (with a paraphrase test and a counterexample).
//
// Run from the repository root:
//   GEMINI_API_KEY=... node gates/teacher/teacher-loop.mjs --count 8 --focus "3D, animation and scroll effects"
//   node gates/teacher/teacher-loop.mjs --from gates/engine-repair/unseen-set-1.json      (offline: score an existing set)
// Options: --count N (1-12, default 6), --focus "...", --model gemini-..., --from file.json
// The key is read from the environment only, never from a file in the repository, and is never printed.
import { createServer } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { scoreCase, totals, validateCases } from './score-lib.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
};
const count = Math.min(12, Math.max(1, Number(arg('count', '6')) || 6));
const focus = arg('focus', 'a mix of small-business websites, apps and design work');
const model = arg('model', process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite');
const from = arg('from', '');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

const INSTRUCTIONS = [
  'You write test material for a rules engine that turns a client\'s project request into a scoping brief.',
  `Write ${count} different client requests about: ${focus}. Vary the voice: terse chat, formal email, bulleted notes, Indian English, a forwarded thread with two speakers. Include at least two unfamiliar domains.`,
  'Each request is 40 to 120 words and includes at least one hedge ("maybe", "later", "if budget allows"), one reference that is not part of the job (a competitor, an old site, "like their ..."), and one thing ruled out.',
  'For each request give: mustConfirm, phrases the brief must contain as settled scope; mustNotConfirm, phrases that must not become settled scope (hedges, references, other people\'s suggestions); mustExclude, phrases that rule something out.',
  'Every phrase must be copied character for character from its request: no paraphrase, no added or removed punctuation. Keep phrases short (2 to 10 words).',
].join('\n');

const SCHEMA = {
  type: 'object', required: ['cases'], additionalProperties: false,
  properties: {
    cases: {
      type: 'array', minItems: 1, maxItems: 12,
      items: {
        type: 'object', required: ['id', 'text', 'mustConfirm', 'mustNotConfirm', 'mustExclude'], additionalProperties: false,
        properties: {
          id: { type: 'string' }, text: { type: 'string' },
          mustConfirm: { type: 'array', items: { type: 'string' } },
          mustNotConfirm: { type: 'array', items: { type: 'string' } },
          mustExclude: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

async function generate() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    console.error('Set GEMINI_API_KEY in the environment, or pass --from <set.json> to score an existing set offline.');
    process.exit(2);
  }
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
      contents: [{ role: 'user', parts: [{ text: `Write the ${count} requests now.` }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0.9, maxOutputTokens: 8192 },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    console.error(`Gemini returned HTTP ${res.status}. Check the key, the model name (${model}) and the quota.`);
    process.exit(1);
  }
  const body = await res.json();
  const text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  return JSON.parse(text).cases;
}

const raw = from ? JSON.parse(readFileSync(from, 'utf8')) : await generate();
const { cases, droppedPhrases } = validateCases(raw);
if (!cases.length) {
  console.error('No usable cases: every phrase failed the verbatim check.');
  process.exit(1);
}

mkdirSync('gates/teacher/sets', { recursive: true });
mkdirSync('gates/teacher/reports', { recursive: true });
const setPath = from || `gates/teacher/sets/teacher-${stamp}.json`;
if (!from) writeFileSync(setPath, JSON.stringify(cases, null, 2) + '\n');

const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
let results;
try {
  const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
  results = cases.map((c) => scoreCase(analyze, c));
} finally {
  await server.close();
}
const tot = totals(cases, results);

const lines = [];
lines.push(`# Teacher loop report, ${stamp}`, '');
lines.push(from
  ? `Source: existing set \`${from}\` (scored offline, no Gemini call).`
  : `Source: ${cases.length} requests written and labelled by \`${model}\` on "${focus}". Saved as \`${setPath}\`.`);
lines.push('', 'These labels are test material, not ground truth. For each disagreement below, a person decides:', '');
lines.push('- **Rule wrong**: write a pattern-level fix with a paraphrase test and a counterexample. Never special-case the sentence.');
lines.push('- **Label wrong**: tick it and move on. The set stays as written so the next run is comparable.');
lines.push('- **Unsure**: leave it open and ask someone else.', '');
lines.push('Nothing here trains a model. Gemini output is only test input for a deterministic rules engine.', '');
lines.push('## Totals', '', '```json', JSON.stringify(tot), '```', '');
if (droppedPhrases) lines.push(`${droppedPhrases} phrase(s) were dropped because they were not copied verbatim from their request.`, '');
lines.push('Literal matching makes "lost" an upper bound: a correct but normalised value counts as lost.', '');
lines.push('## Disagreements', '');
let open = 0;
for (const [i, r] of results.entries()) {
  const c = cases[i];
  const issues = [
    ...r.lost.map((p) => ['Rules did not confirm', p]),
    ...r.wronglyConfirmed.map((p) => ['Rules confirmed what should stay open', p]),
    ...r.notExcluded.map((p) => ['Rules did not exclude', p]),
    ...r.notQuotedAnywhere.filter((p) => !r.lost.includes(p)).map((p) => ['Not quoted by any finding', p]),
  ];
  if (!issues.length && r.groundingOk) continue;
  lines.push(`### ${r.id}`, '', `> ${c.text.replace(/\n+/g, ' ')}`, '');
  for (const [kind, phrase] of issues) {
    open++;
    lines.push(`- [ ] ${kind}: "${phrase}"  — verdict: rule wrong / label wrong / unsure`);
  }
  if (!r.groundingOk) lines.push('- [ ] Grounding failed: a finding quote does not match the request.');
  lines.push('', '<details><summary>What the rules found</summary>', '');
  for (const f of r.findings) lines.push(`- ${f.label} ${f.kind} · ${f.decision} · ${f.value} ← “${f.quote}”`);
  lines.push('', '</details>', '');
}
if (!open) lines.push('No disagreements in this set.', '');

const reportPath = `gates/teacher/reports/teacher-${stamp}.md`;
writeFileSync(reportPath, lines.join('\n'));
console.log(JSON.stringify(tot));
console.log(`${open} disagreement(s) for review: ${reportPath}`);
