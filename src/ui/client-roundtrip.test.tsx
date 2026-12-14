// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addChecklistItem, addQuestionOption, analyze, analyzeReply, applyReply, createDraft, editChecklistItem,
  editField, editQuestion, moveChecklistItem, moveQuestion, questionsMessage, recordSentQuestions, SAMPLES, type Draft,
} from '../engine';
import { buildEmailUrl, buildGmailComposeUrl, buildWhatsAppUrl } from '../utils/handoff';
import { clientOptions } from './changes';
import { ClientCheckView } from './ClientCheckView';
import {
  buildClientReplyText, buildClientSharePayload, computeScopeId, decodeClientShareHash, encodeClientShareHash,
} from './clientLink';
import { AskPage } from './ReviewSteps';
import { ReplyReview } from './ReplyReview';
import { Questions } from './Questions';
import * as clipboard from '../utils/clipboard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const request = SAMPLES.find(s => s.id === 'chat')!.text;
const review = analyze(request);
const sent = (draft: Draft) => recordSentQuestions(draft, q => clientOptions(q, draft));
const draft = sent(createDraft(review));
const payload = buildClientSharePayload(draft, review);
const first = payload.questions[0]!;
const conversation = { request, replies: [] };

describe('Client answer round trip', () => {
  it('changes the scope reference for launch edits, question order and option changes', () => {
    const extra = addChecklistItem(draft, 'Printable allergen labels');
    const edited = editChecklistItem(extra, extra.checklist.at(-1)!.id, 'Downloadable allergen labels');
    const reordered = moveQuestion(draft, first.id, 1);
    const changed = addQuestionOption(draft, first.id, 'Custom launch option');
    const ids = [draft, extra, edited, reordered, changed].map(d => computeScopeId(d, review));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses the saved question order after reload, routes known earlier versions by Scope ID, and blocks unknown Scope IDs', () => {
    const received = decodeClientShareHash(encodeClientShareHash(payload))!;
    const reply = buildClientReplyText(received, { [first.id]: first.options[0]! });
    const edited: Draft = JSON.parse(JSON.stringify(moveQuestion(draft, first.id, 1)));
    const correct = analyzeReply(conversation, review, edited, reply);
    expect(correct.changes[0]?.answersQuestionId).toBe(first.id);
    expect(correct.unmatched).toEqual([]);
    const current = sent(edited);
    const knownEarlier = analyzeReply(conversation, review, current, reply);
    expect(knownEarlier.scopeMismatch).toBeFalsy();
    expect(knownEarlier.changes[0]?.answersQuestionId).toBe(first.id);

    const unknownReply = reply.replace(payload.scopeId, '#EEEE');
    const unknown = analyzeReply(conversation, review, current, unknownReply);
    expect(unknown.changes).toEqual([]);
    expect(unknown.scopeMismatch).toBe(true);
    expect(unknown.text).toBe(unknownReply);
    expect(applyReply(conversation, review, current, unknown, []).draft).toBe(current);
    expect(analyzeReply(conversation, review, current, '1A').changes[0]?.answersQuestionId)
      .toBe(current.sentQuestionIds![0]);
    expect(analyzeReply(conversation, review, current, '1A', { scopeId: payload.scopeId }).changes[0]?.answersQuestionId)
      .toBe(first.id);
    render(<ReplyReview analysis={unknown} requestText={request} draft={current} appliedReplies={[]}
      onApply={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toMatch(/scope/i);
  });

  it('keeps all scope items and options or declines to produce an unusable link', () => {
    const expanded = Array.from({ length: 15 }, (_, i) => 'Custom collection ' + i)
      .reduce((d, text) => addChecklistItem(d, text), draft);
    expect(buildClientSharePayload(expanded, review).launch).toContain('Custom collection 14');
    const large = { ...payload, launch: ['Project requirements '.repeat(250)] };
    expect(decodeClientShareHash(encodeClientShareHash(large))).toEqual(large);
    expect(encodeClientShareHash({ ...payload, title: '₹'.repeat(12_000) })).toBe('');
  });

  it('does not move deferred work or a private budget into Launch when every item is parked', () => {
    const project = analyze('Build a bakery website with a photo gallery.');
    let next = editField(createDraft(project), 'budget', 'Internal ceiling ₹48,700');
    for (const item of next.checklist) {
      if (!item.open) next = moveChecklistItem(next, item.id, 'later');
    }
    const shared = buildClientSharePayload(next, project);
    expect(shared.later.length).toBeGreaterThan(0);
    expect(shared.launch).toEqual([]);
    expect(JSON.stringify(shared)).not.toContain('Internal ceiling');
  });

  it('applies a client phase choice to the question originally shared even after editing its wording', () => {
    const blog = payload.questions.find(q => q.decision === 'features')!;
    const changed = editQuestion(draft, blog.id, 'Should we include a contact form at launch or later?');
    const answer = buildClientReplyText(payload, { [blog.id]: blog.options[1]! }).replace(/\n/g, '\r\n');
    const analysis = analyzeReply(conversation, review, changed, answer);
    const change = analysis.changes[0]!;
    expect(change.answersQuestionId).toBe(blog.id);
    expect(change.after.value).toMatch(/blog/i);
    expect(analysis.unmatched).toEqual([]);
    const result = applyReply(conversation, review, changed, analysis, [change.id]);
    expect(result.conversation.replies[0]?.text).toBe(answer);
    expect(buildClientSharePayload(result.draft, result.review).later.join(' ')).toMatch(/blog/i);
    expect(result.draft.sentScopeId).toBe(draft.sentScopeId);
  });

  it('rejects duplicate and inherited question ids before rendering any client answers', () => {
    for (const questions of [[first, first], [{ ...first, id: 'constructor' }]]) {
      expect(decodeClientShareHash(encodeClientShareHash({ ...payload, questions }))).toBeNull();
    }
  });

  it('opening or closing a preview does not replace the sent snapshot or fabricate answers', async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const merge = vi.fn();
    render(<AskPage draft={draft} review={review} dispatch={dispatch} onPreviewClientReply={merge} />);
    await user.click(screen.getByRole('button', { name: 'Preview as client' }));
    await user.click(screen.getByRole('button', { name: /Review & merge reply/ }));
    expect(merge).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Hide client preview' }));
    expect(dispatch).not.toHaveBeenCalledWith({ type: 'RECORD_SENT_QUESTIONS' });
  });

  it('does not leak a private typed answer or manual copy fallback when navigating directly to another client', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ClientCheckView mode="standalone" payload={payload} />);
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'Confidential estimate for Jo' } });
    await user.click(screen.getByRole('button', { name: /Copy confirmation/ }));
    rerender(<ClientCheckView mode="standalone" payload={{ ...payload, title: 'Another site' }} />);
    expect(document.body.textContent).not.toContain('Confidential estimate');
    expect(screen.queryByDisplayValue(/Confidential estimate/)).toBeNull();
  });

  it('offers the full answer for manual copy when it will not fit in a compose URL', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<ClientCheckView mode="standalone" payload={payload} />);
    const answer = 'ಬೆಂಗಳೂರು '.repeat(120) + 'finish by Christmas';
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: answer } });
    fireEvent.click(screen.getByRole('button', { name: /Send on WhatsApp/ }));
    expect(open).not.toHaveBeenCalled();
    expect((await screen.findByRole('status')).textContent).toMatch(/paste/i);
    expect(screen.getByDisplayValue(/1\. ಬೆಂಗಳೂರು/)).toBeTruthy();
  });

  it('never sends a broken link, duplicate mail header or split Unicode character', () => {
    const invite = 'Hi 🎂 ' + 'x'.repeat(4_000) + '\nhttps://example.com/#client=' + 'a'.repeat(4_000);
    const subject = 'Bakery\r\nBcc: example@example.org';
    for (const target of [buildWhatsAppUrl(invite), buildGmailComposeUrl(subject, invite), buildEmailUrl(subject, invite)]) {
      expect(target.truncated).toBe(true);
      expect(decodeURIComponent(target.url)).not.toContain('#client=');
      expect(decodeURIComponent(target.url)).not.toContain('\r\nBcc');
    }
    expect(() => buildWhatsAppUrl('x'.repeat(3498) + '🎂📋')).not.toThrow();
  });

  it('keeps an extended custom answer intact when its first words match a choice', async () => {
    const user = userEvent.setup();
    const custom = { ...payload, questions: [{ ...first, options: ['Yes', 'No'] }] };
    render(<ClientCheckView mode="standalone" payload={custom} />);
    const input = screen.getByRole('textbox');
    await user.type(input, 'Yes, after launch');
    expect((input as HTMLInputElement).value).toBe('Yes, after launch');
  });

  it('keeps the entire editor message available without opening an empty draft when clipboard access fails', async () => {
    vi.spyOn(clipboard, 'copyText').mockResolvedValue('manual');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onCopyFeedback = vi.fn();
    const long = editQuestion(draft, first.id, 'Which items? ' + 'ಬೆಂಗಳೂರು '.repeat(110) + ' Include the menu?');
    const user = userEvent.setup();
    render(<Questions draft={long} review={review} isStale={false} onCopyFeedback={onCopyFeedback}
      onAddQuestion={vi.fn()} onEditQuestion={vi.fn()} onMoveQuestion={vi.fn()}
      onRemoveQuestion={vi.fn()} onToggleQuestion={vi.fn()} />);
    for (const channel of ['WhatsApp', 'Email']) {
      await user.click(screen.getByRole('button', { name: channel }));
      expect(onCopyFeedback).toHaveBeenLastCalledWith(expect.objectContaining({
        kind: 'manual', manualText: questionsMessage(long),
      }));
      expect(open).not.toHaveBeenCalled();
    }
  });

  it('falls back to the full client questions instead of the bare workspace URL for an oversized scope', async () => {
    vi.spyOn(clipboard, 'copyText').mockResolvedValue('manual');
    const user = userEvent.setup();
    const long = editQuestion(draft, first.id, 'Which items? ' + 'ಬೆಂಗಳೂರು '.repeat(1400) + 'Include the menu?');
    render(<AskPage draft={long} review={review} dispatch={vi.fn()} />);
    const shareDesk = screen.getByRole('region', { name: 'Share with your client' });
    expect(shareDesk.textContent).not.toMatch(/#[A-Z0-9]{4}\b/);
    expect(shareDesk.textContent).toMatch(/Gmail opens web compose; Email opens your device.?s default email app/i);
    expect(screen.queryByRole('button', { name: 'Interactive link' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Copy interactive link' }) as HTMLButtonElement).disabled).toBe(true);
    expect(shareDesk.textContent).toMatch(/Fixed offline links are unavailable for very long briefs/i);
    await user.click(screen.getByRole('button', { name: 'Copy message for the client' }));
    const backup = screen.getByRole('textbox', { name: /Clipboard access was blocked/i }) as HTMLTextAreaElement;
    expect(backup.value).toContain(long.questions[0]!.text);
  });
});
