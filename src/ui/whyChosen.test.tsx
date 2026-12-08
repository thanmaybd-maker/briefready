// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { addQuestion, addQuestionOption, analyze, createDraft } from '../engine';
import { clientOptions } from './changes';
import { ExportIconCluster } from './ExportIcons';
import { GuidedReview } from './GuidedReview';
import { explainDecisionChoice, summarizeEngineStack } from './whyChosen';

function ReviewStepsApp() {
  const review = analyze('Build a modern website quickly');
  const draft = createDraft(review);
  return (
    <GuidedReview
      view="review"
      review={review}
      draft={draft}
      guide={null}
      reviewSeq={1}
      dispatch={() => {}}
      localAi={{ phase: 'idle', progress: null, settledFor: null }}
      settled={true}
      onEditRequest={() => {}}
    />
  );
}

afterEach(() => cleanup());

describe('whyChosen rationale and 3-model stack proof', () => {
  it('explains confirmed verbatim quotes with character offsets and AI picks with MiniLM/DeBERTa-v3/RoBERTa + exclusions', () => {
    const req = 'Build a modern website quickly. No blog or shop.';
    const review = analyze(req);
    let draft = createDraft(review);

    const delivField = draft.fields.find((f) => f.key === 'deliverable')!;
    const delivWhy = explainDecisionChoice('deliverable', delivField, review);
    expect(delivWhy).toContain('website');
    expect(delivWhy).toMatch(/chars \d+–\d+/);
    expect(delivWhy).toContain('DeBERTa-v3');

    draft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'deadline'
          ? { ...f, value: 'Within 2–3 weeks of design approval', decidedByAi: true, decidedBy: 'Gemini' }
          : f,
      ),
    };
    const deadlineField = draft.fields.find((f) => f.key === 'deadline')!;
    const aiWhy = explainDecisionChoice('deadline', deadlineField, review);
    expect(aiWhy).toContain('quickly');
    expect(aiWhy).toContain('MiniLM');
    expect(aiWhy).toContain('DeBERTa-v3');
    expect(aiWhy).toContain('RoBERTa-SQuAD2');
    expect(aiWhy).toContain('Gemini');
    expect(aiWhy).toContain('client-exclusion');
    // Never echo ruled-out words like "blog" inside non-exclusion field explanations.
    expect(aiWhy.toLowerCase()).not.toContain('blog');

    const stack = summarizeEngineStack(review, {
      local: { state: 'checking', report: null, progress: { stage: 'nli', pct: 48, status: 'Loading' } },
      cloud: { state: 'checking', result: null },
      chrome: false,
    });
    expect(stack.localStatusText).toContain('48%');
    expect(stack.confirmedCount).toBe(2);
    expect(stack.exclusionCount).toBeGreaterThanOrEqual(1);
  });

  it('keeps user-added custom questions (decision: null) free of unrelated features presets', () => {
    const review = analyze('Build a website. Launch by 12 March.');
    let draft = createDraft(review);
    draft = addQuestion(draft, 'Do you have brand colours ready?');
    const customQ = draft.questions[draft.questions.length - 1]!;
    expect(customQ.decision).toBeNull();
    expect(clientOptions(customQ)).toEqual([]);

    draft = addQuestionOption(draft, customQ.id, 'Yes, sharing today');
    const updatedQ = draft.questions.find((q) => q.id === customQ.id)!;
    expect(clientOptions(updatedQ)).toEqual(['Yes, sharing today']);
  });

  it('renders decorative destination icons cleanly without altering button accessible names and has zero undefined CSS tokens', () => {
    render(
      <div>
        <button type="button">
          <span>Copy message for the client</span>
          <ExportIconCluster kind="client" />
        </button>
        <button type="button">
          <span>Copy brief</span>
          <ExportIconCluster kind="brief" />
        </button>
        <button type="button">
          <span>Copy as AI prompt</span>
          <ExportIconCluster kind="prompt" />
        </button>
        <ReviewStepsApp />
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Copy message for the client' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Copy brief' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Copy as AI prompt' })).toHaveLength(2);
    expect(document.querySelectorAll('.btn-dest-icons[aria-hidden="true"]').length).toBeGreaterThanOrEqual(5);

    const proofSummary = screen.getByText(/Built by BriefReady’s 3-model on-device stack/i);
    expect(proofSummary).toBeTruthy();
    fireEvent.click(proofSummary);
    expect(screen.getByText(/all-MiniLM-L6-v2/)).toBeTruthy();
    expect(screen.getByText(/nli-deberta-v3-xsmall/)).toBeTruthy();
    expect(screen.getByText(/roberta-base-squad2/)).toBeTruthy();

    const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    const appCss = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const defs = new Set([...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    for (const m of appCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)) defs.add(m[1]);
    const undefinedVars = [...appCss.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]!).filter((v) => !defs.has(v));
    expect(undefinedVars).toEqual([]);
  });
});
