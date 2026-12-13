// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { analyze, analyzeReply, createDraft, recordSentQuestions, type ReplyAnalysis, type Review } from '../engine';
import { MOCK_REPLY, MOCK_REQUEST, mockReplyScenario } from '../engine/__fixtures__/reply-mock';
import * as clipboard from '../utils/clipboard';
import { App } from './App';
import { ProofLedger } from './ProofLedger';
import { ReplyPanel } from './ReplyPanel';
import { ReplyReview } from './ReplyReview';
import { ScopeHistory } from './ScopeHistory';
import { appReducer, deriveReview, INITIAL_STATE } from './state';

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('Improvement 1 — Client reply merge UI & reducer', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete window.__briefReadyReplyEngine;
  });

  it('tracks Keep-my-wording vs Use-clients-answer and Undo restores deep-equal pre-merge state', () => {
    const scenario = mockReplyScenario();
    const touchedAnalysis = cloneJson(scenario.analysis);
    touchedAnalysis.changes[0]!.touchesEditedField = true;
    const unclearChange = cloneJson(touchedAnalysis.changes[0]!);
    unclearChange.id = 'reply-1:budget:99-105';
    unclearChange.decision = 'budget';
    unclearChange.kind = 'unclear';
    unclearChange.defaultAccept = false;
    touchedAnalysis.changes.push(unclearChange);

    let s = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: MOCK_REQUEST });
    s = appReducer(s, { type: 'EDIT_FIELD', key: 'pages', value: 'Custom 6 core pages' });
    s = appReducer(s, { type: 'RECORD_SENT_QUESTIONS' });

    const preDraft = cloneJson(s.draft!);
    const preReview = cloneJson(deriveReview(s.reviewed, s.aiEnhanced));

    const runner = {
      applyReply: (
        conv: typeof scenario.conversation,
        rev: Review,
        dr: typeof scenario.draft,
        an: typeof touchedAnalysis,
        accepted: string[],
        choices: Record<string, 'keep-mine' | 'use-client'> = {},
      ) => {
        const nextRev: Review = {
          ...rev,
          replies: [...conv.replies, { index: an.replyIndex, text: an.text }],
        };
        const nextDraft = {
          ...dr,
          fields: dr.fields.map((f) => {
            if (f.key === 'pages' && accepted.includes(an.changes[0]!.id) && choices[an.changes[0]!.id] === 'use-client') {
              return { ...f, value: '5 pages' };
            }
            if (f.key === 'deadline' && accepted.includes(an.changes[1]!.id)) {
              return { ...f, value: '20 December 2026' };
            }
            return f;
          }),
        };
        return {
          conversation: { ...conv, replies: [...conv.replies, { index: an.replyIndex, text: an.text }] },
          review: nextRev,
          draft: nextDraft,
        };
      },
    };

    // Apply with keep-mine on pages + deadline accepted -> manual edit is NOT overwritten
    const afterKeep = appReducer(s, {
      type: 'APPLY_REPLY',
      analysis: touchedAnalysis,
      acceptedIds: [touchedAnalysis.changes[0]!.id, touchedAnalysis.changes[1]!.id],
      choices: { [touchedAnalysis.changes[0]!.id]: 'keep-mine' },
      runner,
    });

    expect(afterKeep.draft?.fields.find((f) => f.key === 'pages')?.value).toBe('Custom 6 core pages');
    expect(afterKeep.draft?.fields.find((f) => f.key === 'deadline')?.value).toBe('20 December 2026');
    expect(afterKeep.replyChangedDecisions).toContain('deadline');
    expect(afterKeep.replyChangedDecisions).not.toContain('pages');
    expect(afterKeep.replyToast?.message).toBe('Brief updated from reply 1');

    // Undo restores exact pre-merge draft and review deep-equally; 2nd undo is a safe no-op
    const afterUndo = appReducer(afterKeep, { type: 'UNDO_REPLY' });
    expect(afterUndo.draft).toEqual(preDraft);
    expect(deriveReview(afterUndo.reviewed, afterUndo.aiEnhanced)).toEqual(preReview);
    expect(afterUndo.replyToast?.canUndo).toBe(false);

    const afterSecondUndo = appReducer(afterUndo, { type: 'UNDO_REPLY' });
    expect(afterSecondUndo.draft).toEqual(preDraft);
  });

  it('ReplyReview renders 3 columns, Keep my wording default, unmatched clauses, and duplicate banner', async () => {
    const user = userEvent.setup();
    const scenario = mockReplyScenario();
    const richAnalysis = cloneJson(scenario.analysis);
    richAnalysis.changes[0]!.touchesEditedField = true;
    richAnalysis.changes.push({
      id: 'reply-1:budget:95-100',
      decision: 'budget',
      kind: 'unclear',
      before: { value: null, label: 'missing', findingIds: [], quotes: [] },
      after: { value: 'unclear note', label: 'unclear' },
      quotes: [{ doc: 'reply-1', start: 0, end: 5, text: '1. ye' }],
      reason: 'Unclear phrasing needs confirmation.',
      touchesEditedField: false,
      defaultAccept: false,
    });
    richAnalysis.unmatched = [{ doc: 'reply-1', start: 0, end: 19, text: '1. yes 5 pages is fine'.slice(0, 19) }];

    const onApply = vi.fn();
    render(
      <ReplyReview
        requestText={MOCK_REQUEST}
        draft={scenario.draft}
        analysis={richAnalysis}
        appliedReplies={[]}
        onApply={onApply}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Original request' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Changes' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Client reply 1' })).toBeTruthy();

    expect(screen.getAllByText(/^Answers question/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Resolves conflict')).toBeTruthy();
    expect(screen.getByText('Removes')).toBeTruthy();
    expect(screen.getByText('Moves to later')).toBeTruthy();
    expect(screen.getByText('Unclear')).toBeTruthy();

    // Unclear defaults to unchecked while defaultAccept=true items start checked
    const unclearBox = document.getElementById('accept-change-reply-1:budget:95-100') as HTMLInputElement;
    expect(unclearBox.checked).toBe(false);

    // Edited field defaults to Keep my wording
    const keepRadio = screen.getByRole('radio', { name: /Keep my wording/i }) as HTMLInputElement;
    expect(keepRadio.checked).toBe(true);

    // Unmatched clause is visible and never hidden
    expect(screen.getByText('Not matched to a question')).toBeTruthy();

    // Quote click highlights matching text in BOTH Original request and Client reply columns (I1.d)
    const deadlineCard = document.getElementById(`reply-change-${richAnalysis.changes[1]!.id}`)!;
    const reqQuoteBtn = within(deadlineCard).getAllByRole('button', { name: /\(in request\)/i })[0]!;
    await user.click(reqQuoteBtn);
    const reqCol = document.querySelector('.reply-review__col--request')!;
    const repCol = document.querySelector('.reply-review__col--reply')!;
    expect(reqCol.querySelectorAll('mark.quote-mark--active').length).toBeGreaterThan(0);
    expect(repCol.querySelectorAll('mark.quote-mark--active').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('#reply-req-active-span').length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: /5 pages is fine/i })[0]!);
    expect(document.querySelectorAll('#reply-rep-active-span').length).toBeGreaterThan(0);

    // Single-click Apply guard: double click triggers only 1 call
    const applyBtn = screen.getByRole('button', { name: /Apply 5 changes/i });
    fireEvent.click(applyBtn);
    fireEvent.click(applyBtn);
    expect(onApply).toHaveBeenCalledTimes(1);

    // Duplicate paste renders clean duplicate banner
    cleanup();
    render(
      <ReplyReview
        requestText={MOCK_REQUEST}
        draft={scenario.draft}
        analysis={{
          replyIndex: 1,
          text: MOCK_REPLY,
          changes: [],
          unmatched: [],
          duplicateOf: 1,
          stillOpenQuestionIds: [],
        }}
        appliedReplies={[]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/This reply is already merged/i)).toBeTruthy();
  });

  it('ProofLedger switches between Request and Reply 1 chips cleanly', async () => {
    const user = userEvent.setup();
    const baseReview = analyze(MOCK_REQUEST);
    const conv = {
      request: MOCK_REQUEST,
      replies: [{ index: 1, text: MOCK_REPLY }],
    };
    let doc: 'request' | `reply-${number}` = 'request';
    const onSelectDoc = vi.fn((next: 'request' | `reply-${number}`) => {
      doc = next;
    });

    const { rerender } = render(
      <ProofLedger
        review={{ ...baseReview, replies: conv.replies }}
        selectedFindingId={null}
        returnToFindingId={null}
        conversation={conv}
        activeDoc={doc}
        onSelectDoc={onSelectDoc}
        onSelectFinding={vi.fn()}
        onBackToFinding={vi.fn()}
      />,
    );

    const chips = screen.getByRole('group', { name: 'Conversation messages' });
    await user.click(within(chips).getByRole('button', { name: 'Reply 1' }));
    expect(onSelectDoc).toHaveBeenCalledWith('reply-1');

    rerender(
      <ProofLedger
        review={{ ...baseReview, replies: conv.replies }}
        selectedFindingId={null}
        returnToFindingId={null}
        conversation={conv}
        activeDoc="reply-1"
        onSelectDoc={onSelectDoc}
        onSelectFinding={vi.fn()}
        onBackToFinding={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Client reply 1' })).toBeTruthy();
    expect(screen.getByText(/go with 20 dec/)).toBeTruthy();
  });

  it('App shows Client replied card after Copy message for the client and applies mock reply', async () => {
    const user = userEvent.setup();
    const scenario = mockReplyScenario();
    window.__briefReadyReplyEngine = {
      analyzeReply: () => scenario.analysis,
      applyReply: (conv, rev, dr, an, accepted) => {
        const nextDraft = recordSentQuestions({
          ...dr,
          fields: dr.fields.map((f) =>
            f.key === 'deadline' && accepted.some((id) => id.includes('deadline'))
              ? { ...f, value: '20 December 2026' }
              : f,
          ),
          questions: dr.questions.filter((q) => q.decision !== 'deadline'),
        });
        return {
          conversation: { ...conv, replies: [...conv.replies, { index: an.replyIndex, text: an.text }] },
          review: { ...rev, replies: [...conv.replies, { index: an.replyIndex, text: an.text }] },
          draft: nextDraft,
        };
      },
    };
    vi.spyOn(clipboard, 'copyText').mockResolvedValue('copied');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });

    render(<App />);
    await user.type(screen.getByLabelText('Client request'), 'Build a modern website');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await user.click(screen.getByRole('button', { name: /Proceed: see what changed/i }));
    await user.click(screen.getByRole('button', { name: /Proceed: \d+ client question/i }));
    // Skip cards via "Ask the client" until Ready to send shows up
    while (screen.queryByRole('button', { name: /Ask the client/i })) {
      await user.click(screen.getByRole('button', { name: /Ask the client/i }));
      await new Promise((r) => setTimeout(r, 260));
    }

    await user.click(screen.getByRole('button', { name: 'Copy message for the client' }));
    expect(await screen.findByText('Client replied? Paste it here')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Paste client reply' }));

    // Empty check reply button starts disabled
    expect((screen.getByRole('button', { name: 'Check reply' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText(/Paste the client's reply/i), MOCK_REPLY);
    await user.click(screen.getByRole('button', { name: 'Check reply' }));

    expect(await screen.findByRole('heading', { name: 'Review changes from Reply 1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Apply 5 changes/i }));

    expect(screen.getByText('Brief updated from reply 1')).toBeTruthy();
    // I1.b: Sent questions status shows Answered for answered sent questions and Still open for remaining ones
    const sentStatus = screen.getByRole('region', { name: 'Sent question status' });
    expect(within(sentStatus).getAllByText('Answered').length).toBeGreaterThan(0);
    expect(within(sentStatus).getAllByText('Still open').length).toBeGreaterThan(0);

    // Navigate back to Brief step to confirm From client reply badge
    const stepper = screen.getByRole('navigation', { name: 'Review steps' });
    await user.click(within(stepper).getByRole('button', { name: /Brief/i }));
    expect(screen.getAllByText('From client reply').length).toBeGreaterThan(0);
  }, 15_000);

  it('I1.e with real analyzeReply: hedged reply line starts unticked in ReplyReview and stays excluded from Apply', () => {
    const req =
      'Hi, we run a bakery in Pune. Need a website with menu and contact page. Budget around 40-50k. Launch before Christmas if possible.';
    const rev = analyze(req);
    const dr = recordSentQuestions(createDraft(rev));
    const dateQ = dr.questions.find((q) => q.decision === 'deadline');
    const budgetQ = dr.questions.find((q) => q.decision === 'budget');
    const ids = dr.sentQuestionIds ?? [];
    const nDate = dateQ ? ids.indexOf(dateQ.id) + 1 : 1;
    const nBudget = budgetQ ? ids.indexOf(budgetQ.id) + 1 : 2;
    const reply = `${nDate}. 20 Dec please\n${nBudget}. maybe 45k, not sure yet`;
    const analysis = analyzeReply({ request: req, replies: [] }, rev, dr, reply);

    const unclear = analysis.changes.find((c) => c.kind === 'unclear');
    const confirmed = analysis.changes.find((c) => c.kind !== 'unclear' && c.defaultAccept);
    expect(unclear).toBeTruthy();
    expect(confirmed).toBeTruthy();

    const onApply = vi.fn();
    render(
      <ReplyReview
        requestText={req}
        draft={dr}
        analysis={analysis}
        appliedReplies={[]}
        onApply={onApply}
        onCancel={vi.fn()}
      />,
    );

    const unclearBox = document.getElementById(`accept-change-${unclear!.id}`) as HTMLInputElement;
    const confirmedBox = document.getElementById(`accept-change-${confirmed!.id}`) as HTMLInputElement;
    expect(unclearBox.checked).toBe(false);
    expect(confirmedBox.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Apply 1 change/i }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]![0]).toEqual([confirmed!.id]);
    expect(onApply.mock.calls[0]![0]).not.toContain(unclear!.id);
  });

  it('B3: Moves-to-later card and ScopeHistory show only the item and Later (phase 2), never unrelated launch Before values', () => {
    const scenario = mockReplyScenario();
    const deferOnly: ReplyAnalysis = {
      replyIndex: 1,
      text: '2B',
      unmatched: [],
      stillOpenQuestionIds: [],
      changes: [
        {
          id: 'reply-1:features:0-2',
          decision: 'features',
          kind: 'defers',
          before: {
            value: 'Menu; Online cake orders',
            label: 'confirmed',
            findingIds: ['f-1'],
            quotes: [],
          },
          after: { value: 'Blog', label: 'confirmed', phase: 'later' },
          quotes: [{ doc: 'reply-1', start: 0, end: 2, text: '2B' }],
          reason: 'Moves Blog to Later (phase 2).',
          touchesEditedField: false,
          defaultAccept: true,
        },
      ],
    };

    render(
      <ReplyReview
        requestText={MOCK_REQUEST}
        draft={scenario.draft}
        analysis={deferOnly}
        appliedReplies={[]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const card = document.querySelector('.reply-change-card--defers') as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain('Blog');
    expect(card.textContent).toContain('Later (phase 2)');
    expect(card.textContent).not.toContain('Menu; Online cake orders');
    expect(card.textContent).not.toContain('Before:');

    cleanup();
    render(
      <ScopeHistory
        draft={scenario.draft}
        appliedReplies={[
          {
            replyIndex: 1,
            analysis: deferOnly,
            acceptedIds: ['reply-1:features:0-2'],
            choices: {},
            changedDecisions: ['features'],
            summaries: [
              {
                id: 'reply-1:features:0-2',
                decision: 'features',
                kind: 'defers',
                beforeValue: 'Menu; Online cake orders',
                afterValue: 'Blog',
              },
            ],
          },
        ]}
      />,
    );
    const history = document.querySelector('.scope-history') as HTMLElement;
    expect(history.textContent).toContain('Moved “Blog” to Later (phase 2)');
    expect(history.textContent).not.toContain('Menu; Online cake orders');
  });

  it('B10: Try an example reply fills the box, labels it as an example, hides while non-empty, and disappears when cleared', async () => {
    const user = userEvent.setup();
    const onCheckReply = vi.fn();

    render(
      <ReplyPanel
        exampleReply={'1A\n2. 45k is final'}
        onCheckReply={onCheckReply}
        onCancel={vi.fn()}
      />,
    );

    const tryBtn = screen.getByRole('button', { name: 'Try an example reply' });
    expect(tryBtn).toBeTruthy();
    await user.click(tryBtn);

    const textarea = screen.getByLabelText(/Paste the client's reply/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe('1A\n2. 45k is final');
    expect(screen.queryByRole('button', { name: 'Try an example reply' })).toBeNull();
    expect(screen.getByText('Example reply, not from your client')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Check reply' }));
    expect(onCheckReply).toHaveBeenCalledWith('1A\n2. 45k is final', { isExample: true });

    await user.clear(textarea);
    expect(screen.queryByText('Example reply, not from your client')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try an example reply' })).toBeTruthy();
  });

  it('B12: ReplyReview displays example-reply preview notice only when isExampleReply is true', () => {
    const scenario = mockReplyScenario();
    const { rerender } = render(
      <ReplyReview
        requestText={MOCK_REQUEST}
        draft={scenario.draft}
        analysis={scenario.analysis}
        appliedReplies={[]}
        isExampleReply
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/Example reply preview — not from your client/i)).toBeTruthy();

    rerender(
      <ReplyReview
        requestText={MOCK_REQUEST}
        draft={scenario.draft}
        analysis={scenario.analysis}
        appliedReplies={[]}
        isExampleReply={false}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Example reply preview — not from your client/i)).toBeNull();
  });

  it('B10: hides Try an example reply when sampleReply returns null', () => {
    render(
      <ReplyPanel
        exampleReply={null}
        onCheckReply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Try an example reply' })).toBeNull();
  });
});
