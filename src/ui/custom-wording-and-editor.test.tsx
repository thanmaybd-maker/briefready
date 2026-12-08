// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addCloudItem,
  addCustomWording,
  analyze,
  briefMarkdown,
  briefPlainText,
  briefPrompt,
  createDraft,
  DECISIONS,
  questionsMessage,
  rebaseDraft,
  reviewPackMarkdown,
} from '../engine';
import { App } from './App';
import { clientMessage, updatedRequestText } from './changes';
import { fieldPresets } from './guide';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('separate custom wording and presets across all 12 brief fields', () => {
  it('provides exclusion-safe presets and separate custom wording on all 12 actual field keys without duplicating categories', () => {
    expect(DECISIONS).toHaveLength(12);
    const request = 'Build a website for our pottery studio. No blog. No online payments.';
    const review = analyze(request);
    let draft = createDraft(review);

    for (const d of DECISIONS) {
      const presets = fieldPresets(d.key, request, 'No blog. No online payments.');
      expect(presets.length, `presets for ${d.key}`).toBeGreaterThan(0);
      if (d.key !== 'exclusions') {
        for (const p of presets) {
          expect(p).not.toMatch(/\bblog\b/i);
          expect(p).not.toMatch(/\b(?:stripe|razorpay|paypal|online payments?)\b/i);
        }
      }
      draft = addCustomWording(draft, d.key, `Custom note for ${d.key}`);
    }

    expect(draft.fields).toHaveLength(12);
    const plain = briefPlainText(draft, review);
    const md = briefMarkdown(draft, review);
    const prompt = briefPrompt(draft, review);
    const pack = reviewPackMarkdown(draft, review);
    const upd = updatedRequestText(draft, review);

    for (const d of DECISIONS) {
      const f = draft.fields.find((x) => x.key === d.key)!;
      expect(f.customWording).toBe(`Custom note for ${d.key}`);
      expect(f.value).toContain(`Custom note for ${d.key}`);
      expect(plain).toContain(`Custom note for ${d.key}`);
      expect(md).toContain(`Custom note for ${d.key}`);
      expect(pack).toContain(`Custom note for ${d.key}`);
      expect(upd).toContain(`Custom note for ${d.key}`);
      if (d.key !== 'deliverable') {
        expect(prompt).toContain(`Custom note for ${d.key}`);
      }
    }

    // Custom manual wording is NOT treated as an AI assumption in client messages.
    expect(questionsMessage(draft)).not.toContain('I have assumed the following');
    expect(clientMessage(draft)).not.toContain('I have assumed the following');

    // Survives rebaseDraft cleanly.
    const rebased = rebaseDraft(draft, review);
    for (const d of DECISIONS) {
      expect(rebased.fields.find((x) => x.key === d.key)?.customWording).toBe(`Custom note for ${d.key}`);
    }
  });

  it('distinguishes manual custom wording from existing AI provenance and preserves both on export', () => {
    const request = 'Build a website for our bakery.';
    const review = analyze(request);
    let draft = createDraft(review);
    draft = addCloudItem(draft, 'features', 'Browsable menu gallery', 'Groq');
    draft = addCustomWording(draft, 'features', 'Include printable allergen PDF');

    const field = draft.fields.find((f) => f.key === 'features')!;
    expect(field.decidedByAi).toBe(true);
    expect(field.decidedBy).toBe('Groq');
    expect(field.customWording).toBe('Include printable allergen PDF');
    expect(field.value).toContain('Browsable menu gallery');
    expect(field.value).toContain('Include printable allergen PDF');

    const plain = briefPlainText(draft, review);
    expect(plain).toContain('Browsable menu gallery; Include printable allergen PDF (chosen by AI + custom wording, check it)');
    expect(questionsMessage(draft)).toContain('I have assumed the following.');
    expect(questionsMessage(draft)).toContain('- Core features: Browsable menu gallery');
    expect(questionsMessage(draft)).not.toContain('Include printable allergen PDF');
  });
});

describe('Full Editor forward actions, Finish review, and separate custom wording UI', () => {
  it('walks Brief -> Client questions -> Findings -> Finish review (opening exports and details) and saves separate custom wording', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText('Client request'), 'Build a website for our pottery studio. Launch by 12 March.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await user.click(screen.getByRole('button', { name: 'Open full editor' }));

    // Open an open field (Budget) to reveal presets and separate custom wording entry.
    await user.click(screen.getByRole('button', { name: 'Edit Budget' }));
    const customInput = screen.getByLabelText('Custom wording for Budget');
    await user.type(customInput, 'Fixed ₹75,000 split 50/50');
    const budgetField = customInput.closest('.brief-field') as HTMLElement;
    await user.click(within(budgetField).getByRole('button', { name: 'Add custom wording' }));

    expect((screen.getByLabelText('Budget') as HTMLTextAreaElement).value).toBe('Fixed ₹75,000 split 50/50');
    expect(within(budgetField).getByText('Custom wording')).toBeTruthy();

    // Forward from Brief -> Client questions.
    await user.click(screen.getByRole('button', { name: /Next: Client questions/ }));
    expect(screen.getByRole('tab', { name: /Client questions/ }).getAttribute('aria-selected')).toBe('true');

    // Forward from Client questions -> Findings.
    await user.click(screen.getByRole('button', { name: /Next: Findings/ }));
    expect(screen.getByRole('tab', { name: /Findings/ }).getAttribute('aria-selected')).toBe('true');

    // Finish review from Findings -> opens final details & additional exports on Brief tab.
    await user.click(screen.getByRole('button', { name: /Finish review/ }));
    expect(screen.getByRole('tab', { name: /Brief and checklist/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: /Review complete/ })).toBeTruthy();

    const moreExports = document.getElementById('more-exports-disclosure') as HTMLDetailsElement;
    const reviewDetails = document.getElementById('review-details') as HTMLDetailsElement;
    expect(moreExports.open).toBe(true);
    expect(reviewDetails.open).toBe(true);
    expect(within(moreExports).getByRole('button', { name: /Download \.md/ })).toBeTruthy();
    expect(within(moreExports).getByRole('button', { name: /Copy as AI prompt/ })).toBeTruthy();

    // Custom wording persisted across the entire editor workflow.
    expect((screen.getByLabelText('Budget') as HTMLTextAreaElement).value).toBe('Fixed ₹75,000 split 50/50');
  });
});
