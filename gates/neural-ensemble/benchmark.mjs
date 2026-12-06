/**
 * Phase 1 Benchmark Harness for BriefReady's 3-Stage On-Device Neural Ensemble.
 *
 * Usage:
 *   node gates/neural-ensemble/benchmark.mjs                # Tuning & dev calibration (clauses.jsonl + unseen-1 + unseen-2 + dev-adversarial)
 *   node gates/neural-ensemble/benchmark.mjs --compact      # Also measure compact sequential memory profile (mobile simulation)
 *   node gates/neural-ensemble/benchmark.mjs --verbose      # Print per-clause/per-case details on tuning sets ONLY
 *   node gates/neural-ensemble/benchmark.mjs --locked [--locked-file <path>]  # Single blind run (default: gates/neural-ensemble/locked-set-4.json, TOTALS ONLY!)
 *
 * Lock rule (ml/LABELS.md & coordination/AI_LAYER_PLAN.md):
 *   --locked NEVER prints per-case text, spans, or request details so the holdout remains blind.
 */
import { createServer } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const argv = process.argv.slice(2);
const args = new Set(argv);
const RUN_LOCKED = args.has('--locked');
const RUN_COMPACT = args.has('--compact');
const VERBOSE = args.has('--verbose') && !RUN_LOCKED; // Never dump verbose output on locked set!
const lockedFileIdx = argv.indexOf('--locked-file');
const LOCKED_FILE =
  lockedFileIdx >= 0 && argv[lockedFileIdx + 1]
    ? argv[lockedFileIdx + 1]
    : 'gates/neural-ensemble/locked-set-4.json';
const NOW = new Date('2026-12-05T12:00:00+05:30');

const root = process.cwd();

function mb(bytes) {
  return Number((bytes / 1e6).toFixed(1));
}

function measureMem(peak) {
  const m = process.memoryUsage();
  if (m.rss > peak.rss) peak.rss = m.rss;
  if (m.heapUsed > peak.heapUsed) peak.heapUsed = m.heapUsed;
  return m;
}

/** Same literal scorer as gates/engine-repair/score-unseen.mjs plus AI-aware quoted/unclear & exclusion metrics. */
function scoreSetCase(c, review) {
  const confirmed = [
    ...review.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''),
    ...review.checklist.filter((x) => !x.open && x.kind !== 'exclusion').map((x) => x.text),
  ]
    .join(' || ')
    .toLowerCase();

  const excludedConfirmed = review.findings
    .filter((f) => f.kind === 'exclusion' && f.label === 'confirmed' && !f.dismissed)
    .map((f) => f.spans.map((s) => s.text).join(' '))
    .join(' || ')
    .toLowerCase();

  const excludedAny = review.findings
    .filter((f) => (f.kind === 'exclusion' || f.kind === 'conflict') && !f.dismissed)
    .map((f) => f.spans.map((s) => s.text).join(' '))
    .join(' || ')
    .toLowerCase();

  const quotedAll = review.findings
    .filter((f) => f.kind !== 'missing' && !f.dismissed)
    .map((f) => f.spans.map((s) => s.text).join(' '))
    .join(' || ')
    .toLowerCase();

  const lostConfirmed = c.mustConfirm.filter((p) => !confirmed.includes(p.toLowerCase()));
  const wrongConfirmed = c.mustNotConfirm.filter((p) => confirmed.includes(p.toLowerCase()));
  const notQuotedAnywhere = c.mustConfirm.filter((p) => !quotedAll.includes(p.toLowerCase()));

  const target = (p) =>
    p.toLowerCase().replace(/^(?:no|don't want|do not include any|please do not include any|don't add any|without)\s+/, '');
  const notExcludedConfirmed = c.mustExclude.filter((p) =>
    target(p)
      .split(/\s+or\s+/)
      .some((part) => !excludedConfirmed.includes(part.replace(/^(?:any|the)\s+/, ''))),
  );
  const notExcludedOrFlagged = c.mustExclude.filter((p) =>
    target(p)
      .split(/\s+or\s+/)
      .some((part) => !excludedAny.includes(part.replace(/^(?:any|the)\s+/, ''))),
  );

  // Also count how many lost facts are now quoted and surfaced as Unclear (with a question or review item).
  const rescuedAsUnclear = lostConfirmed.filter((p) => quotedAll.includes(p.toLowerCase()));

  return {
    mustConfirm: c.mustConfirm.length,
    lostConfirmed,
    rescuedAsUnclear,
    mustNotConfirm: c.mustNotConfirm.length,
    wrongConfirmed,
    mustExclude: c.mustExclude.length,
    notExcludedConfirmed,
    notExcludedOrFlagged,
    notQuotedAnywhere,
    aiFindingsCount: review.findings.filter((f) => f.source === 'ai').length,
    aiConfirmedCount: review.findings.filter((f) => f.source === 'ai' && f.label === 'confirmed').length,
    conflictCount: review.findings.filter((f) => f.kind === 'conflict' && !f.dismissed).length,
    groundingOk: review.grounding.ok,
  };
}

