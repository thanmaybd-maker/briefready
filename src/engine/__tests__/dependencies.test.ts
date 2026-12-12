import { describe, expect, it } from 'vitest';
import { analyze } from '../analyze';
import { verifyGrounding } from '../build';
import { DATA_DEPENDENCIES } from '../data-dependencies';
import { PRODUCTION_DEPENDENCIES } from '../production-dependencies';
import { DEPENDENCIES } from '../dependencies';
import type { Review } from '../types';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const run = (text: string) => analyze(text, { now: NOW });
const tensions = (r: Review, id?: string) => r.findings.filter((f) => f.kind === 'tension' && f.dependency && !f.dismissed && (!id || f.dependency === id));

/** One request where the rule must fire, one where it must stay quiet, and (where the rule has one) one already answered. */
const CASES: { id: string; fire: string; quiet: string; answered?: string }[] = [
  {
    id: 'accounts',
    fire: 'Customers should be able to see their past orders and saved addresses. Nobody should have to create an account to buy.',
    quiet: 'No member dashboard needed. No login.',
    answered: 'Personal member dashboard. No login required — send a private magic link instead.',
  },
  {
    id: 'email-list',
    fire: 'I would like a monthly email newsletter for our customers. Privacy matters, so we do not collect email addresses from visitors.',
    quiet: 'No newsletter. We do not collect email addresses.',
    answered: 'A monthly newsletter with an opt-in signup. We do not collect email addresses from anyone else.',
  },
  {
    id: 'booking-calendar',
    fire: 'Patients should be able to pick a slot for a checkup online. No calendar or scheduling system, staff hated the last one.',
    quiet: 'No online booking. Bookings by phone only.',
    answered: 'Clients book appointments through a Calendly embed. No booking system of our own.',
  },
  {
    id: 'self-editing',
    fire: 'The owner should be able to update the menu and prices themselves. We want a plain static site with no admin.',
    quiet: 'We will send you any menu changes on WhatsApp. Plain static site please.',
    answered: 'Staff should be able to update prices themselves through a Google Sheet. Static site only.',
  },
  {
    id: 'data-storage',
    fire: 'Applicants should be able to upload their resumes. Keep it a purely static site with no backend.',
    quiet: 'No file uploads. Static site.',
    answered: 'Admin should be able to export registrations to Excel. Static site; registrations are collected with Google Forms.',
  },
  {
    id: 'third-party-script',
    fire: 'Visitors should be able to talk to us through live chat. The site must run with no third-party scripts or plugins.',
    quiet: 'No live chat. No third-party scripts.',
    answered: 'Add a self-hosted live chat like Chatwoot. No third-party scripts.',
  },
  {
    id: 'analytics-cookies',
    fire: 'We want Google Analytics to see where visitors come from. No cookies at all, we are strict about privacy.',
    quiet: 'No analytics. No cookies.',
    answered: 'Track visitors with Plausible. No cookies.',
  },
  {
    id: 'online-payments',
    fire: 'Parents can pay the fees online by UPI. We do not want to handle any online payments ourselves, so cash only at the office.',
    quiet: 'No online payments. Customers pay at the counter.',
    answered: 'Customers pay by UPI using a QR code on the page. No payment gateway.',
  },
  {
    id: 'second-language',
    fire: 'The site should be in Kannada and English. All content will be in English only.',
    quiet: 'English only is fine.',
    answered: 'Hindi and English versions using Google Translate. Content in English only.',
  },
  {
    id: 'user-posts',
    fire: 'Customers can leave reviews and ratings on each product. We have no time to moderate anything.',
    quiet: 'Show our Google reviews on the homepage. No time to moderate.',
    answered: 'Customers can leave reviews. We will approve reviews before they appear. No login.',
  },
  {
    id: 'push-notifications',
    fire: 'Members get push notifications for class reminders. We just want a website, no app.',
    quiet: 'A Flutter app for iOS and Android with push notifications.',
    answered: 'Push notifications for offers through a PWA. Website only, no app.',
  },
  {
    id: 'delivery',
    fire: 'Customers in other cities should get home delivery. For now it is pickup only from the bakery.',
    quiet: 'No home delivery. Pickup only.',
  },
  {
    id: 'own-domain',
    fire: 'Set up professional email addresses for our team. We do not want to buy a domain, a free subdomain is fine.',
    quiet: 'We already own our domain and want professional email addresses.',
  },
  {
    id: 'search-visibility',
    fire: 'We want good SEO so parents find us on Google. The portal is for internal use only.',
    quiet: 'Good SEO please, we want to rank on Google.',
  },
  {
    id: 'running-costs',
    fire: 'Send SMS reminders before each appointment. No monthly costs, we pay once and that is it.',
    quiet: 'Email reminders before each appointment. No monthly costs.',
  },
  {
    id: 'whatsapp-number',
    fire: 'Add a WhatsApp order button on every page. We do not want to show our personal number on the site.',
    quiet: 'We do not want to show our number. Use a contact form.',
    answered: 'WhatsApp chat button using a separate business number. Do not show my personal number.',
  },
  {
    id: 'offline-live',
    fire: 'The site must load fully on the expo laptop with the internet switched off. The home page should show our latest Instagram posts as they come.',
    quiet: 'Show a gallery of past events. It must work offline at expos.',
    answered: 'Show our latest Instagram posts, and when the expo laptop is offline show the last saved posts. It must work offline.',
  },
  {
    id: 'heavy-media',
    fire: 'Most buyers are on slow data, so every page must open quickly on a 2G connection. The home page should have a full-screen HD video of our weavers.',
    quiet: 'Every page must open quickly on 2G. Use small photos of the weavers.',
    answered: 'A background video of the weavers on desktop, with a still photo on slow connections. Pages must open quickly on 2G.',
  },
  {
    id: 'sync-without-server',
    fire: 'Write notes on your phone and continue the same notes on your laptop. Nothing a user types is ever stored on our servers.',
    quiet: 'Notes stay inside the browser on one device. Nothing is stored on our servers.',
    answered: 'Continue the same notes on your laptop through end-to-end encrypted sync. Nothing readable is stored on our servers.',
  },
  {
    id: 'contact-alerts',
    fire: 'Owners get an SMS reminder a day before each grooming slot. The booking form must not ask for any phone number.',
    quiet: 'No SMS reminders. The booking form must not ask for any phone number.',
    answered: 'Owners get an SMS reminder a day before each slot through a WhatsApp group they join. The form must not ask for any phone number.',
  },
  {
    id: 'shared-state',
    fire: 'Once a guest books a room for a night, nobody else can double-book it. No database or server, please.',
    quiet: 'Guests send an enquiry and we confirm by phone. No database or server, please.',
    answered: 'Once a guest books a room, nobody else can double-book it; we embed SimplyBook for that. No database or server of our own.',
  },
  {
    id: 'map-address',
    fire: 'Add a Google map with directions to our kitchen. I bake from home so do not show my home address.',
    quiet: 'No map needed. Do not show my address.',
  },
];

