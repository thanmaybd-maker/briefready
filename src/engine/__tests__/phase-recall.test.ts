import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-10T12:00:00+05:30');

function launchTexts(text: string): string {
  const r = analyze(text, { now: NOW });
  const laterIds = new Set([
    ...r.checklist.filter((c) => c.phase === 'later').flatMap((c) => c.findingIds),
    ...r.brief.flatMap((b) => (b.later ?? []).flatMap((l) => l.findingIds)),
  ]);
  const parts = [
    ...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''),
    ...r.checklist.filter((c) => !c.open && c.kind !== 'exclusion' && c.phase !== 'later').map((c) => c.text),
    ...r.findings
      .filter((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && f.relation?.phase !== 'later' && !laterIds.has(f.id))
      .flatMap((f) => f.spans.map((s) => s.text)),
  ];
  return parts.join(' || ').toLowerCase();
}

function laterTexts(text: string): string {
  const r = analyze(text, { now: NOW });
  return [
    ...r.brief.flatMap((b) => (b.later ?? []).map((l) => l.value)),
    ...r.checklist.filter((c) => c.phase === 'later').map((c) => c.text),
  ]
    .join(' || ')
    .toLowerCase();
}

function exclusionTexts(text: string): string {
  const r = analyze(text, { now: NOW });
  return r.findings
    .filter((f) => !f.dismissed && f.label === 'confirmed' && f.kind === 'exclusion')
    .flatMap((f) => [f.value, ...f.spans.map((s) => s.text)])
    .join(' || ')
    .toLowerCase();
}

describe('F17 phase, exclusion, and launch recall (synthetic positive, negative & near-match controls)', () => {
  it('routes bullet lists under Not needed / Out of scope headings into confirmed exclusions', () => {
    const req = 'Build a studio website with a class timetable.\n\nNot needed:\n- Forum section\n- Yoga gear shop\n';
    const r = analyze(req, { now: NOW });
    expect(r.grounding.ok).toBe(true);
    const ex = exclusionTexts(req);
    expect(ex).toMatch(/community forum|forum section/);
    expect(ex).toMatch(/shop|yoga gear shop/);
    expect(launchTexts(req)).not.toContain('forum');
    expect(launchTexts(req)).not.toContain('yoga gear shop');

    // Blank line ends the exclusion section so subsequent positive features stay in Launch.
    const split = `${req}\nFor launch:\n- Gallery\n`;
    expect(launchTexts(split)).toContain('gallery');
    expect(exclusionTexts(split)).not.toContain('gallery');

    // Near-match control: "Notes:" must not turn following items into exclusions.
    const nearMatch = 'Build a studio website.\n\nNotes:\n- Gallery\n';
    expect(exclusionTexts(nearMatch)).not.toContain('gallery');
  });

  it('keeps explicit launch list items even when a similar concept appeared in the intro sentence', () => {
    const req = 'We run a charity and need a donation website.\nMust have: donate button with UPI, receipt PDF, and project updates page.';
    const r = analyze(req, { now: NOW });
    expect(r.grounding.ok).toBe(true);
    expect(launchTexts(req)).toContain('donate button');
    expect(launchTexts(req)).toContain('receipt pdf');
    expect(launchTexts(req)).toContain('project updates');

    // Negative control: tentative question ("Can you also add a donate button?") must not confirm.
    const neg = 'We run a charity and need a website.\nCan you also add a donate button later maybe?';
    expect(launchTexts(neg)).not.toContain('donate button');
  });

  it('extracts Hinglish launch requirements and downloadable assets without confirming tentative items', () => {
    const req = 'Bhai, new interior website banana hai, 4 case studies dikhane hain with photos, brochure download and enquiry form. Initially bas yeh. Maybe chatbot?';
    const r = analyze(req, { now: NOW });
    expect(r.grounding.ok).toBe(true);
    const launch = launchTexts(req);
    expect(launch).toContain('4 case studies');
    expect(launch).toContain('brochure download');
    expect(launch).not.toContain('chatbot');

    // Near-match / negative control: negated Hinglish list must not land in Launch.
    const neg = 'New interior website banana hai. Gallery aur brochure download nahi chahiye.';
    expect(exclusionTexts(neg)).toContain('gallery');
    expect(exclusionTexts(neg)).toContain('brochure download');
  });

  it('keeps firm later items in Later even when an optional variant trails after a comma, while keeping conditional wishes open', () => {
    const req = 'Need an app.\nWorkout logs eventually, maybe AI coach\nRewards, maybe, if budget allows.';
    const r = analyze(req, { now: NOW });
    expect(r.grounding.ok).toBe(true);
    expect(laterTexts(req)).toContain('workout logs');
    expect(launchTexts(req)).not.toContain('workout logs');
    expect(launchTexts(req)).not.toContain('rewards');
    expect(laterTexts(req)).not.toContain('rewards');
  });

  it('handles delayed funding, family suggestions, ordered lists, and exclusions inside phase 2 safely', () => {
    const req = [
      '1. Storefront website with catalogue',
      '2. Online consultation booking',
      'Once we raise seed funding we will build a member forum.',
      'Phase 2: Loyalty points, no coupons.',
      'My uncle suggested a blog, I am not sure.',
    ].join('\n');
    const r = analyze(req, { now: NOW });
    expect(r.grounding.ok).toBe(true);
    expect(launchTexts(req)).toContain('catalogue');
    expect(laterTexts(req)).toMatch(/community forum|member forum/);
    expect(laterTexts(req)).toContain('loyalty points');
    expect(launchTexts(req)).not.toContain('blog');
    expect(exclusionTexts(req)).toContain('coupons');
  });
});
