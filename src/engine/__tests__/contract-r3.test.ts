/**
 * Round 3 contract (10 Dec 2026): multi-document grounding, sent-question order, Launch/Later moves,
 * reply duplicate detection and the UI mock. These pin the interfaces the UI builds against.
 */
import { describe, expect, it } from 'vitest';
import {
  analyze, analyzeReply, applyReply, createDraft, docTexts, moveChecklistItem, rebaseDraft, recordSentQuestions,
  replyDocId, sameReplyText, scopeOf, sentQuestionIds, splitByScope, verifyGrounding,
} from '../index';
import type { Conversation, Finding } from '../types';
import { MOCK_REPLY, MOCK_REQUEST, mockReplyScenario } from '../__fixtures__/reply-mock';

const NOW = new Date('2026-12-10T12:00:00+05:30');
const REQUEST = 'We need a website with 5 pages, a booking form and a contact page. No blog. Launch by 20 December.';

function finding(doc: 'request' | `reply-${number}`, text: string, start: number): Finding {
  return { id: `f-${doc}-${start}`, decision: 'features', kind: 'item', label: 'confirmed', value: text, spans: [{ doc, start, end: start + text.length, text }], reason: 'test', source: 'rules' };
}

describe('verifyGrounding across messages', () => {
  const reply = 'Yes, 5 pages. Go with 20 December.';
  it('checks a reply quote against the reply, not the request', () => {
    const f = finding('reply-1', 'Go with 20 December', reply.indexOf('Go with'));
    expect(verifyGrounding({ request: REQUEST, 'reply-1': reply }, [f], []).ok).toBe(true);
  });
  it('fails a reply quote whose offsets do not match the reply text', () => {
    const f = finding('reply-1', 'Go with 20 December', reply.indexOf('Go with') + 1);
    const g = verifyGrounding({ request: REQUEST, 'reply-1': reply }, [f], []);
    expect(g.ok).toBe(false);
    expect(g.matched).toBe(0);
  });
  it('fails a quote that names a reply which was not supplied', () => {
    const f = finding('reply-2', 'Go with 20 December', reply.indexOf('Go with'));
    expect(verifyGrounding({ request: REQUEST, 'reply-1': reply }, [f], []).ok).toBe(false);
  });
  it('keeps the Round 2 string form working', () => {
    const r = analyze(REQUEST, { now: NOW });
    expect(verifyGrounding(REQUEST, r.findings, r.brief)).toEqual(r.grounding);
    expect(r.grounding.ok).toBe(true);
  });
});

describe('sent questions', () => {
  it('records included questions in message order and skips excluded ones', () => {
    const d = createDraft(analyze(REQUEST, { now: NOW }));
    expect(d.questions.length).toBeGreaterThan(1);
    const off = d.questions[0]!.id;
    const toggled = { ...d, questions: d.questions.map((q) => (q.id === off ? { ...q, included: false } : q)) };
    const sent = recordSentQuestions(toggled);
    expect(sent.sentQuestionIds).toEqual(toggled.questions.filter((q) => q.included).map((q) => q.id));
    expect(sent.sentQuestionIds).not.toContain(off);
    expect(sentQuestionIds(sent)).toEqual(sent.sentQuestionIds);
  });
  it('falls back to the included questions when nothing was recorded', () => {
    const d = createDraft(analyze(REQUEST, { now: NOW }));
    expect(sentQuestionIds(d)).toEqual(d.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id));
  });
  it('survives a re-check', () => {
    const r = analyze(REQUEST, { now: NOW });
    const sent = recordSentQuestions(createDraft(r));
    expect(rebaseDraft(sent, r).sentQuestionIds).toEqual(sent.sentQuestionIds);
  });
});

describe('launch and later', () => {
  it('scopeOf and splitByScope treat a missing phase as launch', () => {
    expect(scopeOf({})).toBe('launch');
    expect(scopeOf({ phase: 'later' })).toBe('later');
    const { launch, later } = splitByScope([{ id: 'a' }, { id: 'b', phase: 'later' as const }, { id: 'c', phase: 'launch' as const }]);
    expect(launch.map((x) => x.id)).toEqual(['a', 'c']);
    expect(later.map((x) => x.id)).toEqual(['b']);
  });
  it('moveChecklistItem moves one item, marks it as the person’s choice, and ignores unknown ids', () => {
    const d = createDraft(analyze(REQUEST, { now: NOW }));
    const item = d.checklist.find((c) => !c.open)!;
    const moved = moveChecklistItem(d, item.id, 'later');
    const after = moved.checklist.find((c) => c.id === item.id)!;
    expect(after.phase).toBe('later');
    expect(after.movedByPerson).toBe(true);
    expect(moved.checklist.filter((c) => c.id !== item.id)).toEqual(d.checklist.filter((c) => c.id !== item.id));
    expect(moveChecklistItem(d, 'no-such-id', 'later')).toBe(d);
  });
  it('a re-check keeps the person’s move', () => {
    const r = analyze(REQUEST, { now: NOW });
    const d = createDraft(r);
    const item = d.checklist.find((c) => !c.open)!;
    const rebased = rebaseDraft(moveChecklistItem(d, item.id, 'later'), r);
    expect(rebased.checklist.find((c) => c.id === item.id)?.phase).toBe('later');
  });
  it('createDraft copies a later phase from the review checklist', () => {
    const r = analyze(REQUEST, { now: NOW });
    const target = r.checklist.find((c) => !c.open)!;
    const review = { ...r, checklist: r.checklist.map((c) => (c.id === target.id ? { ...c, phase: 'later' as const } : c)) };
    expect(createDraft(review).checklist.find((c) => c.id === target.id)?.phase).toBe('later');
  });
});

