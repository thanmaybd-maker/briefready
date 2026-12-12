import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const pageConflicts = (text: string) =>
  analyze(text).findings.filter((f) => f.kind === 'conflict' && f.decision === 'pages');

// A7 (after its first run, so no longer unseen) a7-011: "max 24 pages in total" with "sections of 6 pages
// each" and "4 pages for audited financials" asked "24 pages or 6 pages or 4 pages". Beside a stated
// total, a count per section is a part of that total, not a second page count.
describe('page counts for parts of a stated total are not competing totals', () => {
  it.each([
    'Annual report, max 24 pages in total. Three sections of 6 pages each, plus 4 pages for audited financials and 2 pages for cover and credits.',
    'The booklet is 16 pages overall: 2 pages for the welcome note and 7 pages for the menu.',
  ])('raises no page conflict in %s', (text) => {
    expect(pageConflicts(text)).toEqual([]);
  });

  it('keeps a page count that names the whole job', () => {
    expect(analyze('Website with 5 pages for our bakery, please.').findings.some((f) => f.decision === 'pages' && f.value === '5 pages')).toBe(true);
  });

  it('still flags two different page totals', () => {
    expect(pageConflicts('The brochure has 8 pages in total. The brochure has 12 pages in total.').length).toBeGreaterThan(0);
  });
});
