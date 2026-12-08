// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, shake, withViewTransition } from './motion';

describe('motion helpers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs the update directly when View Transitions are unavailable', () => {
    const update = vi.fn();
    withViewTransition(update);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('runs the update directly when reduced motion is requested', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    const start = vi.fn();
    const doc = document as unknown as Record<string, unknown>;
    doc.startViewTransition = start;
    const update = vi.fn();
    withViewTransition(update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    delete doc.startViewTransition;
  });

  it('reports no reduced-motion preference when matchMedia is missing', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('shake is a no-op without a target or the Web Animations API', () => {
    expect(() => shake(null)).not.toThrow();
    const el = document.createElement('textarea');
    expect(() => shake(el)).not.toThrow();
  });

  it('shake skips animating under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const el = document.createElement('textarea');
    const animate = vi.fn();
    Object.defineProperty(el, 'animate', { value: animate });
    shake(el);
    expect(animate).not.toHaveBeenCalled();
  });

  it('catches rejecting startViewTransition promises and falls back cleanly (ZD-ANIM-01)', async () => {
    const start = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: Promise.reject(new DOMException('Aborted', 'AbortError')),
        finished: Promise.reject(new DOMException('Aborted', 'AbortError')),
      };
    });
    const doc = document as unknown as Record<string, unknown>;
    doc.startViewTransition = start;
    vi.stubGlobal('CSS', { supports: () => true });
    const update = vi.fn();
    expect(() => withViewTransition(update)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(update).toHaveBeenCalledTimes(1);
    delete doc.startViewTransition;
  });
});
