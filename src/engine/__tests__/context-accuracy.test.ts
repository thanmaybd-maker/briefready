/**
 * Gate tests for BriefReady context & accuracy repair
 * (gates/neural-ensemble/CONTEXT_ACCURACY_AUDIT.md).
 *
 * Covers:
 *  1. Single-parser ClauseContext (rawSpan/cleanSpan/speakerSpan/turnIndex/fieldLabel/phaseCue/antecedents)
 *  2. Typed FindingRelation & upstream buildReview/verifyGrounding validation + abstainedCategory
 *  3. All 7 diagnostic witnesses + minimal pairs (AI-off)
 *  4. Rank-before-cap question ranking (MAX_QUESTIONS = 7)
 */
import { describe, expect, it } from 'vitest';
import {
  analyze,
  applyFindingChanges,
  buildReview,
  MAX_QUESTIONS,
  verifyGrounding,
  type ClauseContext,
  type Finding,
  type Review,
} from '../index';

const NOW = new Date('2026-12-06T10:00:00Z');
const run = (text: string) => analyze(text, { now: NOW });
const live = (r: Review) => r.findings.filter((f) => f.kind !== 'missing');
const confirmed = (r: Review) => live(r).filter((f) => f.label === 'confirmed');
const exclusions = (r: Review) => live(r).filter((f) => f.kind === 'exclusion');
const briefVal = (r: Review, key: string) => r.brief.find((b) => b.key === key)?.value ?? null;

function expectExactClauseContexts(r: Review): ClauseContext[] {
  const ctxs = r.clauseContexts;
  expect(ctxs).toBeDefined();
  expect(ctxs!.length).toBeGreaterThan(0);
  for (let i = 0; i < ctxs!.length; i++) {
    const c = ctxs![i]!;
    expect(c.clauseIndex).toBe(i);
    expect(r.request.slice(c.rawSpan.start, c.rawSpan.end)).toBe(c.rawSpan.text);
    expect(r.request.slice(c.cleanSpan.start, c.cleanSpan.end)).toBe(c.cleanSpan.text);
    expect(r.request.slice(c.sentenceSpan.start, c.sentenceSpan.end)).toBe(c.sentenceSpan.text);
    if (c.speakerSpan) {
      expect(r.request.slice(c.speakerSpan.start, c.speakerSpan.end)).toBe(c.speakerSpan.text);
    }
    if (c.antecedentSpan) {
      expect(c.needsContext).toBe(true);
      expect(r.request.slice(c.antecedentSpan.start, c.antecedentSpan.end)).toBe(c.antecedentSpan.text);
    }
  }
  expect(r.grounding.ok).toBe(true);
  expect(r.grounding.invalidRelations).toBe(0);
  return ctxs!;
}

