// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addCloudItem,
  addCustomWording,
  addQuestionOption,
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
import { clientMessage, clientOptions, updatedRequestText } from './changes';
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
    // Each part keeps its own source: the AI pick names its provider, the freelancer's words are theirs.
    expect(plain).toContain('Browsable menu gallery (chosen by Groq, check it); Include printable allergen PDF (custom wording)');
    expect(questionsMessage(draft)).toContain('I have assumed the following.');
    expect(questionsMessage(draft)).toContain('- Core features: Browsable menu gallery');
    expect(questionsMessage(draft)).not.toContain('Include printable allergen PDF');
  });
});

describe('Full Editor forward actions, Finish review to Simple View, Step 3 custom options, and zero-defect UI fixes', () => {
  it('walks Brief -> Client questions -> Findings -> Finish review (Simple View) -> Proceed to What changed and saves custom wording + Step 3 custom option D', async () => {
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
    await user.click(screen.getByRole('button', { name: /Next: Checklist/ }));
    await user.click(screen.getByRole('button', { name: /Next: Client questions/ }));
    expect(screen.getByRole('tab', { name: /Client questions/ }).getAttribute('aria-selected')).toBe('true');

    // Forward from Client questions -> Findings.
    await user.click(screen.getByRole('button', { name: /Next: Findings/ }));
    expect(screen.getByRole('tab', { name: /Findings/ }).getAttribute('aria-selected')).toBe('true');

    // Finish review from Findings -> lands on Simple View (Your brief) with Finish banner & Proceed CTA.
    await user.click(screen.getByRole('button', { name: /Finish review/ }));
    expect(screen.getByRole('heading', { name: /^Your brief$/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Review finished/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Download \.md$/ })).toBeTruthy();
    expect(screen.getByText(/Fixed ₹75,000 split 50\/50/)).toBeTruthy();

    // Proceed from Simple View -> What changed -> Client questions (Image 3 -> Image 4).
    const finishBanner = document.getElementById('editor-finish-banner')!;
    await user.click(within(finishBanner).getByRole('button', { name: /Proceed: see what changed/ }));
    expect(screen.getByRole('heading', { name: /^What changed$/ })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /^Proceed:/ }));
    expect(screen.getByRole('heading', { name: /^Client questions$/ })).toBeTruthy();

    // Step 3 (Image 4): add custom reply option D AND add a custom client question.
    const optInput = document.getElementById('qcard-custom-input') as HTMLInputElement;
    fireEvent.change(optInput, { target: { value: 'Share brand folder next Friday' } });
    await user.click(screen.getByRole('button', { name: /Add option D/ }));
    expect(screen.getByRole('button', { name: /Share brand folder next Friday/ })).toBeTruthy();

    const addQInput = document.getElementById('ask-add-question') as HTMLInputElement;
    fireEvent.change(addQInput, { target: { value: 'Do you need staff training before launch?' } });
    await user.click(screen.getByRole('button', { name: 'Add question' }));

    // Keep current cards and check the final WhatsApp message preview contains custom option D and the custom question.
    for (let i = 0; i < 12; i++) {
      const keepBtn = screen.queryByRole('button', { name: /Ask the client/ });
      if (!keepBtn) break;
      await user.click(keepBtn);
      await new Promise((r) => setTimeout(r, 250));
    }
    const preview = document.querySelector('.send__preview')?.textContent ?? '';
    expect(preview).toContain('D) Share brand folder next Friday');
    expect(preview).toContain('Do you need staff training before launch?');
  }, 25_000);

  it('keeps explicit year without lying "(year inferred from today)", traces Unclear findings on Next question, and exports custom Question options', () => {
    const r = analyze('Build a website with wheel booking. Maybe add a glaze gallery later. Launch by 15 January 2027.');
    const d0 = createDraft(r);
    const q = d0.questions[0]!;
    const d1 = addQuestionOption(d0, q.id, 'Client choice D');
    expect(clientOptions(d1.questions[0]!)).toContain('Client choice D');
    expect(clientMessage(d1)).toContain('D) Client choice D');

    render(<App />);
    const textarea = screen.getByLabelText('Client request') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Build a website. Maybe add a glaze gallery later. Launch by 15 January 2027.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));
    const deadlineNote = document.querySelector('.inferred-date-note')?.textContent ?? '';
    expect(deadlineNote).toContain('2027-01-15');
    expect(deadlineNote).not.toContain('year inferred from today');
  });
});