describe('reply contract', () => {
  const conv0: Conversation = { request: REQUEST, replies: [] };
  it('replyDocId and docTexts name every message', () => {
    expect(replyDocId(2)).toBe('reply-2');
    expect(docTexts({ request: 'a', replies: [{ index: 1, text: 'b' }, { index: 2, text: 'c' }] })).toEqual({ request: 'a', 'reply-1': 'b', 'reply-2': 'c' });
  });
  it('sameReplyText ignores case and whitespace, never matches empty text', () => {
    expect(sameReplyText('1. Yes\n2. 40k ', '1. yes 2.  40K')).toBe(true);
    expect(sameReplyText('', '')).toBe(false);
    expect(sameReplyText('yes', 'no')).toBe(false);
  });
  it('shows every reply line as a change quote or an exact unmatched quote, and never hides a line', () => {
    const r = analyze(REQUEST, { now: NOW });
    const text = '  1. yes\r\n\r\n2. go with 20 December  \nthanks!';
    const a = analyzeReply(conv0, r, createDraft(r), text, { now: NOW });
    expect(a.replyIndex).toBe(1);
    const spans = [...a.changes.flatMap((c) => c.quotes), ...a.unmatched];
    for (const s of spans) expect(text.slice(s.start, s.end)).toBe(s.text);
    expect(spans.every((s) => s.doc === 'reply-1')).toBe(true);
    for (const line of ['1. yes', '2. go with 20 December', 'thanks!']) {
      const at = text.indexOf(line);
      expect(spans.some((s) => s.start < at + line.length && s.end > at)).toBe(true);
    }
  });
  it('a second paste of the same reply is a duplicate and applies nothing', () => {
    const r = analyze(REQUEST, { now: NOW });
    const d = createDraft(r);
    const first = applyReply(conv0, r, d, analyzeReply(conv0, r, d, 'Yes, 5 pages.'), []);
    expect(first.conversation.replies).toEqual([{ index: 1, text: 'Yes, 5 pages.' }]);
    expect(first.review.replies).toEqual(first.conversation.replies);
    const again = analyzeReply(first.conversation, first.review, first.draft, 'yes,  5 PAGES.');
    expect(again.duplicateOf).toBe(1);
    const second = applyReply(first.conversation, first.review, first.draft, again, []);
    expect(second.conversation).toBe(first.conversation);
    expect(second.draft).toBe(first.draft);
  });
  it('an empty reply applies nothing', () => {
    const r = analyze(REQUEST, { now: NOW });
    const d = createDraft(r);
    const out = applyReply(conv0, r, d, analyzeReply(conv0, r, d, '   '), []);
    expect(out.conversation).toBe(conv0);
  });
});

describe('UI mock scenario', () => {
  it('every quote is exact: reply quotes against the reply, before-quotes against the request', () => {
    const { analysis, review } = mockReplyScenario();
    const docs = docTexts({ request: MOCK_REQUEST, replies: [{ index: 1, text: MOCK_REPLY }] });
    const asFindings: Finding[] = analysis.changes.flatMap((c) => [
      { id: `${c.id}:after`, decision: c.decision, kind: 'item', label: 'confirmed', value: c.after.value ?? '', spans: c.quotes, reason: c.reason, source: 'rules' },
      ...(c.before.quotes.length ? [{ id: `${c.id}:before`, decision: c.decision, kind: 'item' as const, label: 'unclear' as const, value: '', spans: c.before.quotes, reason: '', source: 'rules' as const }] : []),
    ]);
    // Quote exactness only: these synthetic findings carry no typed relation, so relation checks are out of scope here.
    const g = verifyGrounding(docs, asFindings, []);
    expect(g.checked).toBeGreaterThan(0);
    expect(g.matched).toBe(g.checked);
    expect(review.grounding.ok).toBe(true);
  });
  it('covers the main change kinds, has stable ids and answers sent questions', () => {
    const { analysis, draft } = mockReplyScenario();
    expect(new Set(analysis.changes.map((c) => c.kind))).toEqual(new Set(['answers', 'resolves', 'removes', 'defers']));
    expect(new Set(analysis.changes.map((c) => c.id)).size).toBe(analysis.changes.length);
    expect(draft.sentQuestionIds?.length).toBeGreaterThan(0);
    expect(analysis.changes.find((c) => c.kind === 'defers')?.after.phase).toBe('later');
  });
});
