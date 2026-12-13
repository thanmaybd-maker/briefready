import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import {
  addChecklistItem, addCloudItem, analyze, briefMarkdown, briefPlainText, briefPrompt, checklistPlainText, createDraft,
  editField, moveChecklistItem, questionsMessage, rebaseDraft, resetField, saveReviewAnswer, settledLaunchCount,
  splitLaunchField, undoDecision, type Draft,
} from '../engine';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import { clientMessage, decisionChanges } from './changes';
import { buildClientSharePayload } from './clientLink';
import { PrintScopeSheet } from './PrintScopeSheet';

const review = analyze('I need a bakery website. No login. Add a blog in phase 2.');
const draft = createDraft(review);
const shared = (d: Draft) => buildClientSharePayload(d, review);
const sheet = (d: Draft) => renderToStaticMarkup(<PrintScopeSheet finished draft={d} review={review} appliedReplies={[]} />);
const features = (d: Draft) => splitLaunchField(d, d.fields.find(f => f.key === 'features')!, review);

it('counts the first promoted feature across launch, questions and sign-off after re-check', () => {
  const blog = draft.checklist.find(c => c.text === 'Blog')!;
  const moved = rebaseDraft(moveChecklistItem(draft, blog.id, 'launch'), review);
  expect(settledLaunchCount(moved, review)).toBe(3);
  expect(buildAgentSpecMarkdown(moved, review)).toContain('3 of 12');
  expect(sheet(moved)).toContain('3 / 12');
  expect(decisionChanges(moved, review).find(c => c.key === 'features')!.now).toMatchObject({ status: 'you', text: 'Blog' });
  expect(shared(moved).questions.some(q => q.decision === 'features')).toBe(false);
  expect(shared(moved).launch).toContain('Blog');
  const back = moveChecklistItem(moved, blog.id, 'later');
  expect(shared(back).questions.some(q => q.decision === 'features')).toBe(true);
  expect(settledLaunchCount(back, review)).toBe(2);
});

it('replaces the generated scope for manual edits, preserves separate tasks and restores the original on reset', () => {
  const r = analyze('Build a website for my bakery with a contact form. No login.');
  const initial = addChecklistItem(createDraft(r), 'Separate task');
  const d = rebaseDraft(editField(editField(initial, 'features', 'Reservation widget only'), 'exclusions', 'Online payments'), r);
  expect(buildClientSharePayload(d, r)).toMatchObject({ launch: ['Website', 'Reservation widget only', 'Separate task'], excluded: ['Online payments'] });
  for (const text of [checklistPlainText(d, r), buildAgentSpecMarkdown(d, r).split('## Original Client Request')[0]!, sheet(d)]) {
    expect(text).toContain('Reservation widget only');
    expect(text).toContain('Online payments');
    expect(text).not.toMatch(/Contact form|User login and accounts/);
  }
  const cleared = editField(d, 'features', '');
  expect(buildClientSharePayload(cleared, r).launch).toEqual(['Website', 'Separate task']);
  expect(buildClientSharePayload(resetField(resetField(cleared, 'features'), 'exclusions'), r)).toEqual(buildClientSharePayload(initial, r));
});

it('never counts excluded features in launch scope', () => {
  const d = editField(editField(draft, 'features', 'Bookings; Online payments'), 'exclusions', 'Online payments');
  expect(shared(d).launch).toEqual(['Website', 'Bookings']);
  expect(features(d).confirmed).toBe('Bookings');
});

it('retains the person answer and question state after undoing a cloud addition', () => {
  const d = saveReviewAnswer(draft, 'features', 'Photo gallery', 'q-features');
  const next = rebaseDraft(addCloudItem(d, 'features', 'SMS receipts', 'Groq'), review);
  expect(features(next)).toMatchObject({confirmed: 'Photo gallery', assumed: 'SMS receipts'});
  expect(briefPlainText(next, review)).toContain('Photo gallery (added during review); SMS receipts (chosen by Groq, check it)');
  expect(shared(next).launch).toContain('Photo gallery');
  expect(shared(next).launch).not.toContain('SMS receipts');
  expect(briefPrompt(next, review)).toContain('Core features: Photo gallery\n');
  for (const text of [clientMessage(next), questionsMessage(next)]) {
    expect(text).toContain('SMS receipts');
    expect(text).not.toContain('Photo gallery');
  }
  const changed = editField(next, 'features', 'Picture gallery; SMS receipts');
  expect(features(changed)).toMatchObject({confirmed: 'Picture gallery', assumed: 'SMS receipts'});
  const undo = undoDecision(next, 'features');
  expect(features(undo)).toMatchObject({confirmed: 'Photo gallery', assumed: ''});
  expect(undo.questions.find(q => q.id === 'q-features')?.included).toBe(false);
});

it.each(['TBD', 'Please quote first', 'Not sure', 'Maybe later', 'You recommend', 'Need to ask my partner', 'Abhi decide nahi kiya', 'Budget pata nahi'])('keeps uncertain field "%s" open while typing and after recheck', text => {
  const changed = rebaseDraft(editField(editField(draft, 'deadline', text.slice(0, 1)), 'deadline', text), review);
  expect(changed.questions.find(q => q.decision === 'deadline')?.included).toBe(true);
  expect(settledLaunchCount(changed, review)).toBe(2);
});

it('normalizes Markdown line endings without touching the evidence', () => {
  const r = analyze('Build a site.\r\nDeadline 11 May.');
  const d = createDraft(r);
  for (const text of [briefMarkdown(d, r), buildAgentSpecMarkdown(d, r)]) expect(text).not.toContain('\r');
  expect(r.request).toContain('\r');
});

it('avoids claiming quote readiness when the sender drops every question', () => {
  expect(questionsMessage({ ...draft, questions: [] }, review)).not.toContain('everything I need');
});
