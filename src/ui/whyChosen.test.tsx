// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { addQuestion, addQuestionOption, analyze, briefPlainText, createDraft } from '../engine';
import { clientOptions } from './changes';
import { CopyGlyph, EmailGlyph, ExportIconCluster, PrintGlyph } from './ExportIcons';
import { GuidedReview } from './GuidedReview';
import { AskPage } from './ReviewSteps';
import { explainDecisionChoice, summarizeEngineStack } from './whyChosen';

function ReviewStepsApp({ finishedReview = false }: { finishedReview?: boolean }) {
  const review = analyze('Build a modern website quickly');
  const draft = createDraft(review);
  return (
    <GuidedReview
      view="review"
      review={review}
      draft={draft}
      guide={null}
      reviewSeq={1}
      finishedReview={finishedReview}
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
    const delivRulesOnly = explainDecisionChoice('deliverable', delivField, review);
    expect(delivRulesOnly).toContain('website');
    expect(delivRulesOnly).toMatch(/chars \d+–\d+/);
    expect(delivRulesOnly).toContain('deterministic grounding rules');
    expect(delivRulesOnly).not.toContain('DeBERTa-v3');

    const delivWithLocal = explainDecisionChoice('deliverable', delivField, review, undefined, true);
    expect(delivWithLocal).toContain('MiniLM');
    expect(delivWithLocal).toContain('DeBERTa-v3');
    expect(delivWithLocal).toContain('RoBERTa-SQuAD2');

    draft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'deadline'
          ? { ...f, value: 'Within 2–3 weeks of design approval', decidedByAi: true, decidedBy: 'Gemini' }
          : f,
      ),
    };
    const geminiField = draft.fields.find((f) => f.key === 'deadline')!;
    const geminiWhy = explainDecisionChoice('deadline', geminiField, review);
    expect(geminiWhy).toContain('quickly');
    expect(geminiWhy).toContain('Gemini');
    expect(geminiWhy).toContain('BriefReady’s rules');
    expect(geminiWhy).toContain('client-exclusion');
    expect(geminiWhy).not.toContain('MiniLM');
    // Never echo ruled-out words like "blog" inside non-exclusion field explanations.
    expect(geminiWhy.toLowerCase()).not.toContain('blog');

    const localAiDraft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'deadline'
          ? { ...f, value: 'Within 2–3 weeks of design approval', decidedByAi: true, decidedBy: 'On-device AI (MiniLM, DeBERTa-v3, RoBERTa-SQuAD2)' }
          : f,
      ),
    };
    const localWhy = explainDecisionChoice('deadline', localAiDraft.fields.find((f) => f.key === 'deadline')!, review);
    expect(localWhy).toContain('MiniLM');
    expect(localWhy).toContain('DeBERTa-v3');
    expect(localWhy).toContain('RoBERTa-SQuAD2');

    const unrecordedLocalDraft = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'deadline'
          ? { ...f, value: 'Within 2–3 weeks of design approval', decidedByAi: true, decidedBy: 'On-device AI' }
          : f,
      ),
    };
    const unrecordedWhy = explainDecisionChoice('deadline', unrecordedLocalDraft.fields.find((f) => f.key === 'deadline')!, review);
    expect(unrecordedWhy).toContain('exact model names not recorded');
    expect(unrecordedWhy).not.toContain('MiniLM');

    const stackChecking = summarizeEngineStack(review, {
      local: { state: 'checking', report: null, progress: { stage: 'nli', pct: 48, status: 'Loading' } },
      cloud: { state: 'checking', result: null },
      chrome: false,
    });
    expect(stackChecking.title).toContain('loading 3 on-device models');
    expect(stackChecking.localStatusText).toContain('48%');
    expect(stackChecking.confirmedCount).toBe(2);
    expect(stackChecking.exclusionCount).toBeGreaterThanOrEqual(1);

    const stackOff = summarizeEngineStack(review, {
      local: { state: 'off', report: null },
      cloud: { state: 'checking', result: null },
      chrome: false,
    });
    expect(stackOff.title).toContain('optional');

    const stackDone = summarizeEngineStack(review, {
      local: {
        state: 'done',
        report: {
          totalMs: 30,
          profile: 'warm',
          checks: [
            { stage: 'router', model: 'MiniLM', state: 'ready', detail: 'ok', ms: 10 },
            { stage: 'nli', model: 'DeBERTa', state: 'ready', detail: 'ok', ms: 10 },
            { stage: 'qa', model: 'RoBERTa', state: 'ready', detail: 'ok', ms: 10 },
          ],
        },
      },
      cloud: { state: 'done', result: { gateway: false, providers: [], unverified: false } },
      chrome: false,
    });
    expect(stackDone.title).toBe('Built by BriefReady’s rules + 3-model on-device stack');
    expect(stackDone.localStatusText).toBe('3/3 on-device ONNX ready');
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

  it('renders decorative destination icons cleanly without altering button accessible names and has zero undefined CSS tokens', async () => {
    const view = render(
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

    expect(screen.getByRole('button', { name: 'Finish review' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Copy brief' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Copy as AI prompt' })).toHaveLength(1);

    view.rerender(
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
        <ReviewStepsApp finishedReview />
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Copy message for the client' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Copy brief' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Copy as AI prompt' })).toHaveLength(2);
    expect(document.querySelectorAll('.btn-dest-icons[aria-hidden="true"]').length).toBeGreaterThanOrEqual(5);
    const brands = Array.from(document.querySelectorAll('svg[data-brand]')).map((el) => el.getAttribute('data-brand'));
    expect(brands).toEqual(expect.arrayContaining(['WhatsApp', 'Gmail', 'Brief', 'ChatGPT', 'Claude', 'Gemini', 'Grok']));
    fireEvent.click(screen.getByRole('button', { name: 'Open in AI' }));
    const grokChoice = screen.getByRole('button', { name: /Open in Grok/i });
    expect(grokChoice.querySelector('svg[data-brand="Grok"][aria-hidden="true"]')).toBeTruthy();
    const { container: genericContainer } = render(<><CopyGlyph /><EmailGlyph /><PrintGlyph /></>);
    expect(genericContainer.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3);

    const proofSummary = screen.getByText(/Built by BriefReady’s/i);
    expect(proofSummary).toBeTruthy();
    fireEvent.click(proofSummary);
    expect(screen.getByText(/all-MiniLM-L6-v2/)).toBeTruthy();
    expect(screen.getByText(/nli-deberta-v3-xsmall/)).toBeTruthy();
    expect(screen.getByText(/roberta-base-squad2/)).toBeTruthy();

    // Verify Step 3 Ready-to-send Copy brief opens a focused manual-copy backup textarea if clipboard rejects
    cleanup();
    const prevClip = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
    try {
      const rev = analyze('Build a modern website quickly');
      const dft = { ...createDraft(rev), questions: [] };
      const ask = render(<AskPage draft={dft} review={rev} dispatch={() => {}} />);
      expect(screen.queryByRole('button', { name: 'Copy brief' })).toBeNull();
      ask.rerender(<AskPage draft={dft} review={rev} dispatch={() => {}} finished />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy brief' }));
      const backupBox = await screen.findByLabelText(/Clipboard access was blocked for brief/i);
      expect((backupBox as HTMLTextAreaElement).value).toBe(briefPlainText(dft, rev));
      expect((backupBox as HTMLTextAreaElement).readOnly).toBe(true);
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: prevClip });
    }

    const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    const appCss = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const defs = new Set([...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    for (const m of appCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)) defs.add(m[1]);
    const undefinedVars = [...appCss.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]!).filter((v) => !defs.has(v));
    expect(undefinedVars).toEqual([]);
  });
});