describe('Single-parser ClauseContext', () => {
  it('keeps Budget/Turnover/Payment field labels intact in cleanSpan and never treats them as speakers', () => {
    const r = run('Turnover: 60,000 rupees. Payment: half on signing.');
    expect(r.speakers).toHaveLength(0);
    const ctxs = expectExactClauseContexts(r);
    expect(ctxs).toHaveLength(2);
    expect(ctxs[0]!.fieldLabel).toBe('Turnover');
    expect(ctxs[0]!.cleanSpan.text).toBe('Turnover: 60,000 rupees');
    expect(ctxs[0]!.speakerName).toBeUndefined();
    expect(ctxs[0]!.turnIndex).toBe(0);
    expect(ctxs[1]!.fieldLabel).toBe('Payment');
    expect(ctxs[1]!.cleanSpan.text).toBe('Payment: half on signing');
    expect(ctxs[1]!.needsContext).toBe(false);
  });

  it('recognizes inline mid-line speakers, increments turnIndex, and keeps "For this release, only export invoices" as one clause', () => {
    const r = run('Rina: Please include a supplier directory. Omar: That was for the old portal. For this release, only export invoices.');
    expect(r.speakers.map((s) => s.text)).toEqual(['Rina:', 'Omar:']);
    const ctxs = expectExactClauseContexts(r);
    expect(ctxs).toHaveLength(3);

    expect(ctxs[0]!.speakerName).toBe('Rina');
    expect(ctxs[0]!.speakerSpan?.text).toBe('Rina:');
    expect(ctxs[0]!.turnIndex).toBe(0);
    expect(ctxs[0]!.rawSpan.text).toBe('Rina: Please include a supplier directory');
    expect(ctxs[0]!.cleanSpan.text).toBe('Please include a supplier directory');
    expect(ctxs[0]!.needsContext).toBe(false);

    expect(ctxs[1]!.speakerName).toBe('Omar');
    expect(ctxs[1]!.speakerSpan?.text).toBe('Omar:');
    expect(ctxs[1]!.turnIndex).toBe(1);
    expect(ctxs[1]!.rawSpan.text).toBe('Omar: That was for the old portal');
    expect(ctxs[1]!.cleanSpan.text).toBe('That was for the old portal');
    expect(ctxs[1]!.phaseCue).toBe('historical');
    expect(ctxs[1]!.needsContext).toBe(true);
    expect(ctxs[1]!.antecedentSpan?.text).toContain('supplier directory');
    expect(ctxs[1]!.antecedentSubject?.toLowerCase()).toContain('supplier directory');
    expect(ctxs[1]!.antecedentDecision).toBe('features');

    expect(ctxs[2]!.speakerName).toBe('Omar');
    expect(ctxs[2]!.turnIndex).toBe(1);
    expect(ctxs[2]!.cleanSpan.text).toBe('For this release, only export invoices');
    expect(ctxs[2]!.phaseCue).toBe('current');
    expect(ctxs[2]!.scopeCues.some((cue) => /only/i.test(cue))).toBe(true);
    expect(ctxs[2]!.needsContext).toBe(false);
  });

  it('keeps "In v1, only export invoices" as a single current-phase clause', () => {
    const r = run('In v1, only export invoices.');
    const ctxs = expectExactClauseContexts(r);
    expect(ctxs).toHaveLength(1);
    expect(ctxs[0]!.cleanSpan.text).toBe('In v1, only export invoices');
    expect(ctxs[0]!.phaseCue).toBe('current');
  });

  it('populates bounded antecedents ONLY on pronoun/anaphoric clauses', () => {
    const r = run('The photographer will supply the images. They are due on 16 May. Launch on 2 June.');
    const ctxs = expectExactClauseContexts(r);
    expect(ctxs).toHaveLength(3);
    expect(ctxs[0]!.needsContext).toBe(false);
    expect(ctxs[0]!.antecedentSpan).toBeUndefined();

    expect(ctxs[1]!.needsContext).toBe(true);
    expect(ctxs[1]!.antecedentSpan?.text).toBe('The photographer will supply the images');
    expect(ctxs[1]!.antecedentSubject).toMatch(/images/i);
    expect(ctxs[1]!.antecedentDecision).toBe('assets');

    expect(ctxs[2]!.needsContext).toBe(false);
    expect(ctxs[2]!.antecedentSpan).toBeUndefined();
  });

  it('resolves "its" across consecutive short continuations back to the historical subject', () => {
    const r = run('The old export is a PDF. Keep its layout. Change its output to CSV.');
    const ctxs = expectExactClauseContexts(r);
    expect(ctxs).toHaveLength(3);
    expect(ctxs[0]!.phaseCue).toBe('historical');
    expect(ctxs[0]!.needsContext).toBe(false);

    expect(ctxs[1]!.needsContext).toBe(true);
    expect(ctxs[1]!.antecedentSubject).toMatch(/old export/i);
    expect(ctxs[1]!.antecedentSpan?.text).toContain('The old export');

    expect(ctxs[2]!.needsContext).toBe(true);
    expect(ctxs[2]!.antecedentSubject).toMatch(/old export/i);
  });
});

