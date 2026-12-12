/**
 * Patterns found by reading the first run of blind Set 7 (gates/engine5). Every sentence here is new
 * wording, not a Set 7 sentence, so the fixes are tested as patterns rather than as remembered inputs.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../index';
import type { DecisionKey, Finding, Review } from '../types';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const run = (t: string) => analyze(t, { now: NOW });
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const confirmed = (r: Review, decision?: DecisionKey) =>
  r.findings.filter((f) => on(f) && f.label === 'confirmed' && (!decision || f.decision === decision));
const quoted = (r: Review, words: string) => r.findings.filter((f) => on(f) && f.spans.some((s) => s.text.toLowerCase().includes(words.toLowerCase())));
const confirmedQuoting = (r: Review, words: string, decision?: DecisionKey) =>
  quoted(r, words).filter((f) => f.label === 'confirmed' && (!decision || f.decision === decision));
const status = (r: Review, key: DecisionKey) => r.decisions.find((d) => d.key === key)!.label;

describe('someone else\'s idea is never a confirmed requirement', () => {
  it('"<someone> suggested X, I am not sure about it" leaves X open', () => {
    const r = run('Need a website for my salon. My uncle suggested a booking system, I am not sure about it.');
    expect(confirmedQuoting(r, 'booking')).toEqual([]);
    expect(quoted(r, 'booking').some((f) => f.label === 'unclear')).toBe(true);
  });
  it('"<group> have discussed X, but nobody has agreed to it" leaves X open', () => {
    const r = run('We need a landing page. Some investors have discussed a Stripe checkout, but nobody has agreed to it.');
    expect(confirmedQuoting(r, 'Stripe')).toEqual([]);
    expect(confirmedQuoting(r, 'checkout')).toEqual([]);
  });
  it('"<Name>\'s brother says X is good, we will look at it later" leaves X open', () => {
    const r = run('We want a portfolio site in Framer. Ravi\'s brother says Mailchimp is good, we will look at it later.');
    expect(confirmedQuoting(r, 'Mailchimp')).toEqual([]);
    expect(confirmedQuoting(r, 'Framer', 'platform')).toHaveLength(1);
  });
  it('"<Name> proposed X" on its own is not confirmed', () => {
    const r = run('Build us a booking app. Mr. Menon proposed a Razorpay integration for deposits.');
    expect(confirmedQuoting(r, 'Razorpay')).toEqual([]);
  });
  it('the client\'s own definite request after a teammate\'s idea stays confirmed', () => {
    const r = run('We need an online store on Shopify. Payments through Razorpay, that is final.');
    expect(confirmedQuoting(r, 'Razorpay', 'integrations')).toHaveLength(1);
  });
});

describe('words inside a hyphenated compound do not match the lexicon', () => {
  it('"shop-floor footage" is not an online shop', () => {
    const r = run('We need a training video. We will give you 40 minutes of shop-floor footage.');
    expect(confirmedQuoting(r, 'shop', 'features')).toEqual([]);
    expect(confirmed(r, 'features').some((f) => /shop/i.test(f.value))).toBe(false);
  });
  it('a lexicon word before "-only" still counts ("WhatsApp-only enquiries" style)', () => {
    const r = run('Simple website, Android-only app later. Add a contact form.');
    expect(confirmedQuoting(r, 'contact form', 'features')).toHaveLength(1);
  });
});

describe('an approved budget is a budget, not sign-off', () => {
  it('"The approved budget is ₹X" confirms the budget and no acceptance criterion', () => {
    const r = run('The approved budget is ₹2,00,000 for the whole site.');
    expect(confirmed(r, 'acceptance')).toEqual([]);
    expect(confirmed(r, 'budget').map((f) => f.value)).toEqual(['₹2,00,000']);
  });
  it('"Budget approved: $X" confirms no acceptance criterion', () => {
    const r = run('Website for our dental clinic. Budget approved: $5,000.');
    expect(confirmed(r, 'acceptance')).toEqual([]);
  });
  it('real sign-off wording still counts', () => {
    const r = run('Build a website. The manager approves the final design before launch.');
    expect(confirmed(r, 'acceptance')).toHaveLength(1);
  });
});

describe('WhatsApp used as a verb is not a WhatsApp feature', () => {
  it('"I\'ll WhatsApp you the photos" is not a chat button', () => {
    const r = run('Need a website for my café. I\'ll WhatsApp you the menu photos tonight.');
    expect(confirmedQuoting(r, 'WhatsApp', 'features')).toEqual([]);
  });
  it('a WhatsApp button, and customers who WhatsApp us, still count', () => {
    expect(confirmedQuoting(run('Website with a button to WhatsApp us.'), 'WhatsApp', 'features')).toHaveLength(1);
    expect(confirmedQuoting(run('Customers can WhatsApp us from the site.'), 'WhatsApp', 'features')).toHaveLength(1);
  });
});

describe('a singular "page/section for ..." describes one thing, not a list of pages', () => {
  it('"a merch section for t-shirts and mugs" makes no T-shirts or Mugs pages', () => {
    const r = run('Website for our band. Also a merch section for t-shirts and mugs.');
    expect(confirmed(r, 'pages').filter((f) => /t-shirts|mugs/i.test(f.value))).toEqual([]);
  });
  it('"a landing page for our bakery, Squarespace only" makes no "Squarespace only page"', () => {
    const r = run('Need a single landing page for our bakery, Squarespace only, live by 20 January 2027.');
    expect(confirmed(r, 'pages').filter((f) => /squarespace/i.test(f.value))).toEqual([]);
    expect(confirmedQuoting(r, 'Squarespace', 'platform')).toHaveLength(1);
  });
  it('plural or colon page lists still work', () => {
    const r = run('Website with pages: Home, Menu and Contact.');
    expect(confirmed(r, 'pages').map((f) => f.value).sort()).toEqual(['Contact page', 'Home page', 'Menu page']);
  });
});

describe('a list of user roles is not an admin dashboard', () => {
  it('"Two user roles: Admin and Editor" confirms no Admin dashboard', () => {
    const r = run('We need an internal tool. Two user roles: Admin and Editor.');
    expect(confirmed(r, 'features').filter((f) => f.value === 'Admin dashboard')).toEqual([]);
  });
  it('an admin panel is still a feature', () => {
    expect(confirmed(run('Online store with an admin panel for orders.'), 'features').some((f) => f.value === 'Admin dashboard')).toBe(true);
  });
});

describe('an event date is not a competing launch date', () => {
  it('"The conference runs on 10 May 2027, so the site must be live by 20 April 2027" confirms 20 April', () => {
    const r = run('The conference runs on 10 May 2027, so the site must be live by 20 April 2027.');
    expect(status(r, 'deadline')).toBe('confirmed');
    expect(confirmed(r, 'deadline').map((f) => f.spans[0]!.text)).toEqual(['20 April 2027']);
  });
  it('"The festival takes place on 6 March 2027. The microsite must go live by 1 February 2027." confirms 1 February', () => {
    const r = run('The festival takes place on 6 March 2027. The microsite must go live by 1 February 2027.');
    expect(status(r, 'deadline')).toBe('confirmed');
    expect(confirmed(r, 'deadline').map((f) => f.spans[0]!.text)).toEqual(['1 February 2027']);
  });
  it('two launch dates still conflict', () => {
    const r = run('The site must be live by 10 March 2027. Actually we need it live by 2 March 2027.');
    expect(status(r, 'deadline')).toBe('unclear');
  });
});

describe('money that is not this project\'s price does not unsettle a stated budget', () => {
  const settled = (t: string) => {
    const r = run(t);
    return { budget: status(r, 'budget'), values: confirmed(r, 'budget').map((f) => f.value) };
  };
  it('a per-unit price next to the budget', () => {
    expect(settled('Budget: ₹50,000 for the website. Our classes cost ₹1,200 per month.')).toEqual({ budget: 'confirmed', values: ['₹50,000'] });
  });
  it.each([
    'The project budget is $600 and the designer charges $100 per illustration.',
    'The project budget is $600 and the artist quoted $150 per poster.',
    'The project budget is $600 and filming is $50 an hour.',
    'The rate is $30 per hour and the total budget is $600.',
    'The production budget is $600 and translation costs $10 per page.',
    'The project budget is $600 plus a quote of $4 per printed card.',
  ])('keeps the total separate from a production rate in %s', text => {
    expect(settled(text)).toEqual({ budget: 'confirmed', values: ['$600'] });
  });
  it('does not misread per our agreement as a unit price', () => {
    expect(settled('The project budget is $600 per our agreement.')).toEqual({ budget: 'confirmed', values: ['$600'] });
  });
  it('a consultation fee next to the budget', () => {
    expect(settled('Consultation fee is ₹500. Budget ₹1 lakh for the app.')).toEqual({ budget: 'confirmed', values: ['₹1 lakh'] });
  });
  it('a previous agency quote next to the budget', () => {
    expect(settled('The previous agency quoted ₹90,000, which we declined. Our budget is ₹60,000.')).toEqual({ budget: 'confirmed', values: ['₹60,000'] });
  });
  it('last year\'s event cost next to the budget', () => {
    expect(settled('Last year the event cost ₹5 lakh to run. Our budget for this site is ₹40,000.')).toEqual({ budget: 'confirmed', values: ['₹40,000'] });
  });
  it('printing per copy next to a design budget', () => {
    expect(settled('Budget: ₹30,000 for design; printing is separate at ₹90 per copy.')).toEqual({ budget: 'confirmed', values: ['₹30,000'] });
  });
  it('two real budgets still conflict', () => {
    expect(settled('Budget is ₹40,000. Actually our budget is ₹55,000.').budget).toBe('unclear');
  });
});

describe('a later "skip X" takes back what was asked for earlier', () => {
  it('"Also an online store for candles. Actually skip the online store" leaves no confirmed store', () => {
    const r = run('Website for my candle studio. Also an online store for candles. Actually skip the online store, we sell at markets only.');
    expect(confirmed(r).filter((f) => f.decision !== 'exclusions' && /store|shop/i.test(f.value))).toEqual([]);
    expect(r.findings.some((f) => on(f) && f.decision === 'exclusions' && /store/i.test(f.value))).toBe(true);
  });
  it('"Add a blog. Actually, drop the blog." leaves the blog open or excluded, never confirmed', () => {
    const r = run('Website for my studio. Add a blog and a gallery. Actually, drop the blog.');
    expect(confirmed(r, 'features').filter((f) => f.value === 'Blog')).toEqual([]);
  });
});

describe('who supplies the text and the files', () => {
  const owner = (t: string, decision: DecisionKey) => confirmed(run(t), decision).length > 0;
  it('an organisation that will provide the material', () => {
    expect(owner('The committee will provide the photographs.', 'assets')).toBe(true);
    expect(owner('The Trust will supply all text in Kannada and English.', 'content')).toBe(true);
  });
  it('the object first: "Logo we have, will share it", "Photos I will arrange"', () => {
    expect(owner('Logo we have, will share it.', 'assets')).toBe(true);
    expect(owner('Photos I will arrange from my phone.', 'assets')).toBe(true);
    expect(owner('Photos of the couple I\'ll WhatsApp tomorrow.', 'assets')).toBe(true);
  });
  it('present tense team ownership and recorded narration', () => {
    expect(owner('Our teachers write all the questions; you only do layout.', 'content')).toBe(true);
    expect(owner('I\'ll record the narration myself.', 'content')).toBe(true);
  });
  it('someone who does not have the files is not confirmed as supplying them', () => {
    expect(owner('We don\'t have a logo yet.', 'assets')).toBe(false);
  });
});

describe('the piece of work is found however it is named', () => {
  const deliverables = (t: string) => confirmed(run(t), 'deliverable').map((f) => f.value);
  it('a greeting without a comma does not hide the request', () => {
    expect(deliverables('Sir we need a training video for new staff.')).toEqual(['Training video for new staff']);
  });
  it('a web dashboard the client needs is the deliverable', () => {
    expect(deliverables('We need an internal web dashboard built in React.')).toEqual(['Web dashboard']);
    expect(deliverables('Subject: Cold-storage dashboard')).toEqual(['Web dashboard']);
  });
  it('a title line that names the work', () => {
    expect(deliverables('Workbook for Class 6 science, 80 pages, printed copies.')).toEqual(['Workbook for Class 6 science']);
  });
  it('a title line that is a familiar item is not invented into a deliverable', () => {
    expect(deliverables('Google Maps for the shop location.')).toEqual([]);
  });
});

describe('ruled out inside a list', () => {
  const excluded = (t: string) => run(t).findings.filter((f) => on(f) && f.decision === 'exclusions' && f.label === 'confirmed').map((f) => f.value);
  it('", no video" after a list of specs', () => {
    expect(excluded('I want a 30-second jingle, audio only, no video.')).toEqual(['Video']);
  });
  it('"you shoot nothing"', () => {
    expect(excluded('We supply all footage, you shoot nothing.')).toEqual(['Shooting new footage']);
  });
  it('polite fillers are not exclusions', () => {
    expect(excluded('Website for my shop. Thanks, no rush.')).toEqual([]);
  });
});

describe('sections, named services and tools', () => {
  it('"4 sections only: A, B" lists the sections', () => {
    const r = run('One page site with 4 sections only: Story, Menu, Hours, Contact.');
    expect(confirmed(r, 'pages').map((f) => f.value)).toEqual(expect.arrayContaining(['Story section', 'Hours section']));
  });
  it('Google Maps is an integration; a plain map is a feature', () => {
    expect(confirmedQuoting(run('Website for the café. Google Maps for the shop location.'), 'Google Maps', 'integrations')).toHaveLength(1);
    expect(confirmedQuoting(run('Website with a location map.'), 'map', 'features')).toHaveLength(1);
  });
  it('a bracketed aside about later editing does not defer the request', () => {
    const r = run('Layout in Canva please (our team edits later).');
    expect(confirmedQuoting(r, 'Canva', 'platform')).toHaveLength(1);
  });
});

describe('framework names', () => {
  it('"built in React with a Node backend" names React and Node.js', () => {
    const r = run('Dashboard built in React with a Node backend.');
    expect(confirmed(r, 'platform').map((f) => f.value).sort()).toEqual(['Node.js', 'React']);
  });
  it('"react to feedback" is not React', () => {
    expect(confirmed(run('The team must react to feedback quickly.'), 'platform')).toEqual([]);
  });
});
