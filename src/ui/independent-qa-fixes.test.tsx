// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { analyze, briefPlainText, createDraft, editField } from '../engine';
import { agreementKey, canConfirmWording } from '../engine/agreement';
import { unresolvedIssues } from '../engine/reviewIssues';
import { reduceAiEdits, resetCloudPreferenceMemory, suggestEdits } from './aiEdits';
import { App } from './App';
import { IntelligentEdits } from './IntelligentEdits';
import { liveSnapshot, receiveLive } from './liveMerge';
import { appReducer, INITIAL_STATE, type AppState } from './state';
import { loadSavedBriefs, upsertSavedBrief } from './savedBriefs';
import type { LiveReply } from './liveApi';

describe('Independent QA 6-Finding Regression Suite (Checks 06, 16, 19, 20, 25)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetCloudPreferenceMemory();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    resetCloudPreferenceMemory();
  });

  it('Finding 1 (Check 16, Q11): restored brief stays strictly local across Edit request -> Review request even when global cloud pref is ON', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/refine') && url.includes('check=1')) {
        return new Response(
          JSON.stringify({ ok: true, providers: [{ name: 'gemini', configured: true, state: 'ready' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/refine')) {
        return new Response(JSON.stringify({ suggestions: [], conflicts: [], additions: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const originalReq = 'I want a website for a yoga instructor. The deposit is 12.5% on signing.';
    const rev = analyze(originalReq);
    const saved = upsertSavedBrief(
      {
        v: 1,
        projectId: 'restored-yoga-1',
        request: originalReq,
        draft: createDraft(rev),
        view: 'review',
        savedAt: new Date().toISOString(),
        findingChanges: [],
        conversation: { request: originalReq, replies: [] },
      },
      undefined,
      rev,
    );
    expect(saved.ok).toBe(true);
    expect(loadSavedBriefs()).toHaveLength(1);
    // Global cloud preference remains ON (default)
    expect(localStorage.getItem('briefready.cloud-refinement')).toBeNull();

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Saved briefs/i }));
    const drawer = screen.getByRole('dialog', { name: /Saved briefs/i });
    fireEvent.click(within(drawer).getByRole('button', { name: /Open/i }));

    await screen.findByRole('heading', { name: 'Your brief' });
    const cloudToggle = screen.getByLabelText('Cloud refinement') as HTMLInputElement;
    expect(cloudToggle.checked).toBe(false);

    // Edit request and re-review without touching the cloud switch
    fireEvent.click(screen.getByRole('button', { name: 'Edit request' }));
    const composer = screen.getByLabelText('Client request') as HTMLTextAreaElement;
    // Cloud switch is also visible on the edit screen and remains OFF
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);
    fireEvent.change(composer, { target: { value: `${originalReq} Launch on 19 March.` } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));

    await screen.findByRole('heading', { name: 'Your brief' });
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);

    await waitFor(() => {
      const contentRefinePosts = fetchSpy.mock.calls.filter(([input, init]) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        return url.includes('/api/refine') && !url.includes('check=1') && (init?.method ?? 'GET') === 'POST';
      });
      expect(contentRefinePosts).toHaveLength(0);
    });
    for (const [, init] of fetchSpy.mock.calls) {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      expect(bodyStr).not.toMatch(/yoga|12\.5%/i);
    }
  });

  it('Finding 2 (Check 16): explicit Cloud refinement OFF stays OFF through Review request even when localStorage writes and reads fail', async () => {
    localStorage.setItem('briefready.cloud-refinement', 'on');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/refine') && url.includes('check=1')) {
        return new Response(
          JSON.stringify({ ok: true, providers: [{ name: 'gemini', configured: true, state: 'ready' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const origSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === 'briefready.cloud-refinement') {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return origSet.call(this, k, v);
    });

    render(<App />);
    const toggle = screen.getByLabelText('Cloud refinement') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);

    fireEvent.change(screen.getByLabelText('Client request'), {
      target: { value: 'Build a website for a yoga studio. Launch 25 March.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    await screen.findByRole('heading', { name: 'Your brief' });
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);

    cleanup();
    resetCloudPreferenceMemory();

    // Case 2: Both reads and writes fail for briefready.cloud-refinement
    const origGet = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, k: string) {
      if (k === 'briefready.cloud-refinement') {
        throw new DOMException('Access denied', 'SecurityError');
      }
      return origGet.call(this, k);
    });

    render(<App />);
    fireEvent.click(screen.getByLabelText('Cloud refinement'));
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);
    fireEvent.change(screen.getByLabelText('Client request'), {
      target: { value: 'Build a website for a bakery. Budget ₹25,000.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    await screen.findByRole('heading', { name: 'Your brief' });
    expect((screen.getByLabelText('Cloud refinement') as HTMLInputElement).checked).toBe(false);

    const contentPosts = fetchSpy.mock.calls.filter(([input, init]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/refine') && !url.includes('check=1') && (init?.method ?? 'GET') === 'POST';
    });
    expect(contentPosts).toHaveLength(0);
    for (const [, init] of fetchSpy.mock.calls) {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      expect(bodyStr).not.toMatch(/yoga|bakery/i);
    }
  });

  it('Finding 3 (Check 06): invalid live answers ("31 February", "19 bananas", ",,,", "₹25K"/"I do not know" on acceptance) stay pending while valid answers apply', () => {
    // Part A: Deadline & Budget invalid inputs
    const reqA = 'Build a website for a yoga instructor.';
    const revA = analyze(reqA);
    const draftA = createDraft(revA);
    const snapA = liveSnapshot(draftA, revA);
    const issuesBeforeA = unresolvedIssues(draftA, revA);
    const deadlineQ = snapA.payload.questions.find((q) => q.decision === 'deadline')!;
    const budgetQ = snapA.payload.questions.find((q) => q.decision === 'budget')!;

    for (const [label, qid, fieldKey, prefix, badText] of [
      ['deadline 31 February', deadlineQ.id, 'deadline', 'Deadline —', '31 February'],
      ['deadline 29 February (no leap year)', deadlineQ.id, 'deadline', 'Deadline —', '29 February'],
      ['deadline 19 bananas', deadlineQ.id, 'deadline', 'Deadline —', '19 bananas'],
      ['budget commas', budgetQ.id, 'budget', 'Budget —', ',,,'],
      ['budget zero', budgetQ.id, 'budget', 'Budget —', '0'],
    ] as const) {
      const reply: LiveReply = {
        id: `bad-${label}`,
        seq: 1,
        version: 1,
        answers: [{ questionId: qid, kind: 'text', text: badText }],
      };
      const out = receiveLive(draftA, revA, snapA, reply);
      expect(out.liveHistory?.[0]?.status, label).toBe('pending');
      expect(out.fields.find((f) => f.key === fieldKey)?.value, label).toBeNull();
      const issues = unresolvedIssues(out, revA);
      expect(issues, label).toHaveLength(issuesBeforeA.length);
      expect(issues.some((s) => s.startsWith(prefix)), label).toBe(true);
    }

    // Valid controls: "19 March", "29 February 2028" (leap year), and "₹25K" auto-apply cleanly
    const leapOut = receiveLive(draftA, revA, snapA, {
      id: 'good-leap',
      seq: 2,
      version: 1,
      answers: [{ questionId: deadlineQ.id, kind: 'text', text: '29 February 2028' }],
    });
    expect(leapOut.liveHistory?.[0]?.status).toBe('applied');
    expect(leapOut.fields.find((f) => f.key === 'deadline')?.value).toBe('29 February 2028');

    const goodOut = receiveLive(draftA, revA, snapA, {
      id: 'good-1',
      seq: 3,
      version: 1,
      answers: [
        { questionId: deadlineQ.id, kind: 'text', text: '19 March' },
        { questionId: budgetQ.id, kind: 'text', text: '₹25K' },
      ],
    });
    expect(goodOut.liveHistory?.every((h) => h.status === 'applied')).toBe(true);
    expect(goodOut.fields.find((f) => f.key === 'deadline')?.value).toBe('19 March');
    expect(goodOut.fields.find((f) => f.key === 'budget')?.value).toBe('₹25K');

    // Part B: Acceptance "₹25K" or "I do not know" stays pending
    const reqB =
      'Build a website for a yoga instructor. Launch on 19 March. Budget ₹25,000. Use WordPress. Need Home, Services and Contact. I will write the copy. Add a contact form.';
    const revB = analyze(reqB);
    const draftB = createDraft(revB);
    const snapB = liveSnapshot(draftB, revB);
    const issuesBeforeB = unresolvedIssues(draftB, revB);
    const accQ = snapB.payload.questions.find((q) => q.decision === 'acceptance')!;

    for (const badAcc of ['₹25K', 'I do not know']) {
      const outB = receiveLive(draftB, revB, snapB, {
        id: `bad-acc-${badAcc}`,
        seq: 1,
        version: 1,
        answers: [{ questionId: accQ.id, kind: 'text', text: badAcc }],
      });
      expect(outB.liveHistory?.[0]?.status, badAcc).toBe('pending');
      expect(outB.fields.find((f) => f.key === 'acceptance')?.value, badAcc).toBeNull();
      const issuesB = unresolvedIssues(outB, revB);
      expect(issuesB, badAcc).toHaveLength(issuesBeforeB.length);
      expect(issuesB.some((s) => s.startsWith('Acceptance and sign-off —')), badAcc).toBe(true);
    }

    // Valid acceptance name ("Priya") auto-applies
    const goodAcc = receiveLive(draftB, revB, snapB, {
      id: 'good-acc',
      seq: 2,
      version: 1,
      answers: [{ questionId: accQ.id, kind: 'text', text: 'Priya' }],
    });
    expect(goodAcc.liveHistory?.[0]?.status).toBe('applied');
    expect(unresolvedIssues(goodAcc, revB)).not.toEqual(issuesBeforeB);
  });

  it('Finding 4 (Check 19): decimal payment terms ("12.5%", "₹2,500.50") stay intact across suggestion, quote, brief, and Undo', () => {
    for (const [req, expectedClause] of [
      ['Build a website. Budget ₹25,000. The deposit is 12.5% on signing.', 'The deposit is 12.5% on signing.'],
      ['Build a website. Budget ₹25,000. The deposit is ₹2,500.50 on signing.', 'The deposit is ₹2,500.50 on signing.'],
    ] as const) {
      const review = analyze(req);
      const draft = createDraft(review);
      const suggestions = suggestEdits(review, draft);

      // Should NOT generate an ask:deposit question when a decimal percentage/amount is present
      expect(suggestions.find((s) => s.id === 'ask:deposit')).toBeUndefined();

      const pay = suggestions.find((s) => s.id === 'payment:terms');
      expect(pay).toBeDefined();
      expect(pay!.proposed).toBe(expectedClause);
      expect(pay!.quote).toBe(expectedClause);

      const base = {
        ...INITIAL_STATE,
        composerText: req,
        reviewed: { text: req, findingChanges: [] },
        draft,
        reviewSeq: 1,
      };
      const applied = reduceAiEdits(base, { type: 'APPLY_AI_EDITS', selected: [pay!], seq: 1 }, review);
      const budgetText = applied.draft!.fields.find((f) => f.key === 'budget')?.value ?? '';
      expect(budgetText).toContain('₹25,000');
      expect(budgetText).toContain(expectedClause);
      expect(briefPlainText(applied.draft!, review)).toContain(expectedClause);

      const undone = reduceAiEdits(applied, { type: 'UNDO_AI_EDITS' }, review);
      expect(undone.draft!.fields.find((f) => f.key === 'budget')?.value).toBe('₹25,000');
    }
  });

  it('Finding 5 (Check 25, Q09): canConfirmWording blocks scope additions, responsibility swaps, and written-number quantity changes while keeping equivalent formatting', () => {
    const req =
      'Build a website with a contact form. Client supplies content. Launch by 19 March. Budget ₹25,000. Hosting with Vercel. One signup form.';
    const review = analyze(req, { now: new Date('2026-12-14T12:00:00+05:30') });
    const initial = createDraft(review);
    const baseKey = agreementKey(initial, review);

    // 1. Adding "and online payments" is a substantive scope expansion -> NO wording shortcut!
    const addedPayments = editField(initial, 'features', 'A contact form and online payments');
    expect(canConfirmWording(baseKey, addedPayments, review)).toBe(false);

    // 2. Responsibility flip "Client supplies content" -> "Studio supplies content" -> NO wording shortcut!
    const flippedContent = editField(initial, 'content', 'Studio supplies content');
    expect(canConfirmWording(baseKey, flippedContent, review)).toBe(false);

    // 3. Quantity change in words "One signup form" -> "Two signup forms" -> NO wording shortcut!
    const twoForms = editField(initial, 'features', 'Two signup forms');
    expect(canConfirmWording(baseKey, twoForms, review)).toBe(false);

    // 4. Deliverable type swap "Website" -> "Web app" -> NO wording shortcut!
    const webApp = editField(initial, 'deliverable', 'Web app');
    expect(canConfirmWording(baseKey, webApp, review)).toBe(false);

    // 5. Control: genuine equivalent formatting / wording rewrite keeps agreement unchanged or allows shortcut
    const cosmeticDateBudget = editField(editField(initial, 'budget', '₹25K'), 'deadline', 'March 19');
    expect(agreementKey(cosmeticDateBudget, review)).toBe(baseKey);
    const plainWordingEdit = editField(initial, 'deliverable', 'Build a website');
    if (agreementKey(plainWordingEdit, review) !== baseKey) {
      expect(canConfirmWording(baseKey, plainWordingEdit, review)).toBe(true);
    }
  });

  it('Finding 6 (Check 20, Q08): dismissing an AI suggestion in Also spotted hides it across Brief and Checklist panels and Show dismissed restores everywhere', () => {
    const req = 'Build a website. Budget ₹25,000. The deposit is 20% on signing.';
    const review = analyze(req);
    let state: AppState = {
      ...INITIAL_STATE,
      composerText: req,
      reviewed: { text: req, findingChanges: [] },
      draft: createDraft(review),
      reviewSeq: 1,
    };

    const dispatch = (a: Parameters<typeof appReducer>[1]) => {
      state = appReducer(state, a);
    };

    const spottedRender = render(
      <IntelligentEdits
        area="spotted"
        review={review}
        draft={state.draft!}
        edits={state.aiEdits}
        dispatch={dispatch}
      />,
    );
    const depositText = 'The deposit is 20% on signing.';
    expect(screen.getAllByText(depositText).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Not needed\\s*${depositText}`, 'i') }));
    expect(screen.queryAllByText(depositText)).toHaveLength(0);
    expect(state.aiEdits?.dismissed?.['payment:terms']).toBeTruthy();

    // Open Brief -> Edit with AI with the same app state: suggestion stays dismissed!
    spottedRender.unmount();
    const briefRender = render(
      <IntelligentEdits
        area="brief"
        review={review}
        draft={state.draft!}
        edits={state.aiEdits}
        dispatch={dispatch}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit with AI/i }));
    expect(screen.queryAllByText(depositText)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Show dismissed' })).toBeTruthy();

    // Mount Brief and Checklist simultaneously: Show dismissed in Checklist clears Brief sibling too
    briefRender.unmount();
    function DualPanels() {
      const [s, setS] = useState(state);
      return (
        <div>
          <div data-testid="p-brief">
            <IntelligentEdits
              area="brief"
              review={review}
              draft={s.draft!}
              edits={s.aiEdits}
              dispatch={(a) => {
                setS((prev) => {
                  const next = appReducer(prev, a);
                  state = next;
                  return next;
                });
              }}
            />
          </div>
          <div data-testid="p-checklist">
            <IntelligentEdits
              area="checklist"
              review={review}
              draft={s.draft!}
              edits={s.aiEdits}
              dispatch={(a) => {
                setS((prev) => {
                  const next = appReducer(prev, a);
                  state = next;
                  return next;
                });
              }}
            />
          </div>
        </div>
      );
    }
    render(<DualPanels />);
    const briefBox = screen.getByTestId('p-brief');
    const checklistBox = screen.getByTestId('p-checklist');
    fireEvent.click(within(briefBox).getByRole('button', { name: /Edit with AI/i }));
    fireEvent.click(within(checklistBox).getByRole('button', { name: /Edit with AI/i }));
    expect(within(briefBox).queryAllByText(depositText)).toHaveLength(0);
    expect(within(checklistBox).queryAllByText(depositText)).toHaveLength(0);
    fireEvent.click(within(checklistBox).getByRole('button', { name: 'Show dismissed' }));
    expect(state.aiEdits?.dismissed).toBeUndefined();
    expect(within(checklistBox).getAllByText(depositText).length).toBeGreaterThan(0);
    expect(within(briefBox).getAllByText(depositText).length).toBeGreaterThan(0);
  });
});
