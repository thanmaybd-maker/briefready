import { afterAll, describe, expect, it } from 'vitest';
import { analyze } from '../../engine/index';
import type { ClauseReading, Review, SourceSpan } from '../../engine/types';
import {
  isValidQaSpanText,
  locateSpanInWindow,
  selectQaWindows,
  Stage3Qa,
  type QaWindow,
} from '../stage3-qa';
import { DEFAULT_NEURAL_CONFIG } from '../types';
import { REAL_MODELS } from './real-models';

const NOW = new Date('2026-12-06T10:00:00Z');

function makeNeutralPadding(minChars: number): string {
  const paragraph =
    'Our studio builds ceramic tableware and hosts weekend pottery workshops for local families and visiting guests. ' +
    'Every collection features hand-glazed bowls, mugs, serving platters, and seasonal gift boxes packed with care. ' +
    'Visitors appreciate clear photography, simple navigation, clean typography, and friendly instructions about kiln pickups. ';
  let out = '';
  while (out.length < minChars) {
    out += paragraph;
  }
  return out;
}

function makeClause(request: string, needle: string, role: ClauseReading['role'], fromIndex = 0): ClauseReading {
  const start = request.indexOf(needle, fromIndex);
  if (start < 0) throw new Error(`Clause needle not found: ${needle}`);
  return {
    start,
    end: start + needle.length,
    text: request.slice(start, start + needle.length),
    role,
  };
}

function makeMissingDeadlineReview(request: string, clauses?: ClauseReading[]): Review {
  const base = analyze(request, { now: NOW });
  const forcedMissingDecisions = base.decisions.map((d) =>
    d.key === 'deadline' ? { ...d, label: 'missing' as const, findingIds: [] } : d,
  );
  const filteredFindings = base.findings.filter((f) => f.decision !== 'deadline');
  return {
    ...base,
    decisions: forcedMissingDecisions,
    findings: filteredFindings,
    clauses: clauses ?? base.clauses,
  };
}

