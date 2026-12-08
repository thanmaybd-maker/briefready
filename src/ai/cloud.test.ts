import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAdditions, refineEndpoint, verifiedAdditions } from './cloud';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('refineEndpoint', () => {
  it('uses the configured Worker URL wherever the page is served', () => {
    expect(refineEndpoint('https://gateway.example.workers.dev/api/refine', 'thanmaybd-maker.github.io'))
      .toBe('https://gateway.example.workers.dev/api/refine');
  });

  it('uses the same-origin gateway only on loopback hosts', () => {
    expect(refineEndpoint(undefined, 'localhost')).toBe('/api/refine');
    expect(refineEndpoint('', '127.0.0.1')).toBe('/api/refine');
    expect(refineEndpoint(undefined, '[::1]')).toBe('/api/refine');
  });

  it('has no cloud layer on a static host without a Worker, so nothing is sent', () => {
    expect(refineEndpoint(undefined, 'thanmaybd-maker.github.io')).toBeNull();
    expect(refineEndpoint('   ', 'example.com')).toBeNull();
    expect(refineEndpoint(undefined, 'localhost.evil.example')).toBeNull();
  });
});

describe('verifiedAdditions', () => {
  const request = 'Make the hero vase rotate as I scroll. I like their Three.js intro.';

  it('drops anything whose quote is not in the request, with an unknown field, or repeated', () => {
    expect(verifiedAdditions([
      { quote: 'Make the hero vase rotate as I scroll', decision: 'features', item: 'Scroll-driven vase rotation' },
      { quote: 'rotate the vase while scrolling', decision: 'features', item: 'Paraphrase' },
      { quote: 'Make the hero vase rotate as I scroll', decision: 'features', item: 'Duplicate' },
      { quote: 'I like their Three.js intro', decision: 'motion', item: 'Unknown field' },
      'not an object',
      null,
    ], request)).toEqual([{ quote: 'Make the hero vase rotate as I scroll', decision: 'features', item: 'Scroll-driven vase rotation' }]);
  });

  it('caps the list at six and trims long items', () => {
    const long = Array.from({ length: 9 }, (_, i) => `item ${i} here`).join(' ');
    const items = Array.from({ length: 9 }, (_, i) => ({ quote: `item ${i} here`, decision: 'features', item: 'x'.repeat(300) }));
    const out = verifiedAdditions(items, long);
    expect(out).toHaveLength(6);
    expect(out[0]!.item).toHaveLength(160);
  });
});

describe('fetchAdditions', () => {
  it('attaches the responding provider name to each verified cloud addition', async () => {
    const request = 'Please build a website for the Pine Quay print archive.';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        provider: 'groq',
        additions: [
          { quote: 'the Pine Quay print archive', decision: 'features', item: 'Browsable print archive' },
        ],
      }),
    }));
    const items = await fetchAdditions(request, '', new AbortController().signal, '/api/refine');
    expect(items).toEqual([
      { quote: 'the Pine Quay print archive', decision: 'features', item: 'Browsable print archive', provider: 'Groq' },
    ]);
  });
});
