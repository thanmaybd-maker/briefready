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

export interface DocumentSpanInput {
  itemId: string;
  start: number;
  end: number;
  label: 'confirmed' | 'unclear' | 'conflict' | 'unmatched';
  title: string;
}

export interface DocumentSpanRun {
  key: string;
  start: number;
  end: number;
  text: string;
  label: 'confirmed' | 'unclear' | 'conflict' | 'unmatched' | null;
  itemIds: string[];
  titles: string[];
  isSpeaker: boolean;
}

const REPLY_SPEAKER_LINE_RE =
  /(?:^|\n)((?:\[\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?:\s*[ap]m)?\]\s+[^:\r\n]{1,40}:|(?:\*\*)?[A-Z][a-zA-Z0-9 ._-]{0,28}(?:\*\*)?:)\s*)/g;

const COMMERCIAL_FIELD_LABEL_RE =
  /^(?:\*\*)?(?:budget|deadline|timeline|delivery|launch|later|phase\s*[12]|pages?|features?|integrations?|platform|hosting|domain|content|assets|photos|logo|payment|payments|turnover|revenue|exclusions?|note|notes|scope|client|project|deliverable|acceptance|requirement|requirements|status|date|cost|price)(?:\*\*)?:/i;

/**
 * Splits any document (original request or client reply) into non-overlapping highlighted runs for
 * the side-by-side ReplyReview columns, preserving exact UTF-16 equality:
 * runs.map(r => r.text).join('') === text.
 */
export function buildDocumentRuns(
  text: string,
  spans: readonly DocumentSpanInput[],
): DocumentSpanRun[] {
  if (!text) return [];
  const valid = spans.filter((s) => s.start >= 0 && s.end <= text.length && s.end > s.start);
  const cuts = new Set<number>([0, text.length]);
  for (const s of valid) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const speakerRanges: OffsetRange[] = [];
  REPLY_SPEAKER_LINE_RE.lastIndex = 0;
  for (let m = REPLY_SPEAKER_LINE_RE.exec(text); m !== null; m = REPLY_SPEAKER_LINE_RE.exec(text)) {
    const prefixOffset = m[0].startsWith('\n') ? 1 : 0;
    const start = m.index + prefixOffset;
    const end = start + m[1]!.length;
    if (COMMERCIAL_FIELD_LABEL_RE.test(m[1]!.trim())) continue;
    if (!valid.some((v) => v.start < end && v.end > start)) {
      speakerRanges.push({ start, end });
      cuts.add(start);
      cuts.add(end);
    }
  }

  const points = [...cuts].sort((a, b) => a - b);
  const out: DocumentSpanRun[] = [];
  const rank = (lbl: DocumentSpanInput['label']) =>
    lbl === 'conflict' ? 3 : lbl === 'unclear' ? 2 : lbl === 'unmatched' ? 1 : 0;

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    if (end <= start) continue;
    const covering = valid.filter((s) => s.start <= start && s.end >= end);
    const isSpeaker =
      covering.length === 0 && speakerRanges.some((sp) => sp.start <= start && sp.end >= end);
    let label: DocumentSpanRun['label'] = null;
    if (covering.length > 0) {
      label = [...covering].sort((a, b) => rank(b.label) - rank(a.label))[0]!.label;
    }
    out.push({
      key: `${start}-${end}-${label ?? (isSpeaker ? 'sp' : 'plain')}`,
      start,
      end,
      text: text.slice(start, end),
      label,
      itemIds: [...new Set(covering.map((c) => c.itemId))],
      titles: [...new Set(covering.map((c) => c.title))],
      isSpeaker,
    });
  }
  return out;
}

/** Splits ledger text into speaker-label vs message runs for reply/request inspection. */
export function splitLedgerText(text: string): { text: string; speaker: boolean }[] {
  return buildDocumentRuns(text, []).map((r) => ({ text: r.text, speaker: r.isSpeaker }));
}
