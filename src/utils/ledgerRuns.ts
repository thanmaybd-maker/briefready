import { highlightSegments, type ClauseReading, type Finding, type Label, type SourceSpan } from '../engine';

export interface LedgerRun {
  key: string;
  start: number;
  end: number;
  text: string;
  label: Exclude<Label, 'missing'> | null;
  findingIds: string[];
  isSpeaker: boolean;
  isContext: boolean;
}

interface OffsetRange {
  start: number;
  end: number;
}

function splitByRanges(
  request: string,
  base: LedgerRun,
  ranges: OffsetRange[],
  flag: 'isSpeaker' | 'isContext',
  suffix: string,
): LedgerRun[] {
  if (ranges.length === 0 || base.label !== null || base.isSpeaker) return [base];

  const out: LedgerRun[] = [];
  let cursor = base.start;
  for (const r of ranges) {
    if (r.end <= base.start || r.start >= base.end) continue;
    const s = Math.max(base.start, r.start);
    const e = Math.min(base.end, r.end);
    if (s > cursor) {
      out.push({
        key: `${cursor}-${s}`,
        start: cursor,
        end: s,
        text: request.slice(cursor, s),
        label: null,
        findingIds: [],
        isSpeaker: false,
        isContext: base.isContext,
      });
    }
    if (e > s) {
      out.push({
        key: `${s}-${e}-${suffix}`,
        start: s,
        end: e,
        text: request.slice(s, e),
        label: null,
        findingIds: [],
        isSpeaker: flag === 'isSpeaker',
        isContext: flag === 'isContext' ? true : base.isContext,
      });
      cursor = e;
    }
  }
  if (cursor < base.end) {
    out.push({
      key: `${cursor}-${base.end}`,
      start: cursor,
      end: base.end,
      text: request.slice(cursor, base.end),
      label: null,
      findingIds: [],
      isSpeaker: false,
      isContext: base.isContext,
    });
  }
  return out;
}

/**
 * Combines engine highlightSegments with review.speakers and context clauses so chat
 * speaker prefixes and reference/current-state clauses render in muted ink while
 * preserving exact UTF-16 equality: runs.map(r => r.text).join('') === request.
 */
export function buildLedgerRuns(
  request: string,
  findings: Finding[],
  speakers: SourceSpan[] = [],
  clauses?: ClauseReading[],
): LedgerRun[] {
  const segs = highlightSegments(request, findings);
  if (segs.length === 0) return [];

  const validSpeakers = speakers
    .filter((s) => s.doc === 'request' && s.start >= 0 && s.end <= request.length && s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const validContext = (clauses ?? [])
    .filter((c) => c.role === 'context' && c.start >= 0 && c.end <= request.length && c.end > c.start)
    .sort((a, b) => a.start - b.start);

  const baseRuns: LedgerRun[] = segs.map((s) => ({
    key: `${s.start}-${s.end}`,
    start: s.start,
    end: s.end,
    text: s.text,
    label: s.label,
    findingIds: s.findingIds,
    isSpeaker: false,
    isContext: false,
  }));

  const afterSpeakers =
    validSpeakers.length === 0
      ? baseRuns
      : baseRuns.flatMap((run) => splitByRanges(request, run, validSpeakers, 'isSpeaker', 'sp'));

  if (validContext.length === 0) return afterSpeakers;

  return afterSpeakers.flatMap((run) => splitByRanges(request, run, validContext, 'isContext', 'ctx'));
}
