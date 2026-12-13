import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, laterEntries, recordSentQuestions, verifyGrounding } from '../index';
import type { Conversation } from '../types';

const NOW = new Date('2026-12-14T03:30:00+05:30');

function simulateReply(request: string, replyText: string, customQuestions?: string[]) {
  const review = analyze(request, { now: NOW });
  let draft = createDraft(review);
  if (customQuestions) {
    draft = {
      ...draft,
      questions: customQuestions.map((text, i) => ({
        id: `sent-${i + 1}`,
        decision: null,
        tier: null,
        text,
        original: text,
        included: true,
        edited: false,
        added: true,
      })),
      reserve: [],
    };
  }
  const sent = recordSentQuestions(draft);
  const conv: Conversation = { request, replies: [] };
  const analysis = analyzeReply(conv, review, sent, replyText, { now: NOW });
  const accepted = analysis.changes.filter((c) => c.defaultAccept).map((c) => c.id);
  const merged = applyReply(conv, review, sent, analysis, accepted, {});
  return { review, sent, analysis, merged };
}

describe('Freelancer usability session (USER_TESTING.md) and reply generalization', () => {
  it('merges Crumbs & Co. client reply accurately with zero cross-field corruption', () => {
    const request =
      'hi! need a website for my bakery Crumbs & Co. 5 pages i think - home, menu, about, gallery, contact. ' +
      'people should be able to order cakes online and pay by UPI. no blog pls. budget around 40k. ' +
      'want it live before christmas, maybe 20 dec? our insta bio says launching 15 dec though. ' +
      'later we might do a mobile app and a loyalty program';
    const reply =
      '1. yes 5 pages is fine\n' +
      '2. go with 20 dec, the insta one was a mistake\n' +
      '3. upi only, no cards\n' +
      'app can wait till next year';

    const { analysis, merged } = simulateReply(request, reply);
    const deliv = merged.draft.fields.find((f) => f.key === 'deliverable')?.value ?? '';
    const pages = merged.draft.fields.find((f) => f.key === 'pages')?.value ?? '';
    const deadline = merged.draft.fields.find((f) => f.key === 'deadline')?.value ?? '';
    const excl = merged.draft.fields.find((f) => f.key === 'exclusions')?.value ?? '';
    const laterVals = laterEntries(merged.draft, merged.review).map((l) => l.value.toLowerCase());

    expect(deliv).not.toMatch(/mistake/i);
    expect(pages).toMatch(/5 pages/i);
    expect(pages).not.toMatch(/upi/i);
    expect(deadline).toMatch(/2026-12-20/);
    expect(excl).toMatch(/cards/i);
    expect(laterVals.some((v) => /app/.test(v))).toBe(true);
    expect(analysis.changes.some((c) => c.kind === 'defers' && c.decision === 'deliverable')).toBe(true);
    const docs = {
      request: merged.conversation.request,
      ...Object.fromEntries(merged.conversation.replies.map((r) => [`reply-${r.index}`, r.text])),
    };
    expect(verifyGrounding(docs, merged.review.findings, merged.review.brief).ok).toBe(true);
  });

  it('ignores meta retraction/typo clauses and paraphrased delegation replies', () => {
    const { analysis: a1, merged: m1 } = simulateReply(
      'Need a dental site. Launch 10 April or 14 April? Pages: Home, Contact.',
      '1. use 14 April, the brochure date was a typo',
      ['Which date is the real launch date?'],
    );
    expect(m1.draft.fields.find((f) => f.key === 'deadline')?.value).toMatch(/2027-04-14/);
    expect(a1.changes.some((c) => /typo/i.test(c.after.value ?? ''))).toBe(false);

    const { analysis: a2 } = simulateReply(
      'Need a tutoring site. Budget maybe 30k.',
      'Sab theek hai, please proceed as you think best.',
      ['What is the budget?', 'When do you want to launch?'],
    );
    expect(a2.changes.filter((c) => c.defaultAccept)).toHaveLength(0);
  });

  it('answers custom date-confirmation questions on a bare "1. Yes." reply', () => {
    const { merged } = simulateReply(
      'Site for our dentist in Jaipur. Pages: Home, Contact. Launch 15 May?',
      '1. Yes.',
      ['Is 15 May confirmed as the launch date?', 'What is the budget?'],
    );
    expect(merged.draft.fields.find((f) => f.key === 'deadline')?.value).toMatch(/2027-05-15/);
  });
});

