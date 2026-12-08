/**
 * Patterns found overnight on 8 Dec 2026: by the upgraded adversarial sweep (I6 and I8, text pasted from
 * phones, WhatsApp and Word) and by the first run of blind Set 9 (gates/overnight/set9.json). Every sentence
 * here is new wording, not a Set 9 sentence, so each fix is tested as a pattern rather than as a remembered
 * input.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';
import type { DecisionKey, Finding, Review } from '../types';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quoted = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const confirmedQuoting = (r: Review, words: string, decision?: DecisionKey) =>
  quoted(r, words).filter((f) => f.label === 'confirmed' && f.kind !== 'exclusion' && (!decision || f.decision === decision));
const excluded = (r: Review, words: string) => quoted(r, words).filter((f) => f.kind === 'exclusion' && f.label === 'confirmed');
const verbatim = (r: Review, text: string) => r.findings.every((f) => f.spans.every((s) => s.doc !== 'request' || text.slice(s.start, s.end) === s.text));

describe('text pasted from phones, WhatsApp and Word reads like typed text (sweep I6, I8)', () => {
  const ZWSP = '​';
  const LRM = '‎';
  const NBSP = ' ';

  it('a zero-width space after the first word does not hide a condition', () => {
    const text = `Need a website for my tailoring unit. If${ZWSP} there is money left, a chatbot.`;
    const r = run(text);
    expect(confirmedQuoting(r, 'chatbot')).toEqual([]);
    expect(verbatim(r, text)).toBe(true);
  });

  it('a direction mark does not hide that someone else had the idea', () => {
    const text = `We need a site for our pickle brand. My${LRM} uncle says we should add a forum.`;
    const r = run(text);
    expect(confirmedQuoting(r, 'forum')).toEqual([]);
  });

  it('a no-break space does not hide a budget condition', () => {
    const r = run(`Landing page for my driving school. If${NBSP}budget allows, add a booking system.`);
    expect(confirmedQuoting(r, 'booking')).toEqual([]);
  });

  it('an iPhone apostrophe ("don’t") still rules the thing out, and quotes stay verbatim', () => {
    const text = 'Website for our printing press, 4 pages. We don’t want a newsletter signup.';
    const r = run(text);
    expect(excluded(r, 'newsletter')).toHaveLength(1);
    expect(verbatim(r, text)).toBe(true);
  });

  it('a quote that spans a curly apostrophe keeps it exactly as the client typed it', () => {
    const text = 'Need a website for Lakshmi’s Tiffin Centre by 12 March.';
    const r = run(text);
    expect(verbatim(r, text)).toBe(true);
    expect(r.findings.some((f) => f.spans.some((s) => s.text.includes('’')))).toBe(r.findings.some((f) => f.spans.some((s) => s.start <= text.indexOf('’') && s.end > text.indexOf('’'))));
  });

  it('a zero-width space inside a negation still rules the thing out', () => {
    const r = run(`Catalogue site for our rice mill. No${ZWSP} forum please.`);
    expect(excluded(r, 'forum')).toHaveLength(1);
  });

  it('quotes never start or end on an invisible character', () => {
    const text = `Hi${ZWSP} I run a florist in Hubli and need a 3-page website${ZWSP} by 12 March.${LRM}`;
    const r = run(text);
    expect(verbatim(r, text)).toBe(true);
    for (const f of r.findings) for (const s of f.spans) {
      expect(s.text.startsWith(ZWSP) || s.text.startsWith(LRM)).toBe(false);
      expect(s.text.endsWith(ZWSP) || s.text.endsWith(LRM)).toBe(false);
    }
  });

  it('a sentence that starts with an emoji keeps its condition or its attribution', () => {
    const a = run('Please build a site for my dental clinic, live by 2nd June. 🔥 If budget allows, add a blog. ✅');
    expect(confirmedQuoting(a, 'blog')).toEqual([]);
    const b = run('We need a website for our steel trading firm. 👍 My co-founder says we should add an admin dashboard.');
    expect(confirmedQuoting(b, 'dashboard')).toEqual([]);
    const c = run('Need a landing page for my yoga studio 😊 no forum please');
    expect(excluded(c, 'forum')).toHaveLength(1);
  });

  it('emoji between sentences change nothing', () => {
    const plain = 'We need a website for our bakery. Maybe a blog later. No online shop.';
    const deco = 'We need a website for our bakery. 🙏 Maybe a blog later. 🔥 No online shop. 👍';
    const sig = (r: Review) => r.findings.filter(on).map((f) => `${f.decision}|${f.kind}|${f.label}`).sort().join(',');
    expect(sig(run(deco))).toBe(sig(run(plain)));
  });
});

describe('someone else\'s idea stays open however the person is named (Set 9 first run)', () => {
  const confirmedIn = (r: Review, decision: DecisionKey) => r.findings.filter((f) => on(f) && f.label === 'confirmed' && f.kind === 'item' && f.decision === decision);

  it('a role typed without "my" or "the" ("treasurer says add …")', () => {
    const r = run('Need a website for our dance school. treasurer says add a donation page.');
    expect(confirmedQuoting(r, 'donation')).toEqual([]);
  });

  it('a possessive chain ("my manager\'s wife suggests …")', () => {
    const r = run('We need a website for our tile showroom. My manager\'s wife suggests we use Wix.');
    expect(confirmedIn(r, 'platform')).toEqual([]);
  });

  it('a title with a capitalised office before it, and "has asked for"', () => {
    const r = run('Need an app for the cooperative. The District Collector has asked for a members area.');
    expect(quoted(r, 'members area').some((f) => f.label === 'confirmed')).toBe(true);
    const doubted = run('Need an app for the cooperative. The District Collector has asked for a members area, but I will check with the committee first.');
    expect(confirmedQuoting(doubted, 'members area')).toEqual([]);
  });

  it('a voice-note filler before the person ("Hmm, my brother says use Hostinger")', () => {
    const r = run('We need a website for our tuition classes. Hmm, my brother says use Hostinger.');
    expect(confirmedIn(r, 'hosting')).toEqual([]);
  });

  it('the client\'s own item with "I will confirm with … first" is not settled', () => {
    const r = run('We need a gallery page, but I will confirm with my partner first.');
    expect(confirmedQuoting(r, 'gallery')).toEqual([]);
  });
});

describe('hosting is settled only when the client says who provides it (Set 9 first run)', () => {
  const hosting = (t: string) => run(t).findings.filter((f) => on(f) && f.decision === 'hosting');

  it('not knowing is never a hosting decision', () => {
    for (const t of ['Need a portfolio site. We have no clue about the domain.', 'Need a portfolio site. domain idk what that is', 'Need a portfolio site. Hosting, use whatever is cheapest.']) {
      expect(hosting(t).filter((f) => f.label === 'confirmed')).toEqual([]);
    }
  });

  it('"we will arrange hosting" settles it', () => {
    const r = hosting('Need a portfolio site. The domain we will arrange ourselves.');
    expect(r.some((f) => f.label === 'confirmed')).toBe(true);
  });

  it('a question about hosting is not settled', () => {
    expect(hosting('Need a portfolio site. Can you also set up the hosting?').filter((f) => f.label === 'confirmed')).toEqual([]);
  });
});

describe('the delivery date is the one the client ties to the work (Set 9 first run)', () => {
  const deadlines = (t: string) => run(t).findings.filter((f) => on(f) && f.decision === 'deadline');

  it('"we have an audit on DATE, so … ready by DATE" keeps only the delivery date', () => {
    const d = deadlines('We need a stock dashboard. We have an audit on 9 May, so the dashboard must be ready by 30 April.');
    expect(d.filter((f) => f.kind === 'conflict')).toEqual([]);
    expect(d.some((f) => f.label === 'confirmed' && f.spans.some((s) => s.text.includes('30 April')))).toBe(true);
  });

  it('"Earlier I said …, but now the deadline is …" settles on the new date', () => {
    const d = deadlines('We need a booking site. Earlier I said March, but now the deadline is 15 April.');
    expect(d.filter((f) => f.kind === 'conflict')).toEqual([]);
    expect(d.some((f) => f.label === 'confirmed' && f.spans.some((s) => s.text.includes('15 April')))).toBe(true);
  });

  it('a purpose feature stops before "connected with …, done by …", so both are still read', () => {
    const r = run('Need a web app for our textile unit to record dye batches, connected with Tally, done by 20 January.');
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.label === 'confirmed')).toBe(true);
    expect(r.findings.some((f) => on(f) && f.decision === 'features' && f.spans.some((s) => s.text.includes('20 January')))).toBe(false);
  });
});

describe('the budget is the client\'s own money (Set 9 first run)', () => {
  const budgets = (t: string) => run(t).findings.filter((f) => on(f) && f.decision === 'budget');

  it('someone else\'s spend in the same sentence is context, not a second budget', () => {
    for (const t of ['Need an app for our dairy. Budget is 30k, my neighbour paid 70k for his.', 'Website for our clinic, budget 25k, our competitor spent 2 lakh on theirs.']) {
      const b = budgets(t);
      expect(b.filter((f) => f.kind === 'conflict')).toEqual([]);
      expect(b.filter((f) => f.label === 'confirmed')).toHaveLength(1);
    }
  });

  it('"We have 80k, that\'s final" is the budget; "We have 2 lakh customers" is not money for the project', () => {
    expect(budgets('Need an app for our school. We have 80k, that\'s final.').some((f) => f.label === 'confirmed')).toBe(true);
    expect(budgets('We have 2 lakh customers in Pune and need an app.')).toEqual([]);
  });

  it('a sanctioned or allocated fund is the budget', () => {
    expect(budgets('Need a portal for the block office. Our allocated fund is Rs 90,000 for this year.').some((f) => f.label === 'confirmed')).toBe(true);
  });
});

describe('languages, assets, features, platforms and page lists a client states plainly (Set 9 first run)', () => {
  const confirmedIn = (r: Review, decision: DecisionKey) => r.findings.filter((f) => on(f) && f.label === 'confirmed' && f.decision === decision);

  it('content languages: "available in Tamil and English", "Marathi and English pages", "Telugu only"', () => {
    for (const t of ['Need a site for our weaving society. It must be available in Tamil and English.', '- Marathi and English pages\n- Budget: 40k', 'Need an app for the milk route. Telugu language only for the app.']) {
      expect(confirmedIn(run(t), 'content')).toHaveLength(1);
    }
  });

  it('a question or a hedge about a language is not settled', () => {
    expect(confirmedIn(run('Need an app for the milk route. Will Telugu screens be possible?'), 'content')).toEqual([]);
    expect(confirmedIn(run('Need an app for the milk route. Maybe Telugu and English later.'), 'content')).toEqual([]);
  });

  it('assets: Hinglish possession, "will send" without a subject, and the client\'s team shooting the videos', () => {
    expect(confirmedIn(run('website chahiye for our ghee brand. photos humare paas hain, will send.'), 'assets')).toHaveLength(1);
    expect(confirmedIn(run('We want an app for our yoga school. Our instructors will shoot the videos themselves.'), 'assets')).toHaveLength(1);
    expect(confirmedIn(run('Can you send the photos?'), 'assets')).toEqual([]);
  });

  it('features named as nouns: reminders, attendance tracking, SMS confirmations', () => {
    const r = run('We need an app for our tuition centre. Fee reminders on WhatsApp are a must. Also an attendance register for teachers. Booking confirmation by SMS to parents.');
    const values = confirmedIn(r, 'features').map((f) => f.value);
    expect(values).toEqual(expect.arrayContaining(['Reminders', 'Attendance tracking', 'Notifications']));
  });

  it('"Android only" in a chat line is the platform; the platform played down next to it is not', () => {
    const r = run('Asha: We want an app for our library.\nVinod: Android only, iOS users are very few.');
    expect(confirmedIn(r, 'platform').map((f) => f.value)).toEqual(['Android']);
  });

  it('a feature in a chat fragment or after "because" is still read', () => {
    expect(quoted(run('Asha: Need an app for the tuition centre.\nVikram: Also an attendance register for the tutors.'), 'attendance').some((f) => f.label === 'confirmed')).toBe(true);
    expect(quoted(run('Make it 40k, because I also want reminders for fee dates.'), 'reminders').some((f) => f.label === 'confirmed')).toBe(true);
  });

  it('"pages are home, about, menu n contact" is a page list', () => {
    const r = run('need website for my sweet shop, pages are home, about, menu n contact. order form must be there.');
    expect(confirmedIn(r, 'pages').length).toBeGreaterThanOrEqual(4);
  });
});