describe('selectQaWindows — whole-document bounded clause windows', () => {
  it('returns the full request as a single window when length <= 1200', () => {
    const req = 'We need a website for our bakery. Budget cap is ₹50,000 and launch on 15 May.';
    const windows = selectQaWindows(req, 'budget');
    expect(windows).toEqual([{ start: 0, end: req.length, text: req }]);
  });

  it('covers budget placed at beginning, middle, and past char 10,500 of a 12,000+ char request', () => {
    const budgetSentence = 'Our maximum project budget cap is ₹75,000 for the complete build.';

    const positions = [
      {
        label: 'beginning',
        request: `${budgetSentence} ${makeNeutralPadding(12_000)}`,
      },
      {
        label: 'middle',
        request: `${makeNeutralPadding(6_000)} ${budgetSentence} ${makeNeutralPadding(6_000)}`,
      },
      {
        label: 'tail (> 10,500)',
        request: `${makeNeutralPadding(10_800)} ${budgetSentence} ${makeNeutralPadding(600)}`,
      },
    ];

    for (const { request } of positions) {
      expect(request.length).toBeGreaterThan(11_500);
      const targetStart = request.indexOf('₹75,000');
      const targetEnd = targetStart + '₹75,000'.length;
      const clauses = analyze(request, { now: NOW }).clauses;

      const windows = selectQaWindows(request, 'budget', clauses);
      expect(windows.length).toBeGreaterThan(0);

      for (const w of windows) {
        expect(w.start).toBeGreaterThanOrEqual(0);
        expect(w.end).toBeLessThanOrEqual(request.length);
        expect(w.end - w.start).toBeLessThanOrEqual(1200);
        expect(w.text).toBe(request.slice(w.start, w.end));
      }

      // Target budget phrase must be covered by at least one window
      const covering = windows.find((w) => w.start <= targetStart && targetEnd <= w.end);
      expect(covering).toBeDefined();

      // Tail fallback: the final 1,200 chars must be covered
      const tailStart = request.length - 1200;
      const coversTailEnd = windows.some((w) => w.end === request.length && w.start <= tailStart);
      expect(coversTailEnd).toBe(true);

      // Exact window-local alignment matches global offset verbatim
      const match = locateSpanInWindow(
        request,
        covering!,
        '₹75,000',
        targetStart - covering!.start,
        clauses,
        { decision: 'budget' },
      );
      expect(match.span).toEqual({
        doc: 'request',
        start: targetStart,
        end: targetEnd,
        text: '₹75,000',
      });
      expect(request.slice(match.span!.start, match.span!.end)).toBe(match.span!.text);
    }
  });

  it('covers deadline placed at beginning, middle, and past char 10,500 of a 12,000+ char request', () => {
    const deadlineSentence = 'The final website must launch on 18 October before the festival.';

    const positions = [
      {
        label: 'beginning',
        request: `${deadlineSentence} ${makeNeutralPadding(12_000)}`,
      },
      {
        label: 'middle',
        request: `${makeNeutralPadding(6_000)} ${deadlineSentence} ${makeNeutralPadding(6_000)}`,
      },
      {
        label: 'tail (> 10,500)',
        request: `${makeNeutralPadding(10_800)} ${deadlineSentence} ${makeNeutralPadding(600)}`,
      },
    ];

    for (const { request } of positions) {
      expect(request.length).toBeGreaterThan(11_500);
      const targetStart = request.indexOf('18 October');
      const targetEnd = targetStart + '18 October'.length;
      const clauses = analyze(request, { now: NOW }).clauses;

      const windows = selectQaWindows(request, 'deadline', clauses);
      expect(windows.length).toBeGreaterThan(0);

      for (const w of windows) {
        expect(w.end - w.start).toBeLessThanOrEqual(1200);
        expect(w.text).toBe(request.slice(w.start, w.end));
      }

      const covering = windows.find((w) => w.start <= targetStart && targetEnd <= w.end);
      expect(covering).toBeDefined();

      const tailStart = request.length - 1200;
      expect(windows.some((w) => w.end === request.length && w.start <= tailStart)).toBe(true);

      const match = locateSpanInWindow(
        request,
        covering!,
        '18 October',
        targetStart - covering!.start,
        clauses,
        { decision: 'deadline' },
      );
      expect(match.span).toEqual({
        doc: 'request',
        start: targetStart,
        end: targetEnd,
        text: '18 October',
      });
    }
  });

  it('always includes a final-window tail fallback even when the tail contains no regex cues', () => {
    const request = `${makeNeutralPadding(11_500)} We will figure out the exact closing moment once the kiln cools down.`;
    const windows = selectQaWindows(request, 'deadline');
    const tailStart = request.length - 1200;
    expect(windows.some((w) => w.start === tailStart && w.end === request.length)).toBe(true);
    for (const w of windows) {
      expect(w.end - w.start).toBeLessThanOrEqual(1200);
      expect(w.text).toBe(request.slice(w.start, w.end));
    }
  });

  it('excludes context/tentative/exclusion and third-person handoff clauses when anchoring deadline windows', () => {
    const handoff = 'The photographer supplies the images on 16 May.';
    const contextClause = 'Our previous site launched on 12 January last year for reference only.';
    const launch = 'Website must launch on 16 May.';
    const request = `${handoff} ${contextClause} ${makeNeutralPadding(2_500)} ${launch}`;

    const clauses: ClauseReading[] = [
      makeClause(request, handoff, 'request'),
      makeClause(request, contextClause, 'context'),
      makeClause(request, launch, 'request'),
    ];

    const windows = selectQaWindows(request, 'deadline', clauses);
    const launchStart = request.indexOf(launch);
    const launchEnd = launchStart + launch.length;

    expect(windows.some((w) => w.start <= launchStart && launchEnd <= w.end)).toBe(true);
    // Handoff and context clauses at the head should not produce a window covering index 0
    expect(windows.some((w) => w.start === 0)).toBe(false);
  });
});

