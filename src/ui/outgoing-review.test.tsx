// @vitest-environment jsdom
import { useReducer } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { analyze, createDraft, type Draft } from '../engine';
import * as clipboard from '../utils/clipboard';
import { ClientCheckView } from './ClientCheckView';
import { buildClientReplyText, buildClientSharePayload, decodeClientShareHash } from './clientLink';
import { AskPage, ChangesPage } from './ReviewSteps';
import { appReducer, INITIAL_STATE, type AppAction } from './state';

const review = analyze('Build a modern website quickly');
const draft = createDraft(review);
const payload = buildClientSharePayload(draft, review);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

function Workspace({ initial = draft, record }: { initial?: Draft; record: (a: AppAction) => void }) {
  const [state, dispatch] = useReducer(appReducer, { ...INITIAL_STATE, draft: initial });
  return <AskPage draft={state.draft!} review={review} dispatch={a => { record(a); dispatch(a); }} />;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Review the outgoing questions before sharing', () => {
  it('uses the actual selected questions for Proceed and all twelve decisions for readiness', () => {
    const { unmount } = render(<ChangesPage draft={draft} review={review} dispatch={vi.fn()} />);
    expect(payload.questions.length).toBeGreaterThan(7);
    expect(payload.questions).toHaveLength(draft.questions.filter(q => q.included).length);
    expect(button(`Proceed: ${payload.questions.length} client questions`)).toBeTruthy();
    unmount();
    render(<AskPage draft={draft} review={review} dispatch={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Brief readiness 8 percent' })).toBeTruthy();
    expect(screen.getByText(/1 of 12 decisions settled/i)).toBeTruthy();
  });

  it('preselects the full list, updates message and link in the same order without recording a preview', async () => {
    const record = vi.fn();
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue('copied');
    render(<Workspace record={record} />);
    const outgoing = () => screen.getByRole('region', { name: /Outgoing questions/i });
    const shareDesk = screen.getByRole('region', { name: 'Share with your client' });
    // Outgoing questions preview sits above the message and unified ShareDesk.
    expect(outgoing().compareDocumentPosition(shareDesk) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const choices = within(outgoing()).getAllByRole('checkbox') as HTMLInputElement[];
    expect(choices).toHaveLength(payload.questions.length);
    expect(choices.every(c => c.checked)).toBe(true);
    expect(record).not.toHaveBeenCalled();
    const updated = 'Which pages should we include in the first release?';
    fireEvent.change(within(outgoing()).getAllByRole('textbox')[1]!, { target: { value: updated } });
    fireEvent.click(choices[0]!);
    const preview = screen.getByRole('region', { name: /message, ready/i });
    expect(preview.textContent).toContain('1. ' + updated);
    expect(preview.textContent).not.toContain(payload.questions[0]!.text);
    fireEvent.click(button('Preview as client'));
    const client = screen.getByRole('region', { name: 'Client scope confirmation view' });
    expect(client.textContent).toContain(updated);
    expect(client.textContent).toContain(`0 of ${payload.questions.length - 1} answered`);
    expect(record.mock.calls.map(([a]) => a.type)).toEqual(['EDIT_QUESTION', 'TOGGLE_QUESTION']);
    expect(copy).not.toHaveBeenCalled();
    fireEvent.click(button('Copy message for the client'));
    await screen.findByRole('button', { name: 'Copied' });
    expect(copy).toHaveBeenLastCalledWith(preview.textContent);
    expect(screen.queryByRole('button', { name: 'Interactive link' })).toBeNull();
    expect(outgoing().compareDocumentPosition(button('Copy interactive link')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(button('Copy interactive link'));
    await screen.findByRole('button', { name: 'Copied link' });
    const sent = decodeClientShareHash(new URL(copy.mock.calls[1]![0]).hash)!;
    expect(sent.questions.map(q => q.text)).toEqual([updated, ...payload.questions.slice(2).map(q => q.text)]);
    expect(record.mock.calls.filter(([a]) => a.type === 'RECORD_SENT_QUESTIONS')).toHaveLength(2);
  });

  it('keeps uncertain choices open and does not let undo erase another answer', async () => {
    const pages = draft.questions.find(q => q.decision === 'pages')!;
    const record = vi.fn();
    render(<Workspace record={record} initial={{ ...draft, questions: [pages], reserve: [] }} />);
    fireEvent.click(button('Not sure, please recommend'));
    expect(record).not.toHaveBeenCalled();
    expect(screen.getByText(/remains open/i)).toBeTruthy();
    await screen.findByRole('heading', { name: 'Ready to send' });
    expect(screen.getByRole('region', { name: /message, ready/i }).textContent).toContain(pages.text);
    fireEvent.click(button('Undo last'));
    expect(record).not.toHaveBeenCalled();
    fireEvent.click(button('One page with sections'));
    await screen.findByRole('heading', { name: 'Ready to send' });
    fireEvent.click(button('Undo last'));
    expect(record).toHaveBeenLastCalledWith({ type: 'UNDO_DECISION', key: 'pages', id: pages.id });
  });

  it('requires explicit confirmation before preview merge on a link with no questions', () => {
    const use = vi.fn();
    const empty = { ...payload, scopeId: '#ABCD', questions: [] };
    render(<ClientCheckView mode="preview" payload={empty} onUseReplyInApp={use} />);
    const merge = button(/Review & merge/) as HTMLButtonElement;
    expect(merge.disabled).toBe(true);
    expect(buildClientReplyText(empty, {})).toBe('');
    fireEvent.click(button(/Confirm Launch vs Phase 2 scope/i));
    expect(merge.disabled).toBe(false);
    fireEvent.click(merge);
    expect(use).toHaveBeenCalledWith('[Scope #ABCD]\nScope confirmed.');
    fireEvent.click(button(/scope confirmed/i));
    expect(merge.disabled).toBe(true);
    const q = payload.questions[0]!;
    expect(buildClientReplyText(payload, { [q.id]: q.options[0]! })).toBe(`1A\n[Scope ${payload.scopeId}]`);
  });
});