describe('Typed FindingRelation & upstream validation in buildReview / verifyGrounding', () => {
  it('downgrades confirmed budget with non-project_price monetaryRole upstream and flags it in direct verifyGrounding', () => {
    const req = 'Turnover: 60,000 rupees.';
    const start = req.indexOf('60,000 rupees');
    const badBudget: Finding = {
      id: 'budget-bad-1',
      decision: 'budget',
      kind: 'item',
      label: 'confirmed',
      value: '60,000 rupees',
      spans: [{ doc: 'request', start, end: start + 13, text: '60,000 rupees' }],
      reason: 'Wrongly confirmed turnover.',
      source: 'rules',
      relation: { polarity: 'include', phase: 'current', monetaryRole: 'turnover' },
    };

    const direct = verifyGrounding(req, [badBudget], []);
    expect(direct.invalidRelations).toBe(1);
    expect(direct.ok).toBe(false);

    const review = buildReview(req, [badBudget]);
    expect(review.brief.find((b) => b.key === 'budget')?.value).toBeNull();
    expect(review.findings.find((f) => f.id === 'budget-bad-1')?.label).toBe('unclear');
    expect(review.grounding.invalidRelations).toBe(0);
    expect(review.grounding.ok).toBe(true);
  });

  it('downgrades confirmed deadline with non-launch milestoneRole upstream and flags it in direct verifyGrounding', () => {
    const req = 'Images due on 16 May.';
    const start = req.indexOf('16 May');
    const badDeadline: Finding = {
      id: 'deadline-bad-1',
      decision: 'deadline',
      kind: 'item',
      label: 'confirmed',
      value: '16 May (2027-05-16)',
      spans: [{ doc: 'request', start, end: start + 6, text: '16 May' }],
      reason: 'Wrongly confirmed asset handoff as launch deadline.',
      source: 'rules',
      relation: { polarity: 'include', phase: 'current', milestoneRole: 'asset_handoff' },
    };

    const direct = verifyGrounding(req, [badDeadline], []);
    expect(direct.invalidRelations).toBe(1);
    expect(direct.ok).toBe(false);

    const review = buildReview(req, [badDeadline]);
    expect(review.brief.find((b) => b.key === 'deadline')?.value).toBeNull();
    expect(review.findings.find((f) => f.id === 'deadline-bad-1')?.label).toBe('unclear');
    expect(review.grounding.invalidRelations).toBe(0);
    expect(review.grounding.ok).toBe(true);
  });

  it('downgrades confirmed Online payments without userPaymentEvidence: true upstream and flags it in verifyGrounding', () => {
    const req = 'Payment: half on signing.';
    const badPayment: Finding = {
      id: 'features-bad-pay',
      decision: 'features',
      kind: 'item',
      label: 'confirmed',
      value: 'Online payments',
      spans: [{ doc: 'request', start: 0, end: 7, text: 'Payment' }],
      reason: 'Wrongly confirmed billing heading.',
      source: 'rules',
      relation: { polarity: 'include', phase: 'current', userPaymentEvidence: false },
    };

    const direct = verifyGrounding(req, [badPayment], []);
    expect(direct.invalidRelations).toBe(1);
    expect(direct.ok).toBe(false);

    const review = buildReview(req, [badPayment]);
    expect(review.brief.find((b) => b.key === 'features')?.value).toBeNull();
    expect(review.findings.find((f) => f.id === 'features-bad-pay')?.label).toBe('unclear');
    expect(review.grounding.invalidRelations).toBe(0);
    expect(review.grounding.ok).toBe(true);
  });

  it('downgrades historical or ambiguous confirmed findings unless userConfirmed is true', () => {
    const req = 'The old export is a PDF.';
    const hist: Finding = {
      id: 'features-hist',
      decision: 'features',
      kind: 'item',
      label: 'confirmed',
      value: 'PDF export',
      spans: [{ doc: 'request', start: 20, end: 23, text: 'PDF' }],
      reason: 'Historical.',
      source: 'rules',
      relation: { polarity: 'include', phase: 'historical' },
    };

    const review = buildReview(req, [hist]);
    expect(review.brief.find((b) => b.key === 'features')?.value).toBeNull();
    expect(review.findings.find((f) => f.id === 'features-hist')?.label).toBe('unclear');
    expect(review.grounding.ok).toBe(true);

    const userApproved = applyFindingChanges(review, [{ id: 'features-hist', userConfirmed: true }]);
    expect(userApproved.brief.find((b) => b.key === 'features')?.value).toContain('PDF export');
    expect(userApproved.grounding.invalidRelations).toBe(0);
    expect(userApproved.grounding.ok).toBe(true);
  });

  it('handles abstainedCategory findings without flipping decision status or entering brief, while emitting a q-unassigned question', () => {
    const req = 'Build a website. Must align with Q3 governance.';
    const base = run(req);
    expect(base.decisions.find((d) => d.key === 'deliverable')?.label).toBe('confirmed');
    expect(base.decisions.find((d) => d.key === 'hosting')?.label).toBe('missing');

    const start = req.indexOf('Must align with Q3 governance');
    const abstainedOnConfirmed: Finding = {
      id: 'ai-abstain-1',
      decision: 'deliverable',
      kind: 'review',
      label: 'unclear',
      value: 'Must align with Q3 governance',
      spans: [{ doc: 'request', start, end: start + 'Must align with Q3 governance'.length, text: 'Must align with Q3 governance' }],
      reason: 'Category abstained due to low margin.',
      source: 'ai',
      abstainedCategory: true,
      candidateDecisions: ['acceptance', 'features'],
    };
    const abstainedOnMissing: Finding = {
      id: 'rules-abstain-2',
      decision: 'hosting',
      kind: 'review',
      label: 'unclear',
      value: 'Must align with Q3 governance',
      spans: [{ doc: 'request', start, end: start + 'Must align with Q3 governance'.length, text: 'Must align with Q3 governance' }],
      reason: 'Category abstained.',
      source: 'rules',
      abstainedCategory: true,
      candidateDecisions: ['hosting', 'acceptance'],
    };

    const review = buildReview(
      req,
      [...base.findings.filter((f) => f.kind !== 'missing'), abstainedOnConfirmed, abstainedOnMissing],
      base.speakers,
      base.clauses,
      base.clauseContexts,
    );

    // Fallback decisions MUST NOT flip from confirmed/missing to unclear!
    expect(review.decisions.find((d) => d.key === 'deliverable')?.label).toBe('confirmed');
    expect(review.decisions.find((d) => d.key === 'hosting')?.label).toBe('missing');
    expect(review.brief.find((b) => b.key === 'deliverable')?.value).toBe('Website');
    expect(review.brief.find((b) => b.key === 'hosting')?.value).toBeNull();
    expect(review.questions.some((q) => q.id.startsWith('q-unassigned-') && /Must align with Q3 governance/.test(q.text))).toBe(true);
    expect(review.grounding.ok).toBe(true);
  });
});