describe('dependency table', () => {
  it.each(['Maybe we need', 'Later we want', 'Do not collect', 'Our accountant says we need'])('does not turn a tentative or excluded collection period into a firm one: %s', (lead) => {
    const result = run(lead + ' eight full days of responses after launch. Deliver the finished report by Friday of the same week.');
    expect(result.findings.some((f) => f.dependency === 'collection-window')).toBe(false);
  });
  it('has at least 15 rules with unique ids, and every rule is tested below', () => {
    expect(DEPENDENCIES.length).toBeGreaterThanOrEqual(15);
    const ids = DEPENDENCIES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The two extension suites check their own positive and negative case tables.
    expect([...CASES, ...DATA_DEPENDENCIES, ...PRODUCTION_DEPENDENCIES].map((c) => c.id).sort()).toEqual([...ids].sort());
  });
  it('no rule regex is global (stateful .exec)', () => {
    for (const r of DEPENDENCIES) for (const x of [r.want, r.rulesOut, r.unless]) expect(x?.global ?? false).toBe(false);
  });
});

describe('Round 3 L7 patterns (blind set A2 read-back; new wording, not A2 sentences)', () => {
  it('"must not load anything from outside companies" rules out an embedded map', () => {
    const r = run('Please put a Google Map of our shop on the contact page. Our auditor says the site must not load anything from outside servers.');
    const f = tensions(r, 'third-party-script')[0];
    expect(f?.spans.map((s) => s.text).join(' | ')).toMatch(/Google Map.*\|.*must not load anything from outside servers/);
  });

  it('"every script, font and image should come from our own server" rules out a chat widget', () => {
    const r = run('Add a live chat bubble for buyers. Every script, font and icon should come from our own server.');
    expect(tensions(r, 'third-party-script')).toHaveLength(1);
  });

  it('own-server wording alone, with no third-party feature, stays quiet', () => {
    const r = run('Simple brochure site for a law firm. Every script, font and image should come from our own server.');
    expect(tensions(r, 'third-party-script')).toEqual([]);
  });

  it('a heavy video is set against the named connection speed, not a passing description', () => {
    const r = run('Most visitors are farmers on cheap phones and patchy signal, so every page must open on a 3G connection. Put a looping HD drone video behind the home page banner.');
    const f = tensions(r, 'heavy-media')[0]!;
    expect(f.spans[1]!.text).toMatch(/3G/);
  });

  it('a ruling-out said twice in one sentence is quoted whole', () => {
    const text = 'Buyers must pay online by UPI when they order. We are cash on delivery only, I do not want any payment gateway near the money.';
    const r = run(text);
    const f = tensions(r, 'online-payments')[0]!;
    expect(f.spans[1]!.text).toMatch(/cash on delivery only.*payment gateway/);
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });
});