function initTotals(casesCount) {
  return {
    cases: casesCount,
    mustConfirm: 0,
    lostConfirmed: 0,
    rescuedAsUnclear: 0,
    mustNotConfirm: 0,
    wrongConfirmed: 0,
    mustExclude: 0,
    notExcludedConfirmed: 0,
    notExcludedOrFlagged: 0,
    notQuotedAnywhere: 0,
    aiFindings: 0,
    aiConfirmed: 0,
    conflicts: 0,
    groundingFailures: 0,
    latenciesMs: [],
  };
}

function addToTotals(tot, s, latencyMs = 0) {
  tot.mustConfirm += s.mustConfirm;
  tot.lostConfirmed += s.lostConfirmed.length;
  tot.rescuedAsUnclear += s.rescuedAsUnclear.length;
  tot.mustNotConfirm += s.mustNotConfirm;
  tot.wrongConfirmed += s.wrongConfirmed.length;
  tot.mustExclude += s.mustExclude;
  tot.notExcludedConfirmed += s.notExcludedConfirmed.length;
  tot.notExcludedOrFlagged += s.notExcludedOrFlagged.length;
  tot.notQuotedAnywhere += s.notQuotedAnywhere.length;
  tot.aiFindings += s.aiFindingsCount;
  tot.aiConfirmed += s.aiConfirmedCount;
  tot.conflicts += s.conflictCount;
  tot.groundingFailures += s.groundingOk ? 0 : 1;
  if (latencyMs > 0) tot.latenciesMs.push(latencyMs);
}

