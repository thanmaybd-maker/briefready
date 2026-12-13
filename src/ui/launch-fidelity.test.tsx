import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  addCloudItem, addCustomWording, addQuestion, analyze, briefMarkdown, briefPlainText, briefPrompt,
  createDraft, editChecklistItem, editField, moveChecklistItem, questionsMessage, rebaseDraft,
  recordSentQuestions, removeQuestion, saveReviewAnswer, undoDecision, type Draft, type Review,
} from '../engine';
import { clientMessage, clientOptions, decisionChanges, settledCount, updatedRequestText } from './changes';
import { PrintScopeSheet } from './PrintScopeSheet';

const review = analyze('Build a bakery website with a contact form and online booking. Budget is Rs 30000.');
const base = createDraft(review);
const contact = base.checklist.find(c => c.text === 'Contact form')!;
const sheet = (draft: Draft, r: Review = review) =>
  renderToStaticMarkup(<PrintScopeSheet finished draft={draft} review={r} appliedReplies={[]} />);
const launchSection = (d: Draft, r: Review) => [
  briefPlainText(d, r).split('BRIEF - LAUNCH SCOPE')[1]!.split('LATER (PHASE 2)')[0],
  briefMarkdown(d, r).split('### Launch scope')[1]!.split('### Later (phase 2)')[0],
  briefPrompt(d, r).split('Later (phase 2):')[0],
  sheet(d, r).split('Confirmed Launch Scope')[1]!.split('</section>')[0],
  decisionChanges(d, r).find(c => c.key === 'features')!.now.text,
];

describe('launch scope and sign-off fidelity', () => {
  it('removes moved work from every launch section while preserving unrelated manual edits', () => {
    const edited = addCustomWording(base, 'features', 'Keep booking accessible');
    const d = moveChecklistItem(editChecklistItem(edited, contact.id, 'Enquiry form'), contact.id, 'later');
    for (const part of launchSection(d, review)) {
      expect(part).not.toMatch(/Contact form|Enquiry form/);
      expect(part).toContain('Booking and appointments');
      expect(part).toContain('Keep booking accessible');
    }
    expect(briefPlainText(d, review).split('LATER (PHASE 2)')[1]).toContain('Enquiry form');
    expect(d.fields).toEqual(edited.fields);
  });

  it('puts a promoted, edited item in the launch brief and build prompt exactly once', () => {
    const r = analyze('Build a website with a contact form. Later in phase 2 add a shop.');
    const d = createDraft(r);
    const shop = d.checklist.find(c => c.phase === 'later' && c.text === 'Online shop')!;
    const moved = moveChecklistItem(editChecklistItem(d, shop.id, 'Shop with pickup'), shop.id, 'launch');
    const rebased = rebaseDraft(moved, r);
    expect(briefPlainText(rebased, r)).toContain('Core features: Contact form; Shop with pickup');
    expect(briefPrompt(rebased, r).match(/Shop with pickup/g)).toHaveLength(1);
    expect(sheet(rebased, r).split('Confirmed Launch Scope')[1]!.split('</section>')[0]).toContain('Shop with pickup');
    expect(updatedRequestText(rebased, r)).toContain('Shop with pickup');
  });

  it('subtracts only whole items and retains field rewrites', () => {
    const edited = editField(base, 'features', 'Contact form; Contact form analytics; Custom search');
    const d = moveChecklistItem(edited, contact.id, 'later');
    for (const part of launchSection(d, review)) {
      expect(part).toContain('Contact form analytics; Custom search');
      expect(part).not.toContain('Contact form;');
    }
  });

  it('distinguishes assumptions from confirmed values, even in a mixed field', () => {
    const q = base.questions.find(q => q.decision === 'deadline')!;
    const picked = saveReviewAnswer(base, 'deadline', 'Within three weeks', q.id, 'ai', 'Rules');
    const d = addCloudItem(picked, 'features', 'SMS receipts', 'Groq');
    const html = sheet(d);
    expect(html).toContain('Readiness: 3 / 12 confirmed');
    expect(html).toContain('Still open: 10'); // Nine open decisions and an unconfirmed AI addition to a settled field.
    const confirmed = html.split('Confirmed Launch Scope')[1]!.split('</section>')[0]!;
    expect(confirmed).toContain('Contact form');
    expect(confirmed).not.toMatch(/SMS receipts|Within three weeks/);
    const assumptions = html.split('Assumptions to confirm')[1]!;
    expect(assumptions).toContain('SMS receipts');
    expect(assumptions).toContain('Within three weeks');
    expect(settledCount(d)).toBe(3);
  });

  it('recounts the launch decisions after the last item in a field moves to Later', () => {
    const moved = base.checklist.filter(c => c.kind === 'feature')
      .reduce((d, c) => moveChecklistItem(d, c.id, 'later'), base);
    expect(briefPlainText(moved, review)).toContain('Readiness: 2 of 12');
    expect(briefMarkdown(moved, review)).toContain('Readiness: 2 of 12');
    expect(sheet(moved)).toContain('Readiness: 2 / 12');
    expect(settledCount(moved)).toBe(2);
  });
});

