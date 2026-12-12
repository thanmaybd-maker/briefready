import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, recordSentQuestions } from './index';
import { quoteVerdict } from './policy';
import { THIRD_PARTY_RE } from './lexicon';
import { proposalAllowed } from '../ai/proposal-audit';
import { mergeNeuralIntoReviewWithTrace } from '../ai/merge';
import { findDependencyConflicts } from '../ai/dependency-nli';

const now = new Date('2026-12-13T12:00:00Z');

describe('Hostile AI & Engine Audit P0/P1 regressions (AI-01..AI-19)', () => {
  it('AI-01: Yes to all and #1 and #2 no/skip do not drop 2nd+ items on ID collision', () => {
    const req = 'Build a bakery website. Launch by 20 January.';
    const review = analyze(req, { now });
    const draft = createDraft(review);
    const featQs = [
      { id: 'q-blog', decision: 'features' as const, tier: null, text: 'You wrote "Maybe a blog". Is this needed at launch, later, or not at all?', original: 'q-blog', included: true, edited: false, added: false },
      { id: 'q-reviews', decision: 'features' as const, tier: null, text: 'You wrote "Maybe customer reviews". Is this needed at launch, later, or not at all?', original: 'q-reviews', included: true, edited: false, added: false },
    ];
    const sent = recordSentQuestions({ ...draft, questions: featQs });
    const conv = { request: req, replies: [] };

    const aYes = analyzeReply(conv, review, sent, 'Yes to all', { now });
    expect(aYes.changes.filter(c => c.defaultAccept).length).toBeGreaterThanOrEqual(2);
    const rYes = applyReply(conv, review, sent, aYes, aYes.changes.filter(c => c.defaultAccept).map(c => c.id));
    expect(rYes.draft.fields.find(f => f.key === 'features')?.value).toMatch(/Blog/i);
    expect(rYes.draft.fields.find(f => f.key === 'features')?.value).toMatch(/Review/i);

    const aNo = analyzeReply(conv, review, sent, '#1 and #2 no', { now });
    expect(aNo.changes.length).toBeGreaterThanOrEqual(2);
    expect(aNo.changes.every(c => c.kind === 'removes')).toBe(true);
    const rNo = applyReply(conv, review, sent, aNo, aNo.changes.map(c => c.id));
    const excl = rNo.draft.fields.find(f => f.key === 'exclusions')?.value ?? '';
    expect(excl).toMatch(/Blog/i);
    expect(excl).toMatch(/Review/i);
  });

  it('AI-02: Reply rejection never confirms rejected deadline or budget (English & Hinglish)', () => {
    const req = 'Build a website.';
    const review = analyze(req, { now });
    const draft = createDraft(review);
    const sent = recordSentQuestions(draft);
    const conv = { request: req, replies: [] };

    for (const msg of [
      'Cancel the 20 January deadline',
      '20 January nahi ho payega',
      "Can't afford ₹50,000",
      '₹50,000 is too expensive',
      '50k nahi ho payega',
      'Budget cannot be ₹50,000',
    ]) {
      const a = analyzeReply(conv, review, sent, msg, { now });
      expect(a.changes.some(c => c.defaultAccept && c.after.label === 'confirmed'), `Rejected value confirmed in "${msg}"`).toBe(false);
    }
  });

  it('AI-03: Turnover and upfront signing deposit never hijack explicit budget role', () => {
    const r1 = analyze('Need a website. Our budget is tight and our annual turnover is ₹40 lakh.', { now });
    expect(r1.decisions.find(d => d.key === 'budget')?.label).not.toBe('confirmed');
    expect(r1.brief.find(b => b.key === 'budget')?.value).toBeNull();

    const r2 = analyze('Need a website. Our budget is flexible, ₹20,000 upfront on signing.', { now });
    expect(r2.decisions.find(d => d.key === 'budget')?.label).not.toBe('confirmed');
    expect(r2.brief.find(b => b.key === 'budget')?.value).toBeNull();

    const r3 = analyze('Need a website. Our budget is ₹60,000 with ₹20,000 upfront on signing.', { now });
    expect(r3.decisions.find(d => d.key === 'budget')?.label).toBe('confirmed');
    expect(r3.brief.find(b => b.key === 'budget')?.value).toBe('₹60,000');
  });

  it('AI-04: THIRD_PARTY_RE runs in linear time on repeated fillers with double spaces', () => {
    const t0 = performance.now();
    const matched = THIRD_PARTY_RE.test('and  '.repeat(30) + 'x');
    const elapsed = performance.now() - t0;
    expect(matched).toBe(false);
    expect(elapsed).toBeLessThan(20);
  });

  it('AI-05: Cloud proposalAllowed blocks excluded features inside negative clauses, parentheticals, and contrast phrasing', () => {
    const review = analyze('Build a 5-page bakery website. No online shop and no user login.', { now });
    const allow = proposalAllowed(review);
    expect(allow({ text: 'No custom backend is needed if we include a WooCommerce online shop', decision: 'features' })).toBe(false);
    expect(allow({ text: 'Add an online shop (custom branding is not needed)', decision: 'features' })).toBe(false);
    expect(allow({ text: 'Not just a static brochure — build an online shop and user login', decision: 'features' })).toBe(false);
  });

  it('AI-06: Bare Indian lakh/crore shorthand (1.5L, 80k to 1.2L) and ₹1.5L === ₹1,50,000', () => {
    const r1 = analyze('Need a 5-page website. Budget is 1.5L. Launch by 20 January.', { now });
    expect(r1.brief.find(b => b.key === 'budget')?.value).toBe('1.5L');

    const r2 = analyze('Need a 5-page website. Budget is 80k to 1.2L. Launch by 20 January.', { now });
    expect(r2.decisions.find(d => d.key === 'budget')?.label).toBe('unclear');
    expect(r2.brief.find(b => b.key === 'budget')?.value).toBeNull();

    const r3 = analyze('Need a website. Budget is ₹1.5L. Confirmed total budget is ₹1,50,000.', { now });
    expect(r3.findings.some(f => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
  });

  it('AI-07 & AI-08 & AI-09 & AI-12 & AI-13 & AI-16 & AI-19: Engine & reply precision', () => {
    // AI-07: multi-line self-correction
    const r0 = analyze('Build a clinic website.', { now });
    const d0 = createDraft(r0);
    const s0 = recordSentQuestions(d0);
    const res0 = analyzeReply({ request: r0.request, replies: [] }, r0, s0, 'Budget is 40k\nActually make it 45k', { now });
    const out0 = applyReply({ request: r0.request, replies: [] }, r0, s0, res0, res0.changes.filter(c => c.defaultAccept).map(c => c.id));
    expect(out0.draft.fields.find(f => f.key === 'budget')?.value).toBe('45k');

    // AI-08: bare Hinglish questions without '?' must not confirm
    const r8 = analyze('Need a 5 page website. Blog add kar sakte ho kya\nOnline payments daal sakte ho kya', { now });
    expect(r8.decisions.find(d => d.key === 'features')?.label).not.toBe('confirmed');

    // AI-09: timestamped milestone lines without "Name:" are kept unless system notice
    const r9 = analyze('Need a 5-page clinic website.\n15/01/2027 10:00 AM - Launch the site with online booking and budget ₹60,000.', { now });
    expect(r9.brief.find(b => b.key === 'budget')?.value).toBe('₹60,000');

    // AI-12: 5-digit non-money counts in replies do not confirm as budget
    const bq = d0.questions.filter(q => q.decision === 'budget');
    const sbq = recordSentQuestions({ ...d0, questions: bq });
    const r12 = analyzeReply({ request: r0.request, replies: [] }, r0, sbq, '1. We expect 10,000 visitors', { now });
    expect(r12.changes.some(c => c.decision === 'budget' && c.defaultAccept)).toBe(false);

    // AI-13: Markdown/parenthesized Later items preserve exact text
    const r13 = analyze('Need a website.\nPhase 2:\n**loyalty rewards**\n(referral club)\n_gift vouchers_', { now });
    const laterVals = r13.findings.filter(f => f.relation?.phase === 'later').map(f => f.value.toLowerCase());
    expect(laterVals.some(v => v.includes('loyalty rewards'))).toBe(true);
    expect(laterVals.some(v => v.includes('referral club'))).toBe(true);
    expect(laterVals.some(v => v.includes('gift vouchers'))).toBe(true);

    // AI-16a: Deferring a page item ("Blog page") supersedes the pages finding
    const r16 = analyze('Need a website with Home, About, and Blog page. Budget ₹50,000. Launch by 20 January.', { now });
    const d16 = createDraft(r16);
    const a16 = analyzeReply({ request: r16.request, replies: [] }, r16, d16, 'Move blog to phase 2', { now });
    const m16 = applyReply({ request: r16.request, replies: [] }, r16, d16, a16, a16.changes.filter(c => c.defaultAccept).map(c => c.id));
    expect(m16.review.findings.some(f => !f.supersededBy && !f.dismissed && f.relation?.phase !== 'later' && /blog/i.test(f.value))).toBe(false);

    // AI-16b: Intra-reply dependency tension ("order history" + "no user logins or accounts")
    const r16b = analyze('Need a website. Budget ₹50,000. Launch by 20 January.', { now });
    const d16b = createDraft(r16b);
    const s16b = recordSentQuestions(d16b);
    const a16b = analyzeReply({ request: r16b.request, replies: [] }, r16b, s16b, 'Also add customer order history so buyers can see their past orders, and no user logins or accounts.', { now });
    const m16b = applyReply({ request: r16b.request, replies: [] }, r16b, s16b, a16b, a16b.changes.filter(c => c.defaultAccept).map(c => c.id));
    expect(m16b.review.findings.some(f => f.kind === 'tension')).toBe(true);

    // AI-19: quoteVerdict checks all occurrences, not just first indexOf
    const r19 = analyze('Our old site had a dark mode toggle. For the new website we need a dark mode toggle.', { now });
    expect(quoteVerdict(r19, 'dark mode toggle', 'features')).toBe('ok');
  });

  it('AI-10: mergeNeuralOutput ignores superseded unclear findings in wouldDecisionBeConfirmedWithout', () => {
    const req = 'Build a website with a contact form. Maybe add a blog later.';
    const base = analyze(req, { now });
    const withRetired = {
      ...base,
      findings: [
        ...base.findings,
        {
          id: 'old-unclear-feat',
          decision: 'features' as const,
          kind: 'hedge' as const,
          label: 'unclear' as const,
          value: 'Newsletter signup',
          spans: [{ doc: 'request' as const, start: 0, end: 5, text: req.slice(0, 5) }],
          reason: 'Old unclear',
          source: 'rules' as const,
          supersededBy: 'reply-1-features-item-0',
        },
        {
          id: 'active-unclear-feat',
          decision: 'features' as const,
          kind: 'hedge' as const,
          label: 'unclear' as const,
          value: 'Blog',
          spans: base.findings.find(f => f.decision === 'features' && f.label === 'unclear')?.spans ?? [{ doc: 'request' as const, start: 38, end: 56, text: req.slice(38, 56) }],
          reason: 'Maybe blog',
          source: 'rules' as const,
        },
      ],
    };
    const merged = mergeNeuralIntoReviewWithTrace(withRetired, {
      routes: [{
        clauseIndex: 1,
        clauseText: req.slice(38, 56),
        span: { doc: 'request', start: 38, end: 56, text: req.slice(38, 56) },
        decision: 'acceptance',
        score: 0.9,
        margin: 0.5,
        anchorLabel: 'acceptance',
      }],
      demotions: [],
      exclusions: [],
      rescues: [],
      conflicts: [],
      extractions: [],
      timingsMs: { total: 1, router: 1, nli: 1, qa: 0 },
      memoryProfile: 'compact',
    });
    expect(merged.review.grounding.ok).toBe(true);
  });

  it('AI-14: dependency-nli excludes historical context clauses from outPool', async () => {
    const req = 'Our old site had no database at all. For the new site, customers will upload files.';
    const rev = analyze(req, { now });
    const cleanSpans = new Map((rev.clauseContexts ?? []).map((c, i) => [i, c.cleanSpan]));
    const embs = new Map((rev.clauses ?? []).map((_, i) => [i, new Float32Array([1, 0, 0])]));
    const deps = await findDependencyConflicts({
      review: rev,
      cleanSpans,
      clauseEmbeddings: embs,
      embed: async (ts) => ts.map(() => new Float32Array([1, 0, 0])),
      score: async (pairs) => pairs.map(() => ({ entailment: 0.99, neutral: 0, contradiction: 0.99 })),
    });
    expect(deps).toHaveLength(0);
  });
});
