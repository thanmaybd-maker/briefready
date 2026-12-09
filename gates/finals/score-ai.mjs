// Scores Improvement 3 (implied conflicts, routing, noise) on a set-A file.
// Run from the repository root (or from another revision's worktree to score that revision):
//   node gates/finals/score-ai.mjs gates/finals/sets/dev/set-A.json [--verbose]
//   node gates/finals/score-ai.mjs gates/finals/sets/heldout/set-A.json --totals
//   add --ai to also run the on-device models (MiniLM, DeBERTa-v3, RoBERTa-SQuAD2) and merge them as the app does
//   (--compact uses the phone profile: MiniLM + DeBERTa only)
//
// Case types: 'conflict' (one hidden conflict between a wanted feature and something ruled out elsewhere),
// 'clean' (consistent request: must raise no conflict), 'routing' (unusual wording to be filed under the right
// decision). A labelled phrase is "quoted" by a finding when one of the finding's request spans overlaps the
// phrase's place in the text.
//   conflictsCaught   a tension/conflict finding quotes BOTH sides of the labelled pair
//   conflictsHalf     a tension/conflict finding quotes only one side
//   falseAlarms       tension/conflict findings in clean cases
//   notFlagBroken     mustNotFlag phrases quoted by a tension/conflict finding (clean cases)
//   routedRight       a finding quoting the phrase is filed under the expected decision
//   routedWrong       findings quote the phrase, none under the expected decision
//   routedNowhere     no finding quotes the phrase
//   aiAdded           findings with source 'ai' (all cases); aiAddedOnClean = the noise measure
//   uncategorised     AI findings that abstained from a decision (abstainedCategory)
//   aiRoutesAbstained clauses the on-device router looked at but could not file under any decision (dropped)
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const file = argv.find((a) => a.endsWith('.json'));
if (!file) {
  console.error('usage: node gates/finals/score-ai.mjs <set-A.json> [--verbose | --totals] [--ai]');
  process.exit(2);
}
const verbose = argv.includes('--verbose') && !argv.includes('--totals');
const withAi = argv.includes('--ai');
const NOW = new Date('2026-12-10T12:00:00+05:30');
const rev = (() => {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
})();

const cases = JSON.parse(readFileSync(file, 'utf8'));
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
let pipeline = null;
try {
  const engine = await server.ssrLoadModule('/src/engine/index.ts');
  // --ai: the same calls the app's worker makes — NeuralEnsemblePipeline.warmup() then enhance(review).
  if (withAi) {
    const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
    pipeline = new NeuralEnsemblePipeline({ memoryProfile: argv.includes('--compact') ? 'compact' : 'warm' });
    await pipeline.warmup();
  }
  const tot = {
    label: `${rev}${withAi ? ' rules + on-device AI' : ' rules only'}`, cases: cases.length,
    conflictPairs: 0, conflictsCaught: 0, conflictsHalf: 0,
    cleanCases: 0, falseAlarms: 0, mustNotFlag: 0, notFlagBroken: 0,
    routingPhrases: 0, routedRight: 0, routedWrong: 0, routedNowhere: 0,
    aiAdded: 0, aiAddedOnClean: 0, uncategorised: 0, aiRoutes: 0, aiRoutesAbstained: 0, groundingFailures: 0,
  };
  for (const c of cases) {
    let review = engine.analyze(c.text, { now: NOW });
    if (pipeline) {
      const out = await pipeline.enhance(review);
      review = out.review;
      const routes = out.bundle?.routes ?? [];
      tot.aiRoutes += routes.length;
      tot.aiRoutesAbstained += routes.filter((r) => r.abstained).length;
    }
    const live = review.findings.filter((f) => !f.dismissed && f.kind !== 'missing');
    const flags = live.filter((f) => f.kind === 'tension' || f.kind === 'conflict');
    const locate = (p) => {
      let i = c.text.indexOf(p);
      if (i < 0) i = c.text.toLowerCase().indexOf(p.toLowerCase());
      return i < 0 ? null : [i, i + p.length];
    };
    const quotes = (f, p) => {
      const at = locate(p);
      return at !== null && f.spans.some((s) => s.doc === 'request' && s.start < at[1] && s.end > at[0]);
    };
    const caseOut = { caught: [], half: [], missed: [], falseAlarms: [], notFlagBroken: [], routing: [] };
    for (const [a, b] of c.mustFlagConflict ?? []) {
      tot.conflictPairs++;
      if (flags.some((f) => quotes(f, a) && quotes(f, b))) { tot.conflictsCaught++; caseOut.caught.push([a, b]); }
      else if (flags.some((f) => quotes(f, a) || quotes(f, b))) { tot.conflictsHalf++; caseOut.half.push([a, b]); }
      else caseOut.missed.push([a, b]);
    }
    if (c.type === 'clean') {
      tot.cleanCases++;
      tot.falseAlarms += flags.length;
      caseOut.falseAlarms = flags.map((f) => f.value);
      for (const p of c.mustNotFlag ?? []) {
        tot.mustNotFlag++;
        if (flags.some((f) => quotes(f, p))) { tot.notFlagBroken++; caseOut.notFlagBroken.push(p); }
      }
    }
    if (c.type === 'routing') {
      for (const [p, want] of Object.entries(c.expectedDecision ?? {})) {
        tot.routingPhrases++;
        const hits = live.filter((f) => quotes(f, p));
        if (!hits.length) { tot.routedNowhere++; caseOut.routing.push({ p, want, got: 'nowhere' }); }
        else if (hits.some((f) => f.decision === want)) { tot.routedRight++; caseOut.routing.push({ p, want, got: want }); }
        else { tot.routedWrong++; caseOut.routing.push({ p, want, got: [...new Set(hits.map((f) => f.decision))].join('/') }); }
      }
    }
    const ai = live.filter((f) => f.source === 'ai');
    tot.aiAdded += ai.length;
    if (c.type === 'clean') tot.aiAddedOnClean += ai.length;
    tot.uncategorised += ai.filter((f) => f.abstainedCategory).length;
    tot.groundingFailures += review.grounding.ok ? 0 : 1;
    if (verbose) {
      console.log(`\n## ${c.id} [${c.type}] ${c.notes ?? ''}`);
      console.log(JSON.stringify(caseOut));
      for (const f of live) console.log(`   ${f.label.padEnd(9)} ${f.kind.padEnd(11)} ${f.decision.padEnd(12)} ${f.source.padEnd(5)} ${f.value}  <= "${f.spans.map((s) => s.text).join(' | ').slice(0, 70)}"`);
    }
  }
  console.log(JSON.stringify(tot));
} finally {
  try { await pipeline?.dispose?.(); } finally { await server.close(); }
}
