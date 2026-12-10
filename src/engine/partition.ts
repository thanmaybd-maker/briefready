/**
 * Splits the request into non-overlapping segments for highlighting.
 * Invariant: segments.map(s => s.text).join('') === request.
 * Where an Unclear span overlaps a Confirmed one, Unclear wins, so ambiguity
 * is never hidden under a "confirmed" highlight.
 */
import type { Finding, Label } from './types';

export interface HighlightSegment {
  start: number;
  end: number;
  text: string;
  label: Exclude<Label, 'missing'> | null;
  findingIds: string[];
}

export function highlightSegments(request: string, findings: Finding[]): HighlightSegment[] {
  const marks = findings
    .filter((f) => !f.dismissed && !f.supersededBy && f.kind !== 'missing')
    .flatMap((f) => f.spans.filter((s) => s.doc === 'request').map((s) => ({ s, f })));
  const cuts = new Set<number>([0, request.length]);
  for (const { s } of marks) {
    cuts.add(Math.max(0, Math.min(request.length, s.start)));
    cuts.add(Math.max(0, Math.min(request.length, s.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: HighlightSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    if (end <= start) continue;
    const covering = marks.filter(({ s }) => s.start <= start && s.end >= end);
    const unclear = covering.some(({ f }) => !f.userConfirmed && f.label === 'unclear');
    const label = covering.length === 0 ? null : unclear ? 'unclear' : 'confirmed';
    out.push({ start, end, text: request.slice(start, end), label, findingIds: [...new Set(covering.map(({ f }) => f.id))] });
  }
  if (!out.length && request.length === 0) return [];
  return merge(out);
}

/** Joins neighbouring segments with the same label and findings. */
function merge(segs: HighlightSegment[]): HighlightSegment[] {
  const out: HighlightSegment[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.label === s.label && prev.findingIds.join() === s.findingIds.join() && prev.end === s.start) {
      prev.end = s.end;
      prev.text += s.text;
    } else out.push({ ...s });
  }
  return out;
}
