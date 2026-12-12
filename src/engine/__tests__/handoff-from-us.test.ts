import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

const deadlineConflicts = (text: string) =>
  analyze(text).findings.filter((f) => f.kind === 'conflict' && f.decision === 'deadline');

// A6 (after its first run, so no longer unseen) a6-006: "Floor plan PDFs from us by Monday" is the
// client handing material over, not a second deadline beside "Final print order goes out on 28 Dec".
describe('material "from us" by a date is a handoff, not a deadline', () => {
  it.each([
    'Brochure for our project:\n- 8 pages, A4\n- Floor plan PDFs from us by Monday; price list on 20th\n- Final print order goes out on 28 Dec\n- Budget ₹35,000 incl. design',
    'Photos from our side by 5 Jan. The website must be live by 20 Jan.',
    'Logo files from my end before Friday, and the menu card goes to print on 12 March.',
  ])('raises no deadline conflict in %s', (text) => {
    expect(deadlineConflicts(text)).toEqual([]);
  });

  it('still flags two launch dates', () => {
    expect(deadlineConflicts('The site must be live by 5 Jan. The site must be live by 20 Jan.').length).toBeGreaterThan(0);
  });
});
