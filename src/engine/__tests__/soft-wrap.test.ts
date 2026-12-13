import { describe, expect, it } from 'vitest';
import { analyze } from '../index';
import { unwrapSoftBreaks } from '../segment';

const NOW = new Date('2026-12-06T09:00:00');
const live = (text: string) => analyze(text, { now: NOW }).findings.filter((f) => f.kind !== 'missing' && !f.dismissed);
const verbatim = (text: string) =>
  analyze(text, { now: NOW }).findings.every((f) => f.spans.every((s) => text.slice(s.start, s.end) === s.text));

describe('soft-wrapped line breaks (QA 6 Dec: judge request pasted from a mail client)', () => {
  const wrapped = 'Build a website for our pottery studio. Visitors must be able to\nreserve a wheel for two hours. No online payments. Maybe add a glaze\ngallery later. Our flyer says launch on 12 March; the owner says\nlaunch on 19 March.';

  it('reads a wrapped request exactly as the same request on one line', () => {
    const summary = (t: string) => live(t).map((f) => `${f.kind}|${f.label}|${f.decision}|${f.value}`);
    expect(summary(wrapped)).toEqual(summary(wrapped.replace(/\n/g, ' ')));
  });

  it('keeps the requirement that was broken across lines and quotes it verbatim', () => {
    const reserve = live(wrapped).find((f) => f.decision === 'features' && /reserve a wheel/i.test(f.value));
    expect(reserve?.label).toBe('confirmed');
    expect(reserve?.spans[0]?.text).toBe('Visitors must be able to\nreserve a wheel for two hours');
    expect(live(wrapped).some((f) => f.kind === 'review')).toBe(false);
    expect(verbatim(wrapped)).toBe(true);
  });

  it('keeps "glaze / gallery" as one tentative feature', () => {
    const gallery = live(wrapped).find((f) => f.kind === 'hedge');
    expect(gallery?.value).toBe('Glaze gallery');
  });

  it('only changes soft breaks, and never the length', () => {
    const out = unwrapSoftBreaks(wrapped);
    expect(out.length).toBe(wrapped.length);
    expect(out).not.toContain('\n');
  });

  it.each([
    ['a short unpunctuated list', 'Pages we need\nhome\nabout\ncontact'],
    ['bullets', 'We need the following for the new studio site\n- booking\n- gallery'],
    ['a field label', 'We would like the website to be ready quite soon and also\nbudget: 20000'],
    ['a chat speaker turn', 'priya: we want a site for the studio with a booking system for the\nrahul: and a gallery please'],
    ['a blank line', 'Build a website for our pottery studio with booking for the\n\nstudents later'],
    ['a capitalised next line', 'Build a website for our pottery studio with a booking system for\nVisitors'],
    ['punctuation before the break', 'Build a website for our pottery studio.\nreserve a wheel'],
  ])('keeps the break for %s', (_label, text) => {
    expect(unwrapSoftBreaks(text)).toBe(text);
  });

  it('joins a short line when it ends on a word no sentence ends on', () => {
    expect(unwrapSoftBreaks('Clients should be able to\nbook online')).toBe('Clients should be able to book online');
  });

  it('handles Windows CRLF (\\r\\n) soft breaks identically to LF without leaking \\r or double spaces into values', () => {
    const crlfPottery = wrapped.replace(/\n/g, '\r\n');
    const out = unwrapSoftBreaks(crlfPottery);
    expect(out.length).toBe(crlfPottery.length);
    expect(out).not.toContain('\r');
    expect(out).not.toContain('\n');

    const lfSummary = live(wrapped).map((f) => `${f.kind}|${f.label}|${f.decision}|${f.value}`);
    const crlfReview = analyze(crlfPottery, { now: NOW });
    const crlfLive = crlfReview.findings.filter((f) => f.kind !== 'missing' && !f.dismissed);
    const crlfSummary = crlfLive.map((f) => `${f.kind}|${f.label}|${f.decision}|${f.value}`);
    expect(crlfSummary).toEqual(lfSummary);

    const reserve = crlfLive.find((f) => f.decision === 'features' && /reserve a wheel/i.test(f.value));
    expect(reserve?.label).toBe('confirmed');
    expect(reserve?.value).toBe('Visitors can reserve a wheel for two hours');
    expect(reserve?.spans[0]?.text).toBe('Visitors must be able to\r\nreserve a wheel for two hours');
    expect(crlfReview.grounding.ok).toBe(true);
    expect(verbatim(crlfPottery)).toBe(true);
    for (const f of crlfLive) {
      expect(f.value).not.toContain('\r');
      expect(f.value).not.toContain('  ');
    }

    const pharmacyCrlf =
      'Hi Priya,\r\n\r\nI would like you to clean and\r\nmerge the files into one database table and build a Power BI report\r\nwith sales by branch and sales by product category.\r\n\r\nThanks, Karan';
    const phReview = analyze(pharmacyCrlf, { now: NOW });
    const task = phReview.findings.find((f) => f.decision === 'features' && f.label === 'confirmed');
    expect(task?.value).toBe(
      'Clean and merge the files into one database table and build a Power BI report with sales by branch and sales by product category',
    );
    expect(task?.value).not.toContain('\r');
    expect(task?.value).not.toContain('  ');
    expect(task?.spans[0]?.text).toContain('\r\n');
    expect(phReview.grounding.ok).toBe(true);
    expect(verbatim(pharmacyCrlf)).toBe(true);
  });

  it('keeps CRLF soft breaks inside multi-word phrases, negations, and hedges identical to LF', () => {
    const cases = [
      'We definitely want a website for our shop and we do not\nneed a blog.',
      'We are launching a new brand and need an online\nstore and a blog would be\nnice.',
      'We are building a small studio site with a contact\nform for customers.',
      'Budget: ₹50,000\nNeed a website\nNo blog',
    ];
    const summary = (t: string) => live(t).map((f) => `${f.kind}|${f.label}|${f.decision}|${f.value}`);
    for (const lf of cases) {
      const crlf = lf.replace(/\n/g, '\r\n');
      const r = analyze(crlf, { now: NOW });
      expect(summary(crlf)).toEqual(summary(lf));
      expect(r.grounding.ok).toBe(true);
      expect(verbatim(crlf)).toBe(true);
      for (const f of r.findings) {
        expect(f.value).not.toContain('\r');
        expect(f.value).not.toContain('  ');
      }
    }
  });
});

