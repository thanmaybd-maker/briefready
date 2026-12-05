// Scores the engine on independently written requests.
// Run from the repository root: node gates/engine-repair/score-unseen.mjs gates/engine-repair/unseen-set-1.json [--verbose]
// Each case lists phrases (verbatim from the request) that must be confirmed, must not be confirmed, or must be excluded.
// Matching is literal, so a correct but normalised value ("Class schedule or timetable" for "class timetable") counts as lost.
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'gates/engine-repair/unseen-set-1.json';
const verbose = process.argv.includes('--verbose');
const cases = JSON.parse(readFileSync(file, 'utf8'));
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
try {
  const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
  const tot = { cases: cases.length, mustConfirm: 0, lost: 0, mustNotConfirm: 0, wronglyConfirmed: 0, mustExclude: 0, notExcluded: 0, notQuotedAnywhere: 0, groundingFailures: 0 };
  for (const c of cases) {
    const r = analyze(c.text, { now: new Date('2026-12-05T12:00:00+05:30') });
    const confirmed = [...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''), ...r.checklist.filter((x) => !x.open && x.kind !== 'exclusion').map((x) => x.text)].join(' || ').toLowerCase();
    const excluded = r.findings.filter((f) => f.kind === 'exclusion' && f.label === 'confirmed').map((f) => f.spans.map((s) => s.text).join(' ')).join(' || ').toLowerCase();
    const quoted = r.findings.map((f) => f.spans.map((s) => s.text).join(' ')).join(' || ').toLowerCase();
    const lost = c.mustConfirm.filter((p) => !confirmed.includes(p.toLowerCase()));
    const wrong = c.mustNotConfirm.filter((p) => confirmed.includes(p.toLowerCase()));
    // Set 1 phrases carry the negation ("don't want online payment"); compare only the thing ruled out.
    const target = (p) => p.toLowerCase().replace(/^(?:no|don't want|do not include any|please do not include any|don't add any|without)\s+/, '');
    const notEx = c.mustExclude.filter((p) => target(p).split(/\s+or\s+/).some((part) => !excluded.includes(part.replace(/^(?:any|the)\s+/, ''))));
    const dropped = c.mustConfirm.filter((p) => !quoted.includes(p.toLowerCase()));
    tot.mustConfirm += c.mustConfirm.length; tot.lost += lost.length;
    tot.mustNotConfirm += c.mustNotConfirm.length; tot.wronglyConfirmed += wrong.length;
    tot.mustExclude += c.mustExclude.length; tot.notExcluded += notEx.length;
    tot.notQuotedAnywhere += dropped.length; tot.groundingFailures += r.grounding.ok ? 0 : 1;
    if (verbose) {
      console.log(`\n## ${c.id}  readiness ${r.readiness.confirmed}/12`);
      console.log(JSON.stringify({ lost, wrong, notExcluded: notEx, notQuotedAnywhere: dropped }));
      for (const f of r.findings.filter((x) => x.kind !== 'missing')) console.log(`   ${f.label.padEnd(9)} ${f.kind.padEnd(9)} ${f.decision.padEnd(11)} ${f.value}`);
    }
  }
  console.log(JSON.stringify(tot));
} finally {
  await server.close();
}
