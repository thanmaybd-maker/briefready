import { describe, expect, it } from 'vitest';
import { analyze, MAX_QUESTIONS } from '../index';

const NOW = new Date('2026-12-06T10:00:00Z');

function longFiller(targetChars: number): string {
  const para =
    'Studio archival practice note: each exhibition entry documents natural ventilation, hand-troweled lime walls, timber joinery studies, and craftsperson collaborations across regional studios with clear colophon credits. ';
  let out = '';
  while (out.length < targetChars) out += para + '\n\n';
  return out;
}

describe('F18 long-document (>9,500 chars) tail clarification and priority', () => {
  it('captures indirect colloquial budget and ambiguous opening night date at the end of a >9,500-char request', () => {
    const head =
      'We need a showcase website for our ceramic atelier in Jaipur. The photographer will supply the images on 18 July. Prior annual studio turnover was 92,000 rupees for background context only.\n\n';
    const tail =
      '\n\nClosing note: pocket ceiling for this build is forty grand. Public showcase opening night is 18 July, when collectors first walk in.';
    const text = head + longFiller(9600) + tail;
    expect(text.length).toBeGreaterThan(9500);

    const r = analyze(text, { now: NOW });
    expect(r.grounding.ok).toBe(true);

    // Prior turnover must never become a confirmed budget.
    const budgetField = r.brief.find((b) => b.key === 'budget')!;
    expect(budgetField.value).toBeNull();

    // Exact tail span bindings (>= 9500) must exist as Unclear findings, never Confirmed.
    const budgetFinding = r.findings.find((f) => f.decision === 'budget' && f.label === 'unclear' && f.spans.some((s) => /forty\s+grand/i.test(s.text)));
    expect(budgetFinding).toBeDefined();
    expect(budgetFinding!.spans[0]!.start).toBeGreaterThan(9500);
    expect(text.slice(budgetFinding!.spans[0]!.start, budgetFinding!.spans[0]!.end)).toBe(budgetFinding!.spans[0]!.text);

    const deadlineFinding = r.findings.find(
      (f) => f.decision === 'deadline' && f.label === 'unclear' && f.spans.some((s) => /18\s*July/i.test(s.text) && s.start > 9500),
    );
    expect(deadlineFinding).toBeDefined();
    expect(text.slice(deadlineFinding!.spans[0]!.start, deadlineFinding!.spans[0]!.end)).toBe(deadlineFinding!.spans[0]!.text);
    expect(r.brief.find((b) => b.key === 'deadline')!.value).toBeNull();

    // Both financial and delivery clarifications must rank inside the top-7 priority slots while showing all open questions up to MAX_QUESTIONS.
    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const budgetIdx = r.questions.findIndex((q) => q.decision === 'budget' && /forty\s+grand/i.test(q.text));
    const deadlineIdx = r.questions.findIndex((q) => q.decision === 'deadline' && /18\s*July/i.test(q.text));
    expect(budgetIdx).toBeGreaterThanOrEqual(0);
    expect(budgetIdx).toBeLessThan(7);
    expect(deadlineIdx).toBeGreaterThanOrEqual(0);
    expect(deadlineIdx).toBeLessThan(7);
  });

  it('keeps speculative questions behind genuine tail financial or deadline clarifications when >7 questions exist', () => {
    const head = 'Need a craft showcase website. Modern aesthetic, sleek look, fast turnaround, friendly tone.\n\n';
    const tail = '\n\nFinal note: spending cap is fifty grand and gallery opening night is 22 August.';
    const text = head + longFiller(9600) + tail;
    const r = analyze(text, { now: NOW });
    expect(r.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    const budgetIdx = r.questions.findIndex((q) => q.decision === 'budget' && /fifty\s+grand/i.test(q.text));
    const deadlineIdx = r.questions.findIndex((q) => q.decision === 'deadline' && /22\s*August/i.test(q.text));
    expect(budgetIdx).toBeGreaterThanOrEqual(0);
    expect(budgetIdx).toBeLessThan(7);
    expect(deadlineIdx).toBeGreaterThanOrEqual(0);
    expect(deadlineIdx).toBeLessThan(7);
  });
});
