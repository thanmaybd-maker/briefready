// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyze,
  analyzeReply,
  applyReply,
  briefMarkdown,
  createDraft,
  editField,
  recordSentQuestions,
  reviewPackMarkdown,
} from '../engine';
import { liveSnapshot, receiveLive } from './liveMerge';
import { buildClientSharePayload } from './clientLink';
import { clientOptions } from './changes';
import { AskPage } from './ReviewSteps';
import { SavedBriefsDrawer } from './SavedBriefsDrawer';
import { SAVED_BRIEFS_KEY, deleteSavedBrief, loadSavedBriefs, upsertSavedBrief } from './savedBriefs';
import type { SavedBriefEntry } from './savedBriefs';
import type { StoredSession } from '../utils/storage';

const NOW = new Date('2026-12-14T12:00:00Z');

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

function fullBrief(text: string) {
  const review = analyze(text, { now: NOW });
  const draft = createDraft(review);
  return {
    review,
    draft,
    md: reviewPackMarkdown(draft, review),
    client: buildClientSharePayload(draft, review),
  };
}

describe('25 Browser Findings PDF (Cases 01–25) & Page 27 Regression Controls', () => {
  it('Case 01: binds single-page section names to 1 page and preserves genuine 5-page control', () => {
    const one = fullBrief('Build a website. One page only, with Home, About, Services, FAQ and Contact sections.');
    const pageField = one.review.brief.find((b) => b.key === 'pages')?.value ?? '';
    expect(pageField).toContain('1 page');
    expect(pageField).toContain('Home');
    expect(pageField).toContain('Contact sections');
    expect(one.md).not.toContain('[ ] Home page');
    expect(one.md).not.toContain('[ ] Contact page');
    expect(one.client.launch.some((x) => /^Home page$/i.test(x))).toBe(false);

    const five = fullBrief('Build a website. Five pages: Home, About, Services, FAQ and Contact.');
    expect(five.md).toContain('[ ] 5 pages');
    expect(five.md).toContain('[ ] Home page');
    expect(five.md).toContain('[ ] Contact page');
  });

  it('Case 02: excludes "not WordPress" cleanly and keeps existing domain in hosting, while keeping "Webflow and WordPress" as conflict/options', () => {
    const neg = fullBrief('Build a website in Webflow, not WordPress. Keep the current domain.');
    const platform = neg.review.brief.find((b) => b.key === 'platform')?.value ?? '';
    const excl = neg.review.brief.find((b) => b.key === 'exclusions')?.value ?? '';
    expect(platform).toBe('Webflow');
    expect(excl).toContain('WordPress');
    expect(neg.md).not.toContain('[ ] Keep the current domain');
    expect(neg.review.brief.find((b) => b.key === 'hosting')?.value ?? '').toContain('Keep the current domain');

    const both = fullBrief('Build a website in Webflow and WordPress.');
    const bothPlat = both.review.brief.find((b) => b.key === 'platform')?.value ?? '';
    expect(bothPlat).toContain('Webflow');
    expect(bothPlat).toContain('WordPress');
  });

  it('Case 03: parses integration replacement direction (Mailchimp -> Brevo) while keeping Stripe and migration task', () => {
    const res = fullBrief('Build a website. Replace Mailchimp with Brevo. Keep Stripe.');
    const ints = res.review.brief.find((b) => b.key === 'integrations')?.value ?? '';
    expect(ints).toContain('Brevo');
    expect(ints).toContain('Stripe');
    expect(ints).not.toContain('Mailchimp');
    expect(res.md).toContain('Replace Mailchimp with Brevo');
  });

  it('Case 04 & Page 27 currencies: preserves full European €3.500,00 token, marks bare €3.500 ambiguous, and preserves ₹1,25,000 + INR 1,20,000 GST', () => {
    const eur = fullBrief('We need a new website in English. Budget €3.500,00. Launch on 31 January 2027.');
    expect(eur.review.brief.find((b) => b.key === 'budget')?.value).toBe('€3.500,00');

    const ambig = fullBrief('We need a website. Budget €3.500.');
    expect(ambig.review.decisions.find((d) => d.key === 'budget')?.label).toBe('unclear');

    const us = fullBrief('We need a website. Budget €3,500.00.');
    expect(us.review.brief.find((b) => b.key === 'budget')?.value).toBe('€3,500.00');

    const inr = fullBrief('We need a website. Budget ₹1,25,000.');
    expect(inr.review.brief.find((b) => b.key === 'budget')?.value).toBe('₹1,25,000');

    const gst = fullBrief('We need a website. Budget INR 1,20,000 plus 18% GST.');
    expect(gst.review.brief.find((b) => b.key === 'budget')?.value).toContain('INR 1,20,000');
  });

  it('Case 05: retains handover source files and admin access without implying an Admin dashboard', () => {
    const res = fullBrief('Build a website. Give us source files and admin access at handover.');
    expect(res.review.brief.find((b) => b.key === 'acceptance')?.value ?? '').toMatch(/source files and admin access/i);
    expect(res.md).toMatch(/source files and admin access at handover/i);
    expect(res.md).not.toContain('Admin dashboard');
  });

  it('Case 06: keeps ₹50,000 build fee separate from ₹2,000 per month maintenance without conflict', () => {
    const res = fullBrief('Build a website. The one-time build fee is ₹50,000. Maintenance costs ₹2,000 per month after launch.');
    expect(res.review.decisions.find((d) => d.key === 'budget')?.label).toBe('confirmed');
    const budget = res.review.brief.find((b) => b.key === 'budget')?.value ?? '';
    expect(budget).toContain('₹50,000');
    expect(budget).toContain('₹2,000 per month after launch');
  });

  it('Case 07: routes mismatched/ambiguous client link answers (03/04/2027, Pune, Not me, date-as-platform, Nobody) to review while keeping ₹35,000 applied', () => {
    const base = analyze('Build a website for a yoga instructor.', { now: NOW });
    const baseDraft = createDraft(base);
    const qId = (dec: string) => baseDraft.questions.find((q) => q.decision === dec)?.id ?? `q-${dec}`;
    const res = receiveLive(baseDraft, base, liveSnapshot(baseDraft, base), {
      id: 'live-case07',
      version: 1,
      seq: 1,
      answers: [
        { questionId: qId('deadline'), kind: 'text' as const, text: '03/04/2027' },
        { questionId: qId('pages'), kind: 'text' as const, text: 'Pune' },
        { questionId: qId('budget'), kind: 'text' as const, text: '₹35,000' },
        { questionId: qId('content'), kind: 'text' as const, text: 'Not me' },
        { questionId: qId('platform'), kind: 'text' as const, text: '19 March 2027' },
        { questionId: qId('acceptance'), kind: 'text' as const, text: 'Nobody' },
      ],
    });
    expect(res.liveHistory?.filter((h) => h.status === 'applied')).toHaveLength(1);
    expect(res.pendingReplyConflicts?.length).toBe(5);
    expect(res.fields.find((f) => f.key === 'budget')?.value).toBe('₹35,000');
    expect(res.fields.find((f) => f.key === 'platform')?.value).toBeNull();
  });

  it('Case 08 & 09 & Page 27 dates: distinguishes before+not-on, no-earlier-than, no-later-than, and end of February 2027', () => {
    const before = fullBrief('Build a website. The site must launch before 10 May 2027, not on 10 May.');
    expect(before.review.brief.find((b) => b.key === 'deadline')?.value).toBe('before 10 May 2027, not on 10 May (2027-05-10)');
    expect(before.review.brief.find((b) => b.key === 'exclusions')?.value).toBeNull();
    expect(before.client.excluded).toEqual([]);

    const earliest = fullBrief('Build a website. Go live no earlier than 1 May 2027.');
    expect(earliest.review.decisions.find((d) => d.key === 'deadline')?.label).toBe('unclear');
    expect(earliest.review.brief.find((b) => b.key === 'exclusions')?.value).toBeNull();
    const deadQ = earliest.review.questions.find((q) => q.decision === 'deadline')?.text ?? '';
    expect(deadQ).toMatch(/no earlier than 1 May 2027/i);

    const latest = fullBrief('Build a website. Go live no later than 1 May 2027.');
    expect(latest.review.brief.find((b) => b.key === 'deadline')?.value).toBe('by 1 May 2027 (2027-05-01)');

    const endFeb = fullBrief('Build a website. Launch at end of February 2027.');
    expect(endFeb.review.brief.find((b) => b.key === 'deadline')?.value).toMatch(/2027-02-28/);
  });

  it('Case 10: guest checkout does not invent Online payments; COD and Stripe online controls behave accurately', () => {
    const guest = fullBrief('Need an online store with a product catalog and cart. Checkout must be guest-only. No customer accounts.');
    const feat = guest.review.brief.find((b) => b.key === 'features')?.value ?? '';
    const excl = guest.review.brief.find((b) => b.key === 'exclusions')?.value ?? '';
    expect(feat).toContain('Guest checkout');
    expect(feat).not.toContain('Online payments');
    expect(excl).toContain('User login and accounts');

    const cod = fullBrief('Need an online store with cash on delivery only.');
    expect(cod.review.brief.find((b) => b.key === 'features')?.value ?? '').not.toContain('Online payments');

    const stripe = fullBrief('Need an online store. Customers pay online via Stripe.');
    expect(stripe.review.brief.find((b) => b.key === 'features')?.value ?? '').toContain('Online payments');
  });

  it('Case 11: preserves negative customer action beside positive action across "but" without mutating staff actions', () => {
    const res = fullBrief('Build a booking website. Customers must be able to reschedule but cannot cancel.');
    const feat = res.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(feat).toContain('Customers can reschedule');
    expect(feat).toContain('Customers cannot cancel');
    expect(res.md).toContain('[ ] Customers cannot cancel');
    expect(res.client.launch).toContain('Customers cannot cancel');

    const rev = fullBrief('Build a booking website. Customers cannot reschedule but can cancel. Staff can cancel.');
    const revFeat = rev.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(revFeat).toContain('Customers cannot reschedule');
    expect(revFeat).toContain('Customers can cancel');
    expect(revFeat).toContain('Staff can cancel');
  });

  it('Case 12: flags missing named page when exact count > listed pages, while exempting illustrative "such as"', () => {
    const mismatch = fullBrief('Build a website with exactly five pages: Home, About, Blog and Contact.');
    expect(mismatch.review.decisions.find((d) => d.key === 'pages')?.label).toBe('unclear');
    const q = mismatch.review.questions.find((x) => x.decision === 'pages')?.text ?? '';
    expect(q).toMatch(/5 pages|missing|4 pages/i);

    const illus = fullBrief('Build a website with five pages, including such as Home, About, Blog and Contact.');
    expect(illus.review.decisions.find((d) => d.key === 'pages')?.label).toBe('confirmed');
  });

  it('Case 13: retains staging preview milestone separately from launch deadline without conflict', () => {
    const res = fullBrief('Create a website. Provide a staging preview by 1 March 2027 and launch the public site by 15 March 2027.');
    expect(res.review.decisions.find((d) => d.key === 'deadline')?.label).toBe('confirmed');
    expect(res.review.brief.find((b) => b.key === 'deadline')?.value).toBe('15 March 2027 (2027-03-15)');
    expect(res.review.brief.find((b) => b.key === 'features')?.value ?? '').toContain('Staging preview by 1 March 2027');
  });

  it('Case 14: keeps "Pay on delivery only" verbatim as payment rule, leaving bare "Delivery only" intact', () => {
    const res = fullBrief('Create an online shop. Pay on delivery only. We do not accept cards or UPI.');
    const feat = res.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(feat).toContain('Pay on delivery only');
    expect(feat).not.toMatch(/(?:^|;\s*)Delivery only(?:$|;)/);
    expect(res.review.findings.some((f) => f.value === 'Pay on delivery only' && f.spans[0]?.text === 'Pay on delivery only')).toBe(true);

    const deliv = fullBrief('Create an online shop. Delivery only.');
    expect(deliv.review.brief.find((b) => b.key === 'features')?.value ?? '').toContain('Delivery only');
  });

  it('Case 15: retains per-extra-page unit fee separately from ₹35,000 fee and 5-page count', () => {
    const res = fullBrief('Build a five-page website. Each extra page costs ₹2,000. The base project fee is ₹35,000.');
    expect(res.review.decisions.find((d) => d.key === 'budget')?.label).toBe('confirmed');
    expect(res.review.decisions.find((d) => d.key === 'pages')?.label).toBe('confirmed');
    const budget = res.review.brief.find((b) => b.key === 'budget')?.value ?? '';
    expect(budget).toContain('₹35,000');
    expect(budget).toContain('Each extra page costs ₹2,000');
  });

  it('Case 16: gives saved briefs distinct accessible action names and Undo delete recovery', () => {
    const store = window.localStorage;
    const reqA = 'Build a website for the theatre. Budget ₹25,000. Launch by 19 March 2027. Add a contact form.';
    const reqB = 'Build a website for our dentist. Budget ₹75,000. Add online booking.';
    const mkSession = (id: string, req: string, savedAt: string): StoredSession => {
      const r = analyze(req, { now: NOW });
      const d = createDraft(r);
      return {
        v: 1,
        projectId: id,
        savedAt,
        request: req,
        draft: d,
        findingChanges: [],
        view: 'review',
        conversation: { request: req, replies: [] },
        appliedReplies: [],
        replyChangedDecisions: [],
        activeLedgerDoc: 'request',
      };
    };
    upsertSavedBrief(mkSession('id-a', reqA, '2026-12-14T09:00:00Z'), store);
    upsertSavedBrief(mkSession('id-b', reqB, '2026-12-14T10:00:00Z'), store);
    expect(store.getItem(SAVED_BRIEFS_KEY)).toBeTruthy();

    let currentEntries: SavedBriefEntry[] = loadSavedBriefs(store) ?? [];
    const onSaveCurrent = vi.fn();
    const onLoadEntry = vi.fn();
    const onClose = vi.fn();
    const onDeleteEntry = (id: string) => {
      currentEntries = deleteSavedBrief(id, store) ?? [];
      return true;
    };
    const onImportEntries = (imported: SavedBriefEntry[]) => {
      for (const item of imported) upsertSavedBrief(item.session, store);
      currentEntries = loadSavedBriefs(store) ?? [];
      return true;
    };
    const makeDrawer = () => (
      <SavedBriefsDrawer
        open
        entries={currentEntries}
        canSaveCurrent={false}
        onSaveCurrent={onSaveCurrent}
        onLoadEntry={onLoadEntry}
        onDeleteEntry={onDeleteEntry}
        onImportEntries={onImportEntries}
        onClose={onClose}
      />
    );
    const { rerender } = render(makeDrawer());
    const openButtons = screen.getAllByRole('button', { name: /^Open /i });
    const deleteButtons = screen.getAllByRole('button', { name: /^Delete /i });
    expect(openButtons[0]!.getAttribute('aria-label')).not.toBe(openButtons[1]!.getAttribute('aria-label'));
    expect(deleteButtons[0]!.getAttribute('aria-label')).not.toBe(deleteButtons[1]!.getAttribute('aria-label'));

    const deleteTheatre = screen.getByRole('button', { name: /Delete .*theatre/i });
    fireEvent.click(deleteTheatre);
    expect(loadSavedBriefs(store)).toHaveLength(1);
    rerender(makeDrawer());
    const undoBtn = screen.getByRole('button', { name: 'Undo delete' });
    fireEvent.click(undoBtn);
    expect(loadSavedBriefs(store)).toHaveLength(2);
  });

  it('Case 17: keeps free pickup & conditional shipping below ₹999 in Core features and out of Budget', () => {
    const res = fullBrief('Build an online shop. Local pickup is free. Charge ₹150 for shipping on orders below ₹999. Pay cash on delivery only.');
    const feat = res.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(feat).toContain('Local pickup is free');
    expect(feat).toContain('Charge ₹150 for shipping on orders below ₹999');
    expect(feat).toContain('Pay on delivery only');
    expect(res.review.decisions.find((d) => d.key === 'budget')?.label).toBe('missing');
  });

  it('Case 18: keeps opening interval (9 AM to 5 PM) and booking cutoff rules without conflating hours as slots', () => {
    const res = fullBrief('We need a restaurant website. Opening hours are 9 AM to 5 PM. Bookings close 24 hours before each visit.');
    const feat = res.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(feat).toContain('Opening hours: 9 AM to 5 PM');
    expect(feat).toContain('Bookings close 24 hours before each visit');
  });

  it('Case 19 & 20: preserves CSV export requirement with manager rule, and keeps lead routing private from client links', () => {
    const c19 = fullBrief('Build a website. We need an admin panel for exporting orders to CSV. Only managers can export.');
    const c19Feat = c19.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(c19Feat).toContain('Admin dashboard');
    expect(c19Feat).toContain('Export orders to CSV');
    expect(c19Feat).toContain('Only managers can export');

    const c20 = fullBrief('Build a landing page with a lead form. The client wants leads emailed to sales@example.com. No public email address.');
    expect(c20.review.brief.find((b) => b.key === 'features')?.value ?? '').toContain('sales@example.com');
    expect(c20.review.brief.find((b) => b.key === 'exclusions')?.value ?? '').toContain('Public email address');
    expect(c20.client.launch.some((x) => x.includes('sales@example.com'))).toBe(false);
  });

  it('Case 21 & 22: settles hosting when "We own domain. We need you to provide hosting." and allows bilingual labels with no translation widget', () => {
    const c21 = fullBrief('Build a website. We own the domain. We need you to provide hosting.');
    expect(c21.review.decisions.find((d) => d.key === 'hosting')?.label).toBe('confirmed');
    expect(c21.review.questions.some((q) => q.decision === 'hosting')).toBe(false);

    const c22 = fullBrief('Build a web app. All UI labels must be in Hindi and English. No translation widget.');
    expect(c22.review.questions.some((q) => /single-language|hindi and english/i.test(q.text) && /translation widget/i.test(q.text))).toBe(false);
    expect(c22.review.brief.find((b) => b.key === 'exclusions')?.value ?? '').toMatch(/translation widget/i);

    const mono = fullBrief('Build a web app. All UI labels must be in Hindi and English. English only content.');
    expect(mono.review.questions.some((q) => /language|english|translation/i.test(q.text))).toBe(true);
  });

  it('Case 23, 24 & 25: preserves warranty & billable new work, 7-day invoice window (keeping fee/deadline open), and role-scoped permissions', () => {
    const c23 = fullBrief('Build a website. A 12-month bug-fix warranty is included. New features are billable.');
    const acc = c23.review.brief.find((b) => b.key === 'acceptance')?.value ?? '';
    expect(acc).toContain('12-month bug-fix warranty');
    expect(acc).toContain('New features are billable');

    const c24 = fullBrief('Build a website. All invoices are payable within 7 days.');
    expect(c24.review.brief.find((b) => b.key === 'budget')?.value ?? '').toContain('All invoices are payable within 7 days');
    expect(c24.review.decisions.find((d) => d.key === 'budget')?.label).toBe('unclear');
    expect(c24.review.decisions.find((d) => d.key === 'deadline')?.label).toBe('missing');

    const c25 = fullBrief('Build a web app. Admins may delete accounts but customers may only view their own profile.');
    const feat = c25.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(feat).toContain('Admins may delete accounts');
    expect(feat).toContain('Customers may only view their own profile');
  });

  it('Page 27 regression controls: historical platform/date ignored and budget edit keeps original quote wording while updating agreement', () => {
    const hist = fullBrief('Our old site used WordPress in 2022. We require a new website built on Webflow by 10 January 2027.');
    expect(hist.review.brief.find((b) => b.key === 'platform')?.value).toBe('Webflow');
    expect(hist.review.brief.find((b) => b.key === 'deadline')?.value).toBe('10 January 2027 (2027-01-10)');

    const rev = analyze('Build a website. Budget is ₹25,000.', { now: NOW });
    const d1 = createDraft(rev);
    const d2 = editField(d1, 'budget', '₹42,000');
    const md = briefMarkdown(d2, rev);
    expect(md).toContain('**Budget:** ₹42,000');
    expect(md).toContain('Budget is ₹25,000');
  });
});

