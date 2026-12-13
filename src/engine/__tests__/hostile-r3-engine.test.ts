import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, editField, laterEntries, recordSentQuestions } from '../index';

const NOW = new Date('2026-12-10T12:00:00+05:30');

function confirmed(text: string) {
  return analyze(text, { now: NOW }).findings.filter((f) => !f.dismissed && f.label === 'confirmed' && f.kind !== 'missing');
}

describe('Phase 8A — Hostile engine & reply P0/P1 regression gates', () => {
  it('A-P0-1: propagates leading hedges to coordinated items even with >2 lead words or commas, without losing explicit definite positives', () => {
    for (const sample of [
      'For this project we probably need a blog and a contact form.',
      'Our new website probably needs a blog and a contact form.',
      'At launch, we might add a blog and a contact form.',
      "For this project, we probably don't need a blog or a newsletter.",
      'For the first phase, maybe visitors can book classes and reserve seats.',
    ]) {
      const r = analyze(sample, { now: NOW });
      expect(r.grounding.ok).toBe(true);
      const featuresOrExcl = r.findings.filter(
        (f) => !f.dismissed && f.label === 'confirmed' && f.decision !== 'deliverable' && f.kind !== 'missing',
      );
      expect(featuresOrExcl, `Zero confirmed coordinated items on: ${sample}`).toHaveLength(0);
    }

    const mixed = analyze('Maybe a blog, we definitely need a contact form.', { now: NOW });
    expect(mixed.findings.some((f) => f.label === 'confirmed' && /Contact form/i.test(f.value))).toBe(true);
    expect(mixed.findings.some((f) => f.label === 'confirmed' && /Blog/i.test(f.value))).toBe(false);
  });

  it('A-P0-3: never confirms rejected budgets, unaffordable amounts, impossible dates, or currency-suffixed/numeric coordinated negations', () => {
    expect(confirmed('Build a website. We cannot afford ₹80,000.').some((f) => f.decision === 'budget')).toBe(false);
    expect(confirmed('Build a website. ₹80,000 is out of our budget.').some((f) => f.decision === 'budget')).toBe(false);
    expect(confirmed('Build a website. Launch on 15 March is too soon.').some((f) => f.decision === 'deadline')).toBe(false);
    expect(confirmed('Build a website. Budget is not 40,000 INR or 50,000 INR.').some((f) => f.decision === 'budget')).toBe(false);
    expect(confirmed('Build a website. Do not launch on 10/05 or 15/05.').some((f) => f.decision === 'deadline')).toBe(false);

    const replacement = analyze('Budget is ₹40,000, ₹80,000 is too high.', { now: NOW });
    expect(replacement.findings.some((f) => f.decision === 'budget' && f.label === 'confirmed' && /40,000/.test(f.value))).toBe(true);
    expect(replacement.findings.some((f) => f.decision === 'budget' && f.label === 'confirmed' && /80,000/.test(f.value))).toBe(false);
  });

  it('A-P0-4: single-clause comma date self-corrections confirm the corrected date, never the retracted one', () => {
    const req = 'Build a website for our studio.';
    const review = analyze(req, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const dlIdx = draft.questions.findIndex((q) => q.decision === 'deadline' && q.included);
    const qNum = draft.questions.filter((q) => q.included).slice(0, dlIdx + 1).length;

    const a1 = analyzeReply({ request: req, replies: [] }, review, draft, `${qNum}. Launch on 10 March, actually make it 20 March.`, { now: NOW });
    expect(a1.changes.some((c) => /10\s*Mar/i.test(c.after.value ?? ''))).toBe(false);
    expect(a1.changes.some((c) => c.decision === 'deadline' && /20\s*Mar/i.test(c.after.value ?? ''))).toBe(true);

    const a2 = analyzeReply({ request: req, replies: [] }, review, draft, `${qNum}. 10 March, sorry I mean 20 March`, { now: NOW });
    expect(a2.changes.some((c) => /10\s*Mar/i.test(c.after.value ?? ''))).toBe(false);
    expect(a2.changes.some((c) => c.decision === 'deadline' && /20\s*Mar/i.test(c.after.value ?? ''))).toBe(true);
  });

  it("A-P1-5: 'll deferral replies and delegating replies with version digits ('Up to you for v1') never auto-confirm", () => {
    const req = 'Build a website for our shop.';
    const review = analyze(req, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const included = draft.questions.filter((q) => q.included);
    const dlIdx = included.findIndex((q) => q.decision === 'deadline') + 1;
    const platIdx = included.findIndex((q) => q.decision === 'platform') + 1;

    const r1 = analyzeReply({ request: req, replies: [] }, review, draft, `${dlIdx}. We'll decide tomorrow.`, { now: NOW });
    expect(r1.changes.some((c) => c.defaultAccept && c.after.label === 'confirmed')).toBe(false);

    const r2 = analyzeReply({ request: req, replies: [] }, review, draft, `${dlIdx}. I'll confirm on Monday.`, { now: NOW });
    expect(r2.changes.some((c) => c.defaultAccept && c.after.label === 'confirmed')).toBe(false);

    const r3 = analyzeReply({ request: req, replies: [] }, review, draft, `${platIdx}. Up to you for v1.`, { now: NOW });
    expect(r3.changes.some((c) => c.defaultAccept && c.after.label === 'confirmed')).toBe(false);
  });

  it('A-P1-6: positive list items after a comma exclusion stay Confirmed launch features', () => {
    const r = analyze('Build a website with a blog, no payments, and a contact form.', { now: NOW });
    expect(r.grounding.ok).toBe(true);
    expect(r.findings.some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && /Online payments/i.test(f.value))).toBe(true);
    expect(r.findings.some((f) => f.kind !== 'exclusion' && f.label === 'confirmed' && f.decision === 'features' && /Contact form/i.test(f.value))).toBe(true);
  });

  it('A-P1-7: excludes per-booking/per-order fees, marks trailing-currency ranges unclear, and normalizes suffix currencies in compareKey', () => {
    expect(confirmed('Build a booking website. Our fee is ₹500 per booking.').some((f) => f.decision === 'budget')).toBe(false);
    expect(confirmed('Build a store. Customers spend ₹1,500 per order.').some((f) => f.decision === 'budget')).toBe(false);

    const range = analyze('Build a website. Our budget is 50,000 to 60,000 rupees.', { now: NOW });
    expect(range.findings.some((f) => f.decision === 'budget' && f.label === 'confirmed')).toBe(false);
    expect(range.findings.some((f) => f.decision === 'budget' && f.label === 'unclear')).toBe(true);

    const sameCur = analyze('Build a website. Budget is ₹50,000. Our max is 50,000 INR.', { now: NOW });
    expect(sameCur.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
    expect(sameCur.decisions.find((d) => d.key === 'budget')?.label).toBe('confirmed');
  });

  it('A-P1-8: Phase 2 platform requirements under a section heading do not leak into Launch platform', () => {
    const r = analyze('Build a website for our bakery.\n\nPhase 2:\n- Mobile app on Android and iOS', { now: NOW });
    expect(r.decisions.find((d) => d.key === 'platform')?.label).toBe('missing');
    expect(r.brief.find((b) => b.key === 'platform')?.value).toBeNull();
  });

  it('A-P1-9: applyReply with use-client on a defers change keeps the Phase 2 item out of launch DraftField.value', () => {
    const req = 'Build a website. Maybe a blog?';
    const review = analyze(req, { now: NOW });
    const baseDraft = createDraft(review);
    const edited = editField(baseDraft, 'features', 'Booking calendar');
    const blogIdx = edited.questions.filter((q) => q.included).findIndex((q) => /blog/i.test(q.text)) + 1;
    const analysis = analyzeReply({ request: req, replies: [] }, review, edited, `${blogIdx}. Blog later, after launch.`, { now: NOW });
    const defersChange = analysis.changes.find((c) => c.kind === 'defers')!;
    expect(defersChange).toBeDefined();
    const out = applyReply({ request: req, replies: [] }, review, edited, analysis, [defersChange.id], { [defersChange.id]: 'use-client' });
    const featField = out.draft.fields.find((f) => f.key === 'features')!;
    expect(featField.value).toBeNull();
    expect(laterEntries(out.draft, out.review).some((l) => /blog/i.test(l.value))).toBe(true);
  });

  it('C-P1-1 (engine): Hinglish Hubli gym request emits a single non-duplicate Phase 2 booking app question that settles on reply B', () => {
    const req =
      '[12/12/26, 9:41 pm] Rohan: Bhai website banana hai for our fitness gym in Hubli. Launch 20 Jan 2027, budget 45k. No online payments. Phase 2 mein trainer booking app maybe. Wait, flyer says launch 28 Jan 2027.';
    const review = analyze(req, { now: NOW });
    const texts = review.questions.map((q) => q.text);
    expect(new Set(texts).size).toBe(texts.length);
    const phase2Qs = review.questions.filter((q) => /Phase 2 mein trainer booking app maybe/i.test(q.text));
    expect(phase2Qs).toHaveLength(1);

    const draft = recordSentQuestions(createDraft(review));
    const included = draft.questions.filter((q) => q.included);
    const p2Num = included.findIndex((q) => q.id === phase2Qs[0]!.id) + 1;
    const analysis = analyzeReply({ request: req, replies: [] }, review, draft, `${p2Num}B`, { now: NOW });
    const changeIds = analysis.changes.map((c) => c.id);
    expect(changeIds.length).toBeGreaterThanOrEqual(1);
    const applied = applyReply({ request: req, replies: [] }, review, draft, analysis, changeIds, {});
    expect(applied.review.questions.some((q) => /Phase 2 mein trainer booking app maybe/i.test(q.text))).toBe(false);
  });

  it('Phase 8C-engine: closes follow-up bypasses (>80-char lead, multiplier+currency negation, Let\'s check/confirm, without X and a Y, editFirst+defers)', () => {
    // A-P0-1 (>80-char single-clause lead)
    const longLead =
      'Our multi-location physiotherapy and dental clinic chain across Bengaluru Mysuru and Hubli probably needs a blog and a contact form.';
    const rLong = analyze(longLead, { now: NOW });
    expect(
      rLong.findings.filter((f) => !f.dismissed && f.label === 'confirmed' && f.decision !== 'deliverable' && f.kind !== 'missing'),
    ).toHaveLength(0);

    // A-P0-3 (multiplier + trailing currency in coordinated negations)
    for (const s of [
      'Build a website. Budget is not 40k USD or 50k USD.',
      'Build a website. Budget is not 40k INR or 50k INR.',
      'Build a website. Budget is not 1L INR or 2L INR.',
      'Build a website. Budget is not 40k rupees or 50k rupees.',
    ]) {
      expect(confirmed(s).some((f) => f.decision === 'budget'), s).toBe(false);
    }

    // A-P1-5 follow-up ("Let's check / confirm")
    const reqShop = 'Build a website for our shop.';
    const revShop = analyze(reqShop, { now: NOW });
    const drShop = recordSentQuestions(createDraft(revShop));
    const incShop = drShop.questions.filter((q) => q.included);
    const dlQ = incShop.findIndex((q) => q.decision === 'deadline') + 1;
    const budQ = incShop.findIndex((q) => q.decision === 'budget') + 1;
    for (const rep of [
      `${dlQ}. Let's confirm Friday`,
      `${budQ}. Let's check ₹50k`,
      `${budQ}. Let us check ₹50k later.`,
    ]) {
      const a = analyzeReply({ request: reqShop, replies: [] }, revShop, drShop, rep, { now: NOW });
      expect(a.changes.some((c) => c.defaultAccept && c.after.label === 'confirmed'), rep).toBe(false);
    }

    // A-P1-6 follow-up ("without X, and a Y" vs Oxford exclusion list)
    const rPos = analyze('Build a website without payments, and a contact form.', { now: NOW });
    expect(rPos.findings.some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && /Online payments/i.test(f.value))).toBe(true);
    expect(rPos.findings.some((f) => f.kind !== 'exclusion' && f.label === 'confirmed' && /Contact form/i.test(f.value))).toBe(true);

    const rOx = analyze('Build a website without login, payments, and analytics.', { now: NOW });
    expect(rOx.findings.some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && /Analytics/i.test(f.value))).toBe(true);

    // C-P1-1 / C-P1-2 (editFirst=true + defers does not clash with edited Launch deliverable)
    const hubliReq =
      '[12/12/26, 9:41 pm] Rohan: Bhai website banana hai for our fitness gym in Hubli. Launch 20 Jan 2027, budget 45k. No online payments. Phase 2 mein trainer booking app maybe. Wait, flyer says launch 28 Jan 2027.';
    const revHubli = analyze(hubliReq, { now: NOW });
    const editedHubli = recordSentQuestions(editField(createDraft(revHubli), 'deliverable', 'Gym marketing website (Hubli)'));
    const incHubli = editedHubli.questions.filter((q) => q.included);
    const p2Num = incHubli.findIndex((q) => /Phase 2 mein trainer booking app maybe/i.test(q.text)) + 1;
    const hubliAnalysis = analyzeReply({ request: hubliReq, replies: [] }, revHubli, editedHubli, `1B\n${p2Num}B`, { now: NOW });
    const deferChange = hubliAnalysis.changes.find((c) => c.kind === 'defers')!;
    expect(deferChange).toBeDefined();
    expect(deferChange.touchesEditedField).toBe(false);
    const hubliApplied = applyReply(
      { request: hubliReq, replies: [] },
      revHubli,
      editedHubli,
      hubliAnalysis,
      hubliAnalysis.changes.map((c) => c.id),
      {},
    );
    expect(hubliApplied.draft.fields.find((f) => f.key === 'deliverable')?.value).toBe('Gym marketing website (Hubli)');
    expect(laterEntries(hubliApplied.draft, hubliApplied.review).some((l) => /Mobile app/i.test(l.value))).toBe(true);
    expect(hubliApplied.review.questions.some((q) => /Phase 2 mein trainer booking app maybe/i.test(q.text))).toBe(false);
  });
});
