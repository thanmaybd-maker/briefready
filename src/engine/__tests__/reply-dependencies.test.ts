import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, moveChecklistItem } from '../index';
import { verifyGrounding } from '../build';
import { docTexts } from '../reply';
import type { Conversation } from '../types';

function start(request: string) {
  const review = analyze(request);
  const conversation: Conversation = { request, replies: [] };
  return { conversation, review, draft: createDraft(review) };
}

function add(state: ReturnType<typeof start>, answer: string, accept = true) {
  const { conversation, review, draft } = state;
  const analysis = analyzeReply(conversation, review, draft, answer);
  const result = applyReply(conversation, review, draft, analysis, accept ? analysis.changes.map(c => c.id) : []);
  expect(verifyGrounding(docTexts(result.conversation), result.review.findings, result.review.brief).ok).toBe(true);
  return result;
}

const gaps = (state: ReturnType<typeof start>) => state.review.findings.filter(f => !f.dismissed && !f.supersededBy && f.dependency);
const noLogin = 'Build a website. No login.';
const history = 'Customers must see their past orders.';

describe('dependencies across accepted messages', () => {
  it.each([
    [noLogin, history, 'reply-1', 'request'],
    ['Build a website. ' + history, 'No login.', 'request', 'reply-1'],
  ])('asks once, quoting the original and the accepted response in dependency order: %s', (request, answer, want, out) => {
    const state = add(start(request), answer);
    const gap = gaps(state);
    expect(gap).toHaveLength(1);
    expect(gap[0]).toMatchObject({ label: 'unclear', dependency: 'accounts' });
    expect(gap[0]!.spans.map(s => s.doc)).toEqual([want, out]);
    expect(state.review.questions.some(q => /private .*link/i.test(q.text))).toBe(true);
    expect(gaps(add(state, 'The budget is 30k.'))).toHaveLength(1);
  });

  it('can quote two separate accepted replies and keep the request unchanged', () => {
    const initial = start('Build a website.');
    const next = add(add(initial, 'No login.'), history);
    expect(gaps(next)[0]?.spans.map(s => s.doc)).toEqual(['reply-2', 'reply-1']);
    expect(next.review.request).toBe(initial.review.request);
    expect(gaps(initial)).toHaveLength(0);
  });

  it('handles a second rule and never borrows a rejected or deferred requirement', () => {
    const newsletter = add(start('Build a site. Do not collect email addresses.'), 'Add a newsletter.');
    expect(gaps(newsletter).map(g => g.dependency)).toContain('email-list');
    expect(gaps(add(start(noLogin), history, false))).toHaveLength(0);
    expect(gaps(add(start(noLogin), 'In phase 2 customers must see their past orders.'))).toHaveLength(0);
    expect(gaps(add(start(noLogin), 'Maybe customers could see their past orders.'))).toHaveLength(0);
  });

  it('respects a manual move to Later before the reply', () => {
    const state = start('Build a website. ' + history);
    const item = state.draft.checklist.find(c => c.text.includes('past orders'))!;
    const later = moveChecklistItem(state.draft, item.id, 'later');
    expect(gaps(add({ ...state, draft: later }, 'No login.'))).toHaveLength(0);
  });

  it('closes the gap only after applying the workaround or deferral', () => {
    const open = add(start(noLogin), history);
    expect(gaps(add(open, 'Use a private magic link instead.', false))).toHaveLength(1);
    expect(gaps(add(open, 'Use a private magic link instead.'))).toHaveLength(0);
    expect(gaps(add(open, 'Move past orders to phase 2.'))).toHaveLength(0);
    expect(gaps(open)).toHaveLength(1);
  });

  it.each([
    [noLogin, 'Budget 40k and customers must see their past orders.', 'budget'],
    ['Build a website. ' + history, 'Budget 60k and no login.', 'budget'],
    [noLogin, 'Launch 15 March and add order history.', 'deadline'],
  ])('does not borrow unaccepted work from a price or date quote: %s / %s', (request, answer, decision) => {
    const { conversation, review, draft } = start(request);
    const analysis = analyzeReply(conversation, review, draft, answer);
    const chosen = analysis.changes.filter(c => c.decision === decision).map(c => c.id);
    expect(chosen).toHaveLength(1);
    expect(gaps(applyReply(conversation, review, draft, analysis, chosen))).toHaveLength(0);
  });

  it('never uses a rejected sentence from a partially applied message', () => {
    const { conversation, review, draft } = start(noLogin);
    const analysis = analyzeReply(conversation, review, draft, 'Budget is 30k. ' + history);
    const selected = analysis.changes.filter(c => c.decision === 'budget').map(c => c.id);
    expect(selected).toHaveLength(1);
    expect(analysis.changes.length).toBeGreaterThan(1);
    expect(gaps(applyReply(conversation, review, draft, analysis, selected))).toHaveLength(0);
  });

  it('respects an explicit alternative and ignores unrelated or duplicate replies', () => {
    expect(gaps(add(start(noLogin + ' Use a private magic link.'), history))).toHaveLength(0);
    expect(gaps(add(start(noLogin), 'The budget is 40k.'))).toHaveLength(0);
    const first = add(start(noLogin), history);
    expect(add(first, history).draft).toBe(first.draft);
  });
});