describe('Judge-Facing Faults, Screenshot UI & Client-View Consistency', () => {
  it('routes numbered pick "2) B" after two applied replies to open Q2 (Platform) rather than stale Q2 (Budget)', () => {
    const req = 'Build a bakery website. We have text and images. Hosting is with Hostinger.';
    const rev = analyze(req, { now: NOW });
    let draft = createDraft(rev);
    draft = recordSentQuestions(draft, (q) => clientOptions(q, draft));
    let conv = { request: req, replies: [] as { index: number; text: string }[] };

    const a1 = analyzeReply(conv, rev, draft, 'Deadline: 20 March 2027', { now: NOW });
    const out1 = applyReply(conv, rev, draft, a1, a1.changes.map((c) => c.id));
    conv = out1.conversation;

    const a2 = analyzeReply(conv, out1.review, out1.draft, 'Budget is ₹30,000', { now: NOW });
    const out2 = applyReply(conv, out1.review, out1.draft, a2, a2.changes.map((c) => c.id));
    conv = out2.conversation;

    const openList = out2.draft.questions.filter((q) => q.included);
    const platIdx = openList.findIndex((q) => q.decision === 'platform') + 1;
    expect(platIdx).toBeGreaterThan(0);

    const a3 = analyzeReply(conv, out2.review, out2.draft, `${platIdx}) B`, { now: NOW });
    expect(a3.changes[0]?.decision).toBe('platform');
    expect(a3.changes[0]?.after.value).toBe('WordPress');
  });

  it('handles "1) b - not neded, whatsapp is enuf" without confirming "Whatsapp is enuf" in launch scope', () => {
    const rev = analyze('Build a restaurant website. Maybe online ordering.', { now: NOW });
    let draft = createDraft(rev);
    draft = recordSentQuestions(draft, (q) => clientOptions(q, draft));
    const idx = draft.sentQuestionIds!.indexOf(draft.questions.find((q) => /online ordering/i.test(q.text))!.id) + 1;

    const analysis = analyzeReply({ request: rev.request, replies: [] }, rev, draft, `${idx}) b - not neded, whatsapp is enuf`, { now: NOW });
    const out = applyReply({ request: rev.request, replies: [] }, rev, draft, analysis, analysis.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    const feat = out.draft.fields.find((f) => f.key === 'features')?.value ?? '';
    expect(feat.toLowerCase()).not.toContain('enuf');
    expect(out.draft.fields.find((f) => f.key === 'exclusions')?.value ?? '').toMatch(/online ordering/i);
  });

  it('resolves emphatic "budget final final 75,000 rs" over earlier 45k, and normalizes Hinglish + closes Online ordering', () => {
    const rev = analyze('Build a restaurant website. Budget 45k. Maybe online ordering.', { now: NOW });
    let draft = createDraft(rev);
    draft = recordSentQuestions(draft, (q) => clientOptions(q, draft));
    const reply = 'Earlier 45k. budget final final 75,000 rs\nBhai online ordering chahiye, razorpay lagao';
    const analysis = analyzeReply({ request: rev.request, replies: [] }, rev, draft, reply, { now: NOW });

    const budgetChange = analysis.changes.find((c) => c.decision === 'budget' && c.after.label === 'confirmed');
    expect(budgetChange?.after.value).toContain('75,000');

    const ordering = analysis.changes.find((c) => c.decision === 'features');
    const razorpay = analysis.changes.find((c) => c.decision === 'integrations');
    expect(ordering?.after.value).toBe('Online ordering');
    expect(razorpay?.after.value).toBe('Razorpay');

    const out = applyReply({ request: rev.request, replies: [] }, rev, draft, analysis, analysis.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    expect(out.draft.fields.find((f) => f.key === 'integrations')?.value).toContain('Razorpay');
    expect(out.draft.fields.find((f) => f.key === 'integrations')?.value?.toLowerCase()).not.toContain('bhai');
    expect(out.draft.questions.some((q) => q.included && /online ordering/i.test(q.text))).toBe(false);
  });

  it('handles Saree store & FINAL: overrides + keeps client share payload free of internal jargon & conflicting UPI', () => {
    const saree = fullBrief('Build a saree store with 60 products, cash on delivery, no international shipping.');
    expect(saree.review.brief.find((b) => b.key === 'deliverable')?.value).toBe('Online store');
    const sFeat = saree.review.brief.find((b) => b.key === 'features')?.value ?? '';
    expect(sFeat).toContain('60 products');
    expect(sFeat).toContain('Cash on delivery');
    expect(saree.review.brief.find((b) => b.key === 'exclusions')?.value ?? '').toMatch(/international shipping/i);

    const fin = fullBrief('Build a bakery website. Maybe 5 pages, budget around 40k, maybe Feb. FINAL: 6 pages, budget 25000, by 31 Jan.');
    expect(fin.review.brief.find((b) => b.key === 'pages')?.value).toBe('6 pages');
    expect(fin.review.brief.find((b) => b.key === 'budget')?.value).toBe('25000');
    expect(fin.review.brief.find((b) => b.key === 'deadline')?.value).toBe('31 Jan (2027-01-31)');

    // Client view contradictions: UPI conflict leaves UPI out of Launch, and tentative note drops internal jargon
    const rev = analyze('Build a website. Customers pay via UPI. No online payments. We want SEO.', { now: NOW });
    const d = createDraft(rev);
    const payload = buildClientSharePayload(d, rev);
    expect(payload.launch.some((x) => /\bUPI\b/i.test(x))).toBe(false);
    expect(payload.questions.every((q) => !/I filed this under/i.test(q.text))).toBe(true);
  });

  it('renders Step 3 Preview all rows using multi-line textareas instead of clipped single-line inputs', () => {
    const rev = analyze('Build a website for our shop with 4-5 pages, before Diwali, maybe a blog later.', { now: NOW });
    const draft = createDraft(rev);
    render(<AskPage draft={draft} review={rev} dispatch={vi.fn()} />);
    const preview = screen.getByRole('region', { name: 'Outgoing questions' });
    const toggleBtn = within(preview).getByRole('button', { name: /Preview all/i });
    if (toggleBtn.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggleBtn);
    const textboxes = within(preview).getAllByRole('textbox');
    expect(textboxes.length).toBeGreaterThan(0);
    expect(textboxes[0]!.tagName).toBe('TEXTAREA');
    expect(preview.querySelector('.outgoing-preview__head')).toBeTruthy();
  });
});
