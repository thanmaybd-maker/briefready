// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, TO_BE_CONFIRMED } from '../engine';
import { App } from './App';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
import { ExportBar } from './ExportBar';
import { ProofLedger } from './ProofLedger';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ProofLedger component', () => {
  it('reconstructs exact request text including script tags as literal text and selects finding on click', async () => {
    const user = userEvent.setup();
    const raw = '<script>alert("xss")</script> Build a modern website quickly';
    const review = analyze(raw);
    const onSelect = vi.fn();

    render(
      <ProofLedger
        review={review}
        selectedFindingId={null}
        returnToFindingId={null}
        onSelectFinding={onSelect}
        onBackToFinding={() => {}}
      />,
    );

    const ledger = screen.getByRole('region', { name: 'Original request' });
    const textContainer = ledger.querySelector('.proof-text');
    expect(textContainer?.textContent).toBe(raw);
    expect(ledger.querySelector('script')).toBeNull();

    const quoteButtons = within(ledger).getAllByRole('button');
    expect(quoteButtons.length).toBeGreaterThanOrEqual(3);
    await user.click(quoteButtons[0]!);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('lists all covering findings in aria-label and cycles through shared tension spans on repeated clicks', async () => {
    const user = userEvent.setup();
    const raw =
      "Simple website ASAP with user login, booking calendar, Stripe checkout, and admin dashboard; haven't written copy yet";
    const review = analyze(raw);
    const onSelect = vi.fn();

    const asapBtnLabel = 'Unclear: ASAP while content is not ready, Deadline; Unclear: ASAP, Deadline';
    const { rerender } = render(
      <ProofLedger
        review={review}
        selectedFindingId={null}
        returnToFindingId={null}
        onSelectFinding={onSelect}
        onBackToFinding={() => {}}
      />,
    );

    const asapBtn = screen.getByRole('button', { name: new RegExp(asapBtnLabel, 'i') });
    expect(asapBtn.getAttribute('aria-label')).toContain('ASAP');

    await user.click(asapBtn);
    const firstSelected = onSelect.mock.calls[0]?.[0] as string;
    expect(firstSelected).toBeTruthy();

    rerender(
      <ProofLedger
        review={review}
        selectedFindingId={firstSelected}
        returnToFindingId={null}
        onSelectFinding={onSelect}
        onBackToFinding={() => {}}
      />,
    );

    await user.click(screen.getByRole('button', { name: new RegExp(asapBtnLabel, 'i') }));
    const secondSelected = onSelect.mock.calls[1]?.[0] as string;
    expect(secondSelected).not.toBe(firstSelected);
  });
});

describe('BriefPanel component', () => {
  it('collapses open fields into Still open (N), expands on Edit, shows Edited by you, and resets cleanly', async () => {
    const user = userEvent.setup();
    const review = analyze('Build a modern website quickly');
    const draft = createDraft(review);
    const onEdit = vi.fn();
    const onReset = vi.fn();

    const { rerender } = render(
      <BriefPanel
        draft={draft}
        review={review}
        onEditField={onEdit}
        onResetField={onReset}
      />,
    );

    // Open field Deadline starts in Still open (11)
    expect(screen.getByRole('heading', { name: /Still open \(11\)/i })).toBeTruthy();
    expect(screen.queryByLabelText('Deadline')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit Deadline' }));
    const deadlineInput = screen.getByLabelText('Deadline') as HTMLTextAreaElement;
    expect(deadlineInput.placeholder).toBe(TO_BE_CONFIRMED);
    expect(document.activeElement).toBe(deadlineInput);

    await user.type(deadlineInput, '2');
    expect(onEdit).toHaveBeenCalledWith('deadline', '2');

    const editedDraft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'deadline' ? { ...f, value: '20 Dec 2026', edited: true } : f,
      ),
    };
    rerender(
      <BriefPanel
        draft={editedDraft}
        review={review}
        onEditField={onEdit}
        onResetField={onReset}
      />,
    );

    expect(screen.getByText('Edited by you')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reset Deadline' }));
    expect(onReset).toHaveBeenCalledWith('deadline');

    // When field resets back to Still open, focus returns to the Edit Deadline button
    rerender(
      <BriefPanel
        draft={draft}
        review={review}
        onEditField={onEdit}
        onResetField={onReset}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Deadline' }));
  });
});

describe('ExportBar component', () => {
  it('disables export buttons when stale and opens manual fallback when clipboard rejects', async () => {
    const user = userEvent.setup();
    const review = analyze('Build a modern website quickly');
    const draft = createDraft(review);

    const { rerender } = render(
      <ExportBar finished
        draft={draft}
        review={review}
        isStale={true}
        copyFeedback={{ kind: 'idle', targetLabel: '', manualText: '' }}
        onCopyFeedback={() => {}}
        onDismissFeedback={() => {}}
      />,
    );

    const copyBtn = screen.getByRole('button', { name: 'Copy brief' }) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);
    expect(screen.getByText(/Exports are paused/i)).toBeTruthy();

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
      configurable: true,
    });

    const onFeedback = vi.fn();
    rerender(
      <ExportBar finished
        draft={draft}
        review={review}
        isStale={false}
        copyFeedback={{ kind: 'idle', targetLabel: '', manualText: '' }}
        onCopyFeedback={onFeedback}
        onDismissFeedback={() => {}}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Copy brief' }));
    expect(onFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'manual',
        manualText: expect.stringContaining('Website'),
      }),
    );
  });
});

