// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { analyze, analyzeReply, createDraft, moveChecklistItem, recordSentQuestions } from '../engine';
import { loadSession, saveSession, STORAGE_KEY } from '../utils/storage';
import { App } from './App';
import { ErrorBoundary } from './ErrorBoundary';
import { clientOptions } from './changes';
import { buildClientReplyText, buildClientSharePayload, encodeClientShareHash } from './clientLink';
import { reloadOnceForChunkError } from './chunkReload';
import { loadSavedBriefs, mergeSavedBriefs, parseBackupJson, SAVED_BRIEFS_KEY, upsertSavedBrief } from './savedBriefs';

const request = 'Build a bakery website with a contact form and booking calendar.';
const draft = createDraft(analyze(request));
const session = { v: 1 as const, request, draft, savedAt: new Date().toISOString(), findingChanges: [] };

vi.mock('./DeviceCheckPanel', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  window.sessionStorage.clear();
  window.localStorage.clear();
});

function startReview() {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: request } });
  fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
}

it('keeps the last good moved scope when mounting under Strict Mode with a full store', () => {
  const item = draft.checklist.find(c => c.kind === 'feature')!;
  saveSession({ ...session, draft: moveChecklistItem(draft, item.id, 'later') });
  const original = window.sessionStorage.getItem(STORAGE_KEY);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
  render(<StrictMode><App /></StrictMode>);
  expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe(original);
  expect(screen.getByText(/session storage is unavailable/)).toBeTruthy();
});

it('restores current editor changes once after a chunk failure and resets on ordinary reload', () => {
  startReview();
  fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));
  const field = screen.getByLabelText('Deliverable');
  fireEvent.change(field, { target: { value: 'Bakery store with a custom booking flow' } });
  expect(loadSession().data).toBeNull();
  expect(reloadOnceForChunkError(vi.fn())).toBe(true);
  cleanup();
  render(<StrictMode><App /></StrictMode>);
  expect(screen.getByLabelText('Deliverable')).toHaveProperty('value', 'Bakery store with a custom booking flow');
  cleanup();
  render(<App />);
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', '');
});

it('recovers typed text before the first review on an update reload', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: request } });
  expect(reloadOnceForChunkError(vi.fn())).toBe(true);
  cleanup();
  render(<StrictMode><App /></StrictMode>);
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', request);
});

it('keeps changed source text separate from the original draft and blocks saving stale output', () => {
  startReview();
  fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
  const pending = request + ' Add a recipe collection.';
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: pending } });
  const reload = vi.fn();
  expect(reloadOnceForChunkError(reload)).toBe(true);
  expect(reloadOnceForChunkError(reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(loadSession().data?.request).toBe(request);
  cleanup();
  render(<App />);
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', pending);
  fireEvent.click(screen.getByRole('button', { name: 'Saved briefs' }));
  expect(screen.getByRole('button', { name: 'Save current brief' })).toHaveProperty('disabled', true);
});

it('keeps active work in place when the update snapshot exceeds the remaining quota', () => {
  startReview();
  const reload = vi.fn();
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === STORAGE_KEY) throw new Error('Quota exceeded');
    setItem.call(this, key, value);
  });
  expect(reloadOnceForChunkError(reload)).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Open full editor' })).toBeTruthy();
});

it('keeps the composer mounted when the device panel fails offline with blocked storage', async () => {
  render(<ErrorBoundary><App /></ErrorBoundary>);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: request } });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked'); });
  fireEvent.click(screen.getByText('Run device check'));
  expect(await screen.findByText(/Could not load the device check/)).toBeTruthy();
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', request);
});

it('prevents pending field text leaking when switching between saved reviews', () => {
  upsertSavedBrief({ ...session, view: 'review' });
  const second = 'Build a website for a florist.';
  upsertSavedBrief({ ...session, request: second, draft: createDraft(analyze(second)), view: 'review' });
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Saved briefs (2)' }));
  fireEvent.click(screen.getAllByRole('button', { name: /^Open / })[0]!);
  fireEvent.click(screen.getByRole('button', { name: /^Edit\s*Deliverable$/ }));
  fireEvent.change(screen.getByLabelText('Deliverable'), { target: { value: 'Private to the florist' } });
  fireEvent.click(screen.getByRole('button', { name: 'Saved briefs (2)' }));
  fireEvent.click(screen.getAllByRole('button', { name: /^Open Project brief/ })[1]!);
  expect(screen.queryByDisplayValue('Private to the florist')).toBeNull();
});

it('does not replace a more recent local edit when importing an older backup of the same request', () => {
  const previous = upsertSavedBrief({ ...session, savedAt: '2026-10-04T09:00:00Z' }).saved;
  const latest = upsertSavedBrief({ ...session, savedAt: '2026-10-05T09:00:00Z', draft: { ...draft, title: 'Revised bakery plan' } }).saved;
  const merged = mergeSavedBriefs([previous]);
  expect(merged.addedCount).toBe(0);
  expect(loadSavedBriefs()[0]?.title).toBe(latest.title);
});