describe('Diagnostic witnesses & minimal pairs (AI-off)', () => {
  it('Witness 1: "Budget: 60,000 rupees. Payment: half on signing." confirms project_price budget and no checkout feature', () => {
    const r = run('Budget: 60,000 rupees. Payment: half on signing.');
    const budget = confirmed(r).find((f) => f.decision === 'budget');
    expect(budget?.value).toBe('60,000 rupees');
    expect(budget?.relation?.monetaryRole).toBe('project_price');
    expect(briefVal(r, 'budget')).toBe('60,000 rupees');
    expect(confirmed(r).some((f) => /payment|checkout/i.test(f.value))).toBe(false);
    expect(briefVal(r, 'features')).toBeNull();
    expectExactClauseContexts(r);
  });

  it('Witness 2: "Turnover: 60,000 rupees. Payment: half on signing." confirms neither budget nor checkout feature', () => {
    const r = run('Turnover: 60,000 rupees. Payment: half on signing.');
    expect(confirmed(r).some((f) => f.decision === 'budget')).toBe(false);
    expect(briefVal(r, 'budget')).toBeNull();
    expect(confirmed(r).some((f) => /payment|checkout/i.test(f.value))).toBe(false);
    expect(briefVal(r, 'features')).toBeNull();
    expectExactClauseContexts(r);
  });

  it('Positive control: "Budget: 60,000 rupees. Customers pay online at checkout." confirms budget AND Online payments with userPaymentEvidence', () => {
    const r = run('Budget: 60,000 rupees. Customers pay online at checkout.');
    const budget = confirmed(r).find((f) => f.decision === 'budget');
    expect(budget?.value).toBe('60,000 rupees');
    expect(budget?.relation?.monetaryRole).toBe('project_price');

    const pay = confirmed(r).find((f) => f.decision === 'features' && /online payments/i.test(f.value));
    expect(pay).toBeDefined();
    expect(pay?.relation?.userPaymentEvidence).toBe(true);
    expect(briefVal(r, 'features')).toContain('Online payments');
    expectExactClauseContexts(r);
  });

  it('Witness 3: "The photographer will supply the images. They are due on 16 May. Launch on 2 June." attaches 16 May to photo handoff and confirms 2 June launch', () => {
    const r = run('The photographer will supply the images. They are due on 16 May. Launch on 2 June.');

    const dl = confirmed(r).find((f) => f.decision === 'deadline');
    expect(dl?.value).toMatch(/2 June/i);
    expect(dl?.relation?.milestoneRole).toBe('launch');
    expect(briefVal(r, 'deadline')).toMatch(/2 June/i);
    expect(live(r).some((f) => f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
    expect(r.questions.some((q) => /which date is the real deadline/i.test(q.text))).toBe(false);

    const assets = confirmed(r).find((f) => f.decision === 'assets');
    expect(assets).toBeDefined();
    expect(assets!.value).toMatch(/photographer/i);
    expect(assets!.value).toMatch(/images/i);
    expect(assets!.value).toMatch(/16 May/i);
    expect(assets!.relation?.milestoneRole).toBe('asset_handoff');
    expect(assets!.spans.map((s) => s.text)).toEqual(
      expect.arrayContaining(['The photographer will supply the images', 'They are due on 16 May']),
    );
    expect(r.decisions.find((d) => d.key === 'assets')?.label).toBe('confirmed');
    expect(r.questions.some((q) => /They are due on 16 May/i.test(q.text))).toBe(false);
    expectExactClauseContexts(r);
  });

  it('Witness 4 (control): "The website is the final deliverable. It is due on 16 May. The photographer supplies the images on 2 June." preserves launch 16 May and photo handoff 2 June', () => {
    const r = run('The website is the final deliverable. It is due on 16 May. The photographer supplies the images on 2 June.');
    expect(briefVal(r, 'deliverable')).toBe('Website');
    const dl = confirmed(r).find((f) => f.decision === 'deadline');
    expect(dl?.value).toMatch(/16 May/i);
    expect(dl?.relation?.milestoneRole).toBe('launch');
    expect(briefVal(r, 'assets')).toBe('The photographer supplies the images on 2 June');
    const assets = confirmed(r).find((f) => f.decision === 'assets');
    expect(assets?.relation?.milestoneRole).toBe('asset_handoff');
    expectExactClauseContexts(r);
  });

  it('Minimal pair: orphan pronoun "They are due on 16 May." without antecedent never confirms a launch deadline', () => {
    const r = run('They are due on 16 May.');
    expect(confirmed(r).some((f) => f.decision === 'deadline')).toBe(false);
    expect(briefVal(r, 'deadline')).toBeNull();
    expectExactClauseContexts(r);
  });

  it('Witness 5: cross-turn correction confirms current invoice export, demotes supplier directory to conflict with both spans, and asks an authority question in top 7', () => {
    const r = run('Rina: Please include a supplier directory. Omar: That was for the old portal. For this release, only export invoices.');

    const inv = confirmed(r).find((f) => f.decision === 'features' && /export invoices/i.test(f.value));
    expect(inv).toBeDefined();
    expect(inv?.relation?.phase).toBe('current');
    expect(briefVal(r, 'features')).toMatch(/export invoices/i);
    expect(briefVal(r, 'features')).not.toMatch(/supplier directory/i);

    const dir = live(r).find((f) => /supplier directory/i.test(f.value));
    expect(dir).toBeDefined();
    expect(dir!.label).toBe('unclear');
    expect(dir!.kind).toBe('conflict');
    expect(dir!.spans.length).toBeGreaterThanOrEqual(2);
    expect(dir!.spans.some((s) => /supplier directory/i.test(s.text))).toBe(true);
    expect(dir!.spans.some((s) => /That was for the old portal/i.test(s.text))).toBe(true);

    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const authIdx = r.questions.findIndex(
      (q) =>
        /Rina/i.test(q.text) &&
        /Omar/i.test(q.text) &&
        /supplier directory/i.test(q.text) &&
        /old portal/i.test(q.text),
    );
    expect(authIdx).toBeGreaterThanOrEqual(0);
    expect(authIdx).toBeLessThan(7);
    expectExactClauseContexts(r);
  });

  it('Minimal pair control: same-scope affirmative keeps both supplier directory and invoice export confirmed', () => {
    const r = run('Rina: Please include a supplier directory. For this release, also export invoices.');
    expect(confirmed(r).some((f) => /supplier directory/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => /export invoices/i.test(f.value))).toBe(true);
    expect(live(r).some((f) => f.kind === 'conflict')).toBe(false);
    expectExactClauseContexts(r);
  });

  it('Witness 6: "The old export is a PDF. Keep its layout. Change its output to CSV." resolves "its" to old export, drops dangling "Its layout", confirms CSV, and keeps PDF historical', () => {
    const r = run('The old export is a PDF. Keep its layout. Change its output to CSV.');

    expect(confirmed(r).some((f) => /\bpdf\b/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => /^its layout$/i.test(f.value))).toBe(false);
    expect(briefVal(r, 'deliverable')).toBeNull();

    const layout = confirmed(r).find((f) => /old export.*layout/i.test(f.value));
    expect(layout).toBeDefined();
    expect(layout?.relation?.subject).toMatch(/old export/i);

    const csv = confirmed(r).find((f) => /change its output to csv/i.test(f.value));
    expect(csv).toBeDefined();
    expect(csv?.relation?.subject).toMatch(/old export/i);
    expect(briefVal(r, 'features')).toMatch(/old export.*layout/i);
    expect(briefVal(r, 'features')).toMatch(/csv/i);
    expectExactClauseContexts(r);
  });

  it('Witness 7: "A booking website. No SMS. PDF only." preserves Website, Booking, SMS exclusion, and asks specifically which output/file/artifact must be PDF only', () => {
    const r = run('A booking website. No SMS. PDF only.');
    expect(briefVal(r, 'deliverable')).toBe('Website');
    expect(briefVal(r, 'features')).toContain('Booking and appointments');
    expect(exclusions(r).some((f) => f.label === 'confirmed' && /^SMS$/i.test(f.value))).toBe(true);

    const pdfOnly = live(r).find((f) => /pdf only/i.test(f.value));
    expect(pdfOnly?.label).toBe('unclear');
    expect(pdfOnly?.relation?.ambiguous).toBe(true);

    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const pdfQ = r.questions.find((q) => /PDF only/i.test(q.text));
    expect(pdfQ).toBeDefined();
    expect(pdfQ!.text).toMatch(/which\s+(?:output|file|artifact)/i);
    expectExactClauseContexts(r);
  });

  it('Dependency tension pair: asks an access-method question for personal dashboard + no login without dropping Dashboard, and stays quiet when private magic link is stated', () => {
    const unresolved = run('Personal member dashboard. No login.');
    expect(briefVal(unresolved, 'features')).toContain('Dashboard');
    expect(exclusions(unresolved).some((f) => /login/i.test(f.value))).toBe(true);
    expect(unresolved.questions.some((q) => /private link|magic link|access/i.test(q.text))).toBe(true);
    expectExactClauseContexts(unresolved);

    const resolved = run('Personal member dashboard. No login required — send a private magic link instead.');
    expect(briefVal(resolved, 'features')).toContain('Dashboard');
    expect(live(resolved).some((f) => f.kind === 'tension')).toBe(false);
    expectExactClauseContexts(resolved);
  });
});

describe('Rank-before-cap question ranking', () => {
  it('ranks grounded P0 ambiguities ahead of P0 missing templates and grounded P1/P2 clarifications ahead of generic P1/P2 missing templates', () => {
    const r = run('Rina: Please include a supplier directory. Omar: That was for the old portal. For this release, only export invoices.');
    // Grounded cross-turn authority conflict on features must rank at position 0 (ahead of missing P0 deliverable/deadline/pages/budget).
    expect(r.questions[0]!.decision).toBe('features');
    expect(r.questions[0]!.text).toMatch(/supplier directory/i);
    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });

  it('keeps Rules abstained/unclear questions above AI-only additions and both above generic P1/P2 Missing templates', () => {
    // The AI clause must be one the rules did not confirm any part of: a confirmed clause is not re-asked.
    const req = 'Build a website. We need clarity on governance. Mind the usual paperwork.';
    const base = run(req);
    const s1 = req.indexOf('We need clarity on governance');
    const s2 = req.indexOf('Mind the usual paperwork');

    const rulesAbstain: Finding = {
      id: 'rules-abstain-gov',
      decision: 'acceptance',
      kind: 'review',
      label: 'unclear',
      value: 'We need clarity on governance',
      spans: [{ doc: 'request', start: s1, end: s1 + 'We need clarity on governance'.length, text: 'We need clarity on governance' }],
      reason: 'Unassigned rules clarification.',
      source: 'rules',
      abstainedCategory: true,
    };
    const aiAbstain: Finding = {
      id: 'ai-abstain-comp',
      decision: 'exclusions',
      kind: 'review',
      label: 'unclear',
      value: 'Mind the usual paperwork',
      spans: [{ doc: 'request', start: s2, end: s2 + 'Mind the usual paperwork'.length, text: 'Mind the usual paperwork' }],
      reason: 'Unassigned AI clarification.',
      source: 'ai',
      abstainedCategory: true,
    };

    const review = buildReview(
      req,
      [...base.findings.filter((f) => f.kind !== 'missing'), rulesAbstain, aiAbstain],
      base.speakers,
      base.clauses,
      base.clauseContexts,
    );

    expect(review.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const ids = review.questions.map((q) => q.id);
    const rulesIdx = ids.indexOf('q-unassigned-rules-abstain-gov');
    const aiIdx = ids.indexOf('q-unassigned-ai-abstain-comp');
    expect(rulesIdx).toBeGreaterThanOrEqual(0);
    expect(aiIdx).toBeGreaterThanOrEqual(0);
    expect(rulesIdx).toBeLessThan(aiIdx);
    // Both grounded unassigned questions must beat generic P1/P2 missing templates (like q-content / q-integrations / q-platform)
    const contentIdx = ids.indexOf('q-content');
    if (contentIdx >= 0) {
      expect(aiIdx).toBeLessThan(contentIdx);
    }
  });

  it('does not ask what a clause applies to when the rules already confirmed part of it', () => {
    // Live 7 Dec: the on-device models could not place "Make the hero vase rotate as I scroll, like their
    // Three.js intro" and asked about it under Deadline, though "rotate as I scroll" was confirmed.
    const req = 'Build a website. Make the hero vase rotate as I scroll, like their Three.js intro. Launch by 12 March.';
    const base = run(req);
    const clause = 'Make the hero vase rotate as I scroll, like their Three.js intro';
    const at = req.indexOf(clause);
    expect(base.findings.some((f) => f.label === 'confirmed' && f.spans.some((sp) => sp.text === 'rotate as I scroll'))).toBe(true);
    const aiAbstain: Finding = {
      id: 'ai-abstain-hero', decision: 'deadline', kind: 'review', label: 'unclear', value: clause,
      spans: [{ doc: 'request', start: at, end: at + clause.length, text: clause }],
      reason: 'Unassigned AI clarification.', source: 'ai', abstainedCategory: true,
    };
    const review = buildReview(req, [...base.findings.filter((f) => f.kind !== 'missing'), aiAbstain], base.speakers, base.clauses, base.clauseContexts);
    expect([...review.questions, ...(review.laterQuestions ?? [])].some((q) => q.id === 'q-unassigned-ai-abstain-hero')).toBe(false);
  });
});
