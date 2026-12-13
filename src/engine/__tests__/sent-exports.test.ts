import { describe, expect, it } from 'vitest';
import { buildAgentSpecMarkdown } from '../../utils/specExport';
import {
  analyze, analyzeReply, applyReply, briefMarkdown, briefPlainText, createDraft, editQuestion,
  questionsMessage, rebaseDraft, recordSentQuestions, removeQuestion, reviewPackMarkdown,
} from '../index';
import type { Conversation, Draft, Review } from '../types';

const now = new Date('2026-12-12T12:00:00+05:30');
const request = 'I need a bakery website with a cake gallery.';
const review = analyze(request, { now });
const conversation: Conversation = { request, replies: [] };
const base = createDraft(review);
const budget = 'How much can we spend?';
const date = 'Which launch date should we plan for?';
const questions = [date, budget].map((text, i) => ({
  id: i ? 'q-budget' : 'q-deadline', decision: i ? 'budget' as const : 'deadline' as const, tier: null,
  text, original: text, edited: true, added: false, included: true,
}));
const draft = recordSentQuestions({ ...base, questions });
const analysis = analyzeReply(conversation, review, draft, '2. 40k', { now });
const accepted = analysis.changes.filter(c => c.defaultAccept).map(c => c.id);
const first = applyReply(conversation, review, draft, analysis, accepted);
const exportsOf = (d: Draft, r: Review) =>
  [briefMarkdown, briefPlainText, reviewPackMarkdown, buildAgentSpecMarkdown].map(render => render(d, r));

describe('sent questions in handoffs', () => {
  it('keeps sent order and original wording after an applied answer removes a question', () => {
    expect(accepted).toHaveLength(1);
    expect(first.draft.questions.some(q => q.id === 'q-budget')).toBe(false);
    for (const out of exportsOf(first.draft, first.review)) {
      expect(out).toContain('These issues are not resolved');
      expect(out).toContain(`1. Still open — ${date}\n2. Answered — ${budget}`);
      const [, afterSent] = out.split(/last client questions/i);
      expect(afterSent?.split(date)).toHaveLength(2);
      expect(out.split(date)).toHaveLength(3);
    }
    expect(questionsMessage(first.draft)).not.toContain(budget);
  });

  it('keeps both answers after a second reply and recheck, without mutating the undo state', () => {
    const a = analyzeReply(first.conversation, first.review, first.draft, '1. 20 January', { now });
    const second = applyReply(first.conversation, first.review, first.draft, a, a.changes.map(c => c.id));
    const rebased = rebaseDraft(second.draft, second.review);
    expect(briefPlainText(rebased, second.review)).toContain(`1. Answered — ${date}\n2. Answered — ${budget}`);
    expect(briefPlainText(first.draft, first.review)).toContain(`1. Still open — ${date}`);
  });

  it('does not infer an answer from a rejected or uncertain change, manual deletion or an edit', () => {
    const rejected = applyReply(conversation, review, draft, analysis, []);
    const unsure = { ...analysis, changes: analysis.changes.map(c => ({ ...c, kind: 'unclear' as const })) };
    const uncertain = applyReply(conversation, review, draft, unsure, accepted);
    for (const result of [rejected, uncertain]) {
      const edited = editQuestion(removeQuestion(result.draft, 'q-budget'), 'q-deadline', 'Can we launch in March?');
      const out = briefPlainText(edited, result.review);
      expect(out).toContain(`1. Still open — ${date}\n2. Still open — ${budget}`);
      expect(out).toContain('Can we launch in March?');
    }
  });

  it('replaces the last message on resend and escapes the new wording in Markdown', () => {
    const text = 'A new budget?\n## <b>yes</b>';
    const replacement = recordSentQuestions({ ...first.draft, questions: [{ ...questions[1]!, text }] });
    for (const render of [briefMarkdown, buildAgentSpecMarkdown]) {
      const out = render(replacement, first.review);
      expect(out).toContain('1. Still open — A new budget? \\#\\# \\<b\\>yes\\</b\\>');
      expect(out).not.toContain('2. Answered');
      expect(out).not.toContain(date);
    }
  });

  it('can still apply an answer to a legacy draft and ignores a malformed saved snapshot', () => {
    const legacy = { ...draft, sentQuestions: undefined };
    const malformed: Draft = JSON.parse(JSON.stringify({ ...draft, sentQuestions: [{ id: 'q-budget', text: 123, answered: 'yes' }] }));
    for (const d of [legacy, malformed]) {
      expect(briefMarkdown(d, review)).toContain(`1. Still open — ${date}\n2. Still open — ${budget}`);
      const out = applyReply(conversation, review, d, analysis, accepted);
      expect(briefPlainText(out.draft, out.review)).toContain(`2. Answered — ${budget}`);
    }
  });

  it('closes a question that a plain sentence answers, as the on-screen Answered tag does', () => {
    // Clients rarely number their answers. "We need it live by 20 January." settles the deadline, the question leaves
    // the message, and the interface tags it Answered; the exports must say the same.
    const req = 'We need a website for our bakery with a gallery and an order form. No blog.';
    const r = analyze(req, { now });
    const d = recordSentQuestions(createDraft(r));
    const conv: Conversation = { request: req, replies: [] };
    const asked = d.questions.find(q => q.decision === 'deadline')!;
    const at = d.sentQuestionIds!.indexOf(asked.id) + 1;
    const a = analyzeReply(conv, r, d, 'We need it live by 20 January.', { now });
    const out = applyReply(conv, r, d, a, a.changes.filter(c => c.defaultAccept).map(c => c.id));
    expect(out.draft.questions.some(q => q.id === asked.id && q.included)).toBe(false);
    for (const text of exportsOf(out.draft, out.review)) expect(text).toContain(`${at}. Answered — ${asked.text}`);
  });

  it('shows no answer history for unsent questions or an empty message', () => {
    for (const d of [base, recordSentQuestions({ ...base, questions: [] })]) {
      for (const out of exportsOf(d, review)) expect(out).not.toMatch(/(?:Still open|Answered) —/);
    }
  });
});
