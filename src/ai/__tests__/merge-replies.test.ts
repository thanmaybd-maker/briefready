/** Critic review C3 (11 Dec): the AI merge must keep merged client replies, or their quotes fail grounding. */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../engine/index';
import { createDraft, recordSentQuestions } from '../../engine/draft';
import { analyzeReply, applyReply } from '../../engine/reply';
import { mergeNeuralIntoReview } from '../merge';
import type { NeuralBundle } from '../types';

const NOW = new Date('2026-12-11T12:00:00+05:30');
const empty = (): NeuralBundle => ({ routes: [], demotions: [], exclusions: [], rescues: [], conflicts: [], extractions: [], timingsMs: { router: 0, nli: 0, qa: 0, total: 0 }, memoryProfile: 'compact' });

describe('on-device AI after a reply merge', () => {
  it('re-running the AI merge on a review with a merged reply keeps the reply and its quotes', () => {
    const request = 'Website for our dairy with a product list. Budget not decided yet.';
    const review = analyze(request, { now: NOW });
    const draft = recordSentQuestions(createDraft(review));
    const conv = { request, replies: [] };
    const a = analyzeReply(conv, review, draft, 'Budget is 30k. Please add a contact form.', { now: NOW });
    const out = applyReply(conv, review, draft, a, a.changes.filter((c) => c.defaultAccept).map((c) => c.id));
    expect(out.review.replies?.length).toBe(1);
    const merged = mergeNeuralIntoReview(out.review, empty());
    expect(merged.replies?.length).toBe(1);
    expect(merged.grounding.matched).toBe(merged.grounding.checked);
  });
});