describe('Implied conflicts, clean non-conflicts, and routing generalization', () => {
  it.each([
    [
      'alerts without storing phone/email',
      'Want buyers to receive automated shipment-status alerts by SMS and email on dispatch. We will not store any customer phone numbers or email addresses anywhere.',
      /Alerts with no contact details/i,
    ],
    [
      'slot picking with avoid scheduling calendar tool',
      'Website with online session booking where clients pick an available time slot. Please avoid any scheduling calendar or availability management tool.',
      /Online booking without a booking calendar/i,
    ],
    [
      'self-publishing on pure static HTML brochure',
      'Artists should be able to publish new prints and adjust stock prices themselves every morning. Deploy as a pure static HTML brochure on Netlify with zero CMS.',
      /Self-editing without an editor/i,
    ],
    [
      'live chat vs IT policy forbidding external scripts',
      'We want an interactive live chat widget on every page. Our IT security policy forbids loading any external third-party scripts on the domain.',
      /Third-party feature with no third-party scripts/i,
    ],
    [
      'pause/skip delivery themselves vs no customer sign-in',
      'Customers must be able to pause or skip next week delivery themselves on the website. Do not build any customer sign-in or account management.',
      /Personal data without accounts/i,
    ],
    [
      'teachers upload PDFs vs no file uploads',
      'Coaching portal where teachers upload weekly PDF notes directly via the website. Keep everything read-only with no file uploads of any kind.',
      /Stored data without a database/i,
    ],
    [
      'live Google Maps traffic vs 100% offline',
      'Showcase site with an embedded Google Maps explorer showing live traffic. The site must work 100% offline with zero internet calls or external map APIs.',
      /Live content on an offline screen/i,
    ],
    [
      'live stock quantities vs manual weekly Excel sheet',
      'Live warehouse inventory ticker showing real-time stock quantities. Our factory only emails a manual Excel stock sheet once every Sunday night.',
      /Live inventory from periodic snapshots/i,
    ],
    [
      'Google-indexed profiles vs members-only login',
      'All alumni profiles should be indexed by Google so anyone can search graduates. Legal requires that alumni profiles stay hidden behind a verified members-only login.',
      /Public search for login-only content/i,
    ],
    [
      'per-item rate exceeding strict all-inclusive total cap',
      'Must support 12 distinct product lines at ₹8,000 per line page. Total project budget is strictly capped at ₹50,000 all-inclusive.',
      /Per-item price times the count exceeds the total/i,
    ],
  ])('flags implied conflict: %s', (_label, text, expectedTitleRe) => {
    const r = analyze(text, { now: NOW });
    const tensions = r.findings.filter((f) => f.kind === 'tension' || f.kind === 'conflict');
    expect(tensions.length).toBeGreaterThanOrEqual(1);
    expect(tensions.some((f) => expectedTitleRe.test(f.value))).toBe(true);
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it('distinguishes early delivery before a named conference from post-event late delivery', () => {
    const clean = analyze(
      'Website for our annual tech conference on 25 April 2027. Please deliver the completed site by 10 April 2027 so attendees can register early.',
      { now: NOW },
    );
    expect(clean.findings.filter((f) => f.decision === 'deadline' && (f.kind === 'conflict' || f.kind === 'tension'))).toHaveLength(0);
    expect(clean.brief.find((b) => b.key === 'deadline')?.value).toMatch(/2027-04-10/);
  });

  it('routes copywriting to content, investor demo date to deadline, and pop-up/autoplay exclusions', () => {
    const r = analyze(
      'Copywriting needs to be done by your side. Target go-live is before our investor demo on 28 February. Keep it super clean and strictly no pop-up ads or auto-playing videos.',
      { now: NOW },
    );
    expect(r.findings.some((f) => f.decision === 'content' && /copywriting/i.test(f.spans.map((s) => s.text).join(' ')))).toBe(true);
    expect(r.brief.find((b) => b.key === 'deadline')?.value).toMatch(/2027-02-28/);
    const excl = r.findings.filter((f) => f.decision === 'exclusions' || f.kind === 'exclusion').map((f) => f.value.toLowerCase()).join(' | ');
    expect(excl).toMatch(/pop-?up|auto-?playing video/);
  });
});

describe('Launch vs Later generalization (headings, subsequent phase, MVP lists)', () => {
  it('separates Future roadmap bullets and subsequent-phase items from Launch scope', () => {
    const r = analyze(
      'MVP for our pet clinic app: appointment request form, vaccination tracker, and emergency hotline button.\n' +
        'Future roadmap:\n- Pet food subscription\n- Grooming video consults\n' +
        'In a subsequent phase we plan to introduce an interactive ROI calculator.',
      { now: NOW },
    );
    const launchText = [...r.brief.map((b) => b.value ?? ''), ...r.checklist.filter((x) => !x.open && x.phase !== 'later').map((x) => x.text)].join(' | ');
    const laterText = [...laterEntries({ ...createDraft(r) }, r).map((l) => l.value), ...r.checklist.filter((x) => x.phase === 'later').map((x) => x.text)].join(' | ');

    expect(launchText).toMatch(/vaccination tracker/i);
    expect(launchText).toMatch(/emergency hotline button/i);
    expect(launchText).not.toMatch(/subscription|grooming|roi calculator/i);
    expect(laterText).toMatch(/Memberships and subscriptions|Pet food subscription/i);
    expect(laterText).toMatch(/Grooming video consults/i);
    expect(laterText).toMatch(/ROI calculator/i);
  });

  it('extracts launch lists after "Right now just ship"', () => {
    const r = analyze(
      'Build a sports academy portal. Right now just ship coach profiles, batch timings, and fee payment via Razorpay.',
      { now: NOW },
    );
    const launchText = [...r.brief.map((b) => b.value ?? ''), ...r.checklist.filter((x) => !x.open && x.phase !== 'later').map((x) => x.text)].join(' | ');
    expect(launchText).toMatch(/coach profiles/i);
    expect(launchText).toMatch(/batch timings/i);
    expect(launchText).toMatch(/Razorpay/i);
  });
});
