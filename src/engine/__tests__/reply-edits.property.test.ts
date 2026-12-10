import { describe, expect, it } from 'vitest';
import { runSequence } from '../__fixtures__/reply-fuzz';

describe('reply merge properties (1,000 seeded sequences)', () => {
  it('keeps every invariant', () => {
    const bad: string[] = [];
    for (let i = 0; i < 1000; i++) {
      const res = runSequence(20261210 + i);
      for (const f of res.faults) bad.push(`${f.invariant}: ${f.detail} :: ${res.repro[0]}`);
      if (bad.length > 5) break;
    }
    expect(bad).toEqual([]);
  }, 120000);
});
