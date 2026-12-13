/**
 * BriefReady engine: analyse one request text into a Review (rules only, runs in the browser).
 * Split out of index.ts so the reply reader can analyse a short line without importing the entry point.
 */
import { buildReview } from './build';
import { extract, renumber } from './extract';
import { blankChatNotices, blankQuotedEmail } from './chat-notices';
import { foldFormSeparators, foldPaste, unwrapForReading } from './segment';
import type { Finding, Review } from './types';

export interface AnalyzeOptions {
  /** Reference date for relative deadlines ("next Friday"). Defaults to now. */
  now?: Date;
}

export function analyze(request: string, options: AnalyzeOptions = {}): Review {
  const text = request ?? '';
  // Rules read a normalised copy where soft-wrapped line breaks (LF or CRLF) become a single space
  // and hard CRLF breaks become a single LF. Every quote span is then remapped to its exact UTF-16
  // offsets and sliced verbatim from the original request, so evidence stays 100% verbatim while
  // CRLF inputs behave identically to LF inputs.
  // WhatsApp export notices (encryption banner, deleted and media placeholders) are blanked first; same length.
  const unwrapped = unwrapForReading(blankChatNotices(text));
  // Pasted text is folded too (curly quotes, odd spaces, invisible marks), so "don’t" and "If\u200b there"
  // read like typed text; the folding map is composed with the line-break map.
  const folded = foldPaste(unwrapped.text);
  const reading = foldFormSeparators(folded.text);
  const result = extract(reading, options.now ?? new Date());
  if (reading !== text) restoreQuotes(result, text, readingToOriginal(unwrapped.map, folded.map, reading.length));
  if (reading !== text || text.includes('\r') || /[\u00A0\u200B\uFEFF]/.test(text)) {
    for (const f of result.findings) {
      f.value = f.value.replace(/[\r\n\u00A0\u200B\uFEFF]+/g, ' ').replace(/ {2,}/g, ' ').trim();
    }
  }
  // A table cell ("| Payment online | Later |") keeps its words, not the pipes around them.
  for (const f of result.findings) {
    if (f.value.includes('|')) f.value = f.value.replace(/^[\s|]+|[\s|]+$/g, '').replace(/\s*\|\s*/g, ' ') || f.value;
  }
  const { findings, speakers, clauses, clauseContexts } = result;
  return buildReview(text, renumber(dropNestedExclusions(holdQuotedHistory(text, findings))), speakers, clauses, clauseContexts);
}

/**
 * A request can carry an earlier email under "On ... wrote:" or ">" lines ("Sorry, scrap what I said before").
 * When the client also wrote something new, what only the quoted history says is not confirmed by this
 * message: it stays visible, quoted and open, so the freelancer checks it still applies.
 */
function holdQuotedHistory(text: string, findings: Finding[]): Finding[] {
  const blanked = blankQuotedEmail(text);
  if (blanked === text || !blanked.trim()) return findings;
  const inHistory = (start: number, end: number) => {
    let seen = false;
    for (let i = start; i < end; i++) {
      if (/\s/.test(text[i]!)) continue;
      if (blanked[i] === text[i]) return false;
      seen = true;
    }
    return seen;
  };
  for (const f of findings) {
    if (f.label !== 'confirmed' || f.kind === 'missing' || !f.spans.length) continue;
    if (!f.spans.every((s) => s.doc === 'request' && inHistory(s.start, s.end))) continue;
    f.label = 'unclear';
    f.reason = 'Only the quoted earlier email says this. Check it still applies.';
    if (f.relation) f.relation = { ...f.relation, ambiguous: true };
  }
  return findings;
}

/**
 * "No online shop for now" matches two rules ("online shop" and "shop"). One ruled-out thing must
 * appear once, so a confirmed exclusion whose quote sits inside another confirmed exclusion's quote goes.
 */
function dropNestedExclusions(findings: Finding[]): Finding[] {
  // Same for requested features: "Send reminders to students on WhatsApp" already says everything the
  // short "WhatsApp" match inside it would add as a second, vaguer line.
  const nestable = (f: Finding) => (f.kind === 'exclusion' || (f.kind === 'item' && f.decision === 'features'))
    && f.label === 'confirmed' && f.spans.length === 1;
  const pool = findings.filter(nestable);
  return findings.filter((f) => {
    if (!nestable(f)) return true;
    const s = f.spans[0]!;
    return !pool.some((o) => {
      if (o === f || o.kind !== f.kind || o.decision !== f.decision) return false;
      const t = o.spans[0]!;
      return t.doc === s.doc && t.start <= s.start && t.end >= s.end && t.end - t.start > s.end - s.start;
    });
  });
}

/** Where reading offsets fall in the original text: starts and ends, after unwrapping and folding. */
interface OffsetMap {
  start: (i: number) => number;
  end: (i: number) => number;
}

/**
 * Composes the line-break map and the folding map. A quote's start maps to its first character; its end
 * maps to just after its last character, so a quote never swallows an invisible mark the folding dropped.
 */
function readingToOriginal(unwrapMap: number[] | null, foldMap: number[] | null, readingLength: number): OffsetMap {
  const unwrap = (i: number) => (unwrapMap ? (unwrapMap[i] ?? i) : i);
  const fold = (i: number) => (foldMap ? (foldMap[Math.min(i, readingLength)] ?? i) : i);
  return {
    start: (i) => unwrap(fold(i)),
    end: (i) => (foldMap && i > 0 ? unwrap(fold(i - 1) + 1) : unwrap(fold(i))),
  };
}

/** Re-slices every span's text from the original request, remapping reading offsets to the original's. */
function restoreQuotes(value: unknown, original: string, map: OffsetMap, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) restoreQuotes(item, original, map, seen);
    return;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.start === 'number' && typeof o.end === 'number' && typeof o.text === 'string' && (o.doc === undefined || o.doc === 'request')) {
    const start = map.start(o.start);
    const end = Math.max(start, map.end(o.end));
    o.start = start;
    o.end = end;
    o.text = original.slice(start, end);
  }
  for (const key of Object.keys(o)) restoreQuotes(o[key], original, map, seen);
}

