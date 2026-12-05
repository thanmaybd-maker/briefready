// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, TO_BE_CONFIRMED } from '../engine';
import { App } from './App';
import { BriefPanel } from './BriefPanel';
import { ExportBar } from './ExportBar';
import { ProofLedger } from './ProofLedger';

afterEach(() => {
  cleanup();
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
        onToggleChecklist={() => {}}
        onEditChecklist={() => {}}
        onAddChecklist={() => {}}
        onRemoveChecklist={() => {}}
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
        onToggleChecklist={() => {}}
        onEditChecklist={() => {}}
        onAddChecklist={() => {}}
        onRemoveChecklist={() => {}}
      />,
    );

    expect(screen.getByText('Edited by you')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onReset).toHaveBeenCalledWith('deadline');

    // When field resets back to Still open, focus returns to the Edit Deadline button
    rerender(
      <BriefPanel
        draft={draft}
        review={review}
        onEditField={onEdit}
        onResetField={onReset}
        onToggleChecklist={() => {}}
        onEditChecklist={() => {}}
        onAddChecklist={() => {}}
        onRemoveChecklist={() => {}}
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
      <ExportBar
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
      <ExportBar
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

describe('App integration', () => {
  it('handles blank error, ARIA tabs, ledger click-to-trace into Findings, and confirming an unclear finding', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByRole('alert').textContent).toContain('Paste a client request');

    const composer = screen.getByLabelText('Client request') as HTMLTextAreaElement;
    await user.type(composer, 'Hello, hope you are doing well today.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByText(/did not recognise project details/i)).toBeTruthy();

    // Semantic decision list: <ul><li><button>, zero button[role="listitem"], Copy brief present, and no checkboxes on exclusions
    expect(document.querySelectorAll('button[role="listitem"]').length).toBe(0);
    expect(document.querySelectorAll('ul.decision-list > li > button.decision-row').length).toBe(12);
    expect(screen.getByRole('button', { name: 'Copy brief' })).toBeTruthy();

    // Open Request editor to enter next request (Verify exclusion rows have Excluded marker and zero checkboxes)
    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.clear(screen.getByLabelText('Client request'));
    await user.type(screen.getByLabelText('Client request'), 'Build a website. No online payments.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(document.querySelectorAll('#checklist-section input[type="checkbox"]').length).toBe(1);

    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.clear(screen.getByLabelText('Client request'));
    await user.type(screen.getByLabelText('Client request'), 'Build a website. Maybe add a blog later.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(document.getElementById('review-details')?.textContent).toMatch(/1\s+of 12 decisions settled/i);
    expect(screen.getByRole('heading', { name: 'Next client question' })).toBeTruthy();

    // Keyboard tab navigation: Brief -> Questions -> Findings
    const briefTab = screen.getByRole('tab', { name: 'Brief and checklist' });
    const questionsTab = screen.getByRole('tab', { name: /Client questions/i });
    const findingsTab = screen.getByRole('tab', { name: /Findings/i });
    expect(briefTab.getAttribute('aria-selected')).toBe('true');

    briefTab.focus();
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
    expect(screen.getByRole('button', { name: /blog later/i })).toBeTruthy();

    // Sample switching with edits prompts confirmation
    await user.click(screen.getAllByRole('button', { name: 'Edit request' })[0]!);
    await user.selectOptions(screen.getByLabelText('Sample request'), 'conflict');
    expect(screen.getByText(/Replace your current draft edits/i)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Yes, load sample' }));

    // Conflict decision (#decision-deadline) exposes "Resolve in brief" rather than "Confirm"
    await user.click(findingsTab);
    const deadlineGroup = document.getElementById('decision-deadline')!;
    expect(within(deadlineGroup).queryByRole('button', { name: 'Confirm' })).toBeNull();
    expect(within(deadlineGroup).getByRole('button', { name: 'Resolve in brief' })).toBeTruthy();
  });
});
