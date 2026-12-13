import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, editField, moveChecklistItem } from '../engine';
import {
  checkCloudReadiness,
  fetchAdditions,
  fetchDecisions,
  resetCloudAvailability,
} from './cloud';
import { mergeNeuralIntoReview } from './merge';
import { proposalAllowed } from './proposal-audit';
import { NeuralEnsemblePipeline } from './pipeline';
import { REAL_MODELS } from './__tests__/real-models';
import type { NeuralBundle } from './types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetCloudAvailability();
});

describe('F19 AI pipeline, fallback providers, and failure resilience', () => {
  it.runIf(REAL_MODELS)(
    'exercises real ONNX models (MiniLM router, DeBERTa-v3 NLI, RoBERTa-SQuAD2) cleanly when models are present',
    async () => {
      const req =
        'Build a clinic website. We need a blog in phase 2 and online payments with Razorpay. Customers should not need to log in.';
      const review = analyze(req);
      const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'warm' });
      try {
        const readiness = await pipe.selfTest(review);
        expect(readiness.checks).toHaveLength(3);
        expect(readiness.checks.map((c) => c.stage)).toEqual(['router', 'nli', 'qa']);
        expect(readiness.checks.every((c) => c.state === 'ready')).toBe(true);
        const out = await pipe.enhance(review);
        expect(out.review.grounding.ok).toBe(true);
        expect(out.bundle.memoryProfile).toBe('warm');
        // AI findings can enrich Unclear/assumptions, never invent Confirmed commitments.
        for (const f of out.review.findings.filter((x) => x.source === 'ai')) {
          expect(f.label).not.toBe('confirmed');
        }
      } finally {
        await pipe.dispose();
      }
    },
    45_000,
  );

  it('degrades gracefully when only a partial bundle is produced or model loading fails', async () => {
    const review = analyze('Need a bakery site with contact form. Launch next month.');
    const partialBundle: NeuralBundle = {
      routes: [],
      demotions: [],
      exclusions: [],
      rescues: [],
      conflicts: [],
      dependencies: [],
      extractions: [],
      timingsMs: { router: 5, nli: 0, qa: 0, total: 5 },
      memoryProfile: 'compact',
    };
    const merged = mergeNeuralIntoReview(review, partialBundle);
    expect(merged.grounding.ok).toBe(true);
    expect(merged.brief.find((b) => b.key === 'deliverable')?.value).toBe('Website');

    // verifyProposals handles invalid/unloaded pipeline stages safely without mutating the review.
    const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'compact' });
    try {
      expect(await pipe.verifyProposals([])).toBeNull();
      expect(await pipe.verifyProposals([{ premise: 'Need a site', hypothesis: 'Need a site' }])).toBeNull();
    } finally {
      await pipe.dispose();
    }
  });

  it('reports mixed cloud provider states (Gemini ready, Groq timeout, OpenRouter model, Cloudflare error), 429, invalid JSON, and recovery', async () => {
    const fetchMock = vi
      .fn()
      // 1. Mixed readiness across all 5 gateway slots
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          available: true,
          checks: [
            { name: 'gemini', model: 'gemini-2.5-flash-lite', state: 'ready', ms: 120 },
            { name: 'gemini-fallback', model: 'gemini-2.5-flash', state: 'ready', ms: 190 },
            { name: 'groq', model: 'llama-3.3-70b', state: 'timeout' },
            { name: 'openrouter', model: 'free', state: 'model' },
            { name: 'cloudflare', model: '@cf/meta/llama', state: 'error' },
          ],
        }),
      })
      // 2. HTTP 429 rate-limited probe
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      // 3. Invalid model output (malformed provider list)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ checks: [{ name: 'gemini', state: 'totally-invalid' }] }),
      })
      // 4. Gateway timeout / network error (offline)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      // 5. Recovery with all providers ready
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          available: true,
          checks: [
            { name: 'gemini', state: 'ready' },
            { name: 'gemini-fallback', state: 'ready' },
            { name: 'groq', state: 'ready' },
            { name: 'openrouter', state: 'ready' },
            { name: 'cloudflare', state: 'ready' },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const mixed = await checkCloudReadiness('/api/refine');
    expect(mixed.providers.map((p) => [p.name, p.state])).toEqual([
      ['gemini', 'ready'],
      ['gemini-fallback', 'ready'],
      ['groq', 'timeout'],
      ['openrouter', 'model'],
      ['cloudflare', 'error'],
    ]);

    const limited = await checkCloudReadiness('/api/refine');
    expect(limited.rateLimited).toBe(true);
    expect(limited.providers).toEqual([]);

    const bad = await checkCloudReadiness('/api/refine');
    expect(bad.providers.every((p) => p.state === 'error')).toBe(true);

    const offline = await checkCloudReadiness('/api/refine');
    expect(offline.providers.every((p) => p.state === 'error')).toBe(true);

    const recovered = await checkCloudReadiness('/api/refine');
    expect(recovered.providers.every((p) => p.state === 'ready')).toBe(true);
  });

  it('rejects empty/invalid cloud responses cleanly and preserves manual exclusions added after initial analysis', async () => {
    const req = 'Build a website with a contact form. Loyalty points in phase 2.';
    const review = analyze(req);
    const baseDraft = createDraft(review);
    const contact = baseDraft.checklist.find((c) => /contact form/i.test(c.text))!;
    // Add manual exclusion and move an item to Later AFTER initial analysis:
    const afterManualEdit = moveChecklistItem(
      editField(baseDraft, 'exclusions', 'SMS alerts; Wishlist'),
      contact.id,
      'later',
    );
    const allow = proposalAllowed(review, afterManualEdit);
    expect(allow({ text: 'SMS alerts', decision: 'features' })).toBe(false);
    expect(allow({ text: 'Add wishlist', decision: 'features' })).toBe(false);
    expect(allow({ text: 'Add loyalty points now', decision: 'features' })).toBe(false);
    expect(allow({ text: 'Loyalty points in phase 2', decision: 'features' })).toBe(true);
    expect(allow({ text: 'Photo gallery', decision: 'features' })).toBe(true);

    // Empty / invalid cloud POST bodies reject/map without returning invented items:
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) })
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ provider: 'openrouter', answers: [] }) }),
    );
    const ac = new AbortController();
    await expect(
      fetchAdditions(req, '', ac.signal, '/api/refine', { review, draft: afterManualEdit }),
    ).rejects.toThrow('Gemini did not return review items.');
    const dec = await fetchDecisions(
      { request: req, questions: [{ id: 'q-pages', question: 'Which pages?', decision: 'pages' }] },
      ac.signal,
      '/api/refine',
      { review, draft: afterManualEdit },
    );
    expect(dec).toEqual({ provider: 'OpenRouter', answers: [] });
  });
});
