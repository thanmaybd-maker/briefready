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
});

describe('BriefPanel component', () => {
  it('renders To be confirmed for open fields, shows Edited by you on edit, and supports Reset', async () => {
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

    const deadlineInput = screen.getByLabelText('Deadline') as HTMLTextAreaElement;
    expect(deadlineInput.placeholder).toBe(TO_BE_CONFIRMED);
    expect(deadlineInput.value).toBe('');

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
  it('handles blank error, unrecognised request, and confirming an unclear finding', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByRole('alert').textContent).toContain('Paste a client request');

    const composer = screen.getByLabelText('Client request') as HTMLTextAreaElement;
    await user.type(composer, 'Hello, hope you are doing well today.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByText(/did not recognise project details/i)).toBeTruthy();

    await user.clear(composer);
    await user.type(composer, 'Build a website. Maybe add a blog later.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    expect(screen.getByRole('heading', { name: /1 of 12 decisions settled/i })).toBeTruthy();

    const confirmButtons = screen.getAllByRole('button', { name: 'Confirm' });
    await user.click(confirmButtons[0]!);
    expect(screen.getByText('Confirmed by you')).toBeTruthy();
  });
});
