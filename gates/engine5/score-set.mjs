// Scores the engine on a blind set written before any run (see gates/engine5/README in GATES.md).
// Usage: node gates/engine5/score-set.mjs <set.json> [--ai] [--detail]
//   --ai      also run the three on-device models (Node, cached ONNX files) and score the merged review
//   --detail  print every miss and false confirmation, not just totals
// Counts per path: facts lost (a mustConfirm phrase not inside a Confirmed finding of its decision),
// facts dropped (that phrase not quoted by any finding at all), false confirmations (a mustNotConfirm
// phrase inside a Confirmed finding), exclusions missed, and grounding failures (spans not verbatim).
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) throw new Error('Pass the set file.');
const withAi = args.includes('--ai');
const detail = args.includes('--detail');
const raw = JSON.parse(readFileSync(file, 'utf8'));
// Older sets list bare phrases with no decision: those match a Confirmed finding of any decision.
const norm = (x) => (typeof x === 'string' ? { phrase: x, decision: null } : x);
const cases = (Array.isArray(raw) ? raw : raw.cases).map((c) => ({
  ...c, style: c.style ?? '', domain: c.domain ?? '',
  mustConfirm: (c.mustConfirm ?? []).map(norm), mustNotConfirm: (c.mustNotConfirm ?? []).map(norm),
  mustExclude: (c.mustExclude ?? []).map((x) => (typeof x === 'string' ? x : x.phrase)),
}));

const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
let pipe = null;
if (withAi) {
  const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
  pipe = new NeuralEnsemblePipeline({ memoryProfile: 'warm' });
  await pipe.warmup();
}

const occurrence = (text, phrase) => {
  let start = text.indexOf(phrase);
  if (start < 0) start = text.toLowerCase().indexOf(phrase.toLowerCase());
  return start < 0 ? null : { start, end: start + phrase.length };
};
const overlaps = (f, occ) => f.spans.some((s) => s.doc === 'request' && s.start < occ.end && occ.start < s.end);
const on = (f) => !f.dismissed && f.kind !== 'missing';
const confirmed = (f) => on(f) && (f.label === 'confirmed' || f.userConfirmed);

function score(c, review) {
  const t = { facts: 0, lost: 0, dropped: 0, traps: 0, falseConfirm: 0, exclusions: 0, exclusionsMissed: 0, spans: 0, spansBad: 0 };
  const notes = [];
  for (const { phrase, decision } of c.mustConfirm ?? []) {
    t.facts++;
    const occ = occurrence(c.text, phrase);
    if (!occ) { notes.push(`BAD PHRASE ${phrase}`); continue; }
    const hits = review.findings.filter((f) => on(f) && overlaps(f, occ));
    if (!hits.some((f) => confirmed(f) && (decision ? f.decision === decision : f.decision !== 'exclusions'))) {
      t.lost++;
      const seen = hits.map((f) => `${f.decision}/${f.kind}/${f.label}`).join(', ') || 'not quoted';
      notes.push(`LOST [${decision}] "${phrase}" -> ${seen}`);
    }
    if (!hits.length) t.dropped++;
  }
  for (const { phrase, decision } of c.mustNotConfirm ?? []) {
    t.traps++;
    const occ = occurrence(c.text, phrase);
    if (!occ) { notes.push(`BAD PHRASE ${phrase}`); continue; }
    const bad = review.findings.filter((f) => confirmed(f) && overlaps(f, occ) && (decision ? f.decision === decision : f.decision !== 'exclusions'));
    if (bad.length) {
      t.falseConfirm++;
      notes.push(`FALSE CONFIRM "${phrase}"${decision ? ` [${decision}]` : ''} -> ${bad.map((f) => `${f.decision}:${f.value}`).join(' | ')}`);
    }
  }
  for (const phrase of c.mustExclude ?? []) {
    t.exclusions++;
    const occ = occurrence(c.text, phrase);
    if (!occ) { notes.push(`BAD PHRASE ${phrase}`); continue; }
    if (!review.findings.some((f) => on(f) && f.decision === 'exclusions' && overlaps(f, occ))) {
      t.exclusionsMissed++;
      notes.push(`EXCLUSION MISSED "${phrase}"`);
    }
  }
  for (const f of review.findings) {
    for (const s of f.spans) {
      t.spans++;
      if (review.request.slice(s.start, s.end) !== s.text) t.spansBad++;
    }
  }
  return { t, notes };
}

const add = (a, b) => { for (const k of Object.keys(b)) a[k] = (a[k] ?? 0) + b[k]; return a; };
const totals = { rules: {}, ai: {} };
const timings = [];
for (const c of cases) {
  const base = analyze(c.text, { now: NOW });
  const r = score(c, base);
  add(totals.rules, r.t);
  let a = null;
  if (pipe) {
    const t0 = performance.now();
    const { review } = await pipe.enhance(base);
    timings.push(Math.round(performance.now() - t0));
    a = score(c, review);
    add(totals.ai, a.t);
  }
  if (detail) {
    console.log(`\n=== ${c.id} (${c.style}; ${c.domain})`);
    for (const n of r.notes) console.log(`  rules  ${n}`);
    if (a) for (const n of a.notes.filter((n) => !r.notes.includes(n))) console.log(`  +ai    ${n}`);
    if (a) for (const n of r.notes.filter((n) => !a.notes.includes(n))) console.log(`  -ai    (fixed by AI) ${n}`);
  }
}
console.log('\n[RULES]', JSON.stringify(totals.rules));
if (pipe) {
  console.log('[RULES+LOCAL AI]', JSON.stringify(totals.ai));
  console.log('[AI ms per case]', JSON.stringify(timings));
  await pipe.dispose();
}
await server.close();
process.exit(0);
