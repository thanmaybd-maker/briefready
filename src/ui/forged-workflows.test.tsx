// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, moveChecklistItem } from '../engine';
import { buildAiAssistantUrl, buildEmailUrl, buildWhatsAppUrl } from '../utils/handoff';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import { saveSession } from '../utils/storage';
import { AiHandoffMenu } from './AiHandoffMenu';
import { ErrorBoundary } from './ErrorBoundary';
import { PrintScopeSheet } from './PrintScopeSheet';
import { ReplyPanel } from './ReplyPanel';
import { ReplyReview } from './ReplyReview';
import { ScopeHistory } from './ScopeHistory';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('Phase B — Forged Weapon workflows', () => {
  it('builds safe AI assistant, WhatsApp, and Email handoff URLs without truncation loss', () => {
    const shortChat = buildAiAssistantUrl('chatgpt', 'Build a site');
    expect(shortChat.prefilled).toBe(true);
    expect(shortChat.url).toContain('https://chatgpt.com/?q=');

    const longPrompt = 'x'.repeat(2500);
    const longClaude = buildAiAssistantUrl('claude', longPrompt);
    expect(longClaude.prefilled).toBe(false);
    expect(longClaude.url).toBe('https://claude.ai/new');

    expect(buildAiAssistantUrl('gemini', 'hi').url).toBe('https://gemini.google.com/app');
    expect(buildAiAssistantUrl('grok', 'hi').url).toBe('https://grok.com/');

    const wa = buildWhatsAppUrl('1. When do you launch?');
    expect(wa.truncated).toBe(false);
    expect(wa.url).toContain('https://wa.me/?text=');

    const email = buildEmailUrl('Project brief', 'Hello');
    expect(email.truncated).toBe(false);
    expect(email.url).toContain('mailto:?subject=');
  });

  it('builds Coding-agent SPEC.md separating Launch deliverables, Phase 2 Later items, and strict DO NOT BUILD exclusions', () => {
    const request = 'Build a website with a contact form and booking calendar. No blog.';
    const review = analyze(request);
    let draft = createDraft(review);
    const bookingItem = draft.checklist.find((c) => c.text === 'Booking and appointments');
    expect(bookingItem).toBeTruthy();
    draft = moveChecklistItem(draft, bookingItem!.id, 'later');

    const spec = buildAgentSpecMarkdown(draft, review);
    expect(spec).toContain('## Confirmed Launch Scope (Build First)');
    expect(spec).toContain('## Launch Deliverables Checklist');
    expect(spec).toContain('- [ ] Contact form');
    expect(spec).toContain('## Phase 2 / Later (Do Not Build for Launch)');
    expect(spec).toContain('- [ ] Booking and appointments');
    expect(spec).toContain('## Strict DO NOT BUILD (Client Exclusions)');
    expect(spec).toContain('DO NOT BUILD: Blog');
  });

  it('AiHandoffMenu hides assistant names until opened, supports Coding-agent SPEC.md, copies first, and launches cleanly', async () => {
    const user = userEvent.setup();
    const request = 'Build a website with a contact form. No blog.';
    const review = analyze(request);
    const draft = createDraft(review);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const writeSpy = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeSpy },
    });
    const onStatus = vi.fn();

    render(<AiHandoffMenu finished draft={draft} review={review} onStatus={onStatus} />);
    expect(screen.queryByText(/Gemini/)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Open in AI/i }));
    await user.click(screen.getByRole('button', { name: 'Coding-agent SPEC.md' }));
    await user.click(screen.getByRole('button', { name: /Open in ChatGPT/i }));

    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(writeSpy.mock.calls[0]?.[0]).toContain('Strict DO NOT BUILD');
    expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('https://chatgpt.com/'), '_blank', 'noopener,noreferrer');
    expect(onStatus).toHaveBeenCalledWith(expect.stringContaining('ChatGPT'));
  });

  it('ScopeHistory lists merged replies and Launch/Later moves chronologically', () => {
    const review = analyze('Build a website with a contact form and booking calendar. No blog.');
    let draft = createDraft(review);
    const bookingItem = draft.checklist.find((c) => c.text === 'Booking and appointments');
    draft = moveChecklistItem(draft, bookingItem!.id, 'later');

    render(
      <ScopeHistory
        draft={draft}
        appliedReplies={[
          {
            replyIndex: 1,
            analysis: {
              replyIndex: 1,
              text: 'Budget 40k',
              changes: [],
              unmatched: [],
              stillOpenQuestionIds: [],
            },
            acceptedIds: ['c1'],
            choices: {},
            changedDecisions: ['budget'],
            summaries: [
              { id: 'c1', decision: 'budget', kind: 'answers', beforeValue: null, afterValue: '₹40,000' },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText('Scope change history')).toBeTruthy();
    expect(screen.getByText('Reply 1 merged')).toBeTruthy();
    expect(screen.getByText(/₹40,000/)).toBeTruthy();
    expect(screen.getByText(/Moved “Booking and appointments” to Later \(phase 2\)/i)).toBeTruthy();
  });

  it('ReplyPanel submits on Ctrl+Enter and ReplyReview toggles Select all / Clear all', async () => {
    const user = userEvent.setup();
    const onCheckReply = vi.fn();
    render(<ReplyPanel onCheckReply={onCheckReply} onCancel={vi.fn()} />);

    const box = screen.getByLabelText(/Paste the client's reply/i);
    await user.type(box, '1. Launch 19 Dec{Control>}{Enter}{/Control}');
    expect(onCheckReply).toHaveBeenCalledWith('1. Launch 19 Dec');

    cleanup();
    const review = analyze('Build a website.');
    const draft = createDraft(review);
    render(
      <ReplyReview
        requestText={review.request}
        draft={draft}
        appliedReplies={[]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
        analysis={{
          replyIndex: 1,
          text: 'Budget 40k. Launch 19 Dec.',
          changes: [
            {
              id: 'c1',
              decision: 'budget',
              kind: 'answers',
              before: { value: null, label: 'missing', findingIds: [], quotes: [] },
              after: { value: '₹40,000', label: 'confirmed' },
              quotes: [{ doc: 'reply-1', start: 0, end: 10, text: 'Budget 40k' }],
              reason: 'Budget stated.',
              touchesEditedField: false,
              defaultAccept: true,
            },
            {
              id: 'c2',
              decision: 'deadline',
              kind: 'answers',
              before: { value: null, label: 'missing', findingIds: [], quotes: [] },
              after: { value: '19 Dec', label: 'confirmed' },
              quotes: [{ doc: 'reply-1', start: 12, end: 25, text: 'Launch 19 Dec' }],
              reason: 'Date stated.',
              touchesEditedField: false,
              defaultAccept: false,
            },
          ],
          unmatched: [],
          stillOpenQuestionIds: [],
        }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply 2 changes' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: 'Apply 0 changes' })).toBeTruthy();
  });

  it('ErrorBoundary exposes saved raw request text recovery and clearSession action', async () => {
    const user = userEvent.setup();
    const review = analyze('Build a studio website. Budget 50k.');
    const draft = createDraft(review);
    saveSession({
      request: 'Build a studio website. Budget 50k.',
      draft,
      findingChanges: [],
      view: 'review',
      conversation: { request: review.request, replies: [] },
      appliedReplies: [
        {
          replyIndex: 1,
          analysis: { replyIndex: 1, text: 'Ok', changes: [], unmatched: [], stillOpenQuestionIds: [] },
          acceptedIds: [],
          choices: {},
          changedDecisions: [],
          summaries: [],
        },
      ],
      replyChangedDecisions: [],
      activeLedgerDoc: 'request',
    });

    function Crasher(): never {
      throw new Error('Synthetic UI crash');
    }

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const writeSpy = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeSpy },
    });

    render(
      <ErrorBoundary>
        <Crasher />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Saved request recovery text')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy raw request' }));
    expect(writeSpy).toHaveBeenCalledWith('Build a studio website. Budget 50k.');
  });

  it('B12: PrintScopeSheet lists answered client questions and per-change reply summaries in Scope Change Trail', () => {
    const review = analyze('Build a studio website. Budget around 40k. Launch soon.');
    const draft = createDraft(review);
    render(
      <PrintScopeSheet finished
        draft={draft}
        review={review}
        answeredQuestions={[
          { id: 'q-budget', decision: 'budget', text: 'What is the maximum budget?' },
        ]}
        appliedReplies={[
          {
            replyIndex: 1,
            analysis: { replyIndex: 1, text: '50k\nblog phase 2', changes: [], unmatched: [], stillOpenQuestionIds: [] },
            acceptedIds: ['c1', 'c2'],
            choices: {},
            changedDecisions: ['budget', 'features'],
            summaries: [
              { id: 'c1', decision: 'budget', kind: 'answers', beforeValue: null, afterValue: '50k' },
              { id: 'c2', decision: 'features', kind: 'defers', beforeValue: 'Contact form', afterValue: 'Blog' },
            ],
          },
        ]}
      />,
    );

    const answeredHeading = screen.getByRole('heading', { name: /Answered Client Questions/i });
    expect(within(answeredHeading.closest('section')!).getByText(/What is the maximum budget\?/)).toBeTruthy();
    expect(screen.getByText(/To be confirmed → 50k/)).toBeTruthy();
    expect(screen.getByText(/Moved “Blog” to Later \(phase 2\)/)).toBeTruthy();
  });
});