describe('locateSpanInWindow — strict window locality, duplicate & role guards', () => {
  it('never scans outside [window.start, window.end] even when the answer appears earlier in request', () => {
    const request = `Launch on 16 May. ${makeNeutralPadding(2_000)} No dates appear in this later section at all.`;
    const lateStart = request.length - 500;
    const window: QaWindow = {
      start: lateStart,
      end: request.length,
      text: request.slice(lateStart),
    };

    const match = locateSpanInWindow(request, window, '16 May', 10);
    expect(match.span).toBeNull();
    expect(match.rejectionReason).toBe('not_found_in_window');
  });

  it('binds identical-date duplicate to launch occurrence (start > 1000), NOT asset-handoff at index 40', () => {
    const handoff = 'The photographer supplies the images on 16 May.';
    const launch = 'Website must launch on 16 May.';
    const request = `${handoff} ${makeNeutralPadding(2_500)} ${launch}`;

    const handoffDateIdx = request.indexOf('16 May');
    const launchDateIdx = request.lastIndexOf('16 May');
    expect(handoffDateIdx).toBe(40);
    expect(launchDateIdx).toBeGreaterThan(1000);

    const clauses: ClauseReading[] = [
      makeClause(request, handoff, 'request'),
      makeClause(request, launch, 'request'),
    ];

    const windows = selectQaWindows(request, 'deadline', clauses);
    const launchWindow = windows.find((w) => w.start <= launchDateIdx && launchDateIdx + '16 May'.length <= w.end);
    expect(launchWindow).toBeDefined();
    expect(launchWindow!.start).toBeGreaterThan(1000);

    const match = locateSpanInWindow(
      request,
      launchWindow!,
      '16 May',
      launchDateIdx - launchWindow!.start,
      clauses,
      { decision: 'deadline' },
    );

    expect(match.span).toEqual({
      doc: 'request',
      start: launchDateIdx,
      end: launchDateIdx + '16 May'.length,
      text: '16 May',
    });
    expect(match.span!.start).toBeGreaterThan(1000);
    expect(match.span!.start).not.toBe(handoffDateIdx);
    expect(request.slice(match.span!.start, match.span!.end)).toBe('16 May');
  });

  it('rejects ambiguous duplicate occurrences inside the same window with ambiguous_duplicate_in_window', () => {
    const handoff = 'The photographer supplies the images on 16 May.';
    const launch = 'Website must launch on 16 May.';
    const request = `${handoff} ${launch}`;
    const window: QaWindow = { start: 0, end: request.length, text: request };
    const clauses: ClauseReading[] = [
      makeClause(request, handoff, 'request'),
      makeClause(request, launch, 'request'),
    ];

    // Even near the midpoint or closely adjacent in the same window, ambiguity must reject cleanly
    const matchMid = locateSpanInWindow(request, window, '16 May', 55, clauses, { decision: 'deadline' });
    expect(matchMid.span).toBeNull();
    expect(matchMid.rejectionReason).toBe('ambiguous_duplicate_in_window');

    // Also test two identical occurrences separated by ~200 chars with ambiguous approxLocalPos near middle
    const spaced = `${handoff} ${makeNeutralPadding(200)} ${launch}`;
    const spacedWin: QaWindow = { start: 0, end: spaced.length, text: spaced };
    const spacedClauses: ClauseReading[] = [
      makeClause(spaced, handoff, 'request'),
      makeClause(spaced, launch, 'request'),
    ];
    const midPos = Math.floor((spaced.indexOf('16 May') + spaced.lastIndexOf('16 May')) / 2);
    const matchSpacedMid = locateSpanInWindow(spaced, spacedWin, '16 May', midPos, spacedClauses, {
      decision: 'deadline',
    });
    expect(matchSpacedMid.span).toBeNull();
    expect(matchSpacedMid.rejectionReason).toBe('ambiguous_duplicate_in_window');
  });

  it('filters protected clauses and speaker prefixes inside a window', () => {
    const request = 'Maya: Last year we spent ₹40,000 on print ads. Our website budget is ₹40,000.';
    const window: QaWindow = { start: 0, end: request.length, text: request };
    const speakers: SourceSpan[] = [{ doc: 'request', start: 0, end: 5, text: 'Maya:' }];
    const clauses: ClauseReading[] = [
      makeClause(request, 'Last year we spent ₹40,000 on print ads.', 'context'),
      makeClause(request, 'Our website budget is ₹40,000.', 'request'),
    ];

    const secondStart = request.lastIndexOf('₹40,000');
    const match = locateSpanInWindow(request, window, '₹40,000', secondStart, clauses, {
      speakers,
      decision: 'budget',
    });

    expect(match.span).toEqual({
      doc: 'request',
      start: secondStart,
      end: secondStart + '₹40,000'.length,
      text: '₹40,000',
    });

    // Speaker prefix match must be rejected
    const speakerMatch = locateSpanInWindow(request, window, 'Maya', 0, clauses, { speakers });
    expect(speakerMatch.span).toBeNull();
    expect(speakerMatch.rejectionReason).toBe('inside_speaker_prefix');
  });

  it('rejects Turnover/Revenue/Sales/Rent/Salary and contract installment spans as budget, while accepting project Budget', () => {
    const rejectedCases: { text: string; answer: string }[] = [
      { text: 'Turnover: 60,000 rupees. Payment: half on signing.', answer: '60,000 rupees' },
      { text: 'Turnover: 60,000 rupees. Payment: half on signing.', answer: 'half on signing' },
      { text: 'Revenue: $120,000 annually for the store.', answer: '$120,000' },
      { text: 'Sales: ₹85,000 per month on average.', answer: '₹85,000' },
      { text: 'Rent: 35,000 rupees every month.', answer: '35,000 rupees' },
      { text: 'Salary: 80,000 rupees for the manager.', answer: '80,000 rupees' },
      { text: 'Payment terms are 50% upfront and remainder on delivery.', answer: '50% upfront' },
    ];

    for (const { text, answer } of rejectedCases) {
      const window: QaWindow = { start: 0, end: text.length, text };
      const pos = text.indexOf(answer);
      const clauses = analyze(text, { now: NOW }).clauses;
      const match = locateSpanInWindow(text, window, answer, pos, clauses, { decision: 'budget' });
      expect(match.span, `Expected rejection for "${answer}" in "${text}"`).toBeNull();
      expect(match.rejectionReason).toBeDefined();
    }

    // Positive control: real project budget is accepted, while installment clause next to it is rejected
    const positive = 'Budget: 60,000 rupees. Payment: half on signing.';
    const posWin: QaWindow = { start: 0, end: positive.length, text: positive };
    const posClauses = analyze(positive, { now: NOW }).clauses;

    const okBudget = locateSpanInWindow(
      positive,
      posWin,
      '60,000 rupees',
      positive.indexOf('60,000 rupees'),
      posClauses,
      { decision: 'budget' },
    );
    expect(okBudget.span).toEqual({
      doc: 'request',
      start: positive.indexOf('60,000 rupees'),
      end: positive.indexOf('60,000 rupees') + '60,000 rupees'.length,
      text: '60,000 rupees',
    });

    const badInstallment = locateSpanInWindow(
      positive,
      posWin,
      'half on signing',
      positive.indexOf('half on signing'),
      posClauses,
      { decision: 'budget' },
    );
    expect(badInstallment.span).toBeNull();
    expect(badInstallment.rejectionReason).toBeDefined();
  });

  it('resolves a clearly separated same-window duplicate when approxLocalPos is tightly locked', () => {
    const first = 'We tentatively noted 16 May in our kickoff memo.';
    const second = 'Final website launch target is 16 May.';
    const request = `${first} ${makeNeutralPadding(380)} ${second}`;
    const window: QaWindow = { start: 0, end: request.length, text: request };
    const secondPos = request.lastIndexOf('16 May');

    const match = locateSpanInWindow(request, window, '16 May', secondPos - 2, undefined, {
      decision: 'deadline',
    });
    expect(match.span).toEqual({
      doc: 'request',
      start: secondPos,
      end: secondPos + '16 May'.length,
      text: '16 May',
    });
  });

  it('supports case-insensitive fallback strictly inside window while returning verbatim request casing', () => {
    const request = 'Please publish the updated storefront by 16 May.';
    const window: QaWindow = { start: 0, end: request.length, text: request };
    const pos = request.indexOf('16 May');

    const match = locateSpanInWindow(request, window, '16 may', pos, undefined, { decision: 'deadline' });
    expect(match.span).toEqual({
      doc: 'request',
      start: pos,
      end: pos + '16 May'.length,
      text: '16 May',
    });
    expect(request.slice(match.span!.start, match.span!.end)).toBe('16 May');
  });

  it('filters inline speaker prefix even when options.speakers is omitted', () => {
    const request = 'Rina: Website must launch on 16 May.';
    const window: QaWindow = { start: 0, end: request.length, text: request };
    const match = locateSpanInWindow(request, window, 'Rina', 0);
    expect(match.span).toBeNull();
    expect(match.rejectionReason).toBe('inside_speaker_prefix');
  });

  it('keeps isValidQaSpanText backward-compatible', () => {
    expect(isValidQaSpanText('forty grand')).toBe(true);
    expect(isValidQaSpanText('₹50,000')).toBe(true);
    expect(isValidQaSpanText('$5k')).toBe(true);
    expect(isValidQaSpanText('cloud')).toBe(false);
    expect(isValidQaSpanText('Rishikesh')).toBe(false);
  });
});