it('does not overwrite a saved collection when reading it fails', () => {
  const original = upsertSavedBrief(session).saved;
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Read blocked'); });
  const attempted = upsertSavedBrief({ ...session, request: 'Build a website for a park.' });
  read.mockRestore();
  expect(attempted.ok).toBe(false);
  expect(loadSavedBriefs()[0]?.id).toBe(original.id);
});

it('does not add a phantom brief or lose the error when local storage is full', () => {
  startReview();
  fireEvent.click(screen.getByRole('button', { name: 'Saved briefs' }));
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
  fireEvent.click(screen.getByRole('button', { name: 'Save current brief' }));
  expect(screen.queryByText(/No saved briefs yet/)).toBeTruthy();
  expect(screen.queryByText(/Could not save to browser storage/)).toBeTruthy();
});

it('only removes the saved brief from the drawer when storage confirms deletion', () => {
  upsertSavedBrief(session);
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Saved briefs (1)' }));
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
  fireEvent.click(screen.getByRole('button', { name: /^Delete / }));
  expect(screen.queryByRole('button', { name: /^Open / })).toBeTruthy();
  expect(screen.queryByText(/Could not delete/)).toBeTruthy();
  expect(window.localStorage.getItem(SAVED_BRIEFS_KEY)).toContain(request);
});

it('rejects backups missing required checklist data or with malformed optional data', () => {
  for (const change of [{ checklist: undefined }, { reserve: [null] }, { sentOptions: { 'q1': [null] } }]) {
    expect(parseBackupJson(JSON.stringify({ ...session, draft: { ...draft, ...change } })).ok).toBe(false);
  }
});

it('skips to confirmation without replacing a client hash or changing the workspace session', () => {
  const hash = encodeClientShareHash(buildClientSharePayload(draft, analyze(request)));
  window.history.replaceState(null, '', hash);
  saveSession(session);
  const original = window.sessionStorage.getItem(STORAGE_KEY);
  render(<App />);
  const link = screen.getByRole('link', { name: 'Skip to scope confirmation' });
  expect(fireEvent.click(link)).toBe(false);
  expect(document.activeElement).toBe(screen.getByRole('main'));
  expect(window.location.hash).toBe(hash);
  expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe(original);
});

it('restores the exact outgoing answer key even before the first reply arrives', () => {
  const review = analyze(request);
  const shared = recordSentQuestions(draft, q => clientOptions(q, draft));
  const payload = buildClientSharePayload(draft, review);
  const first = payload.questions.find(q => q.options.length)!;
  const reply = buildClientReplyText(payload, { [first.id]: first.options[0]! });
  expect(reply).toContain(payload.scopeId);
  saveSession({ ...session, draft: shared, view: 'ask' });
  render(<StrictMode><App /></StrictMode>);
  const saved = loadSession().data?.draft;
  fireEvent.click(screen.getByRole('button', { name: 'Paste client reply' }));
  expect(screen.getByLabelText(/Paste the client's reply/i)).toBeTruthy();
  expect(saved?.sentScopeId).toBe(shared.sentScopeId);
  expect(saved?.sentOptions).toEqual(shared.sentOptions);
  const analysis = analyzeReply({ request, replies: [] }, review, saved!, reply);
  expect(analysis.scopeMismatch).toBeFalsy();
  expect(analysis.changes.some(c => c.answersQuestionId === first.id)).toBe(true);
});

it('rejects a malformed scope reference in stored draft data', () => {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...session, draft: { ...draft, sentScopeId: {} } }));
  expect(loadSession().data).toBeNull();
});

it('opens a clean composer from the standalone link and lets the sender resume the saved draft', () => {
  const shared = recordSentQuestions(draft, q => clientOptions(q, draft));
  saveSession({ ...session, draft: shared, view: 'ask' });
  window.history.replaceState(null, '', encodeClientShareHash(buildClientSharePayload(shared, analyze(request))));
  render(<StrictMode><App /></StrictMode>);
  fireEvent.click(screen.getByRole('button', { name: /Open BriefReady workspace/i }));
  expect((screen.getByLabelText('Client request') as HTMLTextAreaElement).value).toBe('');
  expect(loadSession().data?.draft.sentScopeId).toBe(shared.sentScopeId);
  fireEvent.click(screen.getByRole('button', { name: 'Resume previous brief' }));
  expect(screen.getByRole('button', { name: 'Paste client reply' })).toBeTruthy();
  expect(loadSession().data?.draft.sentOptions).toEqual(shared.sentOptions);
});

it('preserves the entire oversized paste for editing before any truncated review', () => {
  const text = 'Build a website. ' + 'x'.repeat(50_000) + ' Keep this final line.';
  render(<App />);
  fireEvent.change(screen.getByLabelText('Client request'), { target: { value: text } });
  cleanup();
  render(<App />);
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', '');
  fireEvent.click(screen.getByRole('button', { name: 'Resume draft' }));
  expect(screen.getByLabelText('Client request')).toHaveProperty('value', text);
  fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
  expect(screen.getByText(/reviews up to 50,000/)).toBeTruthy();
});
