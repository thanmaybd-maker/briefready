/**
 * Round 3 · Improvement 3 (A21, KF-51): a delivery date that falls before a launch date is when the work is due; the
 * launch is when the client uses it. Two dates in that order are not "two different dates". Every test uses new
 * wording; none comes from a scored set.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-12T12:00:00+05:30');

function dates(text: string) {
  const r = analyze(text, { now: NOW });
  const live = r.findings.filter((f) => !f.dismissed && f.kind !== 'missing' && f.decision === 'deadline');
  return {
    conflict: live.some((f) => f.kind === 'conflict'),
    deadline: live.find((f) => f.kind === 'item'),
  };
}

describe('a delivery date before a launch date', () => {
  it('"the app launches on 15 May; send the finished page by 10 May" gives the deadline 10 May', () => {
    const d = dates('We need a landing page for our new app. The app launches on 15 May 2027. Send the finished page by 10 May 2027 so we can test it.');
    expect(d.conflict).toBe(false);
    expect(d.deadline?.value).toContain('2027-05-10');
    expect(d.deadline?.label).toBe('confirmed');
  });

  it('"the store goes live on 2 August, and the banners must reach us by 26 July" gives the deadline 26 July', () => {
    const d = dates('We need six web banners for our sale. Our store goes live on 2 August 2027, and the finished banners must reach us by 26 July 2027.');
    expect(d.conflict).toBe(false);
    expect(d.deadline?.value).toContain('2027-07-26');
  });
});

describe('dates that still conflict', () => {
  it('a delivery date after the launch date', () => {
    expect(dates('We launch on 15 May 2027. Please deliver the site by 20 May 2027.').conflict).toBe(true);
  });

  it('two delivery dates for the same work', () => {
    expect(dates('Send the finished page by 3 June 2027. The page must be delivered by 10 June 2027.').conflict).toBe(true);
  });
});