describe('critic review C7-C8 (11 Dec): answers and references', () => {
  it('a negated answer does not silence the rule ("No magic links")', () => {
    const r = run('Customers should see their past orders. Nobody should have to create an account. No magic links either.');
    expect(tensions(r, 'accounts')).toHaveLength(1);
  });

  it('a stated answer still silences it ("send a magic link instead")', () => {
    const r = run('Customers should see their past orders. Nobody should have to create an account; send a magic link instead.');
    expect(tensions(r, 'accounts')).toEqual([]);
  });

  it('a competitor or admired site is not the client asking or ruling out', () => {
    expect(tensions(run('I like how Swiggy lets customers see their past orders. Nobody should have to create an account here.'), 'accounts')).toEqual([]);
    expect(tensions(run("My competitor's site has no login. We want customers to see their past orders."), 'accounts')).toEqual([]);
  });

  it('a past tool named before "so … this time" does not hide the present ruling-out (L10)', () => {
    expect(tensions(run('Patients should pick a visit slot online. We used a booking tool before and staff hated it, so no calendar or scheduling system this time.'), 'booking-calendar')).toHaveLength(1);
    expect(tensions(run('Patients should pick a visit slot online. We tried a calendar app earlier and nobody liked it, so no calendar or scheduling system now.'), 'booking-calendar')).toHaveLength(1);
  });

  it('near misses stay quiet (tester report, 11 Dec): offline pay, a different place, a plain link, edits by email', () => {
    const clashes = (r: Review) => r.findings.filter((f) => (f.kind === 'tension' || f.kind === 'conflict') && !f.dismissed);
    expect(clashes(run('Sweet shop site with menu. Buyers pay on delivery by GPay. No online payment on the site.'))).toEqual([]);
    expect(tensions(run('Tailor site. Show a map of our studio. My home address must stay private.'), 'map-address')).toEqual([]);
    expect(tensions(run('Salon site. No third-party scripts. Just a button linking to our Google Maps page.'), 'third-party-script')).toEqual([]);
    expect(tensions(run('Bakery site. Pure static site. The manager can change prices by messaging you on WhatsApp.'), 'self-editing')).toEqual([]);
  });
  it('the real conflicts beside those near misses still fire', () => {
    const clashes = (r: Review) => r.findings.filter((f) => (f.kind === 'tension' || f.kind === 'conflict') && !f.dismissed);
    expect(clashes(run('Sweet shop site. Buyers should pay online by GPay at checkout. No online payment on the site.'))).toHaveLength(1);
    expect(tensions(run('Tailor site. Show a map of our studio. Our address must stay private.'), 'map-address')).toHaveLength(1);
    expect(tensions(run('Tailor site. Show a map of our studio. My studio is in a back room of our house, so my home address must stay private.'), 'map-address')).toHaveLength(1);
    expect(tensions(run('Salon site. No third-party scripts. Embed our Google Maps location on the contact page.'), 'third-party-script')).toHaveLength(1);
    expect(tensions(run('Bakery site. Pure static site. The manager should be able to update prices herself.'), 'self-editing')).toHaveLength(1);
  });

  it('a past project said after the ruling-out does not hide it', () => {
    const r = run('Staff should update menu prices themselves. We want a plain static site with no admin area, because our last WordPress site got hacked.');
    expect(tensions(r, 'self-editing')).toHaveLength(1);
  });
});

