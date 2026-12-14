import { describe, expect, it } from 'vitest';
import {
  addChecklistItem,
  addCloudItem,
  addCustomWording,
  addQuestion,
  addQuestionOption,
  analyze,
  analyzeReply,
  applyFindingChanges,
  applyReply,
  briefMarkdown,
  briefPlainText,
  briefPrompt,
  checklistMarkdown,
  checklistPlainText,
  createDraft,
  editField,
  isSettledLaunchField,
  laterEntries,
  launchFieldValue,
  moveChecklistItem,
  moveQuestion,
  projectScope,
  rebaseDraft,
  recordSentQuestions,
  removeChecklistItem,
  resetField,
  saveReviewAnswer,
  settledLaunchCount,
  toggleChecklistItem,
  undoDecision,
} from '../index';
import { auditCloud, proposalAllowed } from '../../ai/proposal-audit';
import { decidable, decideOpenPoints, excludedText } from '../../ui/decide';
import { buildAgentSpecMarkdown } from '../../utils/specExport';
import { hasManualChanges } from '../../utils/formatters';
import { isValidStoredSession, type StoredSession } from '../../utils/storage';
import { mergeSavedBriefs, upsertSavedBrief, type SavedBriefEntry } from '../../ui/savedBriefs';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

describe('Phase 10A RED regression tests: Engine, AI & Storage integrity', () => {
  it('NEW-04: editField prunes stale materialized field-<key>-* rows and prevents index collision / resurrection', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    d = editField(d, 'features', 'Blog; FAQ');
    // Materialize field-features-1 ("FAQ") into Later
    d = moveChecklistItem(d, 'field-features-1', 'later');
    expect(laterEntries(d, rev).some((e) => e.value === 'FAQ')).toBe(true);
    // Now edit features to completely replace items
    d = editField(d, 'features', 'Booking; Contact form');
    expect(laterEntries(d, rev).some((e) => e.value === 'FAQ')).toBe(false);
    expect(d.checklist.some((c) => c.id.startsWith('field-features-') && c.text === 'FAQ')).toBe(false);

    // Also test non-colliding IDs when keeping one materialized row and reordering/adding
    d = editField(d, 'features', 'Blog; FAQ');
    d = toggleChecklistItem(d, 'field-features-1'); // FAQ materialized at field-features-1 with done: true
    d = editField(d, 'features', 'FAQ; Gallery'); // FAQ moves to slot 0, Gallery to slot 1
    const scope = projectScope(d, rev);
    const ids = scope.launch.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const gallery = scope.launch.find((c) => c.text === 'Gallery')!;
    d = toggleChecklistItem(d, gallery.id);
    const scope2 = projectScope(d, rev);
    expect(scope2.launch.find((c) => c.text === 'FAQ')?.done).toBe(true);
    expect(scope2.launch.find((c) => c.text === 'Gallery')?.done).toBe(true);
  });

  it('NEW-05: applyReply "Use client\'s answer" strips stale field-<key>-* rows from checklist', () => {
    const req = 'Build a bakery website.';
    const rev = analyze(req);
    let d = createDraft(rev);
    d = editField(d, 'features', 'Custom manual feature');
    d = toggleChecklistItem(d, 'field-features-0');
    d = recordSentQuestions(d);
    const conv = { request: req, replies: [] };
    const analysis = analyzeReply(conv, rev, d, 'We need a contact form and WhatsApp chat.');
    const featChange = analysis.changes.find((c) => c.decision === 'features');
    expect(featChange).toBeDefined();
    const merged = applyReply(conv, rev, d, analysis, [featChange!.id], { [featChange!.id]: 'use-client' });
    const scope = projectScope(merged.draft, merged.review);
    expect(scope.launch.some((c) => c.text.includes('Custom manual feature'))).toBe(false);
    expect(merged.draft.checklist.some((c) => c.id.startsWith('field-features-'))).toBe(false);
  });

  it('NEW-06: saveReviewAnswer preserves accepted addCloudItem additions and customWording without orphaning metadata', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    const featQ = d.questions.find((q) => q.decision === 'features')!;
    d = addCustomWording(d, 'features', 'VIP loyalty badge');
    d = addCloudItem(d, 'features', 'SMS order alerts', 'Gemini');
    d = saveReviewAnswer(d, 'features', 'Contact form', featQ.id, 'person');
    const f = d.fields.find((x) => x.key === 'features')!;
    expect(f.value).toContain('VIP loyalty badge');
    expect(f.value).toContain('SMS order alerts');
    expect(f.value).toContain('Contact form');
    expect(f.decidedByAi).toBe(true);
    expect(f.customWording).toBe('VIP loyalty badge');
    // Re-answering the same question replaces only the question's previous answer, not customWording or cloud addition
    d = saveReviewAnswer(d, 'features', 'Booking calendar', featQ.id, 'person');
    const f2 = d.fields.find((x) => x.key === 'features')!;
    expect(f2.value).toContain('VIP loyalty badge');
    expect(f2.value).toContain('SMS order alerts');
    expect(f2.value).toContain('Booking calendar');
    expect(f2.value).not.toContain('Contact form');
  });

  it('NEW-07: settled check-open-* rows disappear from checklistMarkdown and checklistPlainText', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    expect(checklistMarkdown(d, rev)).toContain('Core features: To be confirmed');
    d = editField(d, 'features', 'Contact form');
    expect(checklistMarkdown(d, rev)).not.toContain('Core features: To be confirmed');
    expect(checklistPlainText(d, rev)).not.toContain('Core features: To be confirmed');
  });

  it('NEW-11: saveReviewAnswer closes q-unassigned-* clarification even when filed under a different section', () => {
    const rev = analyze('Build a bakery website. Make it pop.');
    let d = createDraft(rev);
    // Inject a q-unassigned-* clarification question whose fallback decision is features
    d = {
      ...d,
      questions: [
        {
          id: 'q-unassigned-test-1',
          decision: 'features',
          tier: 'P1',
          text: 'You wrote "Make it pop". Which part of the project does this apply to?',
          original: 'You wrote "Make it pop". Which part of the project does this apply to?',
          included: true,
          edited: false,
          added: false,
        },
        ...d.questions,
      ],
    };
    const next = saveReviewAnswer(d, 'assets', 'Warm amber colour palette', 'q-unassigned-test-1', 'person');
    expect(next.questions.find((q) => q.id === 'q-unassigned-test-1')?.included).toBe(false);
    expect(next.fields.find((f) => f.key === 'assets')?.value).toContain('Warm amber colour palette');
  });

  it('NEW-13: proposalAllowed, auditCloud, and decideOpenPoints enforce manual draft exclusions and phase moves (while respecting cloud-audit contract)', async () => {
    // Manual draft exclusion + phase move to Later
    const rev2 = analyze('Build a bakery website with a blog.');
    let d2 = createDraft(rev2);
    d2 = editField(d2, 'exclusions', 'Online payments');
    const blogItem = d2.checklist.find((c) => !c.open && c.text.toLowerCase() === 'blog')!;
    d2 = moveChecklistItem(d2, blogItem.id, 'later');
    expect(excludedText(rev2, d2).toLowerCase()).toContain('online payments');
    const allowed = proposalAllowed(rev2, d2);
    expect(allowed({ text: 'Online payments via Stripe', decision: 'integrations' })).toBe(false);
    expect(allowed({ text: 'Add a blog for launch', decision: 'features' })).toBe(false);
    const audited = await auditCloud(
      [{ item: 'Online payments via Stripe', decision: 'integrations' }],
      (x) => ({ text: x.item, decision: x.decision }),
      rev2.request,
      new AbortController().signal,
      { review: rev2, draft: d2 },
    );
    expect(audited).toHaveLength(0);
    const qs = decidable(d2.questions).filter((q) => q.decision === 'integrations');
    const picked = await decideOpenPoints(rev2, qs, { cloud: false, draft: d2 });
    expect(picked[0]?.answer.toLowerCase()).not.toContain('online payment');
  });

  it('NEW-15: moveChecklistItem reopens q-<key> when moving sole launch item to Later, tops up on promotion, and removeChecklistItem cleans hiddenByPromotion', () => {
    const rev = analyze('Build a website. Blog later in phase 2.');
    let d = createDraft(rev);
    // Seed an overflow reserve item so we verify topUpQuestions behavior alongside MAX_QUESTIONS = 30.
    const movedToReserve = d.questions.at(-1)!;
    d = {
      ...d,
      questions: d.questions.slice(0, -1),
      reserve: [movedToReserve],
    };
    expect((d.reserve?.length ?? 0)).toBeGreaterThan(0);
    const blog = d.checklist.find((c) => c.phase === 'later' && c.text.toLowerCase() === 'blog')!;
    expect(blog).toBeDefined();
    const beforeIncluded = d.questions.filter((q) => q.included).length;
    // Promote Blog to launch -> settles open features, hides q-features, tops up from reserve
    d = moveChecklistItem(d, blog.id, 'launch');
    expect(d.questions.find((q) => q.id === 'q-features')?.included).toBe(false);
    expect(d.questions.filter((q) => q.included).length).toBe(beforeIncluded);
    expect(d.questions.some((q) => q.id === movedToReserve.id && q.included)).toBe(true);

    // Move sole launch item (edited) to Later -> must reopen q-features
    let d2 = createDraft(analyze('Build a website.'));
    d2 = editField(d2, 'features', 'Booking');
    expect(d2.questions.find((q) => q.id === 'q-features')?.included).toBe(false);
    d2 = moveChecklistItem(d2, 'field-features-0', 'later');
    expect(d2.questions.find((q) => q.id === 'q-features')?.included).toBe(true);

    // Remove promoted item -> must clean hiddenByPromotion and reopen q-features
    let d3 = createDraft(rev);
    const b3 = d3.checklist.find((c) => c.phase === 'later' && c.text.toLowerCase() === 'blog')!;
    d3 = moveChecklistItem(d3, b3.id, 'launch');
    expect(d3.questions.find((q) => q.id === 'q-features')?.hiddenByPromotion).toBe(true);
    d3 = removeChecklistItem(d3, b3.id);
    expect(d3.questions.find((q) => q.id === 'q-features')?.included).toBe(true);
    expect(d3.questions.find((q) => q.id === 'q-features')?.hiddenByPromotion).toBeFalsy();
  });

  it('P1-01: applyFindingChanges clears unlisted stale userConfirmed/dismissed flags', () => {
    const rev = analyze('Build a modern website quickly.');
    const unclear = rev.findings.find((f) => f.label === 'unclear')!;
    const confirmed = applyFindingChanges(rev, [{ id: unclear.id, userConfirmed: true, dismissed: false }]);
    expect(confirmed.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBe(true);
    const undone = applyFindingChanges(confirmed, []);
    expect(undone.findings.find((f) => f.id === unclear.id)?.userConfirmed).toBeFalsy();
  });

  it('P1-03: taggedValue preserves AI provenance warnings on no-space semicolons', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    d = addCloudItem(d, 'content', 'AI copy draft', 'Gemini');
    d = editField(d, 'content', 'Client writes copy;AI copy draft');
    const md = briefMarkdown(d, rev);
    const txt = briefPlainText(d, rev);
    expect(md).toContain('chosen by Gemini, check it');
    expect(txt).toContain('chosen by Gemini, check it');
  });

  it('P1-05: removeChecklistItem removes Launch items from launchFieldValue, Later items from laterEntries, toggled field-* items, and survives rebaseDraft', () => {
    const rev = analyze('Build a website with a contact form and photo gallery. Blog later in phase 2.');
    let d = createDraft(rev);
    // 1. Delete engine Launch item "Contact form"
    const contactItem = d.checklist.find((c) => !c.open && c.text.toLowerCase().includes('contact form'))!;
    expect(contactItem).toBeDefined();
    d = removeChecklistItem(d, contactItem.id);
    const featField = d.fields.find((f) => f.key === 'features')!;
    expect(launchFieldValue(d, featField, rev).toLowerCase()).not.toContain('contact form');
    // Must not resurrect on rebaseDraft
    const rebased = rebaseDraft(d, rev);
    expect(rebased.checklist.some((c) => c.id === contactItem.id)).toBe(false);
    expect(launchFieldValue(rebased, rebased.fields.find((f) => f.key === 'features')!, rev).toLowerCase()).not.toContain('contact form');

    // 2. Delete engine Later item "Blog"
    const blogLater = d.checklist.find((c) => c.phase === 'later' && c.text.toLowerCase() === 'blog')!;
    expect(blogLater).toBeDefined();
    d = removeChecklistItem(d, blogLater.id);
    expect(laterEntries(d, rev).some((e) => e.value.toLowerCase() === 'blog')).toBe(false);
    const rebased2 = rebaseDraft(d, rev);
    expect(laterEntries(rebased2, rev).some((e) => e.value.toLowerCase() === 'blog')).toBe(false);

    // 3. Delete toggled (materialized) field-* item
    let d2 = createDraft(analyze('Build a website.'));
    d2 = editField(d2, 'features', 'FAQ; Live chat');
    d2 = toggleChecklistItem(d2, 'field-features-0'); // materializes field-features-0 ("FAQ")
    d2 = removeChecklistItem(d2, 'field-features-0');
    expect(projectScope(d2).launch.some((c) => c.text === 'FAQ')).toBe(false);
    expect(d2.fields.find((f) => f.key === 'features')?.value).toBe('Live chat');

    // 4. hasManualChanges detects removed checklist items
    expect(hasManualChanges(d, [])).toBe(true);
  });

  it('P1-06: addCustomWording closes open question, tops up reserve, and rejects non-committing answers', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    // Rejects non-committing
    const ignored = addCustomWording(d, 'budget', 'Not sure');
    expect(ignored).toBe(d);
    expect(ignored.fields.find((f) => f.key === 'budget')?.customWording).toBeUndefined();

    // Settles open budget -> closes q-budget; with overflow reserve, tops up from reserve
    const movedToReserve = d.questions.at(-1)!;
    const withReserve = {
      ...d,
      questions: d.questions.slice(0, -1),
      reserve: [movedToReserve],
    };
    const beforeIncluded = withReserve.questions.filter((q) => q.included).length;
    const settled = addCustomWording(withReserve, 'budget', '₹45,000 fixed');
    expect(settled.questions.find((q) => q.id === 'q-budget')?.included).toBe(false);
    expect(settled.questions.filter((q) => q.included).length).toBe(beforeIncluded);
    expect(settled.questions.some((q) => q.id === movedToReserve.id && q.included)).toBe(true);
  });

  it('P2-03/04/05/06/08/11/13/14: checklist additions settle field, later subtracts exclusions, title syncs, answeredQuestionId kept on edit, exports include SIDE_KINDS & replies, storage/savedBriefs invariants', () => {
    // P2-03: ADD_CHECKLIST visibility in Brief/Readiness
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    d = addChecklistItem(d, 'WhatsApp ordering');
    const featField = d.fields.find((f) => f.key === 'features')!;
    expect(launchFieldValue(d, featField, rev)).toContain('WhatsApp ordering');
    expect(isSettledLaunchField(d, featField, rev)).toBe(true);

    // P2-04: laterEntries subtracts confirmed exclusions
    const revLater = analyze('Build a bakery website. Phase 2: Blog.');
    let dLater = createDraft(revLater);
    expect(laterEntries(dLater, revLater).some((e) => e.value.toLowerCase() === 'blog')).toBe(true);
    dLater = editField(dLater, 'exclusions', 'Blog');
    expect(laterEntries(dLater, revLater).some((e) => e.value.toLowerCase() === 'blog')).toBe(false);

    // P2-05: draft.title stays synced when deliverable changes
    d = editField(d, 'deliverable', 'Mobile ordering app');
    expect(d.title).toBe('Project brief: Mobile ordering app');
    d = resetField(d, 'deliverable');
    expect(d.title).toBe('Project brief: Website');

    // P2-06: answeredQuestionId preserved on edit so Reset reopens
    let dQ = createDraft(rev);
    const budgetQ = dQ.questions.find((q) => q.decision === 'budget')!;
    dQ = saveReviewAnswer(dQ, 'budget', '₹50,000', budgetQ.id, 'person');
    dQ = editField(dQ, 'budget', '₹55,000');
    expect(dQ.fields.find((f) => f.key === 'budget')?.answeredQuestionId).toBe(budgetQ.id);
    dQ = resetField(dQ, 'budget');
    expect(dQ.questions.find((q) => q.id === budgetQ.id)?.included).toBe(true);

    // P2-08: briefPrompt & SPEC.md include SIDE_KINDS (without mixing into Launch Deliverables)
    const revSide = analyze('Build a bakery website. Client supplies photos. Images must be under 2 MB.');
    const dSide = createDraft(revSide);
    expect(briefPrompt(dSide, revSide)).toMatch(/photos/i);
    expect(briefPrompt(dSide, revSide)).toMatch(/2\s*MB/i);
    const spec = buildAgentSpecMarkdown(dSide, revSide);
    expect(spec).toContain('## Responsibilities');
    expect(spec).toContain('## Limits and Checks');

    // NEW-16: decidable skips custom questions (decision === null)
    const dCustomQ = addQuestion(createDraft(rev), 'Do you need GST invoicing?');
    expect(decidable(dCustomQ.questions).some((q) => q.decision === null)).toBe(false);

    // NEW-16: addQuestionOption caps at 8 total options
    let dOpt = createDraft(rev);
    const q0 = dOpt.questions[0]!;
    for (let i = 0; i < 12; i++) dOpt = addQuestionOption(dOpt, q0.id, `Custom choice ${i}`);
    expect((dOpt.questions[0]!.customOptions?.length ?? 0)).toBeLessThanOrEqual(8);

    // P2-11: hasManualChanges includes sent records, custom options, reordered questions
    const dSent = recordSentQuestions(createDraft(rev));
    expect(hasManualChanges(dSent, [])).toBe(true);
    const dWithOpt = addQuestionOption(createDraft(rev), rev.questions[0]!.id, 'My option');
    expect(hasManualChanges(dWithOpt, [])).toBe(true);
    const dMoved = moveQuestion(createDraft(rev), rev.questions[0]!.id, 1);
    expect(hasManualChanges(dMoved, [], rev)).toBe(true);

    // P2-14 & P2-13: savedBriefs settledLaunchCount matches review on partial briefs + mergeSavedBriefs skippedCount has no double counting
    const partialRev = analyze('Build a website with Home page and some other pages.');
    const partialSession: StoredSession = {
      v: 1,
      projectId: 'p-partial',
      request: partialRev.request,
      draft: createDraft(partialRev),
      findingChanges: [],
      savedAt: new Date().toISOString(),
    };
    const store = new MemoryStorage();
    const saved = upsertSavedBrief(partialSession, store);
    expect(saved.saved.confirmedCount).toBe(settledLaunchCount(partialSession.draft, partialRev));

    // Fill 12 entries in store, then import 1 older entry -> skippedCount must be 1 (not 2!)
    const store2 = new MemoryStorage();
    for (let i = 0; i < 12; i++) {
      upsertSavedBrief({
        v: 1,
        projectId: `p-${i}`,
        request: `Build website ${i}.`,
        draft: createDraft(analyze(`Build website ${i}.`)),
        findingChanges: [],
        savedAt: new Date(Date.UTC(2026, 11, 10, i)).toISOString(),
      }, store2);
    }
    const olderImported: SavedBriefEntry = {
      id: 'sb-old',
      title: 'Old brief',
      savedAt: new Date(Date.UTC(2026, 10, 1)).toISOString(),
      confirmedCount: 1,
      openCount: 5,
      replyCount: 0,
      session: {
        v: 1,
        projectId: 'p-old',
        request: 'Build old site.',
        draft: createDraft(analyze('Build old site.')),
        findingChanges: [],
        savedAt: new Date(Date.UTC(2026, 10, 1)).toISOString(),
      },
    };
    const merged = mergeSavedBriefs([olderImported], store2);
    expect(merged.addedCount).toBe(0);
    expect(merged.updatedCount).toBe(0);
    expect(merged.skippedCount).toBe(1);

    // P2-13: storage.ts rejects malformed appliedReply & oversized conversation reply
    const badSession = {
      ...partialSession,
      conversation: { request: partialSession.request, replies: [{ index: 1, text: 'x'.repeat(60_000) }] },
    };
    expect(isValidStoredSession(badSession)).toBe(false);
    const badApplied = {
      ...partialSession,
      appliedReplies: [{
        replyIndex: 1,
        analysis: { text: 'ok', changes: [{ id: 'c1', decision: 'NOT_A_DECISION', before: {}, after: {}, quotes: [] }], unmatched: [] },
        acceptedIds: ['c1'],
        choices: { c1: 'bogus-choice' },
        changedDecisions: [],
        summaries: [],
      }],
    };
    expect(isValidStoredSession(badApplied)).toBe(false);

    // undoDecision handles client custom answer with key: null
    const dCustomAns = {
      ...createDraft(rev),
      questionAnswers: {
        'q-user-1': {
          text: 'Need GST invoice?',
          answer: 'Yes',
          key: null as null,
          by: 'client' as const,
          quote: { doc: 'reply-1' as const, start: 0, end: 3, text: 'Yes' },
        },
      },
    };
    const undoneCustom = undoDecision(dCustomAns, null, 'q-user-1');
    expect(undoneCustom.questionAnswers).toBeUndefined();
  });

  it('P3-04: preserves Indian GST qualifiers (+ 18% GST vs inclusive of GST) and flags conflicting GST tax treatment', () => {
    const plusGst = analyze('Build a bakery website. Budget is ₹50,000 + 18% GST.');
    expect(plusGst.brief.find((b) => b.key === 'budget')?.value).toBe('₹50,000 + 18% GST');
    expect(plusGst.grounding.ok).toBe(true);

    const inclGst = analyze('Build a bakery website. Budget is ₹50,000 inclusive of GST.');
    expect(inclGst.brief.find((b) => b.key === 'budget')?.value).toBe('₹50,000 inclusive of GST');
    expect(inclGst.grounding.ok).toBe(true);

    const conflict = analyze('Build a bakery website. Budget is ₹50,000 + 18% GST. Actually our finance team said ₹50,000 inclusive of GST.');
    expect(conflict.decisions.find((d) => d.key === 'budget')?.label).toBe('unclear');
    expect(conflict.grounding.ok).toBe(true);
  });
});
