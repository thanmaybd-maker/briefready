/**
 * Round 3 · Improvement 2: list and phase patterns found by the fresh blind set L3 (12 Dec 2026).
 * Each test uses new wording, not the set's requests, so it pins the pattern and not one sentence.
 * The helper mirrors gates/finals/score-phase.mjs: a phrase is "launch" when a confirmed, non-exclusion,
 * non-later finding quotes it (or the launch text names it), and "later" when a Later entry does.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

const NOW = new Date('2026-12-12T09:00:00+05:30');

function phaseOf(text: string) {
  const r = analyze(text, { now: NOW });
  const laterIds = new Set([
    ...r.checklist.filter((x) => x.phase === 'later').flatMap((x) => x.findingIds),
    ...r.brief.flatMap((b) => (b.later ?? []).flatMap((l) => l.findingIds)),
  ]);
  const live = r.findings.filter((f) => !f.dismissed && f.kind !== 'missing');
  const launchF = live.filter((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && f.relation?.phase !== 'later' && !laterIds.has(f.id));
  const laterF = live.filter((f) => laterIds.has(f.id));
  const launchText = [
    ...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''),
    ...r.checklist.filter((x) => !x.open && x.kind !== 'exclusion' && x.phase !== 'later').map((x) => x.text),
  ].join(' || ').toLowerCase();
  const laterText = [
    ...r.brief.flatMap((b) => (b.later ?? []).map((l) => l.value)),
    ...r.checklist.filter((x) => x.phase === 'later').map((x) => x.text),
  ].join(' || ').toLowerCase();
  const quotes = (fs: typeof live, p: string) => {
    const i = text.toLowerCase().indexOf(p.toLowerCase());
    return i >= 0 && fs.some((f) => f.spans.some((sp) => sp.doc === 'request' && sp.start < i + p.length && sp.end > i));
  };
  return {
    r,
    launch: (p: string) => quotes(launchF, p) || launchText.includes(p.toLowerCase()),
    later: (p: string) => quotes(laterF, p) || laterText.includes(p.toLowerCase()),
    laterValues: r.brief.flatMap((b) => (b.later ?? []).map((l) => l.value)),
    values: live.map((f) => f.value),
  };
}

describe('phase labels that carry a list', () => {
  it('reads "Version 1 (launch):" and "Version 2:" as a launch list and a later list', () => {
    const p = phaseOf('We run a yoga studio in Hassan. Version 1 (launch): class schedule, trainer bios, enquiry form. Version 2: member login, video library.');
    for (const x of ['class schedule', 'trainer bios']) expect(p.launch(x), x).toBe(true);
    for (const x of ['member login', 'video library']) { expect(p.later(x), x).toBe(true); expect(p.launch(x), x).toBe(false); }
  });

  it('reads a bare "Version 1:" label as the launch list', () => {
    const p = phaseOf('We are a juice bar and need a website. Version 1: drinks menu with photos, delivery area map. Version 2: subscription packs.');
    expect(p.launch('drinks menu')).toBe(true);
    expect(p.later('subscription packs')).toBe(true);
  });

  it('reads a Hinglish "chahiye:" list, including its last item after "aur"', () => {
    const p = phaseOf('Namaste, Gupta Tuition Centre. Abhi ke liye hume chahiye: course list, fee details aur toppers page. Hostel booking nahi chahiye.');
    for (const x of ['course list', 'fee details', 'toppers page']) expect(p.launch(x), x).toBe(true);
  });

  it('reads a Hinglish list that ends in "chahiye" (verb last)', () => {
    const p = phaseOf('[03/12/26, 6:10 pm] Neha: bhai cake shop ka website banana hai\n[03/12/26, 6:11 pm] Neha: abhi sirf cake photos, flavour list aur order form chahiye');
    for (const x of ['cake photos', 'flavour list', 'order form']) expect(p.launch(x), x).toBe(true);
    for (const x of [/^cake photos$/i, /^flavour list$/i]) expect(p.values.some((v) => x.test(v)), String(x)).toBe(true);
    expect(p.r.findings.filter((f) => f.decision === 'deliverable').map((f) => f.value)).toEqual(['Website']);
  });

  it('does not read a "nahi chahiye" list as launch items', () => {
    const p = phaseOf('Hume website chahiye. Delivery app aur loyalty card nahi chahiye.');
    expect(p.launch('Delivery app')).toBe(false);
    expect(p.launch('loyalty card')).toBe(false);
  });

  it('reads "ek simple website chahiye:" followed by a list', () => {
    const p = phaseOf('Bhaiya, meri mithai ki dukaan hai. Pehle ek simple website chahiye: sweets photos, shop address aur WhatsApp button.');
    for (const x of ['sweets photos', 'shop address']) expect(p.launch(x), x).toBe(true);
  });
});

describe('items inside a list', () => {
  it('keeps the last item after "and" when either side is more than one word', () => {
    const p = phaseOf('For the site we need trainer profiles, a class timetable, an enquiry form and studio timings.');
    expect(p.launch('studio timings')).toBe(true);
  });

  it('applies a bracketed cue in the middle of a list to its own item only', () => {
    const p = phaseOf('We need trainer profiles, a pricing table, online class booking (next year), a contact form and studio timings.');
    expect(p.launch('pricing table')).toBe(true);
    expect(p.later('online class booking')).toBe(true);
    expect(p.values.some((v) => /\(next year/i.test(v))).toBe(false);
  });

  it('reads "first X, then Y later" as Y for later, without "then" or "later" in its name', () => {
    const p = phaseOf('first we need a gallery of bridal designs, then fabric swatch cards later');
    expect(p.later('fabric swatch cards')).toBe(true);
    expect(p.launch('fabric swatch cards')).toBe(false);
    expect(p.values.some((v) => /^then\b|\blater$/i.test(v))).toBe(false);
  });
});

describe('later cues', () => {
  it('reads "only after we cross 500 orders" as later', () => {
    const p = phaseOf('Must have: product catalogue, size chart and contact details. Cart and checkout only after we cross 500 orders.');
    expect(p.launch('Cart and checkout')).toBe(false);
    expect(p.later('Cart')).toBe(true);
  });

  it('reads "once we reach 1,000 customers" as later', () => {
    const p = phaseOf('We need a menu page and opening hours. A loyalty app once we reach 1,000 customers.');
    expect(p.launch('loyalty app')).toBe(false);
    expect(p.later('loyalty app')).toBe(true);
  });

  it('reads "X page can come after Diwali" as a later item', () => {
    const p = phaseOf('We need a menu page with prices. Festival hampers page can come after Diwali.');
    expect(p.later('Festival hampers page')).toBe(true);
    expect(p.launch('Festival hampers page')).toBe(false);
  });

  it('reads a Hinglish "baad mein ... add karenge" item as later', () => {
    const p = phaseOf('Hume chahiye: batch timings aur fee details. Baad mein, next year, online quiz section add karenge.');
    expect(p.later('online quiz section')).toBe(true);
  });

  it('does not read "Later" inside a business name as a later cue', () => {
    const p = phaseOf('I run a bakery called Sooner Later in Pune and need a website with a menu page.');
    expect(p.laterValues).toEqual([]);
    expect(p.launch('website')).toBe(true);
  });
});

describe('client handoffs', () => {
  it('does not turn "I will share price list tomorrow" into a price-list feature', () => {
    const p = phaseOf('We need a website with a gallery. I will share price list tomorrow.');
    expect(p.r.findings.some((f) => f.decision === 'features' && /price list/i.test(f.value))).toBe(false);
  });

  it('still reads a price list the client asks to have built', () => {
    const p = phaseOf('We need a website with a price list page and a gallery. I will share the photos tomorrow.');
    expect(p.r.findings.some((f) => f.decision === 'features' && /price list/i.test(f.value) && f.label === 'confirmed')).toBe(true);
  });
});

describe('weekday deadlines', () => {
  it('reads "Launch is Saturday" written on a Saturday as the coming Saturday', () => {
    const r = analyze('We need a website for our cloud kitchen. Launch is Saturday.', { now: NOW });
    const d = r.findings.find((f) => f.decision === 'deadline');
    expect(d?.value).toMatch(/2026-12-19/);
  });

  it('keeps a weekday later in the same week as that day', () => {
    const r = analyze('We need a website for our cloud kitchen. Launch is Thursday.', { now: NOW });
    expect(r.findings.find((f) => f.decision === 'deadline')?.value).toMatch(/2026-12-17/);
  });
});

describe('later items read from the words a cue governs (spent Gemini sets g1-L, g2-L)', () => {
  const liveQuotes = (text: string, phrase: string) => {
    const r = analyze(text, { now: NOW });
    const i = text.indexOf(phrase);
    return r.findings.filter((f) => !f.dismissed && f.kind !== 'missing' && f.spans.some((sp) => sp.start < i + phrase.length && sp.end > i));
  };

  it('reads every item after "Phase 2 we will add"', () => {
    const p = phaseOf('Phase 2 we will add a mood tracker and members-only recipe archive.');
    for (const x of ['mood tracker', 'recipe archive']) expect(p.later(x), x).toBe(true);
  });

  it('skips a "once ..." condition and keeps the item after it', () => {
    const p = phaseOf('After launch, once our volunteers settle in, we want to add a Kannada mirror and monthly newsletter.');
    expect(p.later('Kannada mirror')).toBe(true);
    expect(p.values.some((v) => /^once\b/i.test(v))).toBe(false);
  });

  it('reads a cue that follows "and" inside its part of the sentence', () => {
    const p = phaseOf('In phase 2 we will add an alumni job board, and after launch we want a Marathi audio story library from our village schools.');
    expect(p.later('alumni job board')).toBe(true);
    expect(p.later('Marathi audio story library')).toBe(true);
  });

  it('reads "Later we can add X, and next year we will build Y"', () => {
    const p = phaseOf('Later we can add printable diet charts, and next year we will build member progress logging.');
    expect(p.later('printable diet charts')).toBe(true);
    expect(p.later('member progress logging')).toBe(true);
  });

  it('reads "Once we get funding" as later', () => {
    const p = phaseOf('We need a website with a trial signup form. Once we get funding we will build a delivery-boy routing app.');
    expect(p.launch('routing app')).toBe(false);
    expect(p.later('routing app')).toBe(true);
  });

  it('splits a verb-last Hinglish later list at "aur"', () => {
    const p = phaseOf('Hume rate catalogue chahiye. Gift wallet aur reward coins hum phase 2 mein add karenge jab orders badhenge.');
    expect(p.later('Gift wallet')).toBe(true);
    expect(p.later('reward coins')).toBe(true);
    expect(p.values.some((v) => /\bhum$/i.test(v))).toBe(false);
  });

  it('keeps "maybe in future X" as a question instead of dropping it', () => {
    const text = 'We need a gallery and a contact form. Maybe in future we can add a referral rewards club.';
    const found = liveQuotes(text, 'referral rewards club');
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((f) => f.label !== 'confirmed')).toBe(true);
  });

  it('cuts a trailing "where ..." clause from a later item', () => {
    const p = phaseOf('Next year we want to build private client galleries where couples pick album photos.');
    expect(p.later('private client galleries')).toBe(true);
  });

  it('keeps a delivery feature ("route tracker for delivery boys") as an item', () => {
    const p = phaseOf('Once we grow, later we can add a full subscription app and route tracker for delivery boys.');
    expect(p.later('route tracker for delivery boys')).toBe(true);
  });

  it('reads "In phase 2 we will add X" after another sentence', () => {
    const p = phaseOf('Do not take foreign donations on the site. In phase 2 we will add an alumni mentorship directory.');
    expect(p.later('alumni mentorship directory')).toBe(true);
  });

  it('does not turn "from our angel group" into a later item', () => {
    const p = phaseOf('We need a landing page. Once we get funding from our angel group, later we can add a subscription app.');
    expect(p.values.some((v) => /^from\b/i.test(v))).toBe(false);
  });

  it('does not carry "- Phase 2: X" to the next bullet', () => {
    const p = phaseOf('Tuition app scope:\n- v1 must ship: chapter notes and OTP login.\n- Phase 2: weekly parent SMS digest.\n- Like PhysicsWallah has live quiz polls inside classes, students love that.');
    expect(p.laterValues.some((v) => /students love that/i.test(v))).toBe(false);
    expect(p.later('weekly parent SMS digest')).toBe(true);
  });

  it('reads "Once we get funding: AI photo doubt-solver scanner" as a later item', () => {
    const p = phaseOf('Tuition app scope:\n- v1 must ship: chapter notes and OTP login.\n- Once we get funding: AI photo doubt-solver scanner.');
    expect(p.later('AI photo doubt-solver scanner')).toBe(true);
  });

  it('does not confirm a platform named only for a later app', () => {
    const p = phaseOf('Website first with a trial signup form. Once we get funding we will build a native Android routing app.');
    expect(p.r.findings.some((f) => f.decision === 'platform' && f.label === 'confirmed')).toBe(false);
    expect(p.later('native Android routing app')).toBe(true);
  });

  it('reads "Right now launch needs X" as a request, not as how things work today', () => {
    const p = phaseOf('We want a website for our dance academy. Right now launch needs batch timings and a guru biography.');
    expect(p.launch('batch timings')).toBe(true);
    expect(p.launch('guru biography')).toBe(true);
  });

  it('reads "our old brochure microsite had X" as past, also after a "- Phase 2:" bullet', () => {
    const p = phaseOf('Kitchen showroom brief:\n- Launch: catalogue site, PDF brochure, WhatsApp visit request.\n- Phase 2: dealer login.\n- Note: our old brochure microsite had a chat auto-bot, not sure it worked.');
    expect(p.launch('microsite')).toBe(false);
  });
});

describe('development-half patterns (dev set L)', () => {
  it('reads "MVP = a, b and c" as the launch list', () => {
    const p = phaseOf('Sam: the yoga app. MVP = class calendar, member check-in via QR code and renewal reminders\nSam: trainer booking is for v2');
    expect(p.launch('member check-in')).toBe(true);
  });

  it('reads "Want a simple X: a, b, c" including the first item', () => {
    const p = phaseOf('Want a simple reporting dashboard on the web: revenue by branch, top 10 clients, CSV download.');
    expect(p.launch('revenue by branch')).toBe(true);
  });

  it('keeps a listed item that mentions prices ("Test list with prices")', () => {
    const p = phaseOf('Diagnostic lab website\n\nTo start with:\n- Test list with prices\n- Home sample collection booking');
    expect(p.launch('Test list with prices')).toBe(true);
  });

  it('reads "X with Y can be considered in phase 2" as later for the whole X', () => {
    const p = phaseOf('For the first version: course pages and an enquiry form.\n\nA student portal with mock tests can be considered in phase 2.');
    expect(p.launch('student portal')).toBe(false);
    expect(p.later('student portal')).toBe(true);
  });

  it('reads a "No:" label line as an exclusion', () => {
    const r = analyze('Lab website.\nNo: blog\n- No: insurance claim processing', { now: NOW });
    const ex = r.findings.filter((f) => f.kind === 'exclusion' && f.label === 'confirmed').map((f) => f.value);
    expect(ex).toEqual(expect.arrayContaining(['Blog', 'Insurance claim processing']));
    expect(r.findings.some((f) => f.value === 'Blog' && f.kind !== 'exclusion' && f.label === 'confirmed')).toBe(false);
  });

  it('keeps the website at launch when only a relative clause is deferred', () => {
    const p = phaseOf('We need a website with online booking that can be added later.');
    expect(p.launch('website')).toBe(true);
  });
});

