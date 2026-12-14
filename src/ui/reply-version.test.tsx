// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  addQuestion, addQuestionOption, analyze, analyzeReply, applyReply, briefPlainText, createDraft,
  editField, editQuestion, moveQuestion, recordSentQuestions, type Draft,
} from '../engine';
import * as clipboard from '../utils/clipboard';
import { loadSession, saveSession } from '../utils/storage';
import { clientMessage, clientOptions, settledCount } from './changes';
import { buildClientReplyText, buildClientSharePayload } from './clientLink';
import { ReplyPanel } from './ReplyPanel';
import { ReplyReview } from './ReplyReview';
import { AskPage } from './ReviewSteps';
import { appReducer, INITIAL_STATE } from './state';

const request = 'Build a website for my bakery with a contact form.';
const review = analyze(request);
const conversation = { request, replies: [] };
const base = appReducer({ ...INITIAL_STATE, composerText: request }, { type: 'REVIEW_REQUEST' });
const send = (d: Draft) => recordSentQuestions(d, q => clientOptions(q, d));
const a = send(createDraft(review));
const moved = moveQuestion(a, a.questions[0]!.id, 1);
const b = send(moved);
const noQuestions = send({ ...a, questions: [] });
const read = (draft: Draft, text: string) => analyzeReply(conversation, review, draft, text);

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

it('keeps the outgoing message, link and reply key on the same version after a change', () => {
  for (const revised of [moved, editQuestion(a, a.questions[0]!.id, 'Which week?')]) {
    const outgoing = send(revised);
    const message = clientMessage(revised, review);
    const payload = buildClientSharePayload(revised, review);
    expect(message).toContain('[Scope ' + outgoing.sentScopeId + ']');
    expect(payload.scopeId).toBe(outgoing.sentScopeId);
    expect(read(outgoing, '1A\n[Scope ' + payload.scopeId + ']').changes[0]?.answersQuestionId).toBe(payload.questions[0]?.id);
  }
});

it('records exactly the version that was copied, even if the draft changed in the meantime', () => {
  const state = appReducer({ ...base, draft: moved }, { type: 'RECORD_SENT_QUESTIONS', sourceDraft: a });
  expect(state.draft?.questions).toEqual(moved.questions);
  expect(state.draft?.sentScopeId).toBe(a.sentScopeId);
  expect(state.draft?.sentOptions).toEqual(a.sentOptions);
});