describe('places and occasions (QA 6 Dec tester request)', () => {
  const barber = 'Hi, I run a two-chair barbershop in Hubballi. Need a simple site with our services and prices, and a WhatsApp button for bookings. No online payments, people pay in the shop. My nephew will take the photos this weekend. Can we go live before Sankranti? Budget is around 15k.';

  it('does not exclude an online shop because people pay in the physical shop', () => {
    expect(live(barber).some((f) => f.value === 'Online shop')).toBe(false);
    expect(live(barber).find((f) => f.kind === 'exclusion')?.value).toBe('Online payments');
  });

  it('still reads a real online shop request', () => {
    expect(live('We need a website with a shop for our candles.').some((f) => /shop|store/i.test(f.value))).toBe(true);
  });

  it('keeps a named-occasion deadline as Unclear with the exact words', () => {
    const deadline = live(barber).find((f) => f.decision === 'deadline');
    expect(deadline?.label).toBe('unclear');
    expect(deadline?.spans[0]?.text).toBe('before Sankranti');
    expect(verbatim(barber)).toBe(true);
  });

  it.each([
    'We want to launch by Diwali.',
    'The store should be ready in time for Christmas.',
  ])('reads "%s" as an Unclear deadline', (text) => {
    const deadline = live(text).find((f) => f.decision === 'deadline');
    expect(deadline?.label).toBe('unclear');
  });

  it.each([
    'Please send the photos by Friday.',
    'The logo was designed by Priya.',
    'Build a website before March.',
  ])('does not invent an occasion in "%s"', (text) => {
    expect(live(text).some((f) => /named occasion/.test(f.reason) || /Priya/.test(f.value))).toBe(false);
  });
});