describe.each(CASES)('rule $id', ({ id, fire, quiet, answered }) => {
  it('fires: one Unclear tension quoting both clauses exactly, with one question', () => {
    const r = run(fire);
    const t = tensions(r, id);
    expect(t).toHaveLength(1);
    const f = t[0]!;
    expect(f.label).toBe('unclear');
    expect(f.spans).toHaveLength(2);
    for (const s of f.spans) expect(fire.slice(s.start, s.end)).toBe(s.text);
    expect(f.spans[0]!.end <= f.spans[1]!.start || f.spans[1]!.end <= f.spans[0]!.start).toBe(true);
    expect(verifyGrounding(fire, r.findings, r.brief).ok).toBe(true);
    const q = r.questions.find((x) => x.text.includes(f.spans[0]!.text.slice(0, 20)) && x.text.includes(f.spans[1]!.text.slice(0, 20)));
    expect(q).toBeDefined();
    expect(q!.text.trim().endsWith('?')).toBe(true);
  });
  it('stays quiet when the feature is negated or nothing rules it out', () => {
    expect(tensions(run(quiet), id)).toHaveLength(0);
  });
  if (answered) {
    it('stays quiet when the request already answers the gap', () => {
      expect(tensions(run(answered), id)).toHaveLength(0);
    });
  }
});