it('does not record a failed clipboard attempt as sent', async () => {
  vi.spyOn(clipboard, 'copyText').mockResolvedValue('manual');
  const dispatch = vi.fn();
  render(<AskPage draft={createDraft(review)} review={review} dispatch={dispatch}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Copy interactive link' }));
  await screen.findByRole('region', { name: /Manual copy fallback/ });
  expect(dispatch).not.toHaveBeenCalled();
});

it.each(['1A', '1. A', 'Q1: B', 'A, C, B', 'A B C', 'A\nC\nB'])('requires version selection for unmarked %s', text => {
  const check = vi.fn();
  render(<ReplyPanel draft={b} onCheckReply={check} onCancel={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  expect(screen.getByRole('combobox')).toBeTruthy();
  expect(check).not.toHaveBeenCalled();
});

it('matches a known earlier layout automatically but refuses conflicting or unknown markers', () => {
  const marked = '1A\n[Scope ' + a.sentScopeId + ']';
  expect(read(b, marked).changes[0]?.answersQuestionId).toBe(a.questions[0]!.id);
  expect(read(b, marked + '\n[Scope ' + b.sentScopeId + ']').scopeMismatch).toBe(true);
  expect(read(b, '1A\n[Scope #EEEE]').scopeMismatch).toBe(true);
  expect(read(b, '1A\n[Scope #BADID]').changes).toEqual([]);
  expect(analyzeReply(conversation, review, b, '1A', { scopeId: '#EEEE' }).changes).toEqual([]);
});

it('preserves a custom answer as a quoted question answer through Apply, save, restore and Undo', () => {
  const extra = addQuestion(createDraft(review), 'Who receives the invoice?');
  const id = extra.questions.at(-1)!.id;
  const draft = send(addQuestionOption(extra, id, 'Paula in accounts'));
  const text = buildClientReplyText(buildClientSharePayload(draft, review), { [id]: 'Paula in accounts' });
  const analysis = read(draft, text);
  expect(analysis.unmatched).toEqual([]);
  expect(analysis.changes).toEqual([]);
  const onApply = vi.fn();
  render(<ReplyReview draft={draft} analysis={analysis} requestText={request} appliedReplies={[]} onApply={onApply} onCancel={vi.fn()}/>);
  expect(screen.getByText('Paula in accounts')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Apply 1 change' }));
  const applied = appReducer({ ...base, draft }, { type: 'APPLY_REPLY', analysis, acceptedIds: onApply.mock.calls[0]![0] });
  const answer = applied.draft?.questionAnswers?.[id];
  const customNum = draft.sentQuestionIds!.indexOf(id) + 1;
  expect(customNum).toBeGreaterThan(7);
  expect(answer).toMatchObject({ by: 'client', answer: 'Paula in accounts', key: null, scopeId: draft.sentScopeId, quote: { doc: 'reply-1', text: `${customNum}A` } });
  expect(applied.draft?.fields).toEqual(draft.fields);
  expect(applied.draft?.sentQuestions?.at(-1)?.answered).toBe(true);
  expect(applied.replyChangedDecisions).toHaveLength(0);
  expect(briefPlainText(applied.draft!, review)).toContain('Paula in accounts');
  const session = { v: 1 as const, request, draft: applied.draft!, savedAt: new Date().toISOString(),
    findingChanges: [], conversation: applied.conversation!, appliedReplies: applied.appliedReplies };
  expect(saveSession(session)).toBe(true);
  const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: loadSession().data! });
  expect(restored.draft?.questionAnswers?.[id]).toEqual(answer);
  expect(appReducer(applied, { type: 'UNDO_REPLY' }).draft).toEqual(draft);
});

it('keeps an old acknowledgement historical after a material edit, never certifies a newer version', () => {
  const analysis = read(noQuestions, '[Scope ' + noQuestions.sentScopeId + ']\nScope confirmed.');
  const applied = appReducer({ ...base, draft: noQuestions }, { type: 'APPLY_REPLY', analysis, acceptedIds: [] });
  const props = { review, dispatch: vi.fn(), hasAppliedReplies: true, appliedReplies: applied.appliedReplies };
  const page = render(<AskPage {...props} draft={applied.draft!}/>);
  expect(screen.getByText(/Client confirmed scope/i).textContent).toContain(noQuestions.sentScopeId);
  page.rerender(<AskPage {...props} draft={editField(applied.draft!, 'budget', '$12,000')}/>);
  expect(screen.queryByText(/Client confirmed scope/i)).toBeNull();
  expect(screen.getByText(/awaiting confirmation/i)).toBeTruthy();
});

it('does not report certainty or answered questions just because the outgoing queue is empty', () => {
  render(<AskPage draft={noQuestions} review={review} dispatch={vi.fn()} hasAppliedReplies/>);
  const score = Math.round(settledCount(noQuestions, review) / 12 * 100);
  expect(screen.getByRole('img', { name: 'Brief readiness ' + score + ' percent' })).toBeTruthy();
  expect(screen.queryByText(/all client questions answered/i)).toBeNull();
  expect(clientMessage(noQuestions, review)).not.toMatch(/everything I need/);
});

it('honours keep-mine before deriving checklist, links or superseded finding state', () => {
  const d = editField(a, 'pages', 'Home and Gallery');
  const index = d.sentQuestionIds!.indexOf('q-pages') + 1;
  const analysis = read(d, index + 'B');
  const change = analysis.changes[0]!;
  expect(change.touchesEditedField).toBe(true);
  const merge = (choice: 'keep-mine' | 'use-client', selected = true) =>
    applyReply(conversation, review, d, analysis, selected ? [change.id] : [], { [change.id]: choice });
  const kept = merge('keep-mine');
  expect(kept.review.findings).toEqual(merge('use-client', false).review.findings);
  expect(kept.conversation.replies[0]?.text).toBe(index + 'B');
  expect(kept.draft.fields.find(f => f.key === 'pages')?.value).toBe('Home and Gallery');
  expect(kept.draft.checklist.map(item => item.text)).not.toContain(change.after.value);
  expect(kept.draft.sentQuestions?.find(q => q.id === 'q-pages')?.answered).toBe(false);
  expect(merge('use-client').draft.fields.find(f => f.key === 'pages')?.value).toContain(change.after.value);
});
