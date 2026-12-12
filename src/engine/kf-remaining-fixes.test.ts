import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, createDraft, recordSentQuestions } from './index';

describe('Remaining Open Engine Faults (KF-57, KF-36, KF-11)', () => {
  it('KF-57 #1 (G30 #5): 5-page site listing 9 distinct pages raises an Unclear tension under pages', () => {
    const req = '5-page B2B site: Home, Platform, Features, Pricing, Integrations, Security, Customers, About, Contact.';
    const review = analyze(req);
    const pagesDecision = review.decisions.find((d) => d.key === 'pages');
    expect(pagesDecision?.label).toBe('unclear');

    const tension = review.findings.find(
      (f) => f.decision === 'pages' && f.kind === 'tension' && f.label === 'unclear',
    );
    expect(tension).toBeDefined();
    expect(tension!.spans.length).toBeGreaterThanOrEqual(2);
    for (const sp of tension!.spans) {
      expect(req.slice(sp.start, sp.end)).toBe(sp.text);
    }
    expect(review.questions.some((q) => q.decision === 'pages')).toBe(true);
  });

  it('KF-57 #1 control: matching page count (5-page site with 5 pages) does NOT raise a page-count tension', () => {
    const req = '5-page agency site: Home, Services, Case Studies, Team, Contact.';
    const review = analyze(req);
    const tension = review.findings.find((f) => f.decision === 'pages' && f.kind === 'tension');
    expect(tension).toBeUndefined();
    expect(review.decisions.find((d) => d.key === 'pages')?.label).toBe('confirmed');
  });

  it('KF-57 #2 (G30 #9): photographer handoff date before launch does not create an ambiguous second deadline', () => {
    for (const req of [
      'Photographer sends raw pics mid-Feb, launch 28 Feb 2027.',
      'Photographer sends raw pics 15 Feb 2027, launch 28 Feb 2027.',
    ]) {
      const review = analyze(req);
      const deadlineField = review.brief.find((b) => b.key === 'deadline');
      const deadlineDecision = review.decisions.find((d) => d.key === 'deadline');
      expect(deadlineDecision?.label).toBe('confirmed');
      expect(deadlineField?.value).toContain('28 Feb 2027');
      expect(review.findings.some((f) => f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
      expect(review.findings.some((f) => f.decision === 'assets' && f.facet === 'responsibility')).toBe(true);
    }
  });

  it('KF-57 #3 (G30 #21): section names inside landing sections parenthetical are not promoted to separate pages', () => {
    const req = '6 landing sections (Hero, Logos, 3-Card Features, Pricing Toggle, FAQ, Footer) on a 1-page Next.js site.';
    const review = analyze(req);
    const confirmedPageValues = review.findings
      .filter((f) => f.decision === 'pages' && f.label === 'confirmed' && f.kind === 'item')
      .map((f) => f.value);
    expect(confirmedPageValues).not.toContain('Pricing page');
    expect(confirmedPageValues).not.toContain('FAQ page');
    expect(confirmedPageValues).not.toContain('Footer');
    expect(review.findings.some((f) => f.decision === 'pages' && f.kind === 'tension')).toBe(false);
  });

  it('KF-57 #4 (G30 #23): brochure site / brochure website does not also confirm a print Brochure deliverable', () => {
    const req = 'Small brochure website for our dental clinic, just Contact and Services.';
    const review = analyze(req);
    const confirmedDeliverables = review.findings
      .filter((f) => f.decision === 'deliverable' && f.label === 'confirmed' && f.kind === 'item')
      .map((f) => f.value);
    expect(confirmedDeliverables).toContain('Website');
    expect(confirmedDeliverables).not.toContain('Brochure');
  });

  it('KF-36: "No login or account needed" emits "User login and accounts" without duplicate bare "Accounts"', () => {
    const req = 'Restaurant website with online menu and WhatsApp table booking. No login or account needed.';
    const review = analyze(req);
    const exclusions = review.findings
      .filter((f) => f.decision === 'exclusions' && f.label === 'confirmed')
      .map((f) => f.value);
    expect(exclusions).toContain('User login and accounts');
    expect(exclusions).not.toContain('Accounts');
    expect(exclusions).not.toContain('Account');
  });

  it('KF-11: quoted email reply lines (> and On ... wrote:) are ignored and exact reply spans stay verbatim across CRLF', () => {
    const req = 'Need a coaching clinic website. We need booking and payments.';
    const baseReview = analyze(req);
    const draft = createDraft(baseReview);
    const sent = recordSentQuestions(draft);
    const conv = { request: req, review: baseReview, draft, replies: [] };

    const replyText = [
      'Launch by 15 Mar 2027.',
      'Budget is ₹45,000.',
      '',
      'On Mon, 8 Dec 2026 at 10:00 AM Freelancer <hi@studio.in> wrote:',
      '> Budget: ₹99,000 fixed',
      '> Delivery by 1 Feb 2027',
      '> No payments needed',
      '-----Original Message-----',
      'From: Freelancer',
      'We will skip payments and launch on 10 Jan 2027.',
    ].join('\r\n');

    const res = analyzeReply(conv, baseReview, sent, replyText);
    const values = res.changes.map((c) => `${c.decision}:${c.after.value ?? ''}`);
    expect(values.some((v) => v.startsWith('deadline:') && v.includes('15 Mar 2027'))).toBe(true);
    expect(values.some((v) => v.startsWith('budget:') && v.includes('45,000'))).toBe(true);
    expect(values.some((v) => v.includes('99,000'))).toBe(false);
    expect(values.some((v) => v.includes('1 Feb 2027'))).toBe(false);
    expect(values.some((v) => v.includes('10 Jan 2027'))).toBe(false);
    expect(res.changes.some((c) => c.kind === 'removes')).toBe(false);

    for (const c of res.changes) {
      for (const q of c.quotes) {
        if (q.doc.startsWith('reply-')) {
          expect(replyText.slice(q.start, q.end)).toBe(q.text);
        }
      }
    }
  });
});
