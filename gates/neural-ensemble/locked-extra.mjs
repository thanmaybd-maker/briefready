// Extra totals for the locked run: expected conflict pairs, AI conflicts outside them, decisions that must stay open.
// Prints TOTALS ONLY. Usage: node gates/neural-ensemble/locked-extra.mjs [locked-set-file] (default: locked-set-4.json)
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
const NOW = new Date('2026-12-05T12:00:00+05:30');
const file = process.argv[2] ?? 'gates/neural-ensemble/locked-set-4.json';
const cases = JSON.parse(readFileSync(file, 'utf8'));
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'warm' });
await pipe.warmup();
const t = { expectedPairs: 0, pairsFlaggedRules: 0, pairsFlaggedAi: 0, aiConflictsTotal: 0, aiConflictsOffTarget: 0, mustStayOpen: 0, openViolationsRules: 0, openViolationsAi: 0, demotions: 0, aiFindings: 0, confirmedDropped: 0 };
const hit = (f, a, b) => { const s = f.spans.map((x) => x.text.toLowerCase()); return s.some((x) => x.includes(a.toLowerCase()) || a.toLowerCase().includes(x)) && s.some((x) => x.includes(b.toLowerCase()) || b.toLowerCase().includes(x)); };
for (const c of cases) {
  const base = analyze(c.text, { now: NOW });
  const { review } = await pipe.enhance(base);
  const conf = (r) => r.findings.filter((f) => f.kind === 'conflict' && !f.dismissed);
  for (const [a, b] of c.mustFlagConflict ?? []) {
    t.expectedPairs++;
    if (conf(base).some((f) => hit(f, a, b))) t.pairsFlaggedRules++;
    if (conf(review).some((f) => hit(f, a, b))) t.pairsFlaggedAi++;
  }
  const aiConf = conf(review).filter((f) => f.source === 'ai');
  t.aiConflictsTotal += aiConf.length;
  t.aiConflictsOffTarget += aiConf.filter((f) => !(c.mustFlagConflict ?? []).some(([a, b]) => hit(f, a, b))).length;
  for (const k of c.mustBeUnclear ?? []) {
    t.mustStayOpen++;
    if (base.decisions.find((d) => d.key === k).label === 'confirmed') t.openViolationsRules++;
    if (review.decisions.find((d) => d.key === k).label === 'confirmed') t.openViolationsAi++;
  }
  t.aiFindings += review.findings.filter((f) => f.source === 'ai').length;
  const baseConfirmed = new Set(base.findings.filter((f) => f.label === 'confirmed').map((f) => f.id));
  const nowConfirmed = new Set(review.findings.filter((f) => f.label === 'confirmed').map((f) => f.id));
  t.confirmedDropped += [...baseConfirmed].filter((id) => !nowConfirmed.has(id)).length;
}
console.log('[LOCKED SET EXTRA TOTALS]', JSON.stringify(t));
await pipe.dispose?.();
await server.close();
process.exit(0);