describe('answers to separate questions', () => {
  const typed = addQuestion(addQuestion(base, 'What is the deposit?'), 'Who receives the invoice?');
  const [deposit, recipient] = typed.questions.filter(q => q.added);
  const one = saveReviewAnswer(typed, 'features', '25% deposit', deposit!.id);
  const both = saveReviewAnswer(one, 'features', 'Alex in accounts', recipient!.id);

  it('adds the matching scope ID to a numbered client message', () => {
    const snapshot = recordSentQuestions(both, q => clientOptions(q, both));
    expect(clientMessage(both).split('\n')).toContain('[Scope ' + snapshot.sentScopeId + ']');
  });

  it.each(['Not sure', 'I have a fixed budget and will share it', 'TBD', 'To be confirmed', 'Not sure, please recommend'])(
    'keeps "%s" out of the confirmed count and the corresponding question open',
    value => {
      const q = base.questions.find(q => q.decision === 'deadline')!;
      const answered = saveReviewAnswer(base, 'deadline', value, q.id);
      expect(answered.questions.find(row => row.id === q.id)?.included).toBe(true);
      const edited = editField(base, 'deadline', value);
      expect(settledCount(edited)).toBe(3);
      expect(sheet(edited)).toContain('Readiness: 3 / 12 confirmed');
      expect(decisionChanges(edited, review).find(row => row.key === 'deadline')!.now.status).toBe('open');
    },
  );

  it('keeps both answers outside the features field through rebase, export and print', () => {
    const d = rebaseDraft(both, review);
    expect(d.fields).toEqual(base.fields);
    expect(d.questionAnswers?.[deposit!.id]?.answer).toBe('25% deposit');
    expect(d.questionAnswers?.[recipient!.id]?.answer).toBe('Alex in accounts');
    for (const text of [briefMarkdown(d, review), briefPlainText(d, review), briefPrompt(d, review), sheet(d), updatedRequestText(d, review)]) {
      expect(text).toContain('25% deposit');
      expect(text).toContain('Alex in accounts');
    }
  });

  it('undo reopens just the chosen question and removing a question removes its own answer', () => {
    const d = undoDecision(both, 'features', recipient!.id);
    expect(d.questions.find(q => q.id === recipient!.id)?.included).toBe(true);
    expect(d.questions.find(q => q.id === deposit!.id)?.included).toBe(false);
    expect(d.questionAnswers?.[recipient!.id]).toBeUndefined();
    expect(d.questionAnswers?.[deposit!.id]?.answer).toBe('25% deposit');
    expect(removeQuestion(d, deposit!.id).questionAnswers?.[deposit!.id]).toBeUndefined();
  });

  it('updates one answer and the scope identifier without disturbing the other', () => {
    const revised = saveReviewAnswer(both, 'features', '30% deposit', deposit!.id);
    expect(recordSentQuestions(revised).sentScopeId).not.toBe(recordSentQuestions(both).sentScopeId);
    expect(briefPlainText(revised, review)).not.toContain('25% deposit');
    expect(briefPlainText(revised, review)).toContain('Alex in accounts');
  });

  it('keeps additional AI answers out of confirmed work and in the assumptions for clients', () => {
    const d = saveReviewAnswer(one, 'features', 'Alex in accounts', recipient!.id, 'ai');
    for (const msg of [clientMessage(d), questionsMessage(d, review)]) {
      expect(msg).toContain('Who receives the invoice?');
      expect(msg).toContain('Alex in accounts');
      expect(msg).not.toContain('25% deposit');
    }
    expect(sheet(d).split('Assumptions to confirm')[1]).toContain('Alex in accounts');
  });

  it('keeps two guided answers for the same decision when the second question is undone', () => {
    const first = base.questions.find(q => q.decision === 'deadline')!;
    const second = { ...first, id: 'q-next-deadline', text: 'Which day do we send the preview?' };
    const d = saveReviewAnswer({ ...base, questions: [...base.questions, second] }, 'deadline', 'Launch Friday', first.id);
    const next = saveReviewAnswer(d, 'deadline', 'Preview Wednesday', second.id);
    expect(briefPlainText(next, review)).toContain('Launch Friday');
    expect(briefPlainText(next, review)).toContain('Preview Wednesday');
    const undone = undoDecision(next, 'deadline', second.id);
    expect(undone.fields).toEqual(d.fields);
    expect(briefPlainText(undone, review)).not.toContain('Preview Wednesday');
  });
});