it('reads heavily padded form labels without losing exact source offsets', () => {
  const padding = ' '.repeat(47_500);
  const request = 'Build a website.' + padding + 'Budget Rs 40000.'
    + '\r\n**Login** : **No**\r\n**Photo gallery** — **Maybe**';
  const start = performance.now();
  const review = analyze(request, { now: NOW });
  expect(performance.now() - start).toBeLessThan(3000);
  expect(review.brief.find(f => f.key === 'budget')?.value).toContain('40000');
  expect(review.findings.some(f => f.kind === 'exclusion' && /login/i.test(f.value))).toBe(true);
  expect(review.findings.some(f => f.label === 'unclear' && /gallery/i.test(f.value))).toBe(true);
  for (const f of review.findings) {
    for (const span of f.spans) expect(request.slice(span.start, span.end)).toBe(span.text);
  }
});

it('keeps short form answers with the right row, while ordinary dash clauses stay independent', () => {
  for (const separator of [':', ' — ', ' – ', ' - ']) {
    const text = 'Login' + separator + 'No\r\nPhoto gallery' + separator + 'Maybe\r\nBlog' + separator + 'No';
    const rows = live(text);
    for (const item of [/login/i, /blog/i]) {
      const exclusion = rows.find(f => f.kind === 'exclusion' && item.test(f.value));
      expect(exclusion?.spans[0]?.text, text).toContain(separator + 'No');
    }
    expect(rows.some(f => f.kind === 'hedge' && /gallery/i.test(f.value)), text).toBe(true);
    expect(rows.filter(f => f.kind === 'item' && f.label === 'confirmed')).toHaveLength(0);
    expect(verbatim(text)).toBe(true);
  }
  expect(live('Blog — Not sure').some(f => f.label === 'unclear' && /blog/i.test(f.value))).toBe(true);
  const phase = 'Build a website.\nRegistration form — phase 2';
  expect(live(phase).some(f => f.label === 'confirmed' && f.relation?.phase === 'later'
    && /registration|sign-up/i.test(f.value))).toBe(true);
  expect(verbatim(phase)).toBe(true);
  const separate = live('We need a blog — no login.');
  expect(separate.some(f => f.kind === 'item' && /blog/i.test(f.value))).toBe(true);
  expect(separate.some(f => f.kind === 'exclusion' && /login/i.test(f.value))).toBe(true);
});

it('leaves a question about an exclusion open and quotes the question mark', () => {
  for (const text of ['Blog — no?', 'We need a blog — no?', 'Blog: No?', 'Add login — No?']) {
    const answers = live(text).filter(f => /blog|login/i.test(f.value));
    expect(answers.map(f => f.label), text).toEqual(['unclear']);
    expect(answers[0]?.spans[0]?.text, text).toContain('?');
    expect(analyze(text, { now: NOW }).brief.some(f => /blog|login/i.test(f.value ?? '')), text).toBe(false);
    expect(verbatim(text)).toBe(true);
  }
});

it('keeps short answers out of named and custom feature names', () => {
  for (const text of ['Add login — No', 'Include a blog: No', 'Add login — Maybe', 'Add a carousel — Maybe', 'Add login — NA']) {
    const answers = live(text).filter(f => /blog|login|carousel/i.test(f.value));
    expect(answers.map(f => f.kind), text).toEqual([text.endsWith('Maybe') ? 'hedge' : 'exclusion']);
    expect(answers[0]?.spans[0]?.text, text).toContain(text.split(/[:—]/).at(-1)!.trim());
    expect(answers[0]?.value, text).not.toMatch(/:|maybe|\bno\b/i);
    expect(verbatim(text)).toBe(true);
  }
});

it('keeps a wrapped negation with the feature but leaves a complete form row alone', () => {
  for (const text of ['Please do not include\nGallery', 'No\r\nGallery', 'Without\nGallery', 'No\nlogin']) {
    expect(live(text).map(f => f.kind), text).toEqual(['exclusion']);
    expect(verbatim(text)).toBe(true);
  }
  const twoRows = live('Login: No\nGallery: Yes');
  expect(twoRows.some(f => f.kind === 'item' && /gallery/i.test(f.value))).toBe(true);
});
