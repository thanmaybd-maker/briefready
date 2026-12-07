import { describe, expect, it } from 'vitest';
import { mergeNeuralIntoReview } from '../ai/merge';
import { analyze } from '../engine';
import { appReducer, deriveReview, INITIAL_STATE, isResultStale, MAX_REQUEST_CHARS } from './state';

describe('appReducer', () => {
  it('flags blank submit with an inline error and keeps no review', () => {
    const s1 = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: '   \n  ' });
    const s2 = appReducer(s1, { type: 'REVIEW_REQUEST' });
    expect(s2.blankError).toBeTruthy();
    expect(s2.reviewed).toBeNull();
    expect(s2.draft).toBeNull();
  });

  it('runs canonical review, edits field, and resets field back to engine value', () => {
    const s1 = appReducer(INITIAL_STATE, {
      type: 'SET_COMPOSER',
      text: 'Build a modern website quickly',
    });
    const s2 = appReducer(s1, { type: 'REVIEW_REQUEST' });
    expect(s2.blankError).toBeNull();
    expect(s2.reviewSeq).toBe(1);

    const review = deriveReview(s2.reviewed);
    expect(review?.readiness.confirmed).toBe(1);

    const s3 = appReducer(s2, {
      type: 'EDIT_FIELD',
      key: 'deadline',
      value: '20 Dec 2026',
    });
    const deadlineField = s3.draft?.fields.find((f) => f.key === 'deadline');
    expect(deadlineField?.value).toBe('20 Dec 2026');
    expect(deadlineField?.edited).toBe(true);

    const s4 = appReducer(s3, { type: 'RESET_FIELD', key: 'deadline' });
    const resetDeadline = s4.draft?.fields.find((f) => f.key === 'deadline');
    expect(resetDeadline?.value).toBeNull();
    expect(resetDeadline?.edited).toBe(false);
  });

  it('preserves manual draft edits across finding confirmation via rebaseDraft and supports undo', () => {
    const s1 = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a website. Maybe add a blog later.',
    });
    const edited = appReducer(s1, {
      type: 'EDIT_FIELD',
      key: 'budget',
      value: '₹50,000 fixed',
    });

    const review1 = deriveReview(edited.reviewed)!;
    const hedge = review1.findings.find((f) => f.kind === 'hedge')!;
    expect(hedge).toBeDefined();

    const confirmed = appReducer(edited, { type: 'CONFIRM_FINDING', id: hedge.id });
    const review2 = deriveReview(confirmed.reviewed)!;
    expect(review2.findings.find((f) => f.id === hedge.id)?.userConfirmed).toBe(true);
    expect(confirmed.draft?.fields.find((f) => f.key === 'budget')?.value).toBe('₹50,000 fixed');
    expect(confirmed.draft?.fields.find((f) => f.key === 'features')?.value).toContain('Blog (confirmed by you)');

    const undone = appReducer(confirmed, { type: 'UNDO_FINDING', id: hedge.id });
    expect(undone.reviewed?.findingChanges).toEqual([]);
    expect(undone.draft?.fields.find((f) => f.key === 'budget')?.value).toBe('₹50,000 fixed');
  });

  it('marks result stale when composer changes after review and resets cleanly on Clear', () => {
    const s1 = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a website for our pottery studio.',
    });
    expect(isResultStale(s1)).toBe(false);

    const s2 = appReducer(s1, {
      type: 'SET_COMPOSER',
      text: 'Build a website for our pottery studio. Launch by 12 March.',
    });
    expect(isResultStale(s2)).toBe(true);

    const reqClear = appReducer(s2, { type: 'REQUEST_CLEAR' });
    expect(reqClear.confirmingClear).toBe(true);

    const cleared = appReducer(reqClear, { type: 'CONFIRM_CLEAR' });
    expect(cleared.composerText).toBe('');
    expect(cleared.reviewed).toBeNull();
    expect(cleared.draft).toBeNull();
    expect(cleared.confirmingClear).toBe(false);
  });

  it('handles checklist and question edits, toggling, and reordering', () => {
    const s1 = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a modern website quickly',
    });
    const q0 = s1.draft!.questions[0]!;
    const q1 = s1.draft!.questions[1]!;

    const moved = appReducer(s1, { type: 'MOVE_QUESTION', id: q0.id, delta: 1 });
    expect(moved.draft?.questions[0]?.id).toBe(q1.id);
    expect(moved.draft?.questions[1]?.id).toBe(q0.id);

    const toggled = appReducer(moved, { type: 'TOGGLE_QUESTION', id: q0.id });
    expect(toggled.draft?.questions.find((q) => q.id === q0.id)?.included).toBe(false);

    const addedQ = appReducer(toggled, { type: 'ADD_QUESTION', text: 'Do you have domain access?' });
    const custom = addedQ.draft?.questions.find((q) => q.added && q.text === 'Do you have domain access?');
    expect(custom).toBeTruthy();

    const removedQ = appReducer(addedQ, { type: 'REMOVE_QUESTION', id: custom!.id });
    expect(removedQ.draft?.questions.some((q) => q.id === custom!.id)).toBe(false);
  });

  it('guards oversized input without freezing and reviews truncated slice on demand', () => {
    const oversized = `${'a'.repeat(MAX_REQUEST_CHARS + 50)} Build a website`;
    const s1 = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: oversized });
    const s2 = appReducer(s1, { type: 'REVIEW_REQUEST' });
    expect(s2.tooLongError).toContain('50,000');
    expect(s2.reviewed).toBeNull();

    const s3 = appReducer(s2, { type: 'REVIEW_TRUNCATED' });
    expect(s3.tooLongError).toBeNull();
    expect(s3.composerText.length).toBe(MAX_REQUEST_CHARS);
    expect(s3.reviewed).not.toBeNull();
  });

  it('switches to findings, clears filter, and increments focusFindingSeq when selecting from ledger', () => {
    const s1 = appReducer(INITIAL_STATE, {
      type: 'LOAD_SAMPLE',
      text: 'Build a modern website quickly',
    });
    expect(s1.activeTab).toBe('brief');

    const s2 = appReducer(s1, { type: 'SET_TAB', tab: 'questions' });
    expect(s2.activeTab).toBe('questions');

    const s3 = appReducer(s2, { type: 'SET_FILTER', filter: 'missing' });
    const s4 = appReducer(s3, { type: 'SELECT_FINDING', id: 'f-1', fromLedger: true });
    expect(s4.activeTab).toBe('findings');
    expect(s4.activeFilter).toBe('all');
    expect(s4.selectedFindingId).toBe('f-1');
    expect(s4.focusFindingSeq).toBe(1);

    const s5 = appReducer(s4, { type: 'JUMP_TO_DECISION', key: 'budget' });
    expect(s5.activeTab).toBe('findings');
    expect(s5.activeFilter).toBe('all');
    expect(s5.focusDecision).toEqual({ key: 'budget', seq: 1 });

    // Selecting from Findings (fromLedger: false) still updates returnToFindingId
    const s6 = appReducer(s5, { type: 'SELECT_FINDING', id: 'f-2', fromLedger: false });
    expect(s6.returnToFindingId).toBe('f-2');
  });

  it('holds pendingSampleText behind confirmation and applies or cancels cleanly', () => {
    const s1 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: 'Build a website' });
    const s2 = appReducer(s1, { type: 'EDIT_FIELD', key: 'budget', value: '₹40,000' });

    const s3 = appReducer(s2, { type: 'REQUEST_LOAD_SAMPLE', text: 'Build a mobile app' });
    expect(s3.pendingSampleText).toBe('Build a mobile app');
    expect(s3.reviewed?.text).toBe('Build a website');

    const cancelled = appReducer(s3, { type: 'CANCEL_LOAD_SAMPLE' });
    expect(cancelled.pendingSampleText).toBeNull();
    expect(cancelled.draft?.fields.find((f) => f.key === 'budget')?.value).toBe('₹40,000');

    const confirmed = appReducer(s3, { type: 'CONFIRM_LOAD_SAMPLE' });
    expect(confirmed.pendingSampleText).toBeNull();
    expect(confirmed.reviewed?.text).toBe('Build a mobile app');
  });

  it('applies AI enhancement, allows confirming an AI finding without crashing, and reverts cleanly on CLEAR_AI_REVIEW', () => {
    const text = 'We run a ceramics studio and need a website. Pocket limit is forty grand.';
    const s1 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text });
    const base = analyze(text);
    const start = text.indexOf('forty grand');
    const merged = mergeNeuralIntoReview(base, {
      routes: [],
      demotions: [],
      exclusions: [],
      rescues: [],
      conflicts: [],
      extractions: [
        {
          decision: 'budget',
          span: { doc: 'request', start, end: start + 'forty grand'.length, text: 'forty grand' },
          score: 0.9,
          nullMargin: 3.0,
          question: 'Budget?',
        },
      ],
      timingsMs: { router: 10, nli: 20, qa: 15, total: 45 },
      memoryProfile: 'warm',
    });

    const s2 = appReducer(s1, {
      type: 'APPLY_AI_REVIEW',
      record: { text, review: merged, totalMs: 45, memoryProfile: 'warm', addedCount: 1 },
    });
    const r2 = deriveReview(s2.reviewed, s2.aiEnhanced)!;
    const aiFinding = r2.findings.find((f) => f.source === 'ai')!;
    expect(aiFinding).toBeDefined();
    expect(aiFinding.label).toBe('unclear');

    // User confirms the AI finding cleanly.
    const s3 = appReducer(s2, { type: 'CONFIRM_FINDING', id: aiFinding.id });
    const r3 = deriveReview(s3.reviewed, s3.aiEnhanced)!;
    expect(r3.decisions.find((d) => d.key === 'budget')?.label).toBe('confirmed');

    // Turning AI off reverts cleanly to Stage 0 without leaving orphaned AI finding changes.
    const s4 = appReducer(s3, { type: 'CLEAR_AI_REVIEW' });
    expect(s4.aiEnhanced).toBeNull();
    const r4 = deriveReview(s4.reviewed, s4.aiEnhanced)!;
    expect(r4.decisions.find((d) => d.key === 'budget')?.label).toBe('missing');
  });

  it('strips orphaned ai-* findingChanges on RESTORE_SESSION while preserving manual user edits', () => {
    const text = 'We run a ceramics studio and need a website. Pocket limit is forty grand.';
    const s1 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text });
    const edited = appReducer(s1, { type: 'EDIT_FIELD', key: 'deadline', value: '15 May 2027' });

    const restored = appReducer(INITIAL_STATE, {
      type: 'RESTORE_SESSION',
      session: {
        v: 1,
        request: text,
        draft: edited.draft!,
        findingChanges: [{ id: 'ai-qa-budget-1', userConfirmed: true }],
        savedAt: new Date().toISOString(),
      },
    });

    expect(restored.reviewed?.findingChanges).toEqual([]);
    expect(restored.draft?.fields.find((f) => f.key === 'deadline')?.value).toBe('15 May 2027');
    expect(restored.draft?.fields.find((f) => f.key === 'deadline')?.edited).toBe(true);
  });

  it('a reload lands on the step the person was on, and on the editor when the session predates steps', () => {
    const text = 'Build a modern website quickly';
    const s1 = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text });
    const base = { v: 1 as const, request: text, draft: s1.draft!, findingChanges: [], savedAt: new Date().toISOString() };
    for (const view of ['review', 'changes', 'ask', 'editor'] as const) {
      expect(appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: { ...base, view } }).view).toBe(view);
    }
    expect(appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: base }).view).toBe('editor');
  });
});