describe.skipIf(!REAL_MODELS)('Stage3Qa — real ONNX inference tail-window locality smoke test', () => {
  const qa = new Stage3Qa(DEFAULT_NEURAL_CONFIG.models.qa);

  afterAll(async () => {
    await qa.dispose();
  });

  it(
    'extracts a Missing deadline placed past char 9,000 and binds exact offsets inside the tail window',
    async () => {
      const handoff = 'The photographer supplies the images on 16 May.';
      const launch = 'The finished website must launch on 16 May.';
      const request = `${handoff} ${makeNeutralPadding(9_400)} ${launch}`;

      const launchDateStart = request.lastIndexOf('16 May');
      expect(launchDateStart).toBeGreaterThan(9_000);

      const review = makeMissingDeadlineReview(request);
      const output = await qa.run(review, {
        ...DEFAULT_NEURAL_CONFIG,
        memoryProfile: 'warm',
      });

      const deadlineExtraction = output.extractions.find((e) => e.decision === 'deadline');
      expect(deadlineExtraction).toBeDefined();
      expect(deadlineExtraction!.span.start).toBeGreaterThan(9_000);
      expect(deadlineExtraction!.span.text).toContain('16 May');
      expect(request.slice(deadlineExtraction!.span.start, deadlineExtraction!.span.end)).toBe(
        deadlineExtraction!.span.text,
      );

      const deadlineDiag = output.diagnostics.find((d) => d.decision === 'deadline');
      expect(deadlineDiag).toBeDefined();
      expect(deadlineDiag!.accepted).toBe(true);
      expect(deadlineDiag!.windowStart).toBeDefined();
      expect(deadlineDiag!.windowEnd).toBeDefined();
      expect(deadlineDiag!.windowStart!).toBeGreaterThan(8_000);
      expect(deadlineDiag!.windowEnd!).toBeLessThanOrEqual(request.length);
      expect(deadlineExtraction!.span.start).toBeGreaterThanOrEqual(deadlineDiag!.windowStart!);
      expect(deadlineExtraction!.span.end).toBeLessThanOrEqual(deadlineDiag!.windowEnd!);
    },
    60_000,
  );

  it(
    'rejects Turnover and contract installment clauses during real ONNX budget extraction',
    async () => {
      const request = 'We need a booking website. Turnover: 60,000 rupees. Payment: half on signing.';
      const base = analyze(request, { now: NOW });
      const review: Review = {
        ...base,
        decisions: base.decisions.map((d) =>
          d.key === 'budget' ? { ...d, label: 'missing' as const, findingIds: [] } : d,
        ),
        findings: base.findings.filter((f) => f.decision !== 'budget'),
      };

      const output = await qa.run(review, {
        ...DEFAULT_NEURAL_CONFIG,
        memoryProfile: 'warm',
      });

      expect(output.extractions.find((e) => e.decision === 'budget')).toBeUndefined();
      const budgetDiag = output.diagnostics.find((d) => d.decision === 'budget');
      expect(budgetDiag).toBeDefined();
      expect(budgetDiag!.accepted).toBe(false);
      expect(budgetDiag!.windowStart).toBe(0);
      expect(budgetDiag!.windowEnd).toBe(request.length);
      expect(budgetDiag!.rejectionReason).toBeDefined();
    },
    60_000,
  );
});
