/**
 * Critic audit C11: the device check's model-cache size must not read as zero when the browser hides each cached
 * file's content-length.
 */
import { describe, expect, it } from 'vitest';
import { cachedSize } from '../bench';

const h = (pairs: Record<string, string>) => new Headers(pairs);

describe('cachedSize', () => {
  it('sums content-length', () => {
    expect(cachedSize([h({ 'content-length': '100' }), h({ 'content-length': '250' })])).toBe(350);
  });

  it("uses Hugging Face's x-linked-size when content-length is missing", () => {
    expect(cachedSize([h({ 'x-linked-size': '400' }), h({ 'content-length': '100' })])).toBe(500);
  });

  it("falls back to the browser's own count of Cache Storage when a file has no size", () => {
    expect(cachedSize([h({}), h({ 'content-length': '100' })], { usage: 9000, usageDetails: { caches: 7000 } })).toBe(7000);
  });

  it('falls back to total site usage when that is all the browser gives', () => {
    expect(cachedSize([h({})], { usage: 5000 })).toBe(5000);
  });

  it('never reports less than the sizes it could read', () => {
    expect(cachedSize([h({ 'content-length': '8000' }), h({})], { usage: 5000 })).toBe(8000);
  });

  it('keeps the sizes it could read when the browser gives no estimate', () => {
    expect(cachedSize([h({ 'content-length': '300' }), h({})])).toBe(300);
  });

  it('is unknown when nothing has a size and there is no estimate', () => {
    expect(cachedSize([h({}), undefined])).toBeNull();
  });

  it('is zero for an empty cache', () => {
    expect(cachedSize([])).toBe(0);
  });
});
