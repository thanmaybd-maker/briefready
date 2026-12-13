// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { analyze, createDraft } from '../engine';
import { App } from './App';
import { appReducer, INITIAL_STATE, isResultStale } from './state';
import { loadSession, saveSession } from '../utils/storage';
import { loadSavedBriefs, mergeSavedBriefs, parseBackupJson, serializeBackup, upsertSavedBrief } from './savedBriefs';
import { GuidedReview } from './GuidedReview';
import { ReplyReview } from './ReplyReview';
import { ReplyPanel } from './ReplyPanel';

const request = 'Build a bakery website with booking and a contact form. Project budget Rs 30000.';
const review = analyze(request);
const draft = createDraft(review);
const session = { v: 1 as const, request, draft, savedAt: '2026-12-13T00:00:00Z', findingChanges: [] };
const calls = vi.hoisted(() => ({ reviews: vi.fn(async () => []), decide: vi.fn(async () => ({ answers: [], provider: 'test' })) }));
vi.mock('../ai/cloud', async importOriginal => ({
  ...await importOriginal<typeof import('../ai/cloud')>(),
  cloudAvailable: async () => true, fetchAdditions: calls.reviews, fetchDecisions: calls.decide,
}));
const btn = (name: string) => screen.getByRole('button', { name });
const reviewed = appReducer({ ...INITIAL_STATE, composerText: request }, { type: 'REVIEW_REQUEST' });
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});
it('cannot escape a stale review by switching views, asking or sharing', () => {
  const edited = appReducer({ ...reviewed, view: 'editor' }, { type: 'SET_COMPOSER', text: 'A different client.' });
  expect(isResultStale(edited)).toBe(true);
  for (const action of [{ type: 'SHOW_SUMMARY' }, { type: 'GO_STEP', step: 'ask' }, { type: 'OPEN_REPLY_PANEL' }, { type: 'RECORD_SENT_QUESTIONS' }] as const) {
    expect(appReducer(edited, action)).toBe(edited);
  }
});
it('only sends client content for an opted-in brief and revokes consent on editing or restoring', async () => {
  const props = { draft, review, dispatch: vi.fn(), view: 'review' as const, guide: null, reviewSeq: 1, localAi: { phase: 'done' as const, progress: null, settledFor: request }, settled: true, onEditRequest: vi.fn() };
  const page = render(<GuidedReview {...props} cloudAllowed={false} />);
  fireEvent.click(btn('Let AI decide all'));
  await waitFor(() => expect(props.dispatch).toHaveBeenCalled());
  expect(calls.reviews).not.toHaveBeenCalled();
  expect(calls.decide).not.toHaveBeenCalled();
  page.rerender(<GuidedReview {...props} cloudAllowed />);
  await waitFor(() => expect(calls.reviews).toHaveBeenCalledTimes(1));
  const consent = appReducer(reviewed, { type: 'SET_CLOUD_CONSENT', enabled: true });
  expect(consent.cloudAllowed).toBe(true);
  expect(appReducer(consent, { type: 'SET_COMPOSER', text: 'New request' }).cloudAllowed).toBe(false);
  expect(appReducer(consent, { type: 'RESTORE_SESSION', session }).cloudAllowed).toBe(false);
});
it('offers tab-only recovery without revealing content, with explicit resume and discard', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: request } });
  cleanup();
  render(<App />);
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', '');
  fireEvent.click(btn('Resume draft'));
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', request);
  fireEvent.click(btn('Review request'));
  fireEvent.click(btn('Open full editor'));
  fireEvent.change(screen.getByLabelText('Deliverable'), { target: { value: 'Private bakery build' } });
  cleanup();
  render(<App />);
  expect(screen.queryByDisplayValue('Private bakery build')).toBeNull();
  fireEvent.click(btn('Resume draft'));
  expect(screen.getByLabelText('Deliverable')).toHaveProperty('value', 'Private bakery build');
  cleanup();
  render(<App />);
  fireEvent.click(btn('Discard draft'));
  cleanup();
  render(<App />);
  expect(screen.queryByRole('button', { name: 'Resume draft' })).toBeNull();
});
it('keeps two different projects with identical input separate through backup and restore', () => {
  const a = upsertSavedBrief({ ...session, projectId: 'project-a' }).saved;
  upsertSavedBrief({ ...session, projectId: 'project-b', draft: { ...draft, title: 'Second bakery' } });
  expect(loadSavedBriefs()).toHaveLength(2);
  const parsed = parseBackupJson(serializeBackup(loadSavedBriefs()));
  if (!parsed.ok) throw new Error(parsed.error);
  localStorage.clear();
  expect(mergeSavedBriefs(parsed.entries).entries).toHaveLength(2);
  expect(loadSavedBriefs().some(e => e.id === a.id)).toBe(true);
});
it('an empty question snapshot still persists, shows a receipt and is undoable', () => {
  const sent = appReducer({ ...reviewed, draft: { ...draft, questions: [] } }, { type: 'RECORD_SENT_QUESTIONS' });
  const code = sent.draft!.sentScopeId!;
  saveSession({ ...session, draft: sent.draft!, view: 'ask' });
  render(<App />);
  expect(loadSession().data?.draft.sentScopeId).toBe(code);
  cleanup();
  const onApply = vi.fn();
  const analysis = { scopeConfirmation: code, replyIndex: 1, text: '[Scope ' + code + ']\nScope confirmed.', changes: [], unmatched: [], stillOpenQuestionIds: [] };
  render(<ReplyReview draft={sent.draft!} requestText={request} analysis={analysis} appliedReplies={[]} onApply={onApply} onCancel={vi.fn()} />);
  fireEvent.click(btn('Record confirmation'));
  expect(onApply).toHaveBeenCalledWith([], {});
  const result = appReducer(sent, { type: 'APPLY_REPLY', analysis, acceptedIds: [] });
  expect(result.draft).toEqual({ ...sent.draft!, confirmedScope: { scopeId: code, replyIndex: 1 } });
  expect(result.appliedReplies[0]?.analysis.scopeConfirmation).toBe(code);
  const undone = appReducer(result, { type: 'UNDO_REPLY' });
  expect(undone.appliedReplies).toHaveLength(0);
  expect(undone.draft).toEqual(sent.draft);
});
it('requires a message choice if unmarked numbering could refer to a different send', () => {
  const one = appReducer(reviewed, { type: 'RECORD_SENT_QUESTIONS' });
  const two = appReducer({ ...one, draft: { ...one.draft!, questions: [...one.draft!.questions].reverse() } }, { type: 'RECORD_SENT_QUESTIONS' });
  expect(two.draft?.previousSends?.[0]?.sentScopeId).toEqual(one.draft?.sentScopeId);
  const check = vi.fn();
  render(<ReplyPanel draft={two.draft!} onCheckReply={check} onCancel={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '1A' } });
  fireEvent.click(btn('Check reply'));
  expect(check).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Which message did they answer?'), { target: { value: one.draft!.sentScopeId } });
  fireEvent.click(btn('Check reply'));
  expect(check).toHaveBeenCalledWith('1A', { scopeId: one.draft!.sentScopeId });
});
it('disables Simple view and GuidedReview export actions when the request is stale', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: request } });
  fireEvent.click(btn('Review request'));
  fireEvent.click(btn('Open full editor'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: `${request} Updated line.` } });
  expect((btn('Simple view') as HTMLButtonElement).disabled).toBe(true);
  cleanup();

  const view = render(
    <GuidedReview
      view="review"
      review={review}
      draft={draft}
      guide={null}
      reviewSeq={1}
      isStale
      dispatch={vi.fn()}
      localAi={{ phase: 'done', progress: null, settledFor: request }}
      settled
      onEditRequest={vi.fn()}
    />,
  );
  expect((btn('Finish review') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Copy brief' })).toBeNull();

  view.rerender(
    <GuidedReview
      view="review"
      review={review}
      draft={draft}
      guide={null}
      reviewSeq={1}
      isStale
      finishedReview
      dispatch={vi.fn()}
      localAi={{ phase: 'done', progress: null, settledFor: request }}
      settled
      onEditRequest={vi.fn()}
    />,
  );
  expect((btn('Copy brief') as HTMLButtonElement).disabled).toBe(true);
  expect((btn('Copy as AI prompt') as HTMLButtonElement).disabled).toBe(true);
  expect((btn('Open in AI') as HTMLButtonElement).disabled).toBe(true);
  expect((btn('Print / Save PDF') as HTMLButtonElement).disabled).toBe(true);
});
