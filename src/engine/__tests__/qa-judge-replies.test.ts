/**
 * Client replies from the 13 Dec judge QA pass (gates/qa-judge/set-QR.json): agreeing to a proposed date.
 * Variants, not the set's own wording.
 */
import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, recordSentQuestions } from '../index';
import type { DecisionKey } from '../types';

const NOW = new Date('2026-12-13T10:00:00+05:30');
const REQUEST = 'We need a booking site for our pottery studio. Go live by 10 April. Students should pay online.';

function reply(question: string, text: string, decision: DecisionKey | null, request = REQUEST) {
  const REQUEST = request;
  const review = analyze(REQUEST, { now: NOW });
  let draft = createDraft(review);
  draft = { ...draft, questions: [{ id: 'sent-1', decision, tier: null, text: question, original: question, included: true, edited: false, added: true }], reserve: [] };
  draft = recordSentQuestions(draft);
  const conv = { request: REQUEST, replies: [] };
  const analysis = analyzeReply(conv, review, draft, text, { now: NOW });
  const accepted = analysis.changes.filter((c) => c.defaultAccept).map((c) => c.id);
  const merged = applyReply(conv, review, draft, analysis, accepted, {});
  const deadline = merged.draft.fields.find((f) => f.key === 'deadline')?.value ?? '';
  return { analysis, deadline };
}

describe('agreeing to a date the freelancer proposed', () => {
  it.each([null, 'deadline'] as const)('a bare "Yes." takes the one date the question proposes (question decision %s)', (decision) => {
    const r = reply('Could we push the go-live to 24 April?', 'Yes.', decision);
    expect(r.deadline).toMatch(/24 April/);
  });

  it.each([
    '24 April works for us.',
    '24 April suits us fine.',
    '24 April sounds good.',
  ])('"%s" sets the date even when the question has no decision', (text) => {
    const r = reply('Could we push the go-live to 24 April?', text, null);
    expect(r.deadline).toMatch(/24 April/);
  });

  it('"<date> works for us" to a custom question that only names the launch', () => {
    const r = reply('Can we move the launch to 17 May?', '17 May works for us.', null, 'Need a shop for handmade soaps. Launch by 3 May. Customers should pay online.');
    expect(r.deadline).toMatch(/17 May/);
  });

  it('"No" keeps the request\'s date', () => {
    const r = reply('Could we push the go-live to 24 April?', 'No.', null);
    expect(r.deadline).toMatch(/10 April/);
  });

  it('a yes to a question with two dates applies neither', () => {
    const r = reply('Should we go live on 17 April or 24 April?', 'Yes.', null);
    expect(r.deadline).toMatch(/10 April/);
  });

  it('a hedged agreement stays open', () => {
    const r = reply('Could we push the go-live to 24 April?', 'Maybe 24 April works, let me check.', null);
    expect(r.deadline).toMatch(/10 April/);
  });
});
