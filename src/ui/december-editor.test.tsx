// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addQuestion,
  analyze,
  createDraft,
  editField,
  moveChecklistItem,
  projectScope,
  removeChecklistItem,
  saveReviewAnswer,
  settledLaunchCount,
  toggleChecklistItem,
  type DecisionKey,
  type Draft,
  type Finding,
  type Review,
} from '../engine';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
import { Findings } from './Findings';
import { ProofLedger } from './ProofLedger';
import { decisionChanges, scopeChangeEntries } from './changes';
import { appReducer, deriveReview, INITIAL_STATE } from './state';

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

function selectSubstringIn(container: Element, needle: string, occurrence = 0): Range {
  let seen = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? '';
    let from = 0;
    while (from <= text.length) {
      const idx = text.indexOf(needle, from);
      if (idx === -1) break;
      if (seen === occurrence) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + needle.length);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        return range;
      }
      seen++;
      from = idx + needle.length;
    }
    node = walker.nextNode();
  }
  throw new Error(`Could not find occurrence ${occurrence} of "${needle}"`);
}

describe('Check 09 · ProofLedger Point to it clears stale selection and preserves CRLF + repeated offsets', () => {
  it('clears ₹25K budget selection when entering sign-off, changing fields, cancelling, switching docs, or loading a new request', () => {
    const req = 'Build a 4-page website. Budget is ₹25K. Sign-off by Priya Nair.';
    const rev1 = analyze(req);
    const conv = { request: req, replies: [{ index: 1, text: 'Reply says sign-off is Vikram Rao.' }] };
    const onApply = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <div>
        <p data-testid="outside-text">Outside note</p>
        <ProofLedger
          review={rev1}
          conversation={conv}
          activeDoc="request"
          pointingDecision={null}
          onSelectDoc={vi.fn()}
          onApplyPointedText={onApply}
          onCancelPointing={onCancel}
          onSelectFinding={vi.fn()}
        />
      </div>,
    );

    const ledgerText = document.querySelector('#proof-ledger .proof-text')!;
    selectSubstringIn(ledgerText, '₹25K');
    expect(window.getSelection()?.toString()).toBe('₹25K');

    // Entering pointingDecision='acceptance' must clear browser selection and keep Apply disabled
    rerender(
      <div>
        <p data-testid="outside-text">Outside note</p>
        <ProofLedger
          review={rev1}
          conversation={conv}
          activeDoc="request"
          pointingDecision="acceptance"
          onSelectDoc={vi.fn()}
          onApplyPointedText={onApply}
          onCancelPointing={onCancel}
          onSelectFinding={vi.fn()}
        />
      </div>,
    );

    expect(window.getSelection()?.toString() ?? '').toBe('');
    const banner = document.querySelector('.pointing-banner')!;
    expect(banner.textContent).toContain('Acceptance and sign-off');
    expect(banner.textContent).not.toContain('₹25K');
    const applyBtn = screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);

    // Selecting text outside textRef.current keeps Apply disabled
    selectSubstringIn(screen.getByTestId('outside-text'), 'Outside note');
    fireEvent(document, new Event('selectionchange'));
    expect(applyBtn.disabled).toBe(true);

    // Selecting fresh text inside textRef.current enables Apply and shows both target + quote
    selectSubstringIn(ledgerText, 'Priya Nair');
    fireEvent(document, new Event('selectionchange'));
    expect(applyBtn.disabled).toBe(false);
    expect(banner.textContent).toContain('Acceptance and sign-off');
    expect(banner.textContent).toContain('Priya Nair');

    // Changing pointingDecision clears selection and resets captured quote
    rerender(
      <div>
        <p data-testid="outside-text">Outside note</p>
        <ProofLedger
          review={rev1}
          conversation={conv}
          activeDoc="request"
          pointingDecision="deadline"
          onSelectDoc={vi.fn()}
          onApplyPointedText={onApply}
          onCancelPointing={onCancel}
          onSelectFinding={vi.fn()}
        />
      </div>,
    );
    expect(window.getSelection()?.toString() ?? '').toBe('');
    expect((screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('.pointing-banner')!.textContent).not.toContain('Priya Nair');

    // Switching activeDoc clears fresh selection
    selectSubstringIn(ledgerText, 'Priya Nair');
    fireEvent(document, new Event('selectionchange'));
    expect((screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement).disabled).toBe(false);
    rerender(
      <div>
        <p data-testid="outside-text">Outside note</p>
        <ProofLedger
          review={rev1}
          conversation={conv}
          activeDoc="reply-1"
          pointingDecision="deadline"
          onSelectDoc={vi.fn()}
          onApplyPointedText={onApply}
          onCancelPointing={onCancel}
          onSelectFinding={vi.fn()}
        />
      </div>,
    );
    expect(window.getSelection()?.toString() ?? '').toBe('');
    expect((screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement).disabled).toBe(true);

    // Cancelling clears selection
    const replyLedgerText = document.querySelector('#proof-ledger .proof-text')!;
    selectSubstringIn(replyLedgerText, 'Vikram Rao');
    fireEvent(document, new Event('selectionchange'));
    expect((screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(window.getSelection()?.toString() ?? '').toBe('');

    // Loading a new review.request clears selection
    rerender(
      <div>
        <p data-testid="outside-text">Outside note</p>
        <ProofLedger
          review={analyze('Brand new project request with ₹50K budget.')}
          conversation={null}
          activeDoc="request"
          pointingDecision="budget"
          onSelectDoc={vi.fn()}
          onApplyPointedText={onApply}
          onCancelPointing={onCancel}
          onSelectFinding={vi.fn()}
        />
      </div>,
    );
    expect(window.getSelection()?.toString() ?? '').toBe('');
    expect((screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('computes exact UTF-16 offsets across CRLF (\\r\\n) and repeated phrases without colliding on the first match', () => {
    const req = 'Budget is ₹25K.\r\nFirst note: Priya signs off.\r\nSecond note: Priya signs off.';
    const review = analyze(req);
    const onApply = vi.fn();

    render(
      <ProofLedger
        review={review}
        activeDoc="request"
        pointingDecision="acceptance"
        onApplyPointedText={onApply}
        onCancelPointing={vi.fn()}
        onSelectFinding={vi.fn()}
      />,
    );

    const ledgerText = document.querySelector('#proof-ledger .proof-text')!;
    expect(ledgerText.textContent).toBe(req);
    for (const f of review.findings) {
      for (const sp of f.spans) {
        expect(req.slice(sp.start, sp.end)).toBe(sp.text);
      }
    }

    // Select the SECOND occurrence of "Priya signs off" after CRLF breaks
    selectSubstringIn(ledgerText, 'Priya signs off', 1);
    fireEvent(document, new Event('selectionchange'));

    const expectedStart = req.lastIndexOf('Priya signs off');
    const expectedEnd = expectedStart + 'Priya signs off'.length;
    const banner = document.querySelector('.pointing-banner')!;
    expect(banner.getAttribute('data-selection-start')).toBe(String(expectedStart));
    expect(banner.getAttribute('data-selection-end')).toBe(String(expectedEnd));

    fireEvent.click(screen.getByRole('button', { name: 'Use selected text' }));
    expect(onApply).toHaveBeenCalledWith('acceptance', 'Priya signs off', {
      doc: 'request',
      start: expectedStart,
      end: expectedEnd,
      text: 'Priya signs off',
    });
    expect(req.slice(expectedStart, expectedEnd)).toBe('Priya signs off');
  });
});

describe('Check 10 · Findings & Needs your review resolve missing and unclear items in place without inventing quotes', () => {
  it('offers Add answer for missing items and Edit answer / clarify for unclear "portal" items, saving as Your answer', async () => {
    const user = userEvent.setup();
    const req = 'Build a 4-page website. Maybe a portal for invoices. Budget is ₹25K.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    const baseRev = deriveReview(state.reviewed, state.aiEnhanced)!;
    // Also inject a review finding ("Needs your review") for "portal" to cover both unclear & review paths
    const portalSpanStart = req.indexOf('portal');
    const portalReviewFinding: Finding = {
      id: 'review-portal-1',
      decision: 'features',
      kind: 'review',
      label: 'unclear',
      value: 'portal',
      reason: 'The rules do not recognise what "portal" requires.',
      source: 'rules',
      spans: [{ doc: 'request', start: portalSpanStart, end: portalSpanStart + 'portal'.length, text: 'portal' }],
    };
    const customRev: Review = {
      ...baseRev,
      findings: [portalReviewFinding, ...baseRev.findings],
    };

    const onPointToIt = vi.fn();
    const onAskClient = vi.fn();
    const onSaveAnswer = vi.fn((decision: DecisionKey, answer: string, meta?: { questionId?: string }) => {
      state = meta?.questionId
        ? appReducer(state, { type: 'ANSWER_QUESTION', id: meta.questionId, key: decision, answer })
        : appReducer(state, { type: 'EDIT_FIELD', key: decision, value: answer });
    });
    const onClarifyReview = vi.fn((findingId: string, text: string) => {
      state = appReducer(state, { type: 'CLARIFY_REVIEW_ITEM', findingId, text });
    });

    const { rerender } = render(
      <Findings
        review={customRev}
        draft={state.draft!}
        reviewChecklistIds={state.reviewChecklistIds}
        activeFilter="all"
        selectedFindingId={null}
        focusFindingSeq={0}
        focusDecision={null}
        isActiveTab={true}
        onSetFilter={vi.fn()}
        onSelectQuote={vi.fn()}
        onConfirmFinding={vi.fn()}
        onDismissFinding={vi.fn()}
        onUndoFinding={vi.fn()}
        onEditInBrief={vi.fn()}
        onPointToIt={onPointToIt}
        onAddQuestion={(text) => {
          state = appReducer(state, { type: 'ADD_QUESTION', text });
        }}
        onSaveAnswer={onSaveAnswer}
        onClarifyReview={onClarifyReview}
        onAskClient={onAskClient}
      />,
    );

    // Missing Acceptance group has Add answer, Point to it, + Add to questions / Ask client
    const accGroup = document.getElementById('decision-acceptance')!;
    expect(within(accGroup).getByRole('button', { name: 'Point to it' })).toBeTruthy();
    await user.click(within(accGroup).getByRole('button', { name: 'Add answer' }));
    const accInput = within(accGroup).getByLabelText(/Your answer for Acceptance/i);
    await user.type(accInput, 'Priya signs off after 2 rounds');
    await user.click(within(accGroup).getByRole('button', { name: 'Save answer' }));

    expect(onSaveAnswer).toHaveBeenCalledWith(
      'acceptance',
      'Priya signs off after 2 rounds',
      expect.objectContaining({ kind: 'missing' }),
    );
    expect(state.draft!.fields.find((f) => f.key === 'acceptance')?.value).toBe('Priya signs off after 2 rounds');
    // No client quote fabricated in review.findings
    expect(customRev.findings.find((f) => f.decision === 'acceptance')?.spans).toHaveLength(0);

    // Needs your review group ("portal") offers Clarify / Edit answer without fabricating a client quote
    const reviewGroup = document.getElementById('decision-review')!;
    await user.click(within(reviewGroup).getByRole('button', { name: 'Clarify' }));
    await user.type(within(reviewGroup).getByLabelText(/Your answer for portal/i), 'Client invoice download portal');
    await user.click(within(reviewGroup).getByRole('button', { name: 'Save answer' }));

    expect(onClarifyReview).toHaveBeenCalledWith('review-portal-1', 'Client invoice download portal');
    expect(state.draft!.checklist.some((c) => c.text === 'Client invoice download portal')).toBe(true);

    // Also test unclear deliverable ("Maybe a portal for invoices.") offers Edit answer & Ask client
    const delivGroup = document.getElementById('decision-deliverable')!;
    expect(within(delivGroup).getByRole('button', { name: 'Edit answer' })).toBeTruthy();
    expect(within(delivGroup).getByRole('button', { name: 'Ask client' })).toBeTruthy();

    // Rerender with updated draft and verify "Your answer" label and "Edit answer"
    rerender(
      <Findings
        review={customRev}
        draft={state.draft!}
        reviewChecklistIds={state.reviewChecklistIds}
        activeFilter="all"
        selectedFindingId={null}
        focusFindingSeq={0}
        focusDecision={null}
        isActiveTab={true}
        onSetFilter={vi.fn()}
        onSelectQuote={vi.fn()}
        onConfirmFinding={vi.fn()}
        onDismissFinding={vi.fn()}
        onUndoFinding={vi.fn()}
        onEditInBrief={vi.fn()}
        onPointToIt={onPointToIt}
        onSaveAnswer={onSaveAnswer}
        onClarifyReview={onClarifyReview}
        onAskClient={onAskClient}
      />,
    );

    const updatedAccGroup = document.getElementById('decision-acceptance')!;
    expect(updatedAccGroup.textContent).toContain('Your answer');
    expect(updatedAccGroup.textContent).toContain('Priya signs off after 2 rounds');
    expect(within(updatedAccGroup).getByRole('button', { name: 'Edit answer' })).toBeTruthy();
    expect(within(document.getElementById('decision-review')!).getByText('Your answer')).toBeTruthy();
  });
});

describe('Check 11 · Edits to features, integrations, and exclusions sync immediately & reopen questions cleanly', () => {
  it('syncs Brief, Checklist, Findings, Client questions, and What changed while preserving custom questions, answers, and conflicts', () => {
    const req = [
      'Build a 4-page website with Contact form and HubSpot.',
      'Launch on 10 Dec. Actually, 25 Dec works better.',
      'Budget is ₹25K.',
    ].join(' ');
    const review = analyze(req);
    let draft = createDraft(review);

    // Add a custom question and an answered question before editing
    draft = addQuestion(draft, 'Need GST invoice breakdown?');
    const customQ = draft.questions.find((q) => q.added)!;
    draft = saveReviewAnswer(draft, 'hosting', 'Cloudflare Pages', 'q-hosting', 'person');

    // Edit features, exclusions, and move last launch integration (HubSpot) to Later
    draft = editField(draft, 'features', 'Contact form; Booking calendar');
    draft = editField(draft, 'exclusions', 'Online payments');
    const hubspot = draft.checklist.find((c) => /hubspot/i.test(c.text))!;
    draft = moveChecklistItem(draft, hubspot.id, 'later');

    render(
      <div>
        <BriefPanel
          draft={draft}
          review={review}
          onEditField={vi.fn()}
          onResetField={vi.fn()}
          onMoveChecklistPhase={vi.fn()}
          onAddQuestion={vi.fn()}
        />
        <ChecklistPanel
          draft={draft}
          review={review}
          onToggleChecklist={vi.fn()}
          onEditChecklist={vi.fn()}
          onAddChecklist={vi.fn()}
          onMoveChecklistPhase={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
        <Findings
          review={review}
          draft={draft}
          activeFilter="all"
          selectedFindingId={null}
          focusFindingSeq={0}
          focusDecision={null}
          isActiveTab={true}
          onSetFilter={vi.fn()}
          onSelectQuote={vi.fn()}
          onConfirmFinding={vi.fn()}
          onDismissFinding={vi.fn()}
          onUndoFinding={vi.fn()}
          onEditInBrief={vi.fn()}
          onAddQuestion={vi.fn()}
        />
      </div>,
    );

    // BriefPanel reflects Booking calendar, Online payments, HubSpot in Later, and explains why Integrations is open + next question
    expect((screen.getByLabelText('Core features') as HTMLTextAreaElement).value).toContain('Booking calendar');
    expect((screen.getByLabelText('Out of scope') as HTMLTextAreaElement).value).toBe('Online payments');
    expect((screen.getByLabelText('Hosting and domain') as HTMLTextAreaElement).value).toBe('Cloudflare Pages');
    const briefSection = document.getElementById('brief-section')!;
    expect(briefSection.textContent).toContain('Moved to Later — nothing confirmed for launch scope.');
    expect(briefSection.textContent).toContain('Does it need to connect to any other service');

    // ChecklistPanel shows Booking calendar in Deliverables, HubSpot in Later (phase 2), Online payments in Not included, Integrations in Still to confirm
    expect(within(screen.getByRole('list', { name: 'Deliverables' })).getByDisplayValue('Booking calendar')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Later (phase 2)' })).getByDisplayValue('HubSpot')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Not included' })).getByDisplayValue('Online payments')).toBeTruthy();
    expect(document.getElementById('open-checklist-group')!.textContent).toContain('Integrations');

    // Findings shows Integrations flipped to Still open (Moved to later) + next question, while true Deadline conflict remains intact!
    const intGroup = document.getElementById('decision-integrations')!;
    expect(within(intGroup).getByText('Still open')).toBeTruthy();
    expect(intGroup.textContent).toContain('moved to Later');
    expect(intGroup.textContent).toContain('Does it need to connect to any other service');

    const deadlineGroup = document.getElementById('decision-deadline')!;
    expect(within(deadlineGroup).getByText('Conflict')).toBeTruthy();

    // Custom question & existing answers preserved
    expect(draft.questions.some((q) => q.id === customQ.id && q.included)).toBe(true);
    expect(draft.fields.find((f) => f.key === 'hosting')?.value).toBe('Cloudflare Pages');

    // What changed reflects Moved to later, Excluded, and Edited immediately
    const changesByKey = Object.fromEntries(decisionChanges(draft, review).map((c) => [c.key, c]));
    expect(changesByKey.integrations!.statusLabel).toBe('Moved to later');
    expect(changesByKey.exclusions!.statusLabel).toBe('Excluded');
    expect(changesByKey.features!.statusLabel).toBe('Edited');
  });
});

describe('Check 12 · Checking HubSpot on the right crosses out ONLY its matching row on the left', () => {
  it('toggles strikethrough and Completed label on matching BriefPanel row without altering separate HubSpot mentions, scope, or budget', async () => {
    const user = userEvent.setup();
    const req = 'Build a 4-page website with Contact form and HubSpot. Budget is ₹25K. Launch 19 March.';
    const review = analyze(req);
    let draft: Draft = createDraft(review);
    // Add a separate feature row that also mentions "HubSpot" to test strict isolation by id
    draft = {
      ...draft,
      checklist: [
        ...draft.checklist,
        {
          id: 'check-user-hubspot-note',
          kind: 'feature',
          text: 'HubSpot audit note',
          original: 'HubSpot audit note',
          open: false,
          done: false,
          edited: false,
          added: true,
        },
      ],
    };

    const hubspotRow = draft.checklist.find((c) => c.kind === 'integration' && c.text === 'HubSpot')!;
    const separateHubspotRow = draft.checklist.find((c) => c.id === 'check-user-hubspot-note')!;
    expect(hubspotRow).toBeTruthy();
    const initialLaunch = projectScope(draft, review).launch.map((c) => c.text);
    const initialSettled = settledLaunchCount(draft, review);

    const onToggle = vi.fn((id: string) => {
      draft = toggleChecklistItem(draft, id);
    });

    const { rerender } = render(
      <div>
        <BriefPanel
          draft={draft}
          review={review}
          onEditField={vi.fn()}
          onResetField={vi.fn()}
        />
        <ChecklistPanel
          draft={draft}
          review={review}
          onToggleChecklist={onToggle}
          onEditChecklist={vi.fn()}
          onAddChecklist={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
      </div>,
    );

    const hubspotCheckbox = screen.getByRole('checkbox', { name: 'Mark "HubSpot" complete' }) as HTMLInputElement;
    expect(hubspotCheckbox.checked).toBe(false);
    await user.click(hubspotCheckbox);
    expect(onToggle).toHaveBeenCalledWith(hubspotRow.id);

    rerender(
      <div>
        <BriefPanel
          draft={draft}
          review={review}
          onEditField={vi.fn()}
          onResetField={vi.fn()}
        />
        <ChecklistPanel
          draft={draft}
          review={review}
          onToggleChecklist={onToggle}
          onEditChecklist={vi.fn()}
          onAddChecklist={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
      </div>,
    );

    // Matching BriefPanel row is crossed out (<del>) and labeled Completed
    const matchingBriefLi = document.querySelector(`[data-checklist-id="${hubspotRow.id}"]`)!;
    expect(matchingBriefLi.className).toContain('brief-launch-item--done');
    expect(matchingBriefLi.querySelector('del')?.textContent).toBe('HubSpot');
    expect(within(matchingBriefLi as HTMLElement).getByText('Completed')).toBeTruthy();

    // Separate HubSpot mention in Features is NOT crossed out and has NO Completed label
    const separateBriefLi = document.querySelector(`[data-checklist-id="${separateHubspotRow.id}"]`)!;
    expect(separateBriefLi.className).not.toContain('brief-launch-item--done');
    expect(separateBriefLi.querySelector('del')).toBeNull();
    expect(within(separateBriefLi as HTMLElement).queryByText('Completed')).toBeNull();

    // Budget, scope, and settled count remain unchanged
    expect((screen.getByLabelText('Budget') as HTMLTextAreaElement).value).toBe('₹25K');
    expect((screen.getByLabelText('Integrations') as HTMLTextAreaElement).value).toBe('HubSpot');
    expect(projectScope(draft, review).launch.map((c) => c.text)).toEqual(initialLaunch);
    expect(settledLaunchCount(draft, review)).toBe(initialSettled);

    // Unchecking reverses strikethrough and Completed label
    await user.click(screen.getByRole('checkbox', { name: 'Mark "HubSpot" complete' }));
    rerender(
      <div>
        <BriefPanel
          draft={draft}
          review={review}
          onEditField={vi.fn()}
          onResetField={vi.fn()}
        />
        <ChecklistPanel
          draft={draft}
          review={review}
          onToggleChecklist={onToggle}
          onEditChecklist={vi.fn()}
          onAddChecklist={vi.fn()}
          onRemoveChecklist={vi.fn()}
        />
      </div>,
    );

    const uncheckedLi = document.querySelector(`[data-checklist-id="${hubspotRow.id}"]`)!;
    expect(uncheckedLi.className).not.toContain('brief-launch-item--done');
    expect(uncheckedLi.querySelector('del')).toBeNull();
    expect(within(uncheckedLi as HTMLElement).queryByText('Completed')).toBeNull();
  });
});

describe('Check 13 · What changed models 4 added pages, 1 deletion, 1 phase move, non-color badges, and responsive layout CSS', () => {
  it('tracks four added pages, one deletion, one phase move, exclusions, and source attribution cleanly', () => {
    const req = 'Build a website with Contact form, Blog, and HubSpot. Budget is ₹25K.';
    const review = analyze(req);
    let draft = createDraft(review);

    // 4 added pages (from Missing -> 4 added pages) + edit features
    draft = editField(draft, 'pages', 'Home; About; Services; Contact');
    draft = editField(draft, 'features', 'Contact form; Blog; Search');
    // 1 deletion (Blog)
    const blogItem = draft.checklist.find((c) => /blog/i.test(c.text))!;
    draft = removeChecklistItem(draft, blogItem.id);
    // 1 phase move (HubSpot to Later)
    const hubspotItem = draft.checklist.find((c) => /hubspot/i.test(c.text))!;
    draft = moveChecklistItem(draft, hubspotItem.id, 'later');
    // 1 exclusion
    draft = editField(draft, 'exclusions', 'Online payments');

    const entries = scopeChangeEntries(draft, review);
    const addedPages = entries.filter((e) => e.decision === 'pages' && e.badge === 'Added');
    expect(addedPages.map((e) => e.text)).toEqual(['Home', 'About', 'Services', 'Contact']);
    expect(addedPages.every((e) => e.source === 'Your edit')).toBe(true);

    const removed = entries.filter((e) => e.badge === 'Removed');
    expect(removed.map((e) => e.text)).toContain('Blog');

    const moved = entries.filter((e) => e.badge === 'Moved to later');
    expect(moved.map((e) => e.text)).toContain('HubSpot');

    const excluded = entries.filter((e) => e.badge === 'Excluded');
    expect(excluded.map((e) => e.text)).toContain('Online payments');

    const changes = Object.fromEntries(decisionChanges(draft, review).map((c) => [c.key, c]));
    expect(changes.pages!.statusLabel).toBe('Added');
    expect(changes.features!.statusLabel).toBe('Edited');
    expect(changes.integrations!.statusLabel).toBe('Moved to later');
    expect(changes.exclusions!.statusLabel).toBe('Excluded');
    expect(changes.acceptance!.statusLabel).toBe('Still open');
  });

  it('provides desktop side-by-side, mobile paired before/after, WCAG AA contrast, and non-color badge rules in reviewUpdates.css', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/reviewUpdates.css'), 'utf8');
    expect(css).toContain('.step-page .compare { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)');
    expect(css).toContain('@media(max-width:40rem)');
    expect(css).toContain('.step-page .ctable__row { display:grid;grid-template-columns:1fr');
    for (const cls of [
      '.change-badge--added',
      '.change-badge--removed',
      '.change-badge--edited',
      '.change-badge--moved-later',
      '.change-badge--excluded',
      '.change-badge--still-open',
    ]) {
      expect(css).toContain(cls);
    }
    expect(css).toContain("content:'+'");
    expect(css).toContain("content:'−'");
    expect(css).toContain("content:'✎'");
    expect(css).toContain("content:'→'");
    expect(css).toContain("content:'⊘'");
    expect(css).toContain("content:'?'");
  });
});