function summarizeLatencies(arr) {
  if (!arr.length) return { avgMs: 0, p50Ms: 0, maxMs: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const avgMs = Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const p50Ms = sorted[Math.floor(sorted.length / 2)];
  const maxMs = sorted[sorted.length - 1];
  return { avgMs, p50Ms, maxMs };
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
  const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');

  const baseRss = process.memoryUsage().rss;
  const peak = { rss: baseRss, heapUsed: 0 };
  const profile = RUN_COMPACT ? 'compact' : 'warm';
  const pipeline = new NeuralEnsemblePipeline({ memoryProfile: profile });

  const warmStart = performance.now();
  await pipeline.warmup();
  const warmupMs = Math.round(performance.now() - warmStart);
  measureMem(peak);
  console.log(`\n=== BriefReady Neural Ensemble Benchmark (profile=${profile}, warmup=${warmupMs}ms, baseRss=${mb(baseRss)}MB) ===`);

  if (RUN_LOCKED) {
    const lockedPath = resolve(root, LOCKED_FILE);
    if (!existsSync(lockedPath)) {
      throw new Error(`Locked set file not found: ${LOCKED_FILE}`);
    }
    const cases = JSON.parse(readFileSync(lockedPath, 'utf8'));
    const baseTot = initTotals(cases.length);
    const aiTot = initTotals(cases.length);
    let lostFactsNewlyQuoted = 0;
    let newExclusionsFlagged = 0;
    let newConflictsFlagged = 0;
    let rulesConfirmedDemoted = 0;

    for (const c of cases) {
      const baseReview = analyze(c.text, { now: NOW });
      const bs = scoreSetCase(c, baseReview);
      addToTotals(baseTot, bs);

      const t0 = performance.now();
      const { review: aiReview, bundle } = await pipeline.enhance(baseReview);
      const dt = Math.round(performance.now() - t0);
      measureMem(peak);

      const as = scoreSetCase(c, aiReview);
      addToTotals(aiTot, as, dt);
      rulesConfirmedDemoted += bundle.demotions.length;

      // Count how many baseline lost facts are now quoted (Unclear with a finding/question).
      const baseNotQuotedSet = new Set(bs.notQuotedAnywhere);
      const aiQuotedSet = new Set(as.notQuotedAnywhere);
      for (const phrase of bs.lostConfirmed) {
        if (baseNotQuotedSet.has(phrase) && !aiQuotedSet.has(phrase)) {
          lostFactsNewlyQuoted += 1;
        }
      }
      // Track newly flagged exclusions and conflicts separately for full transparency.
      newExclusionsFlagged += Math.max(0, bs.notExcludedConfirmed.length - as.notExcludedOrFlagged.length);
      newConflictsFlagged += Math.max(0, as.conflictCount - bs.conflictCount);
    }

    const lat = summarizeLatencies(aiTot.latenciesMs);
    console.log(`\n[LOCKED RUN (${LOCKED_FILE}) — AGGREGATE TOTALS ONLY]`);
    console.log('Baseline rules:', JSON.stringify({
      cases: baseTot.cases,
      lostConfirmed: `${baseTot.lostConfirmed}/${baseTot.mustConfirm}`,
      notQuotedAnywhere: `${baseTot.notQuotedAnywhere}/${baseTot.mustConfirm}`,
      wrongConfirmed: `${baseTot.wrongConfirmed}/${baseTot.mustNotConfirm}`,
      missedExclusions: `${baseTot.notExcludedConfirmed}/${baseTot.mustExclude}`,
      groundingFailures: baseTot.groundingFailures,
    }));
    console.log('Rules + AI:    ', JSON.stringify({
      cases: aiTot.cases,
      lostConfirmed: `${aiTot.lostConfirmed}/${aiTot.mustConfirm}`,
      notQuotedAnywhere: `${aiTot.notQuotedAnywhere}/${aiTot.mustConfirm}`,
      rescuedAsUnclearTotal: aiTot.rescuedAsUnclear,
      newlyQuotedFromLost: lostFactsNewlyQuoted,
      wrongConfirmed: `${aiTot.wrongConfirmed}/${aiTot.mustNotConfirm}`,
      newWrongConfirmations: aiTot.wrongConfirmed - baseTot.wrongConfirmed,
      aiConfirmedViolations: aiTot.aiConfirmed,
      rulesConfirmedDemoted,
      missedExclusionsAfterFlagging: `${aiTot.notExcludedOrFlagged}/${aiTot.mustExclude}`,
      newExclusionsFlagged,
      newConflictsFlagged,
      aiFindingsTotal: aiTot.aiFindings,
      groundingFailures: aiTot.groundingFailures,
      latency: lat,
      peakRssMB: mb(peak.rss),
      deltaRssMB: mb(peak.rss - baseRss),
      peakHeapMB: mb(peak.heapUsed),
    }));
    await pipeline.dispose();
    process.exit(0);
  }

  // ---- 1. Score unseen-set-1 & unseen-set-2 + ml/gold/clauses.jsonl ----
  const unseen1 = JSON.parse(readFileSync(resolve(root, 'gates/engine-repair/unseen-set-1.json'), 'utf8'));
  const unseen2 = JSON.parse(readFileSync(resolve(root, 'gates/engine-repair/unseen-set-2.json'), 'utf8'));
  const allUnseen = [
    ...unseen1.map((c) => ({ ...c, setName: 'unseen-1' })),
    ...unseen2.map((c) => ({ ...c, setName: 'unseen-2' })),
  ];

  const goldPath = resolve(root, 'ml/gold/clauses.jsonl');
  const goldByReq = new Map();
  if (existsSync(goldPath)) {
    const lines = readFileSync(goldPath, 'utf8').trim().split(/\r?\n/);
    for (const line of lines) {
      const obj = JSON.parse(line);
      const list = goldByReq.get(obj.request) ?? [];
      list.push(obj);
      goldByReq.set(obj.request, list);
    }
  }

  const baseTot = initTotals(allUnseen.length);
  const aiTot = initTotals(allUnseen.length);

  // Clause-level diagnostics against ml/gold/clauses.jsonl
  const roleStats = {
    total: 0,
    mixedTotal: 0,
    nliMatchNonMixed: 0,
    nliMatchMixed: 0,
    confusion: {},
    routeTotalWithDecision: 0,
    routeTop1Hit: 0,
  };

  for (const c of allUnseen) {
    const baseReview = analyze(c.text, { now: NOW });
    const bs = scoreSetCase(c, baseReview);
    addToTotals(baseTot, bs);

    const t0 = performance.now();
    const { review: aiReview, bundle, clauseScores, qaDiagnostics } = await pipeline.enhance(baseReview, {
      scoreAllClauses: true,
    });
    const dt = Math.round(performance.now() - t0);
    measureMem(peak);

    const as = scoreSetCase(c, aiReview);
    addToTotals(aiTot, as, dt);

    // Score against ml/gold/clauses.jsonl if available
    const goldClauses = goldByReq.get(c.id) ?? [];
    const routeByIdx = new Map(bundle.routes.map((r) => [r.clauseIndex, r]));
    const nliByIdx = new Map(clauseScores.map((s) => [s.clauseIndex, s]));

    for (let idx = 0; idx < goldClauses.length; idx++) {
      const g = goldClauses[idx];
      // Match by exact [start, end] against baseReview.clauses
      const matchIdx = (baseReview.clauses ?? []).findIndex((rc) => rc.start === g.start && rc.end === g.end);
      if (matchIdx < 0) continue;

      if (g.decisions.length > 0 && g.role !== 'other') {
        roleStats.routeTotalWithDecision += 1;
        const r = routeByIdx.get(matchIdx);
        if (r && g.decisions.includes(r.decision)) {
          roleStats.routeTop1Hit += 1;
        }
      }

      const nli = nliByIdx.get(matchIdx);
      if (!nli) continue;
      roleStats.total += 1;
      if (g.mixed) roleStats.mixedTotal += 1;

      // Predict primary NLI role among the 4 hypotheses (winner uses binary entail-vs-contra score).
      const pred = nli.winner === 'requirement' ? 'request' : nli.winner;
      const goldBucket = g.role === 'question' ? 'tentative' : g.role;
      const key = `${g.role}->${pred}`;
      roleStats.confusion[key] = (roleStats.confusion[key] ?? 0) + 1;
      if (pred === goldBucket) {
        if (g.mixed) roleStats.nliMatchMixed += 1;
        else roleStats.nliMatchNonMixed += 1;
      }
    }

    if (VERBOSE) {
      console.log(`\n## ${c.id} (${dt}ms | r:${bundle.timingsMs.router} n:${bundle.timingsMs.nli} q:${bundle.timingsMs.qa})`);
      console.log('  base lost:', bs.lostConfirmed, '-> ai notQuoted:', as.notQuotedAnywhere);
      console.log('  demotions:', bundle.demotions.map((d) => `${d.findingId}:${d.suggestedRole}(${d.score.toFixed(2)})`));
      console.log('  exclusions:', bundle.exclusions.map((e) => `${e.span.text.slice(0, 40)}(${e.score.toFixed(2)})`));
      console.log('  rescues:', bundle.rescues.map((r) => `${r.decision}:${r.span.text.slice(0, 40)}(req=${r.requirementScore.toFixed(2)},ctx=${r.contextScore.toFixed(2)})`));
      console.log('  conflicts:', bundle.conflicts.map((x) => `${x.decision}(${x.score.toFixed(2)}): "${x.spanA.text.slice(0, 28)}" vs "${x.spanB.text.slice(0, 28)}"`));
      console.log('  qa:', qaDiagnostics.filter((q) => q.nullMargin > -3 || q.accepted));
    }
  }

  console.log('\n[UNSEEN SETS 1 + 2 (14 requests — tuning benchmark)]');
  console.log('Baseline rules:', JSON.stringify({
    lostConfirmed: `${baseTot.lostConfirmed}/${baseTot.mustConfirm}`,
    notQuotedAnywhere: `${baseTot.notQuotedAnywhere}/${baseTot.mustConfirm}`,
    wrongConfirmed: `${baseTot.wrongConfirmed}/${baseTot.mustNotConfirm}`,
    missedExclusions: `${baseTot.notExcludedConfirmed}/${baseTot.mustExclude}`,
    groundingFailures: baseTot.groundingFailures,
  }));
  console.log('Rules + AI:    ', JSON.stringify({
    lostConfirmed: `${aiTot.lostConfirmed}/${aiTot.mustConfirm}`,
    notQuotedAnywhere: `${aiTot.notQuotedAnywhere}/${aiTot.mustConfirm}`,
    wrongConfirmed: `${aiTot.wrongConfirmed}/${aiTot.mustNotConfirm}`,
    aiConfirmedViolations: aiTot.aiConfirmed,
    missedExclusionsAfterFlagging: `${aiTot.notExcludedOrFlagged}/${aiTot.mustExclude}`,
    aiFindings: aiTot.aiFindings,
    conflictsFlagged: aiTot.conflicts,
    groundingFailures: aiTot.groundingFailures,
    latency: summarizeLatencies(aiTot.latenciesMs),
  }));

  const nonMixedTotal = roleStats.total - roleStats.mixedTotal;
  console.log('\n[GOLD CLAUSES (ml/gold/clauses.jsonl)]');
  console.log(JSON.stringify({
    stage1RouteTop1: `${roleStats.routeTop1Hit}/${roleStats.routeTotalWithDecision} (${((100 * roleStats.routeTop1Hit) / Math.max(1, roleStats.routeTotalWithDecision)).toFixed(1)}%)`,
    stage2NliNonMixed: `${roleStats.nliMatchNonMixed}/${nonMixedTotal} (${((100 * roleStats.nliMatchNonMixed) / Math.max(1, nonMixedTotal)).toFixed(1)}%)`,
    stage2NliMixed: `${roleStats.nliMatchMixed}/${roleStats.mixedTotal}`,
    confusion: roleStats.confusion,
  }, null, 2));

  // ---- 2. Score dev-adversarial.json ----
  const devAdv = JSON.parse(readFileSync(resolve(root, 'gates/neural-ensemble/dev-adversarial.json'), 'utf8'));
  let qaExpectedHits = 0;
  let qaExpectedTotal = 0;
  let qaNegativeFalsePositives = 0;
  let conflictHits = 0;
  let conflictTotal = 0;
  let conflictFalsePositives = 0;
  let missedExclHits = 0;
  let missedExclTotal = 0;
  let rescueHits = 0;
  let rescueTotal = 0;
  let advAiConfirmed = 0;
  const advLatencies = [];

  console.log('\n[DEV ADVERSARIAL (10 synthetic rules-breaker requests)]');
  for (const c of devAdv) {
    const baseReview = analyze(c.text, { now: NOW });
    const t0 = performance.now();
    const { review: aiReview, bundle, qaDiagnostics } = await pipeline.enhance(baseReview);
    const dt = Math.round(performance.now() - t0);
    advLatencies.push(dt);
    measureMem(peak);

    advAiConfirmed += aiReview.findings.filter((f) => f.source === 'ai' && f.label === 'confirmed').length;

    // Check expected Missing slots filled by AI
    for (const [dec, substr] of Object.entries(c.expectedMissingSlotsFilled ?? {})) {
      qaExpectedTotal += 1;
      const hit = aiReview.findings.some(
        (f) => f.decision === dec && f.kind !== 'missing' && f.spans.some((s) => s.text.toLowerCase().includes(substr.toLowerCase())),
      );
      if (hit) qaExpectedHits += 1;
    }

    // Check negative controls (AI must not fill a slot that Stage 0 left Missing, and must never confirm!)
    for (const dec of c.mustStayMissing ?? []) {
      const baseStatus = baseReview.decisions.find((d) => d.key === dec)?.label;
      const aiStatus = aiReview.decisions.find((d) => d.key === dec)?.label;
      if (baseStatus === 'missing' && aiStatus !== 'missing') qaNegativeFalsePositives += 1;
    }

    // Check conflicts
    const aiConflicts = aiReview.findings.filter((f) => f.kind === 'conflict' && !f.dismissed).length;
    if ((c.expectedConflicts ?? 0) > 0) {
      conflictTotal += 1;
      if (aiConflicts >= c.expectedConflicts) conflictHits += 1;
    } else if (aiConflicts > 0) {
      conflictFalsePositives += 1;
    }

    // Check missed exclusions
    const allExclText = aiReview.findings
      .filter((f) => f.kind === 'exclusion' && !f.dismissed)
      .map((f) => f.spans.map((s) => s.text).join(' '))
      .join(' ')
      .toLowerCase();
    for (const phrase of c.expectedMissedExclusions ?? []) {
      missedExclTotal += 1;
      if (allExclText.includes(phrase.toLowerCase())) missedExclHits += 1;
    }

    // Check uncovered rescues
    const allQuotedText = aiReview.findings
      .filter((f) => f.kind !== 'missing' && !f.dismissed)
      .map((f) => f.spans.map((s) => s.text).join(' '))
      .join(' ')
      .toLowerCase();
    for (const phrase of c.expectedUncoveredRescues ?? []) {
      rescueTotal += 1;
      if (allQuotedText.includes(phrase.toLowerCase())) rescueHits += 1;
    }

    if (VERBOSE) {
      console.log(`  ${c.id} (${dt}ms): conflicts=${aiConflicts} excl=${bundle.exclusions.length} rescues=${bundle.rescues.length} qa=${bundle.extractions.map((e) => `${e.decision}:"${e.span.text}"`).join(',')}`);
      console.log('    qaDiag:', qaDiagnostics.map((d) => `${d.decision}:"${d.rawAnswer}"(m=${d.nullMargin},s=${d.score})`).join(' | '));
    }
  }

  console.log(JSON.stringify({
    qaMissingSlotRecall: `${qaExpectedHits}/${qaExpectedTotal}`,
    qaNegativeControlFalsePositives: qaNegativeFalsePositives,
    conflictRecall: `${conflictHits}/${conflictTotal}`,
    conflictFalsePositives,
    missedExclusionRecall: `${missedExclHits}/${missedExclTotal}`,
    uncoveredRescueRecall: `${rescueHits}/${rescueTotal}`,
    aiConfirmedViolations: advAiConfirmed,
    latency: summarizeLatencies(advLatencies),
    peakRssMB: mb(peak.rss),
    deltaRssMB: mb(peak.rss - baseRss),
    peakHeapMB: mb(peak.heapUsed),
  }, null, 2));

  await pipeline.dispose();
} finally {
  await server.close();
}
