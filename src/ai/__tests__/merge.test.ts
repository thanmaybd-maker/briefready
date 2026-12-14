import { describe, expect, it } from 'vitest';
import { analyze, applyFindingChanges, briefMarkdown, createDraft, MAX_QUESTIONS } from '../../engine/index';
import type { Review } from '../../engine/types';
import { assertAiSafetyInvariants, mergeNeuralIntoReview } from '../merge';
import { isExclusionReasonClause, isNonActionableForRescue } from '../stage2-nli';
import type { NeuralBundle } from '../types';

const NOW = new Date('2026-12-05T12:00:00+05:30');

function emptyBundle(): NeuralBundle {
  return {
    routes: [],
    demotions: [],
    exclusions: [],
    rescues: [],
    conflicts: [],
    extractions: [],
    timingsMs: { router: 10, nli: 20, qa: 15, total: 45 },
    memoryProfile: 'compact',
  };
}

describe('src/ai/merge safety invariants & post-Set-3 fixes', () => {
  it('Rule 1: AI never creates a Confirmed finding and never raises confirmed readiness', () => {
    const text = 'We run a ceramics studio in Jaipur and need a website. Pocket limit is forty grand. Leave out email blasts.';
    const base = analyze(text, { now: NOW });

    const fortyStart = text.indexOf('forty grand');
    const exclStart = text.indexOf('Leave out email blasts');
    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: fortyStart, end: fortyStart + 'forty grand'.length, text: 'forty grand' },
          score: 0.99,
          nullMargin: 5.0,
          question: 'What is the budget?',
        },
      ],
      exclusions: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: exclStart, end: exclStart + 'Leave out email blasts'.length, text: 'Leave out email blasts' },
          score: 0.99,
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);

    expect(merged.findings.filter((f) => f.source === 'ai' && f.label === 'confirmed')).toHaveLength(0);
    expect(merged.readiness.confirmed).toBeLessThanOrEqual(base.readiness.confirmed);
    expect(merged.decisions.find((d) => d.key === 'budget')?.label).toBe('unclear');
    expect(merged.brief.find((b) => b.key === 'budget')?.value).toBeNull();
    expect(merged.grounding.ok).toBe(true);
  });

  it('Fix #1: Context demotions are OFF; only tentative demotions >= 0.94 demote Confirmed -> Unclear', () => {
    const text = 'Please keep it to four pages: home, albums, about, contact. We need a contact form. No online payments.';
    const base = analyze(text, { now: NOW });

    const confirmedPages = base.findings.filter((f) => f.decision === 'pages' && f.label === 'confirmed');
    const confirmedFeature = base.findings.find((f) => f.decision === 'features' && f.label === 'confirmed');
    const confirmedExclusion = base.findings.find((f) => f.kind === 'exclusion' && f.label === 'confirmed');
    expect(confirmedPages.length).toBeGreaterThan(0);
    expect(confirmedFeature).toBeDefined();
    expect(confirmedExclusion).toBeDefined();

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      demotions: [
        // Context demotion even at 0.99 MUST be ignored!
        ...confirmedPages.map((p) => ({
          findingId: p.id,
          suggestedRole: 'context' as const,
          score: 0.99,
          hypothesis: 'context',
        })),
        // Tentative demotion below 0.94 MUST be ignored!
        { findingId: confirmedFeature!.id, suggestedRole: 'tentative', score: 0.93, hypothesis: 'tentative' },
        // Explicit exclusion MUST NEVER be demoted!
        { findingId: confirmedExclusion!.id, suggestedRole: 'tentative', score: 0.99, hypothesis: 'tentative' },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    for (const p of confirmedPages) {
      expect(merged.findings.find((f) => f.id === p.id)?.label).toBe('confirmed');
    }
    expect(merged.findings.find((f) => f.id === confirmedFeature!.id)?.label).toBe('confirmed');
    expect(merged.findings.find((f) => f.id === confirmedExclusion!.id)?.label).toBe('confirmed');

    // Now test tentative demotion >= 0.94 -> demotes Confirmed feature to Unclear!
    const mergedDemoted = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      demotions: [{ findingId: confirmedFeature!.id, suggestedRole: 'tentative', score: 0.96, hypothesis: 'tentative' }],
    });
    expect(mergedDemoted.findings.find((f) => f.id === confirmedFeature!.id)?.label).toBe('unclear');
    expect(mergedDemoted.findings.find((f) => f.id === confirmedFeature!.id)?.kind).toBe('hedge');
    expect(mergedDemoted.grounding.ok).toBe(true);
  });

  it('Fix #2: Stage 3 QA accepts only budget/deadline with >= 2 words; drops hosting/acceptance and 1-word spans', () => {
    const text = 'We run a cloud kitchen in Rishikesh and need a website. My cousin Tanvi helps out. Budget cap is forty grand.';
    const base = analyze(text, { now: NOW });

    const cloudStart = text.indexOf('cloud');
    const tanviStart = text.indexOf('My cousin Tanvi');
    const grandStart = text.indexOf('grand');
    const fortyGrandStart = text.indexOf('forty grand');

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        // Non-budget/deadline slots MUST be dropped
        {
          decision: 'hosting',
          span: { doc: 'request', start: cloudStart, end: cloudStart + 5, text: 'cloud' },
          score: 0.95,
          nullMargin: 4.0,
          question: 'Where hosted?',
        },
        {
          decision: 'acceptance',
          span: { doc: 'request', start: tanviStart, end: tanviStart + 'My cousin Tanvi'.length, text: 'My cousin Tanvi' },
          score: 0.95,
          nullMargin: 4.0,
          question: 'Who signs off?',
        },
        // 1-word budget span MUST be dropped
        {
          decision: 'budget',
          span: { doc: 'request', start: grandStart, end: grandStart + 5, text: 'grand' },
          score: 0.95,
          nullMargin: 4.0,
          question: 'Budget?',
        },
        // 2-word budget span IS accepted as Unclear
        {
          decision: 'budget',
          span: { doc: 'request', start: fortyGrandStart, end: fortyGrandStart + 'forty grand'.length, text: 'forty grand' },
          score: 0.85,
          nullMargin: 2.0,
          question: 'Budget?',
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    const aiQa = merged.findings.filter((f) => f.id.startsWith('ai-qa-'));
    expect(aiQa).toHaveLength(1);
    expect(aiQa[0]?.decision).toBe('budget');
    expect(aiQa[0]?.label).toBe('unclear');
    expect(aiQa[0]?.spans[0]?.text).toBe('forty grand');
    expect(merged.decisions.find((d) => d.key === 'hosting')?.label).toBe('missing');
    expect(merged.decisions.find((d) => d.key === 'acceptance')?.label).toBe('missing');
  });

  it('Fix #3: AI conflicts are OFF for general pairs, allowed ONLY for explicit retractions naming the same thing', () => {
    const text =
      'Need a studio website. Also add a live chat widget. Actually scrap the live chat widget. We do not want online payment. Customers book a class.';
    const base = analyze(text, { now: NOW });

    const a1 = 'Also add a live chat widget';
    const b1 = 'Actually scrap the live chat widget';
    const a2 = 'We do not want online payment';
    const b2 = 'Customers book a class';

    const bundle: NeuralBundle = {
      ...emptyBundle(),
      conflicts: [
        // Clear retraction naming the same thing ("live chat") -> ACCEPTED
        {
          decision: 'features',
          spanA: { doc: 'request', start: text.indexOf(a1), end: text.indexOf(a1) + a1.length, text: a1 },
          spanB: { doc: 'request', start: text.indexOf(b1), end: text.indexOf(b1) + b1.length, text: b1 },
          score: 0.97,
          summary: 'Retracted live chat',
        },
        // Non-retraction pair -> REJECTED while enableGeneralConflicts is false
        {
          decision: 'integrations',
          spanA: { doc: 'request', start: text.indexOf(a2), end: text.indexOf(a2) + a2.length, text: a2 },
          spanB: { doc: 'request', start: text.indexOf(b2), end: text.indexOf(b2) + b2.length, text: b2 },
          score: 0.99,
          summary: 'Spurious conflict',
        },
      ],
    };

    const merged = mergeNeuralIntoReview(base, bundle);
    const aiConflicts = merged.findings.filter((f) => f.kind === 'conflict' && f.source === 'ai');
    expect(aiConflicts).toHaveLength(1);
    expect(aiConflicts[0]?.label).toBe('unclear');
    expect(aiConflicts[0]?.spans.map((s) => s.text)).toEqual([a1, b1]);
    expect(merged.grounding.ok).toBe(true);
  });

  it('Fix #4: Rejects rescues for greetings, contraction self-intros, filler, and clauses under 4 words', () => {
    expect(isNonActionableForRescue("I'm a wedding photographer in Jaipur", 0)).toBe(true);
    expect(isNonActionableForRescue('you know what I mean', 2)).toBe(true);
    expect(isNonActionableForRescue('Hi there team', 0)).toBe(true);
    expect(isNonActionableForRescue('Keep it clean', 1)).toBe(true);
    expect(isNonActionableForRescue('Work must be completed within 120 days of the purchase order', 3)).toBe(false);

    const text = "I'm a wedding photographer in Jaipur. Keep it clean. You know what I mean.";
    const base = analyze(text, { now: NOW });

    const s0 = "I'm a wedding photographer in Jaipur";
    const s1 = 'Keep it clean';
    const s2 = 'You know what I mean';

    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      rescues: [
        { clauseIndex: 0, span: { doc: 'request', start: 0, end: s0.length, text: s0 }, decision: 'features', requirementScore: 0.95, contextScore: 0.05, routeScore: 0.5 },
        { clauseIndex: 1, span: { doc: 'request', start: text.indexOf(s1), end: text.indexOf(s1) + s1.length, text: s1 }, decision: 'features', requirementScore: 0.95, contextScore: 0.05, routeScore: 0.5 },
        { clauseIndex: 2, span: { doc: 'request', start: text.indexOf(s2), end: text.indexOf(s2) + s2.length, text: s2 }, decision: 'features', requirementScore: 0.95, contextScore: 0.05, routeScore: 0.5 },
      ],
    });
    expect(merged.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
  });

  it('Fix #5: Does not flag a reason clause following an exclusion as a separate exclusion', () => {
    expect(isExclusionReasonClause("we can't staff it", true)).toBe(true);
    expect(isExclusionReasonClause("I won't keep it updated", true)).toBe(true);
    expect(isExclusionReasonClause("Don't touch the annual reports section", false)).toBe(false);
    expect(isExclusionReasonClause('Integration with the existing ERP is not within the present scope', true)).toBe(false);

    const text = "No live chat in this version. We can't staff it. No blog please. I won't keep it updated.";
    const base = analyze(text, { now: NOW });
    const r1 = "We can't staff it";
    const r2 = "I won't keep it updated";

    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      exclusions: [
        { clauseIndex: 1, span: { doc: 'request', start: text.indexOf(r1), end: text.indexOf(r1) + r1.length, text: r1 }, score: 0.98 },
        { clauseIndex: 3, span: { doc: 'request', start: text.indexOf(r2), end: text.indexOf(r2) + r2.length, text: r2 }, score: 0.98 },
      ],
    });
    expect(merged.findings.filter((f) => f.source === 'ai' && f.kind === 'exclusion')).toHaveLength(0);
  });

  it('Fix #6: Ranks AI findings strictly below rules P0 and rules Unclear findings in the question list', () => {
    // Rules has: P0 Missing (deadline, pages, features, budget) + P1 Unclear (assets: "modern look")
    const text = 'We need a website with a modern look. Leave out annual reports.';
    const base = analyze(text, { now: NOW });
    const exclText = 'Leave out annual reports';

    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      exclusions: [
        { clauseIndex: 1, span: { doc: 'request', start: text.indexOf(exclText), end: text.indexOf(exclText) + exclText.length, text: exclText }, score: 0.95 },
      ],
    });

    const qDecisions = merged.questions.map((q) => q.decision);
    const assetsIdx = qDecisions.indexOf('assets'); // Rules Unclear (P1)
    const budgetIdx = qDecisions.indexOf('budget'); // Rules P0 Missing
    const exclIdx = qDecisions.indexOf('exclusions'); // AI-only Unclear (P2)

    expect(budgetIdx).toBeGreaterThanOrEqual(0);
    expect(assetsIdx).toBeGreaterThanOrEqual(0);
    if (exclIdx >= 0) {
      expect(exclIdx).toBeGreaterThan(budgetIdx);
      expect(exclIdx).toBeGreaterThan(assetsIdx);
    }
    expect(merged.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });

  it('Fix #7: mergeNeuralIntoReview rejects an already-merged AI review (incl. user-confirmed AI findings) and works cleanly from fresh Stage 0', () => {
    const text = 'We run a ceramics studio and need a website. Pocket limit is forty grand.';
    const freshStage0 = analyze(text, { now: NOW });
    const fortyStart = text.indexOf('forty grand');
    const bundle: NeuralBundle = {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: fortyStart, end: fortyStart + 'forty grand'.length, text: 'forty grand' },
          score: 0.9,
          nullMargin: 3.0,
          question: 'What is the budget?',
        },
      ],
    };

    const merged = mergeNeuralIntoReview(freshStage0, bundle);
    const aiFinding = merged.findings.find((f) => f.source === 'ai')!;
    expect(aiFinding).toBeDefined();

    // User confirms the AI finding via engine applyFindingChanges — works cleanly!
    const afterUserConfirm = applyFindingChanges(merged, [{ id: aiFinding.id, userConfirmed: true }]);
    expect(afterUserConfirm.decisions.find((d) => d.key === 'budget')?.label).toBe('confirmed');

    // Re-running mergeNeuralIntoReview on an AI review MUST throw a crisp fresh-base contract error.
    expect(() => mergeNeuralIntoReview(afterUserConfirm, bundle)).toThrow(/fresh Stage 0/i);
    expect(() => mergeNeuralIntoReview(merged, bundle)).toThrow(/fresh Stage 0/i);

    // Re-running from a fresh Stage 0 analyze() succeeds with zero crash.
    const reRun = mergeNeuralIntoReview(analyze(text, { now: NOW }), bundle);
    expect(reRun.grounding.ok).toBe(true);
  });

  it('Rule 3 & 4: drops ungrounded spans and never extracts/rescues from Stage 0 context or tentative clauses', () => {
    const text = 'We need a 60 second video. Our current site cost 50,000 rupees last year, mentioned for reference only. Maybe later we can add subtitles.';
    const base = analyze(text, { now: NOW });

    const refStart = text.indexOf('50,000 rupees');
    const tentStart = text.indexOf('Maybe later we can add subtitles');
    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: 0, end: 8, text: '50,000!!' }, // invalid span
          score: 0.99,
          nullMargin: 4.0,
          question: 'Budget?',
        },
        {
          decision: 'budget',
          span: { doc: 'request', start: refStart, end: refStart + '50,000 rupees'.length, text: '50,000 rupees' },
          score: 0.95,
          nullMargin: 3.0,
          question: 'Budget?',
        },
      ],
      rescues: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: tentStart, end: tentStart + 'Maybe later we can add subtitles'.length, text: 'Maybe later we can add subtitles' },
          decision: 'features',
          requirementScore: 0.99,
          contextScore: 0.01,
          routeScore: 0.8,
        },
      ],
    });

    expect(merged.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(merged.grounding.ok).toBe(true);
  });

  it('assertAiSafetyInvariants throws immediately if an AI-confirmed finding is ever constructed', () => {
    const base = analyze('We need a website.', { now: NOW });
    const illegal: Review = {
      ...base,
      findings: [
        ...base.findings,
        {
          id: 'ai-illegal',
          decision: 'budget',
          kind: 'item',
          label: 'confirmed',
          value: '50k',
          spans: [{ doc: 'request', start: 0, end: 2, text: 'We' }],
          reason: 'illegal',
          source: 'ai',
        },
      ],
    };
    expect(() => assertAiSafetyInvariants(base, illegal)).toThrow(/AI safety violation/);
  });

  it('P1 gate: confirming an AI budget or exclusion produces clean brief/checklist/Markdown values without "Possible ..." wrapper', () => {
    const text = 'Build a modern website for our studio. Pocket limit is forty grand. Please refrain from touching the legacy payroll export.';
    const base = analyze(text, { now: NOW });
    const bIdx = text.indexOf('forty grand');
    const exclPhrase = 'Please refrain from touching the legacy payroll export';
    const eIdx = text.indexOf(exclPhrase);

    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      exclusions: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: eIdx, end: eIdx + exclPhrase.length, text: exclPhrase },
          score: 0.96,
        },
      ],
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: bIdx, end: bIdx + 11, text: 'forty grand' },
          score: 0.9,
          nullMargin: 2.5,
          question: 'What is the budget?',
        },
      ],
    });

    const aiEx = merged.findings.find((f) => f.id.startsWith('ai-exclusion'))!;
    const aiQa = merged.findings.find((f) => f.id.startsWith('ai-qa-budget'))!;
    expect(aiEx).toBeDefined();
    expect(aiQa).toBeDefined();

    const afterConfirm = applyFindingChanges(merged, [
      { id: aiEx.id, userConfirmed: true },
      { id: aiQa.id, userConfirmed: true },
    ]);
    const draft = createDraft(afterConfirm);
    const budgetVal = draft.fields.find((f) => f.key === 'budget')?.value ?? '';
    const exclRow = draft.checklist.find((c) => c.kind === 'exclusion')?.text ?? '';
    const md = briefMarkdown(draft, afterConfirm);

    expect(budgetVal).not.toMatch(/Possible budget/i);
    expect(budgetVal).toContain('forty grand');
    expect(exclRow).not.toMatch(/Possible exclusion/i);
    expect(exclRow).toContain(exclPhrase);
    expect(md).not.toMatch(/Possible (?:budget|exclusion)/i);
  });

  it('P1 gate: applyFindingChanges preserves rules-first question ranking when AI findings are present', () => {
    // Rules has: P0 Missing (deadline, pages, features, budget) + P1 Unclear (assets: "modern", order 9).
    // AI adds: P1 Unclear (content, order 6 — lower decision order than assets, MUST still rank BELOW Rules Unclear assets!).
    const text = 'Build a modern website. Our intern handles the newsletter writing.';
    const base = analyze(text, { now: NOW });
    const cText = 'Our intern handles the newsletter writing';
    const cStart = text.indexOf(cText);

    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      rescues: [
        {
          clauseIndex: 1,
          span: { doc: 'request', start: cStart, end: cStart + cText.length, text: cText },
          decision: 'content',
          requirementScore: 0.9,
          contextScore: 0.05,
          routeScore: 0.7,
        },
      ],
    });

    const beforeKeys = merged.questions.map((q) => q.decision);
    expect(beforeKeys.indexOf('assets')).toBeGreaterThanOrEqual(0);
    expect(beforeKeys.indexOf('content')).toBeGreaterThan(beforeKeys.indexOf('assets'));

    // Now confirm or dismiss any unrelated finding via applyFindingChanges -> rules-first order MUST hold!
    const deliverableFinding = merged.findings.find((f) => f.decision === 'deliverable' && f.label === 'confirmed')!;
    const afterChange = applyFindingChanges(merged, [{ id: deliverableFinding.id, dismissed: false }]);
    const afterKeys = afterChange.questions.map((q) => q.decision);
    expect(afterKeys.indexOf('assets')).toBeGreaterThanOrEqual(0);
    expect(afterKeys.indexOf('content')).toBeGreaterThan(afterKeys.indexOf('assets'));
  });

  it('P1 gate: Stage 3 QA accepts single-word numeric/currency budget spans (e.g. "₹50,000") while still rejecting plain words ("grand")', () => {
    const text = 'We run a studio and need a website. Cap is ₹50,000 and nothing grand.';
    const base = analyze('We run a studio and need a website. Cap is fifty and nothing grand.', { now: NOW });
    // Synthetic base where budget is still missing, testing merge guard directly on single-word numeric token
    const textNum = 'We run a studio and need a website. Pocket is 50k and nothing grand.';
    const baseNum = analyze(textNum, { now: NOW });
    expect(baseNum.decisions.find((d) => d.key === 'budget')?.label).toBe('missing');

    const kStart = textNum.indexOf('50k');
    const gStart = textNum.indexOf('grand');
    const merged = mergeNeuralIntoReview(baseNum, {
      ...emptyBundle(),
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start: gStart, end: gStart + 5, text: 'grand' },
          score: 0.95,
          nullMargin: 4.0,
          question: 'Budget?',
        },
        {
          decision: 'budget',
          span: { doc: 'request', start: kStart, end: kStart + 3, text: '50k' },
          score: 0.9,
          nullMargin: 3.0,
          question: 'Budget?',
        },
      ],
    });
    void text;
    void base;
    const qa = merged.findings.filter((f) => f.id.startsWith('ai-qa-budget'));
    expect(qa).toHaveLength(1);
    expect(qa[0]?.spans[0]?.text).toBe('50k');
  });

  it('P1 gate: Stage 1 re-routing never crashes by implicitly promoting a decision from Unclear to Confirmed', () => {
    const text = 'A booking website. No SMS. PDF only.';
    const base = analyze(text, { now: NOW });
    expect(base.decisions.find((d) => d.key === 'features')?.label).toBe('unclear');
    const pdfStart = text.indexOf('PDF only');

    // Stage 1 tries to re-route "PDF only" from features -> platform (missing).
    // Moving it off features would promote features from unclear -> confirmed, so merge MUST block the move.
    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      routes: [
        {
          clauseIndex: 2,
          clauseText: 'PDF only',
          span: { doc: 'request', start: pdfStart, end: pdfStart + 'PDF only'.length, text: 'PDF only' },
          decision: 'platform',
          score: 0.72,
          margin: 0.25,
          anchorLabel: 'platform, software tool, or OS target',
        },
      ],
    });
    expect(merged.readiness.confirmed).toBeLessThanOrEqual(base.readiness.confirmed);
    expect(merged.decisions.find((d) => d.key === 'features')?.label).toBe('unclear');
    expect(merged.grounding.ok).toBe(true);
  });

  it('P0 regression: Stage 1 re-routing blocks indirect promotion even when an abstained rescue sits on the old decision', () => {
    const text = 'A booking website. PDF only. Members reserve up to three tools at once.';
    const base = analyze(text, { now: NOW });
    expect(base.decisions.find((d) => d.key === 'features')?.label).toBe('unclear');
    const pdfStart = text.indexOf('PDF only');
    const toolsText = 'Members reserve up to three tools at once';
    const toolsStart = text.indexOf(toolsText);

    // Step 5 adds an abstained rescue whose fallback decision is `features`.
    // Step 6 then tries to re-route Stage 0 review "PDF only" off `features` -> `platform`.
    // Because the abstained rescue does NOT keep `features` unclear in build.ts, moving "PDF only"
    // would promote `features` to confirmed — merge MUST block the move instead of crashing.
    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      rescues: [
        {
          clauseIndex: 2,
          span: { doc: 'request', start: toolsStart, end: toolsStart + toolsText.length, text: toolsText },
          decision: 'features',
          requirementScore: 0.9,
          contextScore: 0.05,
          routeScore: 0.35,
          abstainedCategory: true,
          candidateDecisions: ['features', 'pages'],
        },
      ],
      routes: [
        {
          clauseIndex: 1,
          clauseText: 'PDF only',
          span: { doc: 'request', start: pdfStart, end: pdfStart + 'PDF only'.length, text: 'PDF only' },
          decision: 'platform',
          score: 0.72,
          margin: 0.25,
          anchorLabel: 'platform, software tool, or OS target',
        },
      ],
    });

    expect(merged.readiness.confirmed).toBeLessThanOrEqual(base.readiness.confirmed);
    expect(merged.decisions.find((d) => d.key === 'features')?.label).toBe('unclear');
    expect(merged.grounding.ok).toBe(true);
  });

  it('P0 regression: Stage 1 re-routing blocks indirect promotion even when a soft vague deadline finding sits alongside a confirmed date', () => {
    const text = 'Build a website ASAP. Launch by 12 March 2027. Our usual handover timing must be followed.';
    const base = analyze(text, { now: NOW });
    const handoverText = 'Our usual handover timing must be followed';
    const handoverStart = text.indexOf(handoverText);

    // Construct a fresh Stage 0 base review where `deadline` holds:
    //   1) confirmed item "12 March 2027"
    //   2) soft vague finding "ASAP" (which build.ts ignores when a confirmed date item exists)
    //   3) a Stage 0 generic review finding currently on `deadline`
    // Moving (3) off `deadline` onto `acceptance` (missing) would promote `deadline` -> confirmed.
    const reviewOnDeadline: Review = {
      ...base,
      findings: base.findings.map((f) =>
        f.kind === 'review' ? { ...f, decision: 'deadline' as const } : f,
      ),
      decisions: base.decisions.map((d) =>
        d.key === 'deadline' ? { ...d, label: 'unclear' as const } : d,
      ),
      readiness: { confirmed: base.readiness.confirmed - 1, total: base.readiness.total },
    };

    const merged = mergeNeuralIntoReview(reviewOnDeadline, {
      ...emptyBundle(),
      routes: [
        {
          clauseIndex: 2,
          clauseText: handoverText,
          span: { doc: 'request', start: handoverStart, end: handoverStart + handoverText.length, text: handoverText },
          decision: 'acceptance',
          score: 0.78,
          margin: 0.3,
          anchorLabel: 'acceptance criteria or sign-off',
        },
      ],
    });

    expect(merged.readiness.confirmed).toBeLessThanOrEqual(reviewOnDeadline.readiness.confirmed);
    expect(merged.decisions.find((d) => d.key === 'deadline')?.label).toBe('unclear');
    expect(merged.grounding.ok).toBe(true);
  });
});