describe('what a dependency tension never does', () => {
  it('ignores a tentative or later want and a want asked as a question', () => {
    for (const t of [
      'Maybe a newsletter one day. We do not collect email addresses.',
      'Customers can see their past orders in phase 2. No login for now.',
      'Can customers see their past orders? No login.',
    ]) expect(tensions(run(t))).toHaveLength(0);
  });
  it('raises nothing on consistent requests', () => {
    for (const t of [
      'For our salon we need clients to book appointments through a Calendly embed and pay a deposit online with Stripe. No online shop and no blog. English only is fine.',
      'An NGO donation site: online donations via Razorpay with receipts emailed automatically, a volunteer signup form and an events page. No shop, no blog and no login for donors.',
      'A Flutter app for our gym: push notifications for class reminders and a member profile. No web admin needed, we manage things in the Firebase console.',
      'A portfolio site with a gallery and a contact form. No blog, no newsletter, no login.',
    ]) expect(tensions(run(t))).toHaveLength(0);
  });
  it('keeps the wanted feature and the exclusion as they were (the tension is added, nothing is removed)', () => {
    const base = 'Customers should be able to see their past orders. No login.';
    const r = run(base);
    expect(tensions(r, 'accounts')).toHaveLength(1);
    expect(r.findings.some((f) => f.kind === 'exclusion' && /login/i.test(f.value))).toBe(true);
  });
  it('the accounts question keeps the Round 2 access-method wording', () => {
    const r = run('Personal member dashboard. No login.');
    expect(r.questions.some((q) => /magic\) link|private/i.test(q.text) && /access/i.test(q.text))).toBe(true);
  });
  it('handles CRLF text with exact quotes', () => {
    const t = 'Visitors should be able to talk to us through live chat.\r\nNo third-party scripts, everything self-hosted.';
    const f = tensions(run(t), 'third-party-script')[0]!;
    for (const s of f.spans) expect(t.slice(s.start, s.end)).toBe(s.text);
  });
});

describe('implied conflicts, critic audit C7', () => {
  it.each([
    ['Need a static HTML only website. Staff must log in and update prices daily.', 'self-editing'],
    ['Build a website for our clinic. Patients should see previous visits without creating an account.', 'accounts'],
  ])('pairs both requirements in %s', (text, id) => {
    const r = run(text);
    const pair = r.findings.filter(f => !f.dismissed && f.kind === 'tension' && f.dependency === id);
    expect(pair).toHaveLength(1);
    expect(pair[0]!.spans).toHaveLength(2);
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it('static HTML with zero admin panel or CMS, while staff log in and update prices themselves', () => {
    const text = 'Need a static HTML website only with zero admin panel or CMS. Our staff must be able to log in and update daily gold rates and product prices themselves every morning.';
    const r = run(text);
    const t = tensions(r, 'self-editing');
    expect(t.length).toBe(1);
    expect(t[0]!.spans.map((s) => s.text).join(' | ')).toMatch(/gold rates/);
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it('patients see past visits without signing up, in one sentence', () => {
    const text = 'Need a website for my dental clinic. Budget 50k or maybe 80k? Launch on 10 Jan or 25 Jan. Also patients should see past visits without signing up. No blog.';
    const r = run(text);
    const t = tensions(r, 'accounts');
    expect(t.length).toBe(1);
    expect(t[0]!.spans.map((s) => s.text).join(' | ')).toMatch(/past visits.*\|.*signing up|signing up.*\|.*past visits/);
    expect(verifyGrounding(text, r.findings, r.brief).ok).toBe(true);
  });

  it.each([
    ['past visits behind a login', 'Patients should see their past visits after they log in. No blog.', 'accounts'],
    ['a redesign is not self-editing', 'We want to update our old website. A plain static site is fine.', 'self-editing'],
    ['changes sent to the developer', 'Static HTML site only. We will update prices ourselves by emailing you the new prices every week.', 'self-editing'],
    ['an old site that had no login', 'Our old site had no login and patients could not see past visits. Now patients should see past visits after logging in.', 'accounts'],
  ])('stays quiet: %s', (_label, text, id) => {
    expect(tensions(run(text), id)).toEqual([]);
  });
});

describe('self-editing stays quiet when the developer applies the changes (A2-15 regression from be71375)', () => {
  it('"I will email you ... and you will update it" on a static site raises no alarm', () => {
    const text = 'Keep it a static site with no CMS and no admin login. If I want to change a price or add an album, I will email you the photos and the text and you will update it within two days.';
    expect(tensions(run(text), 'self-editing')).toEqual([]);
  });

  it('an asset handover by email does not hide a real self-editing gap', () => {
    const text = 'Static site only, no CMS. Our staff must update the prices themselves every morning. I will email you the photos for the gallery.';
    expect(tensions(run(text), 'self-editing').length).toBe(1);
  });
});
