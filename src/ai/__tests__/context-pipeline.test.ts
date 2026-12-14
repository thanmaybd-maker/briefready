import { afterAll, describe, expect, it } from 'vitest';
import { analyze, MAX_QUESTIONS } from '../../engine/index';
import type { ClauseContext, ClauseReading, Finding, SourceSpan } from '../../engine/types';
import { assertAiSafetyInvariants, mergeNeuralIntoReview, mergeNeuralIntoReviewWithTrace } from '../merge';
import { NeuralEnsemblePipeline } from '../pipeline';
import {
  buildContextualModelInput,
  isBillingTermsClause,
  isNonProjectMoneyClause,
  MAX_CONTEXT_CHARS,
  rankDecisionCandidates,
  resolveCleanSpan,
  routeIncompatibility,
} from '../stage1-router';
import {
  clearsNeutral,
  conflictPairBlockReason,
  findUncoveredQualifier,
  isAlreadySettledDeliverableClause,
  isDescriptiveBackgroundClause,
  isExclusionReasonClause,
  isReferentRetraction,
  passesCalibratedThreeWay,
  resolveRescueDecision,
  threeWaySoftmax,
} from '../stage2-nli';
import { DEFAULT_NEURAL_CONFIG, type NeuralBundle } from '../types';
import { REAL_MODELS } from './real-models';

const NOW = new Date('2026-12-06T10:00:00Z');
const LABELS = { contradiction: 0, entailment: 1, neutral: 2 };

function span(request: string, text: string, from = 0): SourceSpan {
  const start = request.indexOf(text, from);
  if (start < 0) throw new Error(`"${text}" not in request`);
  return { doc: 'request', start, end: start + text.length, text };
}

function ctxFor(request: string, clauseText: string, extra: Partial<ClauseContext> = {}): ClauseContext {
  const s = span(request, clauseText);
  return {
    clauseIndex: 0,
    rawSpan: s,
    cleanSpan: s,
    sentenceSpan: s,
    turnIndex: 0,
    phaseCue: 'unknown',
    scopeCues: [],
    needsContext: false,
    ...extra,
  };
}

function emptyBundle(): NeuralBundle {
  return {
    routes: [],
    demotions: [],
    exclusions: [],
    rescues: [],
    conflicts: [],
    extractions: [],
    timingsMs: { router: 0, nli: 0, qa: 0, total: 0 },
    memoryProfile: 'compact',
  };
}

