import { describe, expect, it } from 'vitest';
import { refineEndpoint, verifiedAdditions } from './cloud';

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