/** Review now opens a guided summary first; these tests exercise the full editor behind it. */
async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  const open = screen.queryByRole('button', { name: 'Open full editor' });
  if (open) await user.click(open);
}

describe('App integration', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 503 }));
  });

  it('guided review: feature examples fit the question asked, not other parts of the request', async () => {
    const user = userEvent.setup();
    render(<App />);
    // Paste the customer's message as a unit. This test checks the guide's choices.
    await user.click(screen.getByLabelText('Client request'));
    await user.paste('Build a website. Make the hero vase rotate as I scroll. Loyalty stamps for regulars please.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await user.click(screen.getByRole('button', { name: 'Answer one by one' }));
    let seen = false;
    for (let i = 0; i < 12 && !seen; i++) {
      const heading = screen.getByRole('heading', { level: 2 });
      if (/Loyalty stamps/.test(heading.textContent ?? '')) {
        seen = true;
        const picks = screen.getByRole('group', { name: 'Tap one to use it' });
        const chips = within(picks).getAllByRole('button').map((b) => b.textContent ?? '');
        expect(chips).toHaveLength(3);
        expect(chips.join(' ')).not.toMatch(/3D|animation/i);
      } else {
        await user.click(screen.getByRole('button', { name: 'Not sure, skip for now' }));
      }
    }
    expect(seen).toBe(true);
  });

  it('handles blank error, ARIA tabs, ledger click-to-trace into Findings, and confirming an unclear finding', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByRole('alert').textContent).toContain('Paste a client request');

    const composer = screen.getByLabelText('Client request') as HTMLTextAreaElement;
    await user.click(composer);
    await user.paste('Hello, hope you are doing well today.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    expect(screen.getByText(/did not recognise project details/i)).toBeTruthy();

    // Semantic decision list: <ul><li><button>, zero button[role="listitem"], Finish review gates Copy brief, and no checkboxes on exclusions
    expect(document.querySelectorAll('button[role="listitem"]').length).toBe(0);
    expect(document.querySelectorAll('ul.decision-list > li > button.decision-row').length).toBe(12);
    expect(screen.queryByRole('button', { name: 'Copy brief' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Finish review' }));
    expect(screen.getByRole('button', { name: 'Copy brief' })).toBeTruthy();

    // Open Request editor to enter next request (Verify exclusion rows have Excluded marker and zero checkboxes)
    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.clear(screen.getByLabelText('Client request'));
    await user.paste('Build a website. No online payments.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    expect(document.querySelectorAll('#checklist-section input[type="checkbox"]').length).toBe(1);

    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.clear(screen.getByLabelText('Client request'));
    await user.paste('Build a website. Maybe add a blog later.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    expect(document.getElementById('review-details')?.textContent).toMatch(/1\s+of 12 decisions settled/i);
    expect(screen.getByRole('heading', { name: 'Next client question' })).toBeTruthy();

    // Keyboard tab navigation: Brief -> Checklist -> Questions -> Findings
    const briefTab = screen.getByRole('tab', { name: /^Brief\b/ });
    const checklistTab = screen.getByRole('tab', { name: /^Checklist\b/ });
    const questionsTab = screen.getByRole('tab', { name: /Client questions/i });
    const findingsTab = screen.getByRole('tab', { name: /Findings/i });
    expect(briefTab.getAttribute('aria-selected')).toBe('true');

    briefTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(checklistTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(checklistTab);

    await user.keyboard('{ArrowRight}');
    expect(questionsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(questionsTab);

    await user.keyboard('{ArrowRight}');
    expect(findingsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(findingsTab);

    // Switch back to Brief, then click a ProofLedger quote to verify auto-switch to Findings
    await user.click(briefTab);
    expect(briefTab.getAttribute('aria-selected')).toBe('true');

    const ledger = screen.getByRole('region', { name: 'Original request' });
    const blogQuote = within(ledger).getByRole('button', { name: /Unclear: Blog/i });
    await user.click(blogQuote);
    expect(findingsTab.getAttribute('aria-selected')).toBe('true');

    const confirmButtons = screen.getAllByRole('button', { name: 'Confirm' });
    await user.click(confirmButtons[0]!);
    expect(screen.getByText('Confirmed by you')).toBeTruthy();
    // Quote pill remains visible after confirming a hedge finding
    expect(within(document.getElementById('panel-findings')!).getByRole('button', { name: /blog later/i })).toBeTruthy();

    // Sample switching with edits prompts confirmation
    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.selectOptions(screen.getByLabelText('Sample request'), 'conflict');
    expect(screen.getByText(/Replace your current draft edits/i)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Yes, load sample' }));
    await openEditor(user);

    // Conflict decision (#decision-deadline) exposes "Resolve in brief" rather than "Confirm"
    await user.click(screen.getByRole('tab', { name: /Findings/i }));
    const deadlineGroup = document.getElementById('decision-deadline')!;
    expect(within(deadlineGroup).queryByRole('button', { name: 'Confirm' })).toBeNull();
    expect(within(deadlineGroup).getByRole('button', { name: 'Resolve in brief' })).toBeTruthy();
  }, 15_000);

  it('groups Responsibilities and Limits and checks in ChecklistPanel with comparator words, separate from Deliverables and Not included', () => {
    const req =
      'Build a website. Mira supplies the product photos by 12 March. Each uploaded photo must be under 2 MB. No online payments.';
    const review = analyze(req);
    const draft = createDraft(review);

    render(
      <ChecklistPanel
        draft={draft}
        review={review}
        onToggleChecklist={() => {}}
        onEditChecklist={() => {}}
        onAddChecklist={() => {}}
        onRemoveChecklist={() => {}}
      />,
    );

    const deliverables = screen.getByRole('list', { name: 'Deliverables' });
    expect(within(deliverables).getByDisplayValue('Website')).toBeTruthy();
    expect(within(deliverables).queryByDisplayValue(/Mira supplies/i)).toBeNull();
    expect(within(deliverables).queryByDisplayValue(/under 2 MB/i)).toBeNull();

    const responsibilities = screen.getByRole('list', { name: 'Responsibilities' });
    expect(within(responsibilities).getByDisplayValue(/Mira supplies the product photos by 12 March/i)).toBeTruthy();

    const limits = screen.getByRole('list', { name: 'Limits and checks' });
    expect(within(limits).getByDisplayValue(/Each uploaded photo must be under 2 MB/i)).toBeTruthy();
    expect(within(limits).getByText('must be less than 2 MB')).toBeTruthy();

    const excluded = screen.getByRole('list', { name: 'Not included' });
    expect(within(excluded).getByDisplayValue('Online payments')).toBeTruthy();
    expect(excluded.querySelectorAll('input[type="checkbox"]').length).toBe(0);
  });

  it('renders Needs your review outside tabs so typing in "What does this mean?" adds a checklist row', async () => {
    const user = userEvent.setup();
    render(<App />);

    const composer = screen.getByLabelText('Client request');
    await user.click(composer);
    await user.paste('Build a website. Our usual handover process must be followed.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);

    const reviewSection = document.getElementById('needs-review-section')!;
    expect(reviewSection).toBeTruthy();
    expect(within(reviewSection).getByRole('heading', { name: /Needs your review \(1\)/i })).toBeTruthy();
    // One quiet line until opened: the detail and its form appear after "Review".
    const reviewToggle = within(reviewSection).getByRole('button', { name: 'Review' });
    expect(reviewToggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(reviewSection).queryByLabelText('What does this mean?')).toBeNull();
    await user.click(reviewToggle);
    expect(reviewToggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(reviewSection).getByRole('button', { name: /Our usual handover process must be followed/i })).toBeTruthy();

    // Still visible even after switching to Findings tab (never hidden behind a tab)
    await user.click(screen.getByRole('tab', { name: /Findings/i }));
    expect(document.getElementById('needs-review-section')).toBeTruthy();

    const reviewGroup = document.getElementById('decision-review')!;
    expect(reviewGroup).toBeTruthy();
    expect(within(reviewGroup).getByRole('heading', { name: 'Needs your review' })).toBeTruthy();
    const matchingHandoverRows = [...document.querySelectorAll('#findings-section .finding-row__value')].filter(
      (el) => /handover process/i.test(el.textContent ?? ''),
    );
    expect(matchingHandoverRows.length).toBe(1);

    // Typing in "What does this mean?" adds one live checklist row via addChecklistItem
    const clarifyInput = within(document.getElementById('needs-review-section')!).getByLabelText('What does this mean?');
    await user.type(clarifyInput, 'Complete standard handover checklist');

    await user.click(screen.getByRole('tab', { name: /^Checklist\b/ }));
    const deliverables = screen.getByRole('list', { name: 'Deliverables' });
    expect(within(deliverables).getByDisplayValue('Complete standard handover checklist')).toBeTruthy();
  });

  it('shows field-specific Missing wording and supports Point to it without changing review findings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByLabelText('Client request'));
    await user.paste('Build a website. Pocket limit is forty grand.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    await user.click(screen.getByRole('tab', { name: /Findings/i }));

    const budgetGroup = document.getElementById('decision-budget')!;
    expect(within(budgetGroup).getByText('No budget found in the request')).toBeTruthy();

    // Click Point to it -> select text in original request -> Use selected text
    await user.click(within(budgetGroup).getByRole('button', { name: 'Point to it' }));
    const proofText = document.querySelector('#proof-ledger .proof-text')!;
    const textNode = [...proofText.childNodes]
      .flatMap((n) => (n.nodeType === Node.TEXT_NODE ? [n] : [...n.childNodes]))
      .find((n) => n.textContent?.includes('forty grand'))!;
    const range = document.createRange();
    const idx = textNode.textContent!.indexOf('forty grand');
    range.setStart(textNode, idx);
    range.setEnd(textNode, idx + 'forty grand'.length);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent(document, new Event('selectionchange'));

    const useBtn = screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement;
    expect(useBtn.disabled).toBe(false);
    await user.click(useBtn);

    // Draft Budget field now holds "forty grand" and is marked Edited by you
    const budgetInput = (await screen.findByLabelText('Budget', { exact: true }, { timeout: 5000 })) as HTMLTextAreaElement;
    expect(budgetInput.value).toBe('forty grand');
    expect(screen.getByText('Edited by you')).toBeTruthy();

    // Findings stays unchanged (Budget is still Missing in review.findings)
    await user.click(screen.getByRole('tab', { name: /Findings/i }));
    expect(within(document.getElementById('decision-budget')!).getByText('No budget found in the request')).toBeTruthy();
  }, 15_000);

  it('keeps a Point to it text selection intact when the deferred ledger focus frame fires after selection', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByLabelText('Client request'));
    await user.paste('Build a website. Pocket limit is forty grand.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    await user.click(screen.getByRole('tab', { name: /Findings/i }));

    const budgetGroup = document.getElementById('decision-budget')!;
    // Click synchronously so handlePointToIt's 16ms rAF is still pending when text is selected.
    fireEvent.click(within(budgetGroup).getByRole('button', { name: 'Point to it' }));

    const proofText = document.querySelector('#proof-ledger .proof-text')!;
    const textNode = [...proofText.childNodes]
      .flatMap((n) => (n.nodeType === Node.TEXT_NODE ? [n] : [...n.childNodes]))
      .find((n) => n.textContent?.includes('forty grand'))!;
    const range = document.createRange();
    const idx = textNode.textContent!.indexOf('forty grand');
    range.setStart(textNode, idx);
    range.setEnd(textNode, idx + 'forty grand'.length);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent(document, new Event('selectionchange'));

    // Wait past jsdom's 16ms requestAnimationFrame and its async selectionchange tick.
    await new Promise((resolve) => window.setTimeout(resolve, 40));

    const useBtn = screen.getByRole('button', { name: 'Use selected text' }) as HTMLButtonElement;
    expect(useBtn.disabled).toBe(false);
    await user.click(useBtn);

    const budgetInput = (await screen.findByLabelText('Budget', { exact: true }, { timeout: 5000 })) as HTMLTextAreaElement;
    expect(budgetInput.value).toBe('forty grand');
  }, 15_000);

  it('mutes reference context clauses with tooltip, excludes Website from film checklist, and guards missing clauses', async () => {
    const user = userEvent.setup();
    const filmReq = 'Deliver a 75-second film with captions in 1080p. The existing website is for reference only.';
    render(<App />);

    await user.click(screen.getByLabelText('Client request'));
    await user.paste(filmReq);
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);

    const ctxSpan = document.querySelector('#proof-ledger .ledger-context');
    expect(ctxSpan).toBeTruthy();
    expect(ctxSpan?.textContent).toContain('The existing website is for reference only');
    expect(ctxSpan?.getAttribute('title')).toBe('Mentioned as reference or current state, not scope');

    await user.click(screen.getByRole('tab', { name: /^Checklist\b/ }));
    const deliverables = screen.getByRole('list', { name: 'Deliverables' });
    expect(within(deliverables).queryByDisplayValue(/^Website$/i)).toBeNull();
    expect(within(deliverables).getByDisplayValue(/75-second film/i)).toBeTruthy();

    // Guard: ProofLedger renders cleanly when Review.clauses is undefined (old session)
    cleanup();
    const legacyReview = { ...analyze(filmReq), clauses: undefined };
    render(
      <ProofLedger
        review={legacyReview}
        selectedFindingId={null}
        returnToFindingId={null}
        onSelectFinding={() => {}}
        onBackToFinding={() => {}}
      />,
    );
    expect(document.querySelector('#proof-ledger .proof-text')?.textContent).toBe(filmReq);
    expect(document.querySelector('#proof-ledger .ledger-context')).toBeNull();
  });

  it('suppresses duplicate card-level status badge in single-finding decision groups while keeping screen-reader status and multi-finding badges', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByLabelText('Client request'));
    await user.paste('Build a website with a contact form and a blog. Budget is ₹30,000.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    await user.click(screen.getByRole('tab', { name: /Findings/i }));

    // Single-finding group (#decision-deliverable): header has status-badge, card suppresses duplicate visual chip but keeps visually-hidden status
    const delivGroup = document.getElementById('decision-deliverable')!;
    expect(delivGroup.querySelectorAll('.decision-group__head .status-badge').length).toBe(1);
    expect(delivGroup.querySelectorAll('.finding-row .status-badge').length).toBe(0);
    expect(delivGroup.querySelector('.finding-row .visually-hidden')?.textContent).toMatch(/Confirmed/i);

    // Multi-finding group (#decision-features: Contact form + Blog): each card keeps its own status-badge
    const featGroup = document.getElementById('decision-features')!;
    expect(featGroup.querySelectorAll('.finding-row').length).toBeGreaterThanOrEqual(2);
    expect(featGroup.querySelectorAll('.finding-row .status-badge').length).toBe(
      featGroup.querySelectorAll('.finding-row').length,
    );

    // Interactive transition: Confirm an unclear single-finding group and Undo it; single-card badge stays suppressed when header and card statuses match
    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.clear(screen.getByLabelText('Client request'));
    await user.paste('Build a website. Maybe add a blog later.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await openEditor(user);
    await user.click(screen.getByRole('tab', { name: /Findings/i }));

    const singleFeat = document.getElementById('decision-features')!;
    expect(singleFeat.querySelectorAll('.finding-row .status-badge').length).toBe(0);
    expect(singleFeat.querySelector('.finding-row .visually-hidden')?.textContent).toMatch(/Unclear/i);

    await user.click(within(singleFeat).getByRole('button', { name: 'Confirm' }));
    expect(singleFeat.querySelectorAll('.finding-row .status-badge').length).toBe(0);
    expect(singleFeat.querySelector('.finding-row .visually-hidden')?.textContent).toMatch(/Confirmed/i);
    expect(within(singleFeat).getByText('Confirmed by you')).toBeTruthy();

    await user.click(within(singleFeat).getByRole('button', { name: 'Undo confirm' }));
    expect(singleFeat.querySelectorAll('.finding-row .status-badge').length).toBe(0);
    expect(singleFeat.querySelector('.finding-row .visually-hidden')?.textContent).toMatch(/Unclear/i);
  });
});