describe('Deliverable 1: shared ClauseContext model inputs', () => {
  it('defaults to the clean target span alone so a neighbour cannot donate facts', () => {
    const req = 'The photographer will supply the images. Launch on 2 June.';
    const ctx = ctxFor(req, 'Launch on 2 June', {
      antecedentSpan: span(req, 'The photographer will supply the images'),
      needsContext: false,
    });
    expect(buildContextualModelInput(ctx)).toBe('Launch on 2 June');
  });

  it('adds one bounded antecedent only when the clause needs context, without moving the quote span', () => {
    const req = 'The photographer will supply the images. They are due on 16 May.';
    const ctx = ctxFor(req, 'They are due on 16 May', {
      needsContext: true,
      antecedentSpan: span(req, 'The photographer will supply the images'),
    });
    const input = buildContextualModelInput(ctx);
    expect(input).toBe('[Context: The photographer will supply the images] They are due on 16 May');
    expect(ctx.cleanSpan.text).toBe('They are due on 16 May');
    expect(req.slice(ctx.cleanSpan.start, ctx.cleanSpan.end)).toBe(ctx.cleanSpan.text);
  });

  it('caps a long antecedent on a word boundary', () => {
    const long = `The archive ${'contains many historic annual reports and '.repeat(10)}photos`;
    const req = `${long}. Keep its layout.`;
    const ctx = ctxFor(req, 'Keep its layout', { needsContext: true, antecedentSpan: span(req, long) });
    const input = buildContextualModelInput(ctx);
    const contextPart = /^\[Context: (.*)\] Keep its layout$/.exec(input)?.[1] ?? '';
    expect(contextPart.length).toBeGreaterThan(0);
    expect(contextPart.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
    expect(long.startsWith(contextPart)).toBe(true);
    expect(long[contextPart.length]).toBe(' ');
  });

  it('uses the engine cleanSpan (speaker stripped, field label kept) instead of re-stripping', () => {
    const req = 'Rina: Budget: 60,000 rupees.';
    const clause: ClauseReading = { start: 0, end: req.length - 1, text: req.slice(0, -1), role: 'request' };
    const clean = span(req, 'Budget: 60,000 rupees');
    const ctx: ClauseContext = { ...ctxFor(req, 'Budget: 60,000 rupees'), rawSpan: { doc: 'request', start: 0, end: clause.end, text: clause.text }, cleanSpan: clean, speakerName: 'Rina', fieldLabel: 'Budget' };
    const resolved = resolveCleanSpan(clause, 0, [{ doc: 'request', start: 0, end: 6, text: 'Rina: ' }], [ctx]);
    expect(resolved).toEqual(clean);
    // Fallback without contexts still strips the speaker and keeps the label.
    const fallback = resolveCleanSpan(clause, 0, [{ doc: 'request', start: 0, end: 6, text: 'Rina: ' }], undefined);
    expect(fallback.text).toBe('Budget: 60,000 rupees');
  });

  it('ignores a context whose clean span does not sit inside the clause', () => {
    const req = 'Need a site. Launch on 2 June.';
    const clause: ClauseReading = { start: 13, end: 29, text: 'Launch on 2 June', role: 'request' };
    const bad = ctxFor(req, 'Need a site');
    const resolved = resolveCleanSpan(clause, 0, [], [bad]);
    expect(resolved.text).toBe('Launch on 2 June');
  });

  it('never routes turnover / revenue / rent / salary / profit clauses to budget', () => {
    for (const [text, label] of [
      ['Turnover: 60,000 rupees', 'Turnover'],
      ['Revenue: 9 lakh a year', 'Revenue'],
      ['Our monthly rent is 40,000 rupees', undefined],
      ['Salary: 30,000 rupees', 'Salary'],
      ['Profit last year was 2 lakh', undefined],
    ] as const) {
      expect(isNonProjectMoneyClause(text, label)).toBe(true);
      expect(routeIncompatibility('budget', text, label)).toBe('non_project_money');
    }
    expect(isNonProjectMoneyClause('Budget: 60,000 rupees', 'Budget')).toBe(false);
    expect(routeIncompatibility('budget', 'Budget: 60,000 rupees', 'Budget')).toBeNull();
  });

  it('recognises contract billing terms but not user-facing checkout', () => {
    expect(isBillingTermsClause('Payment: half on signing', 'Payment')).toBe(true);
    expect(isBillingTermsClause('Payment shall be made quarterly')).toBe(true);
    expect(isBillingTermsClause('50% advance before work starts')).toBe(true);
    expect(isBillingTermsClause('Customers pay online at checkout')).toBe(false);
    expect(routeIncompatibility('acceptance', 'Payment: half on signing', 'Payment')).toBe('billing_terms');
    expect(routeIncompatibility('features', 'Payment shall be made quarterly')).toBe('billing_terms');
    expect(routeIncompatibility('features', 'Customers pay online at checkout')).toBeNull();
  });
});

describe('Deliverable 2: top-2 routing and category abstention', () => {
  const thresholds = { minScore: DEFAULT_NEURAL_CONFIG.routerMinScore, minMargin: DEFAULT_NEURAL_CONFIG.routerMinMargin };

  it('records top-2 decisions, margin and abstains on a low margin', () => {
    const route = rankDecisionCandidates(
      [
        { decision: 'features', score: 0.51, label: 'f' },
        { decision: 'pages', score: 0.49, label: 'p' },
        { decision: 'budget', score: 0.2, label: 'b' },
      ],
      'Members browse drills and saws',
      undefined,
      thresholds,
    );
    expect(route.decision).toBe('features');
    expect(route.secondDecision).toBe('pages');
    expect(route.secondScore).toBeCloseTo(0.49);
    expect(route.margin).toBeCloseTo(0.02);
    expect(route.abstained).toBe(true);
  });

  it('drops budget from the candidates of a turnover clause', () => {
    const route = rankDecisionCandidates(
      [
        { decision: 'budget', score: 0.7, label: 'b' },
        { decision: 'content', score: 0.3, label: 'c' },
        { decision: 'features', score: 0.25, label: 'f' },
      ],
      'Turnover: 60,000 rupees',
      'Turnover',
      thresholds,
    );
    expect(route.decision).not.toBe('budget');
    expect(route.secondDecision).not.toBe('budget');
  });

  it('abstains on platform for a bare "PDF only" and on billing terms', () => {
    const pdf = rankDecisionCandidates(
      [
        { decision: 'platform', score: 0.7, label: 'p' },
        { decision: 'features', score: 0.4, label: 'f' },
      ],
      'PDF only',
      undefined,
      thresholds,
    );
    expect(pdf.abstained).toBe(true);
    expect(pdf.abstainReason).toBe('bare_format_qualifier');

    const billing = rankDecisionCandidates(
      [
        { decision: 'acceptance', score: 0.6, label: 'a' },
        { decision: 'budget', score: 0.45, label: 'b' },
      ],
      'Payment: half on signing',
      'Payment',
      thresholds,
    );
    expect(billing.abstained).toBe(true);
    expect(billing.abstainReason).toBe('billing_terms');
  });

  it('marks a weakly routed rescue abstained with both candidates instead of defaulting to features', () => {
    const r = resolveRescueDecision(
      { decision: 'pages', score: 0.4, margin: 0.01, label: 'p', secondDecision: 'features', secondScore: 0.39, abstained: true },
      'Members reserve up to three tools at once',
      undefined,
      DEFAULT_NEURAL_CONFIG,
    );
    expect(r.abstainedCategory).toBe(true);
    expect(r.candidateDecisions).toEqual(['pages', 'features']);

    const strong = resolveRescueDecision(
      { decision: 'content', score: 0.6, margin: 0.2, label: 'c', secondDecision: 'assets', secondScore: 0.4, abstained: false },
      'Our intern writes the newsletter copy every week',
      undefined,
      DEFAULT_NEURAL_CONFIG,
    );
    expect(strong.abstainedCategory).toBe(false);
    expect(strong.decision).toBe('content');
  });

  it('keeps equipment alarms out of deadlines while retaining real delivery dates', () => {
    const route = { decision: 'deadline', score: 0.8, margin: 0.4, label: 'd', secondDecision: 'features', secondScore: 0.4, abstained: false } as const;
    const decide = (s: string) => resolveRescueDecision(route, s, undefined, DEFAULT_NEURAL_CONFIG);
    expect(decide('The freezer needs a door alarm').decision).toBe('features');
    expect(decide('The freezer needs a door alarm').abstainedCategory).toBe(true);
    expect(decide('Deliver the alarm by Friday').decision).toBe('deadline');
    expect(decide('The launch deadline is before Diwali').decision).toBe('deadline');
  });
  it('distinguishes public access alongside a private view from a blanket exclusion', () => {
    expect(isExclusionReasonClause('Guests can browse without logging in, and the owner wants contact details kept private', false)).toBe(true);
    expect(isExclusionReasonClause('Do not include account creation or sign-in', false)).toBe(false);
    expect(isExclusionReasonClause('Guests can browse without logging in, and we do not want paid accounts', false)).toBe(false);
  });
  it('abstains when a confident budget route has no monetary cue', () => {
    const r = resolveRescueDecision(
      { decision: 'budget', score: 0.7, margin: 0.3, label: 'b', secondDecision: 'pages', secondScore: 0.4, abstained: false },
      'Add a pricing page with three plans',
      undefined,
      DEFAULT_NEURAL_CONFIG,
    );
    expect(r.abstainedCategory).toBe(true);
    expect(r.candidateDecisions).toEqual(['budget', 'pages']);
    expect(r.decision).not.toBe('budget');
  });

  it('Round 3: a close call is filed under its best decision ("Filed under X — check"), keeps candidateDecisions and leaves the decision label untouched', () => {
    const text = 'We need a booking website. Members reserve up to three tools at once.';
    const base = analyze(text, { now: NOW });
    const s = span(text, 'Members reserve up to three tools at once');
    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      rescues: [
        {
          clauseIndex: 1,
          span: s,
          decision: 'pages',
          requirementScore: 0.9,
          contextScore: 0.05,
          routeScore: 0.4,
          abstainedCategory: true,
          candidateDecisions: ['pages', 'features'],
        },
      ],
    });
    const f = merged.findings.find((x) => x.source === 'ai');
    expect(f?.abstainedCategory).toBeUndefined();
    expect(f?.tentativeFiling).toBe(true);
    expect(f?.decision).toBe('pages');
    expect(f?.reason).toMatch(/^Filed under .+ — check\./);
    expect(f?.candidateDecisions).toEqual(['pages', 'features']);
    expect(merged.decisions.find((d) => d.key === 'pages')?.label).toBe(base.decisions.find((d) => d.key === 'pages')?.label);
    const q = merged.questions.find((x) => x.id === `q-unassigned-${f?.id}`);
    expect(q?.text).toMatch(/Should this be included at launch, left for later, or kept out of scope\?/);
    expect(q?.text).not.toMatch(/I filed this under/i);
    assertAiSafetyInvariants(base, merged);
  });

  it('merge passes clauseContexts through to the merged review', () => {
    const text = 'Budget: 60,000 rupees. Payment: half on signing.';
    const base = analyze(text, { now: NOW });
    expect(base.clauseContexts?.length).toBeGreaterThan(0);
    const merged = mergeNeuralIntoReview(base, emptyBundle());
    expect(merged.clauseContexts).toEqual(base.clauseContexts);
  });

  it('ranks close-call AI filings below rules P0 and rules Unclear but above generic Missing', () => {
    const text = 'We need a website with a modern look. Members reserve up to three tools at once.';
    const base = analyze(text, { now: NOW });
    const s = span(text, 'Members reserve up to three tools at once');
    const merged = mergeNeuralIntoReview(base, {
      ...emptyBundle(),
      rescues: [
        { clauseIndex: 1, span: s, decision: 'features', requirementScore: 0.9, contextScore: 0.05, routeScore: 0.3, abstainedCategory: true, candidateDecisions: ['features', 'pages'] },
      ],
    });
    const ids = merged.questions.map((q) => q.id);
    const unassigned = ids.findIndex((id) => id.startsWith('q-unassigned-'));
    expect(unassigned).toBeGreaterThanOrEqual(0);
    const rulesUnclear = ids.indexOf('q-assets');
    expect(rulesUnclear).toBeGreaterThanOrEqual(0);
    expect(unassigned).toBeGreaterThan(rulesUnclear);
    for (const generic of ['q-content', 'q-hosting', 'q-integrations', 'q-platform', 'q-acceptance']) {
      const gi = ids.indexOf(generic);
      if (gi >= 0) expect(unassigned).toBeLessThan(gi);
    }
    expect(merged.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });
});

