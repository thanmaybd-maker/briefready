/**
 * Defects found by the independent critic review of the Round 3 engine (11 Dec 2026): a reply that only proposes,
 * doubts, attributes or conditions an answer must be shown but not applied, and a removal must not retire an
 * unrelated item that shares one word with it. New wording throughout; each case failed before the fix.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply } from '../reply';
import type { Conversation, DraftQuestion, ReplyAnalysis } from '../types';

const NOW = new Date('2026-12-11T12:00:00+05:30');
const SALON = 'Website for our salon in Mysuru. We want online booking and a photo gallery. Need it before Sankranti. Budget not decided.';
const CLINIC = 'Patients can book appointments online. We want an online shop. Add a photo gallery and a contact form.';

function q(i: number, text: string): DraftQuestion {
  return { id: `sent-${i}`, decision: null, tier: null, text, original: text, included: true, edited: false, added: true };
}
function run(request: string, questions: string[], reply: string) {
  const review = analyze(request, { now: NOW });
  let draft = createDraft(review);
  if (questions.length) draft = { ...draft, questions: questions.map((t, i) => q(i + 1, t)), reserve: [] };
  draft = recordSentQuestions(draft);
  const conv: Conversation = { request, replies: [] };
  const a = analyzeReply(conv, review, draft, reply, { now: NOW });
  const out = applyReply(conv, review, draft, a, a.changes.filter((c) => c.defaultAccept).map((c) => c.id));
  return { review, a, out };
}
const applied = (a: ReplyAnalysis, decision: string) => a.changes.filter((c) => c.decision === decision && c.defaultAccept && c.kind !== 'unclear');

describe('a reply that does not state its answer is shown, not applied', () => {
  const QS = ['What is your budget?', 'Which launch date should we plan for?'];
  it.each([
    ['a question back', '1. Can we keep it at 40k?'],
    ['a hedge in another clause', '1. 40k, I guess'],
    ['"could"', 'Budget could be 40k'],
    ['a condition', 'Budget is 40k if the gallery is included'],
    ['two amounts', '1. 35k or 40k'],
    ['someone else', 'My husband says budget is 60k'],
    ['"not final" after the amount', '1. up to 40k, not final'],
  ])('budget: %s', (_why, reply) => {
    const r = run(SALON, QS, reply);
    expect(applied(r.a, 'budget')).toEqual([]);
    expect(r.out.review.decisions.find((d) => d.key === 'budget')!.label).not.toBe('confirmed');
  });

  it('"not final" is not read as an exclusion called "Final"', () => {
    const r = run(SALON, QS, '1. up to 40k, not final');
    expect(r.a.changes.filter((c) => c.kind === 'removes' && /final/i.test(c.after.value ?? ''))).toEqual([]);
  });

  it('two dates with "whichever" pick neither', () => {
    const r = run(SALON, QS, '2. 10 January or 14 January, whichever is easier for you');
    expect(applied(r.a, 'deadline')).toEqual([]);
  });

  it('a new item under a condition is not added', () => {
    const r = run(SALON, [], 'Add a blog if time permits');
    expect(r.a.changes.filter((c) => c.defaultAccept && /blog/i.test(c.after.value ?? ''))).toEqual([]);
  });

  it('a removal doubted in the same sentence or taken back in the next is not applied', () => {
    for (const reply of ['Gallery is not needed, I think', "Don't want the gallery. Actually maybe keep it."]) {
      const r = run(SALON, [], reply);
      expect(r.a.changes.filter((c) => c.kind === 'removes' && c.defaultAccept), reply).toEqual([]);
    }
  });

  it('a polite request ("Also can you add …?") is still a new item', () => {
    const r = run(SALON, [], 'Also can you add a WhatsApp chat button?');
    expect(r.a.changes.some((c) => c.kind === 'adds' && c.defaultAccept)).toBe(true);
  });

  it('a firm answer is still applied', () => {
    const r = run(SALON, QS, '1. Budget is 40k. 2. Go with 14 January.');
    expect(applied(r.a, 'budget')).toHaveLength(1);
  });
});

describe('a removal retires only the item it names', () => {
  it.each([
    ['Skip the photo contest', 'Photo gallery'],
    ['Remove the online chat', 'Online store'],
    ["We don't need the contact page", 'Contact form'],
  ])('"%s" leaves "%s" alone', (reply, kept) => {
    const r = run(CLINIC, [], reply);
    const retired = r.a.changes.flatMap((c) => (c.defaultAccept ? c.supersedes ?? [] : []));
    const keptIds = r.review.findings.filter((f) => f.value.toLowerCase().includes(kept.toLowerCase().split(' ')[1]!)).map((f) => f.id);
    expect(retired.filter((id) => keptIds.includes(id))).toEqual([]);
  });

  it('"Remove the gallery" still retires the photo gallery', () => {
    const r = run(CLINIC, [], 'Remove the gallery please');
    const gallery = r.review.findings.find((f) => /gallery/i.test(f.value))!;
    expect(r.a.changes.some((c) => c.kind === 'removes' && (c.supersedes ?? []).includes(gallery.id))).toBe(true);
  });
});
