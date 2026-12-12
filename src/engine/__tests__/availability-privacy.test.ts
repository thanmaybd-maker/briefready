import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';

describe('a restriction ends when another actor makes a new request', () => {
  it.each([
    'Guests can view times without signing in, and our team wants reservations kept confidential. We take all reservations by phone.',
    'Show times without collecting names, and I need a booking calendar. Please add a booking form.',
    'Users can browse without registering, and the owner wants online payments. Include a payment gateway.',
  ])('does not carry the first restriction into a second request in %s', (text) => {
    const review = analyze(text);
    expect(review.findings.filter((f) => f.kind === 'conflict' || f.kind === 'tension')).toEqual([]);
    expect(review.findings.some((f) => f.kind === 'exclusion' && /booking|payment/i.test(f.value))).toBe(false);
  });
  it.each([
    'Show availability without logins, reservations or payments. Include a booking form.',
    'No reservations. We need a booking calendar.',
    'Browse without signing in, and we do not want reservations. Add a booking calendar.',
  ])('still asks about contradictory requirements in %s', (text) => {
    expect(analyze(text).findings.some((f) => f.kind === 'conflict' && /Booking/i.test(f.value))).toBe(true);
  });
});
