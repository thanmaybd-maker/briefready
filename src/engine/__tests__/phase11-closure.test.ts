import { describe, expect, it } from 'vitest';
import {
  addChecklistItem,
  addCloudItem,
  addCustomWording,
  analyze,
  analyzeReply,
  applyReply,
  briefMarkdown,
  briefPlainText,
  createDraft,
  editChecklistItem,
  editField,
  laterEntries,
  launchFieldValue,
  moveChecklistItem,
  projectScope,
  recordSentQuestions,
  removeChecklistItem,
  resetField,
  saveReviewAnswer,
  undoDecision,
} from '../index';

describe('Phase 11A RED regression tests: Draft, Checklist, Reply & GST propagation', () => {
  it('P11-01: resetField, editField back to original, and addChecklistItem clear matching removedChecklist suppression', () => {
    const rev = analyze('Build a website with a contact form and online booking.');
    const base = createDraft(rev);
    const contact = base.checklist.find((c) => !c.open && /contact form/i.test(c.text))!;
    expect(contact).toBeDefined();

    // 1. removeChecklistItem -> resetField restores item and clears removedChecklist
    const removed = removeChecklistItem(base, contact.id);
    expect(removed.removedChecklist?.some((r) => r.kind === 'feature')).toBe(true);
    expect(projectScope(removed, rev).launch.some((c) => /contact form/i.test(c.text))).toBe(false);

    const reset = resetField(removed, 'features');
    expect(reset.removedChecklist?.some((r) => r.kind === 'feature')).toBeFalsy();
    expect(reset.checklist.some((c) => c.id === contact.id && /contact form/i.test(c.text))).toBe(true);
    expect(launchFieldValue(reset, reset.fields.find((f) => f.key === 'features')!, rev)).toMatch(/contact form/i);
    expect(projectScope(reset, rev).launch.some((c) => /contact form/i.test(c.text))).toBe(true);
    expect(briefMarkdown(reset, rev)).toMatch(/contact form/i);

    // 2. removeChecklistItem -> editField back to original text restores item instead of vanishing
    const origFeatures = base.fields.find((f) => f.key === 'features')!.value!;
    const editedAway = editField(removed, 'features', 'Online booking');
    const editedBack = editField(editedAway, 'features', origFeatures);
    expect(editedBack.removedChecklist?.some((r) => r.kind === 'feature' && /contact form/i.test(r.original))).toBeFalsy();
    expect(editedBack.checklist.some((c) => c.id === contact.id)).toBe(true);
    expect(projectScope(editedBack, rev).launch.some((c) => /contact form/i.test(c.text))).toBe(true);
    expect(briefPlainText(editedBack, rev).split('BRIEF')[1]).toMatch(/contact form/i);

    // 3. removeChecklistItem -> addChecklistItem with same text clears matching removedChecklist
    const readded = addChecklistItem(removed, contact.text);
    expect(readded.removedChecklist?.some((r) => r.kind === 'feature' && /contact form/i.test(r.original))).toBeFalsy();
  });

  it('P11-02: editChecklistItem on synthetic field-* row updates field.value while check-* leaves fields untouched', () => {
    const rev = analyze('Build a bakery website.');
    let d = createDraft(rev);
    d = editField(d, 'features', 'Table booking');
    d = editChecklistItem(d, 'field-features-0', 'Priority table booking');
    expect(d.checklist.find((c) => c.id === 'field-features-0')?.text).toBe('Priority table booking');
    expect(d.fields.find((f) => f.key === 'features')?.value).toBe('Priority table booking');
    expect(d.fields.find((f) => f.key === 'features')?.edited).toBe(true);
    expect(launchFieldValue(d, d.fields.find((f) => f.key === 'features')!, rev)).toBe('Priority table booking');

    // Control: editing an engine check-* item must still leave d.fields untouched
    const rev2 = analyze('Build a bakery website with a contact form and online booking.');
    const d2 = createDraft(rev2);
    const engineItem = d2.checklist.find((c) => c.id.startsWith('check-') && /contact form/i.test(c.text))!;
    const d2Edited = editChecklistItem(d2, engineItem.id, 'Enquiry form');
    expect(d2Edited.fields).toEqual(d2.fields);
  });

  it('P11-03: laterEntries keys removedChecklist by field/kind so removing a page does not hide a Later feature', () => {
    const rev = analyze('Build a website with a Gallery page. Later in phase 2 add a Loyalty card.');
    let base = createDraft(rev);
    // Simulate a Later feature with the same name as a removed Launch page ('Gallery')
    base = {
      ...base,
      checklist: [
        ...base.checklist,
        { id: 'check-later-feat-gallery', kind: 'feature', text: 'Gallery', original: 'Gallery', open: false, done: false, edited: false, added: false, phase: 'later' },
      ],
    };
    const revWithSameName = {
      ...rev,
      brief: rev.brief.map((b) =>
        b.key === 'features' ? { ...b, later: [...(b.later ?? []), { value: 'Gallery', findingIds: [] }] } : b,
      ),
    };
    const pageGallery = base.checklist.find((c) => !c.open && c.kind === 'page' && /gallery/i.test(c.text))!;
    expect(pageGallery).toBeDefined();
    expect(laterEntries(base, revWithSameName).some((l) => l.key === 'features' && l.value === 'Gallery')).toBe(true);

    const afterRemovePage = removeChecklistItem(base, pageGallery.id);
    expect(laterEntries(afterRemovePage, revWithSameName).some((l) => l.key === 'features' && l.value === 'Gallery')).toBe(true);
  });

  it('P11-04: applyReply clears removedChecklist when client reply confirms or restores that item', () => {
    const req = 'Build a bakery website with a contact form and online booking.';
    const rev = analyze(req);
    const base = createDraft(rev);
    const booking = base.checklist.find((c) => !c.open && /booking/i.test(c.text))!;
    expect(booking).toBeDefined();

    const removed = removeChecklistItem(base, booking.id);
    expect(projectScope(removed, rev).launch.some((c) => /booking/i.test(c.text))).toBe(false);

    const withSent = recordSentQuestions(removed);
    const conv = { request: req, replies: [] };
    const analysis = analyzeReply(conv, rev, withSent, 'Actually include Booking and appointments and a loyalty program.');
    const accepted = analysis.changes.filter((c) => c.kind !== 'restates' && c.kind !== 'unclear').map((c) => c.id);
    const merged = applyReply(conv, rev, withSent, analysis, accepted, {
      ...Object.fromEntries(accepted.map((id) => [id, 'use-client' as const])),
    });

    expect(
      merged.draft.removedChecklist?.some((r) => r.kind === 'feature' && /booking/i.test(r.original)),
    ).toBeFalsy();
    const featField = merged.draft.fields.find((f) => f.key === 'features')!;
    expect(launchFieldValue(merged.draft, featField, merged.review)).toMatch(/booking/i);
    expect(projectScope(merged.draft, merged.review).launch.some((c) => /booking/i.test(c.text))).toBe(true);
    expect(briefPlainText(merged.draft, merged.review).split('BRIEF')[1]).toMatch(/booking/i);
  });

  it('P11-05: moveChecklistItem Launch -> Later -> Launch re-closes q-<key> even when field.value is still populated', () => {
    const rev = analyze('Build a bakery website with a contact form.');
    const base = createDraft(rev);
    const contact = base.checklist.find((c) => !c.open && c.kind === 'feature' && /contact form/i.test(c.text))!;
    expect(contact).toBeDefined();

    // Ensure q-features exists and starts closed (or create a scenario where Moving to later opens it)
    const movedLater = moveChecklistItem(base, contact.id, 'later');
    const qLater = movedLater.questions.find((q) => q.id === 'q-features');
    // If q-features wasn't on base, verify with a reserve or direct features question
    if (qLater) {
      expect(qLater.included).toBe(true);
      const movedBack = moveChecklistItem(movedLater, contact.id, 'launch');
      expect(movedBack.questions.find((q) => q.id === 'q-features')?.included).toBe(false);
    } else {
      // Request with open decision reserve + sole launch feature so q-features enters or exists cleanly
      const revWithQ = analyze('Build a bakery website. Contact form included.');
      let d2 = createDraft(revWithQ);
      const feat = d2.checklist.find((c) => !c.open && c.kind === 'feature' && /contact form/i.test(c.text))!;
      const openRev = analyze('Build a bakery website.');
      const openDraft = createDraft(openRev);
      const openQ = openDraft.questions.find((q) => q.id === 'q-features')!;
      d2 = { ...d2, questions: [{ ...openQ, included: false, hiddenByPromotion: true }, ...d2.questions] };
      const toLater = moveChecklistItem(d2, feat.id, 'later');
      expect(toLater.questions.find((q) => q.id === 'q-features')?.included).toBe(true);
      const backToLaunch = moveChecklistItem(toLater, feat.id, 'launch');
      expect(backToLaunch.questions.find((q) => q.id === 'q-features')?.included).toBe(false);
    }
  });

  it('P11-06: addCloudItem/addCustomWording/saveReviewAnswer match whole semicolon parts, and undoDecision keeps customWording', () => {
    const rev = analyze('Build a clinic website with online booking.');
    let d = createDraft(rev);
    const featField0 = d.fields.find((f) => f.key === 'features')!;
    expect(featField0.value?.toLowerCase()).toContain('booking');

    // Whole-part dedup: 'Booking' is distinct from 'Booking and appointments'
    const withCloud = addCloudItem(d, 'features', 'Booking', 'Gemini');
    expect(withCloud.fields.find((f) => f.key === 'features')?.value).toContain('; Booking');

    const withCustom = addCustomWording(d, 'features', 'Booking');
    expect(withCustom.fields.find((f) => f.key === 'features')?.value).toContain('; Booking');

    const rev2 = analyze('Build a bakery website with a contact form.');
    let d2 = createDraft(rev2);
    const qFeat = d2.questions.find((q) => q.decision === 'features') ?? {
      id: 'q-features-custom',
      decision: 'features' as const,
      tier: null,
      text: 'Any extra features?',
      original: 'Any extra features?',
      included: true,
      edited: false,
      added: false,
    };
    if (!d2.questions.some((q) => q.id === qFeat.id)) {
      d2 = { ...d2, questions: [...d2.questions, qFeat] };
    }
    d2 = addCustomWording(d2, 'features', 'Keep booking accessible');
    d2 = saveReviewAnswer(d2, 'features', 'Table booking', qFeat.id, 'person');
    expect(d2.fields.find((f) => f.key === 'features')?.value).toContain('Table booking');
    expect(d2.fields.find((f) => f.key === 'features')?.customWording).toBe('Keep booking accessible');

    const undone = undoDecision(d2, 'features');
    const undoneField = undone.fields.find((f) => f.key === 'features')!;
    expect(undoneField.value).toContain('Contact form');
    expect(undoneField.value).toContain('Keep booking accessible');
    expect(undoneField.value).not.toContain('Table booking');
    expect(undoneField.customWording).toBe('Keep booking accessible');
    expect(undoneField.answeredInReview).toBe(false);
    expect(undone.questions.find((q) => q.id === qFeat.id)?.included).toBe(true);
  });

  it('P11-09: reply-read and reply preserve GST qualifiers, distinguish change from restates, and flag tax conflict', () => {
    const openReq = 'Build a dental clinic website.';
    const openRev = analyze(openReq);
    let d = recordSentQuestions(createDraft(openRev));
    const a1 = analyzeReply({ request: openReq, replies: [] }, openRev, d, 'Budget is ₹40,000 + 18% GST.');
    const ch1 = a1.changes.find((c) => c.decision === 'budget');
    expect(ch1?.after.value).toBe('₹40,000 + 18% GST');
    const applied1 = applyReply({ request: openReq, replies: [] }, openRev, d, a1, ch1 ? [ch1.id] : []);
    expect(briefPlainText(applied1.draft, applied1.review)).toContain('₹40,000 + 18% GST');

    const fixedReq = 'Build a dental clinic website. Budget is ₹40,000.';
    const fixedRev = analyze(fixedReq);
    const d2 = recordSentQuestions(createDraft(fixedRev));
    const a2 = analyzeReply({ request: fixedReq, replies: [] }, fixedRev, d2, 'Actually make it ₹40,000 + 18% GST.');
    const ch2 = a2.changes.find((c) => c.decision === 'budget');
    expect(ch2?.kind).toBe('changes');
    expect(ch2?.after.value).toBe('₹40,000 + 18% GST');

    const a3 = analyzeReply(
      { request: openReq, replies: [] },
      openRev,
      d,
      '₹40,000 + 18% GST or ₹40,000 inclusive of GST.',
    );
    const budgetChanges = a3.changes.filter((c) => c.decision === 'budget');
    expect(budgetChanges.length).toBeGreaterThanOrEqual(2);
    expect(budgetChanges.every((c) => c.kind === 'unclear')).toBe(true);
  });
});