describe('Deliverable 3: calibrated 3-way NLI keeps neutral', () => {
  it('threeWaySoftmax retains neutral and sums to 1', () => {
    // entail=0, contra=-3, neutral=+5 (audit example). Binary entail-vs-contra would give ~0.95.
    const tw = threeWaySoftmax([-3, 0, 5], LABELS);
    expect(tw.entailment + tw.neutral + tw.contradiction).toBeCloseTo(1, 6);
    expect(tw.neutral).toBeGreaterThan(0.99);
    expect(tw.entailment).toBeLessThan(0.01);
    expect(clearsNeutral(tw)).toBe(false);
  });

  it('respects non-default label orderings', () => {
    const tw = threeWaySoftmax([4, 0, 0], { entailment: 0, neutral: 1, contradiction: 2 });
    expect(tw.entailment).toBeGreaterThan(0.9);
    expect(clearsNeutral(tw)).toBe(true);
    expect(clearsNeutral(tw, 0.95)).toBe(false);
  });

  it('merge rejects a neutral-dominant rescue, exclusion and demotion', () => {
    const text = 'We need a booking website. Readers appreciate calm visual pacing and generous whitespace. Please keep it to four pages: home, about, services, contact.';
    const base = analyze(text, { now: NOW });
    const neutral = { entailment: 0.05, neutral: 0.9, contradiction: 0.05 };
    const prose = span(text, 'Readers appreciate calm visual pacing and generous whitespace');
    const pages = base.findings.find((f) => f.decision === 'pages' && f.label === 'confirmed');
    expect(pages).toBeDefined();
    const { review, trace } = mergeNeuralIntoReviewWithTrace(base, {
      ...emptyBundle(),
      rescues: [
        { clauseIndex: 1, span: prose, decision: 'features', requirementScore: 0.95, contextScore: 0.02, routeScore: 0.5, requirement3Way: neutral },
      ],
      exclusions: [{ clauseIndex: 1, span: prose, score: 0.95, threeWay: neutral }],
      demotions: [{ findingId: pages!.id, suggestedRole: 'tentative', score: 0.97, hypothesis: 'tentative', threeWay: neutral }],
    });
    expect(review.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(trace.filter((t) => !t.accepted && t.reason === 'neutral_dominant').length).toBe(3);
  });

  it.each([
    'Please build a simple website for us',
    'I want to create an online shop for handmade items',
    'Build a site for me',
    'Create a website for our family-owned cafe',
    'We run a local gym and need a website for morning classes',
    'I own a music school and want a site for guitar lessons',
  ])('does not ask twice about a confirmed deliverable with a beneficiary: %s', text => {
    const base = analyze(text + '. Include Home and Contact.', { now: NOW });
    const s = span(base.request, text);
    expect(isAlreadySettledDeliverableClause(s, base.findings)).toBe(true);
    const { review } = mergeNeuralIntoReviewWithTrace(base, {
      ...emptyBundle(),
      rescues: [{ clauseIndex: 0, span: s, decision: 'deliverable', requirementScore: 0.98, contextScore: 0.01, routeScore: 0.8 }],
    });
    expect(review.findings.some(f => f.source === 'ai')).toBe(false);
  });

  it.each([
    'Build a website for users to book lessons',
    'Create an online store for our team with UPI',
    'Create an online shop for selling limited editions',
    'Build a site for online booking',
    'Build a website for our club and include a calendar',
    'Build a website for our company using WordPress',
    'Build a site for 20 branches',
  ])('retains extra work in a deliverable sentence: %s', text => {
    const base = analyze(text, { now: NOW });
    expect(isAlreadySettledDeliverableClause(span(text, text), base.findings)).toBe(false);
    const extra = 'I run a local gym and need a website for members to book classes';
    expect(isAlreadySettledDeliverableClause(span(extra, extra), analyze(extra).findings)).toBe(false);
  });

  it('separates existing manual work from a request to change it', () => {
    const manual = 'We currently need to open three different apps to check one booking';
    expect(isDescriptiveBackgroundClause(manual)).toBe(true);
    expect(isDescriptiveBackgroundClause('Our staff currently have to export invoices by hand')).toBe(true);
    expect(isDescriptiveBackgroundClause('We currently need a website to check bookings')).toBe(false);
    expect(isDescriptiveBackgroundClause(manual + ' but the new site should automate this')).toBe(false);
    expect(isDescriptiveBackgroundClause('We need to open three different file formats')).toBe(false);
    expect(isDescriptiveBackgroundClause('We currently need to build a booking app')).toBe(false);
  });

  it('suppresses descriptive narrative headings, FAQ sample copy, and already-settled deliverable sentences from AI rescue noise', () => {
    expect(isDescriptiveBackgroundClause('Studio background and design narrative section two: Over the past decade our architects collaborated with joiners')).toBe(true);
    expect(isDescriptiveBackgroundClause('A: You can rent the full avalanche safety kit together at a bundled daily rate')).toBe(true);
    expect(isDescriptiveBackgroundClause('We need a design narrative page on the website')).toBe(false);

    expect(passesCalibratedThreeWay({ entailment: 0.015, neutral: 0.975, contradiction: 0.01 }, 'rescue')).toBe(false);
    expect(passesCalibratedThreeWay({ entailment: 0.04, neutral: 0.93, contradiction: 0.03 }, 'rescue')).toBe(false);
    expect(passesCalibratedThreeWay({ entailment: 0.04, neutral: 0.945, contradiction: 0.015 }, 'rescue')).toBe(true);
    expect(passesCalibratedThreeWay({ entailment: 0.17, neutral: 0.80, contradiction: 0.03 }, 'rescue')).toBe(true);

    const pottery = 'Build a website for our pottery studio. Visitors must be able to reserve a wheel for two hours.';
    const base = analyze(pottery, { now: NOW });
    const s = span(pottery, 'Build a website for our pottery studio');
    expect(isAlreadySettledDeliverableClause(s, base.findings)).toBe(true);

    const { review, trace } = mergeNeuralIntoReviewWithTrace(base, {
      ...emptyBundle(),
      rescues: [
        {
          clauseIndex: 0,
          span: s,
          decision: 'deliverable',
          requirementScore: 0.93,
          contextScore: 0.04,
          routeScore: 0.65,
          requirement3Way: { entailment: 0.22, neutral: 0.76, contradiction: 0.02 },
        },
      ],
    });
    expect(review.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(trace.some((t) => t.stage === 'rescue' && t.reason === 'non_actionable')).toBe(true);
  });
});

describe('Deliverable 4: short high-impact qualifiers', () => {
  it('finds a qualifier that no Stage 0 finding covers', () => {
    const req = 'Upload photos. Max 2 MB per file.';
    const s = span(req, 'Max 2 MB per file');
    expect(findUncoveredQualifier(s, [])).not.toBeNull();
  });

  it('returns null once a Stage 0 finding already covers the qualifier', () => {
    const req = 'Upload photos. Max 2 MB per file.';
    const s = span(req, 'Max 2 MB per file');
    const covering: Finding = {
      id: 'c1', decision: 'features', kind: 'item', label: 'confirmed', value: 'Max 2 MB per file', spans: [s], reason: '', source: 'rules',
    };
    expect(findUncoveredQualifier(s, [covering])).toBeNull();
  });

  it('never treats greetings or social chatter as qualifiers', () => {
    const req = 'Hi there. Thanks so much. Only kidding, hope you are well.';
    expect(findUncoveredQualifier(span(req, 'Hi there'), [])).toBeNull();
    expect(findUncoveredQualifier(span(req, 'Thanks so much'), [])).toBeNull();
    expect(findUncoveredQualifier(span(req, 'Only kidding, hope you are well'), [])).toBeNull();
  });
});

describe('Deliverable 5: referent-aware conflict pairing', () => {
  it('pairs an anaphoric historical correction with its antecedent', () => {
    const req = 'Rina: Please include a supplier directory. Omar: That was for the old portal.';
    const a = span(req, 'Please include a supplier directory');
    const ctxB: ClauseContext = { ...ctxFor(req, 'That was for the old portal'), clauseIndex: 1, needsContext: true, antecedentSpan: a, phaseCue: 'historical' };
    expect(isReferentRetraction(ctxB, a)).toBe(true);
    const unrelated = span(req, 'Rina');
    expect(isReferentRetraction(ctxB, unrelated)).toBe(false);
    expect(isReferentRetraction({ ...ctxB, needsContext: false }, a)).toBe(false);
  });

  it('blocks AI conflicts between dates with different milestone roles', () => {
    expect(conflictPairBlockReason('The photographer will supply the images on 16 May', 'The website must launch on 2 June')).toBe('different_milestone_roles');
  });

  it('blocks AI conflicts for an access-method dependency (dashboard + no login)', () => {
    expect(conflictPairBlockReason('Personal member dashboard', 'No login required')).toBe('access_method_dependency');
    expect(conflictPairBlockReason('Also add a live chat widget', 'Actually scrap the live chat widget')).toBeNull();
  });

  it('merge rejects date-role and access-method AI conflicts even at high contradiction', () => {
    const text = 'Personal member dashboard. No login required. The photographer will supply the images on 16 May. The website must launch on 2 June.';
    const base = analyze(text, { now: NOW });
    const { review, trace } = mergeNeuralIntoReviewWithTrace(
      base,
      {
        ...emptyBundle(),
        conflicts: [
          { decision: 'features', spanA: span(text, 'Personal member dashboard'), spanB: span(text, 'No login required'), score: 0.99, summary: 'x' },
          { decision: 'deadline', spanA: span(text, 'The photographer will supply the images on 16 May'), spanB: span(text, 'The website must launch on 2 June'), score: 0.99, summary: 'y' },
        ],
      },
      { enableGeneralConflicts: true },
    );
    expect(review.findings.filter((f) => f.source === 'ai' && f.kind === 'conflict')).toHaveLength(0);
    const reasons = trace.filter((t) => t.stage === 'conflict').map((t) => t.reason);
    expect(reasons).toContain('access_method_dependency');
    expect(reasons).toContain('different_milestone_roles');
  });

  it('merge accepts a validated referent retraction pair when Stage 0 has not already flagged it', () => {
    const text = 'We need a booking website. Please include a supplier directory. That was only for the old portal.';
    const base = analyze(text, { now: NOW });
    const a = span(text, 'Please include a supplier directory');
    const b = span(text, 'That was only for the old portal');
    const stage0HasPair = base.findings.some(
      (f) => f.kind === 'conflict' && f.spans.some((s) => s.start < a.end && a.start < s.end) && f.spans.some((s) => s.start < b.end && b.start < s.end),
    );
    const ctxB = base.clauseContexts?.find((c) => c.cleanSpan.start <= b.start && b.end <= c.cleanSpan.end);
    const { review, trace } = mergeNeuralIntoReviewWithTrace(base, {
      ...emptyBundle(),
      conflicts: [{ decision: 'features', spanA: a, spanB: b, score: 0.4, summary: 'Possible retraction', pairing: 'referent', entailment: 0.1 }],
    });
    const ai = review.findings.filter((f) => f.source === 'ai' && f.kind === 'conflict');
    if (stage0HasPair) {
      expect(ai).toHaveLength(0);
    } else if (ctxB?.needsContext && ctxB.antecedentSpan && ctxB.antecedentSpan.start < a.end && a.start < ctxB.antecedentSpan.end) {
      expect(ai).toHaveLength(1);
      expect(ai[0]?.label).toBe('unclear');
    } else {
      expect(ai).toHaveLength(0);
      expect(trace.some((t) => t.stage === 'conflict' && t.reason === 'referent_not_validated')).toBe(true);
    }
    assertAiSafetyInvariants(base, review);
  });
});

describe('Deliverable 1 + 6: billing rescue guard and in-memory diagnostics', () => {
  it('merge rejects a billing-term rescue even when the NLI looks confident', () => {
    const text = 'Budget: 60,000 rupees. Payment: half on signing.';
    const base = analyze(text, { now: NOW });
    const { review, trace } = mergeNeuralIntoReviewWithTrace(base, {
      ...emptyBundle(),
      rescues: [
        {
          clauseIndex: 1,
          span: span(text, 'Payment: half on signing'),
          decision: 'acceptance',
          requirementScore: 0.95,
          contextScore: 0.02,
          routeScore: 0.6,
          requirement3Way: { entailment: 0.8, neutral: 0.15, contradiction: 0.05 },
        },
      ],
    });
    expect(review.findings.filter((f) => f.source === 'ai')).toHaveLength(0);
    expect(trace.some((t) => t.stage === 'rescue' && t.reason === 'billing_terms')).toBe(true);
  });

  describe.skipIf(!REAL_MODELS)('real ONNX pipeline', () => {
    const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'compact' });
    afterAll(async () => {
      await pipe.dispose();
    });

    it(
      'collectDiagnostics returns per-clause traces, never rescues "Payment: half on signing", and is opt-in',
      async () => {
        const text = 'Budget: 60,000 rupees. Payment: half on signing.';
        const base = analyze(text, { now: NOW });
        const plain = await pipe.enhance(base);
        expect(plain.diagnostics).toBeUndefined();

        const run = await pipe.enhance(analyze(text, { now: NOW }), { collectDiagnostics: true });
        expect(run.review.findings.filter((f) => f.source === 'ai' && /half on signing/i.test(f.spans.map((s) => s.text).join(' ')))).toHaveLength(0);
        expect(run.review.brief.find((b) => b.key === 'features')?.value ?? null).toBeNull();
        const d = run.diagnostics;
        expect(d).toBeDefined();
        expect(d!.clauses).toHaveLength(base.clauses?.length ?? 0);
        const payment = d!.clauses.find((c) => /half on signing/.test(c.rawClause));
        expect(payment?.fieldLabel).toBe('Payment');
        expect(payment?.modelInput).toBe('Payment: half on signing');
        expect(payment?.top2Decisions.length).toBeGreaterThanOrEqual(1);
        expect(payment?.mergeOutcome).not.toBe('accepted_rescue');
        if (payment?.nli3Way) {
          const tw = payment.nli3Way.requirement;
          expect(tw.entailment + tw.neutral + tw.contradiction).toBeCloseTo(1, 4);
        }
        expect(Array.isArray(d!.qaDiagnostics)).toBe(true);
        assertAiSafetyInvariants(base, run.review);
      },
      120_000,
    );

    it(
      'uses a bounded antecedent only for a pronoun-led clause and keeps every AI span exact',
      async () => {
        const text = 'The photographer will supply the images. They are due on 16 May. Launch on 2 June.';
        const base = analyze(text, { now: NOW });
        const run = await pipe.enhance(base, { collectDiagnostics: true });
        const d = run.diagnostics!;
        const launch = d.clauses.find((c) => /^Launch on 2 June/.test(c.rawClause));
        expect(launch?.modelInput).toBe('Launch on 2 June');
        const due = d.clauses.find((c) => /They are due/.test(c.rawClause));
        const dueCtx = base.clauseContexts?.find((c) => /They are due/.test(c.cleanSpan.text));
        if (dueCtx?.needsContext && dueCtx.antecedentSpan) {
          expect(due?.modelInput.startsWith('[Context: ')).toBe(true);
          expect(due?.antecedentText).toBe(dueCtx.antecedentSpan.text);
        }
        for (const f of run.review.findings.filter((x) => x.source === 'ai')) {
          for (const s of f.spans) expect(text.slice(s.start, s.end)).toBe(s.text);
        }
        expect(run.review.findings.some((f) => f.source === 'ai' && f.kind === 'conflict' && f.decision === 'deadline')).toBe(false);
      },
      120_000,
    );
  });
});
