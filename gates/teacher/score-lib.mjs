// Shared scoring for test sets in the blind-set format: { id, text, mustConfirm[], mustNotConfirm[], mustExclude[] }.
// The logic matches gates/engine-repair/score-unseen.mjs exactly, so numbers from both scripts compare.
// Matching is literal: a correct but normalised value counts as lost. That makes "lost" an upper bound.

export const SCORE_NOW = new Date('2026-12-05T12:00:00+05:30');

export function scoreCase(analyze, c) {
  const r = analyze(c.text, { now: SCORE_NOW });
  const confirmed = [...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''), ...r.checklist.filter((x) => !x.open && x.kind !== 'exclusion').map((x) => x.text)].join(' || ').toLowerCase();
  const excluded = r.findings.filter((f) => f.kind === 'exclusion' && f.label === 'confirmed').map((f) => f.spans.map((s) => s.text).join(' ')).join(' || ').toLowerCase();
  const quoted = r.findings.map((f) => f.spans.map((s) => s.text).join(' ')).join(' || ').toLowerCase();
  const target = (p) => p.toLowerCase().replace(/^(?:no|don't want|do not include any|please do not include any|don't add any|without)\s+/, '');
  return {
    id: c.id,
    lost: c.mustConfirm.filter((p) => !confirmed.includes(p.toLowerCase())),
    wronglyConfirmed: c.mustNotConfirm.filter((p) => confirmed.includes(p.toLowerCase())),
    notExcluded: c.mustExclude.filter((p) => target(p).split(/\s+or\s+/).some((part) => !excluded.includes(part.replace(/^(?:any|the)\s+/, '')))),
    notQuotedAnywhere: c.mustConfirm.filter((p) => !quoted.includes(p.toLowerCase())),
    groundingOk: r.grounding.ok,
    readiness: r.readiness.confirmed,
    findings: r.findings.filter((f) => f.kind !== 'missing').map((f) => ({ label: f.label, kind: f.kind, decision: f.decision, value: f.value, quote: f.spans.map((s) => s.text).join(' … ') })),
  };
}

export function totals(cases, results) {
  const sum = (k) => results.reduce((n, r) => n + r[k].length, 0);
  return {
    cases: cases.length,
    mustConfirm: cases.reduce((n, c) => n + c.mustConfirm.length, 0), lost: sum('lost'),
    mustNotConfirm: cases.reduce((n, c) => n + c.mustNotConfirm.length, 0), wronglyConfirmed: sum('wronglyConfirmed'),
    mustExclude: cases.reduce((n, c) => n + c.mustExclude.length, 0), notExcluded: sum('notExcluded'),
    notQuotedAnywhere: sum('notQuotedAnywhere'),
    groundingFailures: results.filter((r) => !r.groundingOk).length,
  };
}

/** Keeps only phrases that occur in their request character for character; drops cases left with nothing to check. */
export function validateCases(raw) {
  const kept = [];
  let droppedPhrases = 0;
  for (const [i, c] of raw.entries()) {
    if (!c || typeof c.text !== 'string' || !c.text.trim()) continue;
    const clean = (list) => (Array.isArray(list) ? list : []).filter((p) => {
      const ok = typeof p === 'string' && p.trim().length >= 3 && c.text.includes(p);
      if (!ok) droppedPhrases++;
      return ok;
    });
    const out = { id: typeof c.id === 'string' && c.id ? c.id : `T${i + 1}`, text: c.text, mustConfirm: clean(c.mustConfirm), mustNotConfirm: clean(c.mustNotConfirm), mustExclude: clean(c.mustExclude) };
    if (out.mustConfirm.length + out.mustNotConfirm.length + out.mustExclude.length > 0) kept.push(out);
  }
  return { cases: kept, droppedPhrases };
}
