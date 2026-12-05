import { highlightSegments, type Finding, type Label, type SourceSpan } from '../engine';

export interface LedgerRun {
  key: string;
  start: number;
  end: number;
  text: string;
  label: Exclude<Label, 'missing'> | null;
  findingIds: string[];
  isSpeaker: boolean;
}

/**
 * Combines engine highlightSegments with review.speakers so chat speaker
 * prefixes render in muted ink while preserving exact UTF-16 equality:
 * runs.map(r => r.text).join('') === request.
 */
export function buildLedgerRuns(
  request: string,
  findings: Finding[],
  speakers: SourceSpan[] = [],
): LedgerRun[] {
  const segs = highlightSegments(request, findings);
  if (segs.length === 0) return [];

  const validSpeakers = speakers
    .filter((s) => s.doc === 'request' && s.start >= 0 && s.end <= request.length && s.end > s.start)
    .sort((a, b) => a.start - b.start);

  if (validSpeakers.length === 0) {
    return segs.map((s) => ({
      key: `${s.start}-${s.end}`,
      start: s.start,
      end: s.end,
      text: s.text,
      label: s.label,
      findingIds: s.findingIds,
      isSpeaker: false,
    }));
  }

  const runs: LedgerRun[] = [];
  for (const seg of segs) {
    if (seg.label !== null) {
      runs.push({
        key: `${seg.start}-${seg.end}`,
        start: seg.start,
        end: seg.end,
        text: seg.text,
        label: seg.label,
        findingIds: seg.findingIds,
        isSpeaker: false,
      });
      continue;
    }

    let cursor = seg.start;
    for (const sp of validSpeakers) {
      if (sp.end <= seg.start || sp.start >= seg.end) continue;
      const spStart = Math.max(seg.start, sp.start);
      const spEnd = Math.min(seg.end, sp.end);
      if (spStart > cursor) {
        runs.push({
          key: `${cursor}-${spStart}`,
          start: cursor,
          end: spStart,
          text: request.slice(cursor, spStart),
          label: null,
          findingIds: [],
          isSpeaker: false,
        });
      }
      if (spEnd > spStart) {
        runs.push({
          key: `${spStart}-${spEnd}-sp`,
          start: spStart,
          end: spEnd,
          text: request.slice(spStart, spEnd),
          label: null,
          findingIds: [],
          isSpeaker: true,
        });
        cursor = spEnd;
      }
    }

    if (cursor < seg.end) {
      runs.push({
        key: `${cursor}-${seg.end}`,
        start: cursor,
        end: seg.end,
        text: request.slice(cursor, seg.end),
        label: null,
        findingIds: [],
        isSpeaker: false,
      });
    }
  }

  return runs;
}
