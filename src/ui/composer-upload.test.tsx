// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from './Composer';

function renderComposer(onChangeText = vi.fn()) {
  return {
    onChangeText,
    ...render(
      <Composer
        composerText=""
        hasReview={false}
        isStale={false}
        hasEdits={false}
        blankError={null}
        tooLongError={null}
        confirmingClear={false}
        pendingSampleText={null}
        onChangeText={onChangeText}
        onReview={vi.fn()}
        onReviewTruncated={vi.fn()}
        onLoadSample={vi.fn()}
        onRequestLoadSample={vi.fn()}
        onCancelLoadSample={vi.fn()}
        onConfirmLoadSample={vi.fn()}
        onRequestClear={vi.fn()}
        onCancelClear={vi.fn()}
        onConfirmClear={vi.fn()}
        onManualCopyText={vi.fn()}
      />,
    ),
  };
}

afterEach(() => {
  cleanup();
});

describe('Optional B14 — WhatsApp _chat.txt import & drag-drop in Composer', () => {
  it('loads a WhatsApp .txt chat export via the file input and announces Loaded filename', async () => {
    const user = userEvent.setup();
    const { onChangeText } = renderComposer();
    const chatBody =
      '[12/12/26, 9:41 am] Priya: Need a 4-page website for our homestay in Coorg.\nBudget around 30k.';
    const file = new File([chatBody], '_chat.txt', { type: 'text/plain' });

    const input = screen.getByLabelText(/Import text chat file/i) as HTMLInputElement;
    await user.upload(input, file);

    expect(onChangeText).toHaveBeenCalledWith(chatBody);
    expect(await screen.findByText(/Loaded _chat\.txt/i)).toBeTruthy();
  });

  it('supports drag-and-drop of a plain text file onto the composer', async () => {
    const { onChangeText } = renderComposer();
    const composer = screen.getByLabelText('Request composer');
    const content = 'Build a website with booking calendar. Launch on 20 March.';
    const file = new File([content], 'client-email.eml', { type: 'text/plain' });

    fireEvent.drop(composer, { dataTransfer: { files: [file] } });

    await vi.waitFor(() => expect(onChangeText).toHaveBeenCalledWith(content));
    expect(screen.getByText(/Loaded client-email\.eml/i)).toBeTruthy();
  });

  it('rejects binary or empty files with an accessible alert and does not overwrite composer text', async () => {
    const user = userEvent.setup();
    const { onChangeText } = renderComposer();
    const input = screen.getByLabelText(/Import text chat file/i) as HTMLInputElement;
    const composer = screen.getByLabelText('Request composer');

    const emptyTxt = new File(['   \n\t  '], 'empty.txt', { type: 'text/plain' });
    await user.upload(input, emptyTxt);
    expect((await screen.findByRole('alert')).textContent).toMatch(/empty/i);
    expect(onChangeText).not.toHaveBeenCalled();

    const png = new File(['PNGDATA'], 'photo.png', { type: 'image/png' });
    fireEvent.drop(composer, { dataTransfer: { files: [png] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/plain text file/i);
    expect(onChangeText).not.toHaveBeenCalled();
  });
});
