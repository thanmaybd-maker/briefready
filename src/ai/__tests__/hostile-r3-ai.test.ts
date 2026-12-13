import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, applyReply, analyzeReply, createDraft } from '../../engine';
import { fetchAdditions, resetCloudAvailability } from '../cloud';
import { mergeNeuralIntoReview } from '../merge';
import type { NeuralBundle } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetCloudAvailability();
});

const EMPTY_BUNDLE: NeuralBundle = {
  routes: [],
  demotions: [],
  exclusions: [],
  rescues: [],
  conflicts: [],
  dependencies: [],
  extractions: [],
  timingsMs: { router: 1, nli: 1, qa: 0, total: 2 },
  memoryProfile: 'compact',
};

describe('Phase 8A — Hostile AI P0/P1 regression gates', () => {
  it('A-P0-2: reply-* findings overlapping request clause offsets never get demoted or throw AI safety violation', () => {
    const req = 'Maybe build a bakery website with a gallery.';
    const baseReview = analyze(req);
    const baseDraft = createDraft(baseReview);
    const replyText = 'Launch 15 April 2027 please.';
    const analysis = analyzeReply({ request: req, replies: [] }, baseReview, baseDraft, replyText);
    const acceptIds = analysis.changes.map((c) => c.id);
    const applied = applyReply({ request: req, replies: [] }, baseReview, baseDraft, analysis, acceptIds, {});

    const replyDeadline = applied.review.findings.find(
      (f) => f.label === 'confirmed' && f.spans.some((s) => s.doc === 'reply-1'),
    );
    expect(replyDeadline).toBeDefined();

    // Inject a demotion specifically targeting the reply-1 finding as well as request Clause 0.
    const bundle: NeuralBundle = {
      ...EMPTY_BUNDLE,
      demotions: [
        {
          findingId: replyDeadline!.id,
          suggestedRole: 'tentative',
          score: 0.99,
          hypothesis: 'tentative',
        },
      ],
    };

    expect(() => mergeNeuralIntoReview(applied.review, bundle)).not.toThrow();
    const merged = mergeNeuralIntoReview(applied.review, bundle);
    expect(merged.grounding.ok).toBe(true);
    const stillReply = merged.findings.find((f) => f.id === replyDeadline!.id)!;
    expect(stillReply.label).toBe('confirmed');
    expect(stillReply.source).not.toBe('ai');
  });

  it('A-P1-10: fetchAdditions enforces quoteVerdict and drops speaker labels, hedges, questions, and old-site context', async () => {
    const req = 'Sarah Chen: Build a website. Maybe add a blog. Do you also do SEO? Our old site had a gallery.';
    const review = analyze(req);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          provider: 'gemini',
          additions: [
            { quote: 'Sarah Chen:', decision: 'features', item: 'Speaker attribution' },
            { quote: 'Maybe add a blog', decision: 'features', item: 'Blog' },
            { quote: 'Do you also do SEO?', decision: 'features', item: 'SEO setup' },
            { quote: 'Our old site had a gallery', decision: 'features', item: 'Photo gallery' },
          ],
        }),
      }),
    );

    const ac = new AbortController();
    const out = await fetchAdditions(req, '', ac.signal, '/api/refine', { review, draft: createDraft(review) });
    expect(out).toEqual([]);
  });
});
