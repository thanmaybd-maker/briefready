/**
 * Round 3 · Improvement 2 (A22, KF-47): the last item of a launch list can run past eight words when a trailing
 * phrase says what it does ("a free sample cake request form that emails our owner"); it is still one item. Found on
 * the spent set g1-L; the tests use new wording.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-12T12:00:00+05:30');

function confirmedQuoting(text: string, phrase: string) {
  const r = analyze(text, { now: NOW });
  const at = text.indexOf(phrase);
  return r.findings.filter((f) => !f.dismissed && f.label === 'confirmed' && f.kind === 'item'
    && f.spans.some((s) => s.start < at + phrase.length && s.end > at));
}

describe('a long list item with a trailing phrase', () => {
  it('"a free sample cake request form that emails our owner" is one launch item', () => {
    const text = 'For launch we only need a simple home page, a menu PDF, and a free sample cake request form that emails our owner.';
    const hits = confirmedQuoting(text, 'free sample cake request form');
    expect(hits.length).toBe(1);
    expect(hits[0]!.value).toMatch(/^Free sample cake request form that emails our owner$/);
  });

  it('a long item whose words before the trailing phrase run past eight words is still not read', () => {
    const text = 'For launch we only need a home page and a big bold bright colourful hand drawn seasonal cake flavour board with prices.';
    expect(confirmedQuoting(text, 'big bold bright colourful').length).toBe(0);
  });
});
