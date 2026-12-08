// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft } from '../engine';
import { ChecklistPanel } from './ChecklistPanel';

afterEach(cleanup);

/**
 * Checklist items wrap to show every word (a narrow phone row used to cut "People can order cakes on
 * WhatsApp" off mid-word), but each item stays one line of text in the brief and in every export.
 */
describe('checklist items are one line that wraps', () => {
  function renderPanel(request: string) {
    const review = analyze(request);
    const draft = createDraft(review);
    const onEdit = vi.fn();
    render(
      <ChecklistPanel
        draft={draft}
        review={review}
        onToggleChecklist={() => {}}
        onEditChecklist={onEdit}
        onAddChecklist={() => {}}
        onRemoveChecklist={() => {}}
      />,
    );
    return { draft, onEdit };
  }

  it('shows each item in a box that can wrap, named for screen readers by its words', () => {
    renderPanel('Build a website so people can order cakes on WhatsApp. No online payments.');
    const item = screen.getByRole('textbox', { name: /^Edit deliverable: .*order cakes on WhatsApp/i });
    expect(item.tagName).toBe('TEXTAREA');
    expect(item.getAttribute('rows')).toBe('1');
    const exclusion = screen.getByRole('textbox', { name: 'Edit exclusion: Online payments' });
    expect(exclusion.tagName).toBe('TEXTAREA');
  });

  it('Enter adds no line break, and pasted line breaks become single spaces', () => {
    const { draft, onEdit } = renderPanel('Build a website with a contact form.');
    const item = screen.getByRole('textbox', { name: /^Edit deliverable: Website/ });
    const id = draft.checklist.find((c) => c.text === 'Website')!.id;

    const enter = fireEvent.keyDown(item, { key: 'Enter' });
    expect(enter).toBe(false); // default prevented: no newline is typed

    fireEvent.change(item, { target: { value: 'Website\nwith a booking page \r\n  and a map' } });
    expect(onEdit).toHaveBeenLastCalledWith(id, 'Website with a booking page and a map');
  });

  it('an edited exclusion keeps its "Not included:" prefix and stays on one line', () => {
    const { draft, onEdit } = renderPanel('Build a website. No online payments.');
    const exclusion = screen.getByRole('textbox', { name: 'Edit exclusion: Online payments' });
    const id = draft.checklist.find((c) => c.kind === 'exclusion')!.id;
    fireEvent.change(exclusion, { target: { value: 'Online payments\nor deposits' } });
    expect(onEdit).toHaveBeenLastCalledWith(id, 'Not included: Online payments or deposits');
  });
});
