/**
 * Zero-width spaces, joiners, direction marks and soft hyphens hide a word from a pattern ("may​be" is not
 * "maybe" to a regex) while the client still reads "maybe" (tester report, 11 Dec). Patterns that decide doubt or
 * negation run on the visible text, and every offset is mapped back so quotes stay exact substrings of the original.
 */
const INVISIBLE_ONE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;

export interface VisibleText {
  /** The text without invisible characters. */
  text: string;
  /** Original offset of the visible character at `i` (or the original length at the end). */
  at: (i: number) => number;
}

export function visible(s: string): VisibleText {
  if (!INVISIBLE_ONE.test(s)) return { text: s, at: (i) => i };
  const map: number[] = [];
  let text = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (INVISIBLE_ONE.test(ch)) continue;
    map.push(i);
    text += ch;
  }
  map.push(s.length);
  return { text, at: (i) => map[Math.max(0, Math.min(i, map.length - 1))]! };
}

/** Original [start, end) of a match at [a, b) in the visible text; the end is tight (no trailing invisible). */
export function originalRange(v: VisibleText, a: number, b: number): { start: number; end: number } {
  if (b <= a) return { start: v.at(a), end: v.at(a) };
  return { start: v.at(a), end: v.at(b - 1) + 1 };
}
