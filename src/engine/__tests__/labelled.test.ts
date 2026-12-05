/**
 * Labelled set (PLAN.md section 5): synthetic requests written in the build window,
 * each with hand-labelled expectations. A build fails on ONE unsupported confirmation
 * or ONE missed mandatory item, whatever the totals say.
 *
 * mustConfirm: values that must be Confirmed (deliverables, explicit items).
 * mustNotConfirm: values that must never be Confirmed (hedged, deferred, excluded,
 *   conflicting or merely described). Matched against finding.value, case-insensitive.
 * open: decisions that must stay open (Unclear or Missing).
 */
import { describe, expect, it } from 'vitest';
import { analyze, type DecisionKey, type Review } from '../index';

const NOW = new Date('2026-12-05T12:00:00+05:30');

interface Case {
  name: string;
  text: string;
  mustConfirm?: string[];
  mustNotConfirm?: string[];
  open?: DecisionKey[];
  readiness?: number;
}

const CASES: Case[] = [
  { name: 'empty', text: '', readiness: 0 },
  { name: 'whitespace only', text: '   \n\t  ', readiness: 0 },
  { name: 'repeated wording', text: 'Website website website. We need a website.', mustConfirm: ['Website'], readiness: 1 },
  { name: 'emoji before quotes', text: '🎉🎉 Hi! Need an online store for handmade candles 🕯️ with Razorpay checkout, launch by 15 Jan.',
    mustConfirm: ['Online store', 'Razorpay', '15 Jan (2027-01-15)'], mustNotConfirm: ['Online shop'] },
  { name: 'long email', text: `Hi Thanmay,

Hope you're doing well. I run a small yoga studio in Mysuru and we've been meaning to get a proper website for a while now. Right now everything happens on WhatsApp and Instagram, which is getting messy.

What we'd like: a home page, a class schedule, a page about our teachers, and a contact page. People should be able to book a trial class online. We don't need online payments for now, students pay at the studio. We'll send photos of the studio next week. My nephew already bought the domain on GoDaddy.

Budget is around ₹40,000. We'd love to launch before 1 February because that's when the new batch starts.

Thanks,
Meera`,
    mustConfirm: ['Website', 'Home page', 'Contact page', 'Team page', 'Class schedule or timetable', 'Booking and appointments', '1 February (2027-02-01)'],
    mustNotConfirm: ['WhatsApp or chat button', 'Online payments', '₹40,000'], open: ['budget'] },
  { name: 'multi-speaker chat', text: `Priya: we need a site for the bakery
Rahul: yeah and maybe online ordering?
Priya: no delivery though, pickup only
Rahul: copy isn't ready yet
Priya: let's aim for end of March`,
    mustConfirm: ['Website'], mustNotConfirm: ['Online ordering'], open: ['content'] },
  { name: 'alternatives', text: 'WordPress or Webflow is fine, 3 or 4 pages.', mustNotConfirm: ['WordPress', 'Webflow', '3 pages', '4 pages'], open: ['platform', 'pages'], readiness: 0 },
  { name: 'fully specified brief', text: 'Build a 5-page website on WordPress with a contact form and a blog. Pages: Home, About, Services, Blog, Contact. We will write all the text. Logo and photos are ready. Hosting is already with Hostinger. Launch by 20 January 2027. Budget ₹60,000. Done means all pages live on our domain and I have signed off on each page.',
    mustConfirm: ['Website', '5 pages', 'WordPress', 'Contact form', 'Blog', '₹60,000', '20 January 2027 (2027-01-20)'], readiness: 10 },
  { name: 'informal phrasing', text: 'Can u make smth like a lil site 4 my tuition classes, nothing fancy, need it fast pls',
    mustConfirm: ['Website'], open: ['deadline', 'features'] },
  { name: 'app with exclusion wording', text: 'We need a mobile app for our gym members with class booking and push notifications. No web version.',
    mustConfirm: ['Mobile app', 'Booking and appointments', 'Notifications'] },
  { name: 'newsletter signup is not login', text: 'Redesign our existing website. Keep the blog. Add a newsletter signup.',
    mustConfirm: ['Website redesign', 'Blog', 'Newsletter signup'], mustNotConfirm: ['User login and accounts', 'Website'] },
  { name: 'hedged second date', text: 'Landing page for a product launch. Probably 2-3 sections. Budget about $500. Deadline: 10 Jan, maybe 15 Jan.',
    mustConfirm: ['Landing page'], mustNotConfirm: ['10 Jan (2027-01-10)', '15 Jan (2027-01-15)', '$500'], open: ['deadline', 'budget'] },
  { name: 'exclusions and a hedge', text: 'Need a portfolio site, no blog, no shop. Maybe a contact form.',
    mustConfirm: ['Portfolio website'], mustNotConfirm: ['Contact form'] },
  { name: 'ticket price is not the budget', text: 'Our event tickets cost ₹300 each. We need a simple event website with a registration form by 5 Feb.',
    mustConfirm: ['Website', 'Registration or sign-up form', '5 Feb (2027-02-05)'], mustNotConfirm: ['₹300', 'User login and accounts'], open: ['budget'] },
  { name: 'asset milestone is not the deadline', text: 'Please build a website for our NGO. Donations via UPI. Photos will be shared by 20 Dec and the site must be live by 10 Jan.',
    mustConfirm: ['Website', 'UPI', '10 Jan (2027-01-10)'], mustNotConfirm: ['20 Dec (2026-12-20)'] },
  { name: 'phase two is later scope', text: 'Launch with booking; add memberships in phase two.',
    mustConfirm: ['Booking and appointments'], mustNotConfirm: ['Memberships and subscriptions'] },
  { name: 'scope and schedule tension', text: "Admin dashboard, user login, Stripe payments, booking calendar, and search — keep it simple and get it done ASAP. We haven't written any copy.",
    mustConfirm: ['Admin dashboard', 'Stripe'], open: ['features', 'deadline', 'content'] },
  { name: 'copy milestone and launch date', text: 'Copy due 10 Dec, launch 20 Dec', mustConfirm: ['20 Dec (2026-12-20)'], mustNotConfirm: ['10 Dec (2026-12-10)'], open: ['content'] },
  { name: 'price vs labelled budget', text: 'Budget: ₹1,20,000. Tickets cost ₹500 each', mustConfirm: ['₹1,20,000'], mustNotConfirm: ['₹500'] },
  { name: 'excluded and requested', text: 'No login or payments, but include booking. We need login for members.',
    mustConfirm: ['Booking and appointments', 'Online payments'], mustNotConfirm: ['User login and accounts'], open: ['features'] },
  { name: 'relative date stays open', text: 'We want it soon', open: ['deadline'], readiness: 0 },
  { name: 'pottery (private-window test)', text: 'Build a website for our pottery studio. Include a workshop calendar. No online payments. Maybe add a shop later. Launch by 12 March. Our flyer says 19 March for launch.',
    mustConfirm: ['Website', 'Workshop calendar', 'Online payments'], mustNotConfirm: ['Online shop', '12 March (2027-03-12)', '19 March (2027-03-19)'], open: ['deadline', 'budget'] },
];

function confirmedValues(r: Review): string[] {
  return r.findings.filter((f) => f.label === 'confirmed').map((f) => f.value.toLowerCase());
}

describe('labelled set', () => {
  const tally = { inputs: 0, mandatory: 0, misses: 0, falseConfirmations: 0 };

  for (const c of CASES) {
    it(c.name, () => {
      const r = analyze(c.text, { now: NOW });
      const confirmed = confirmedValues(r);
      tally.inputs++;
      for (const v of c.mustConfirm ?? []) {
        tally.mandatory++;
        if (!confirmed.includes(v.toLowerCase())) tally.misses++;
        expect(confirmed, `missed mandatory "${v}"`).toContain(v.toLowerCase());
      }
      // Exclusions are confirmed as exclusions; mustNotConfirm guards positive items only.
      const positive = r.findings.filter((f) => f.label === 'confirmed' && f.kind !== 'exclusion').map((f) => f.value.toLowerCase());
      for (const v of c.mustNotConfirm ?? []) {
        if (positive.includes(v.toLowerCase())) tally.falseConfirmations++;
        expect(positive, `unsupported confirmation "${v}"`).not.toContain(v.toLowerCase());
      }
      for (const d of c.open ?? []) {
        expect(r.decisions.find((x) => x.key === d)?.label, `decision ${d} should stay open`).not.toBe('confirmed');
      }
      if (c.readiness !== undefined) expect(r.readiness.confirmed).toBe(c.readiness);
      // Every span resolves to its exact original text; Missing has none.
      expect(r.grounding.ok).toBe(true);
      for (const f of r.findings) {
        if (f.label === 'missing') expect(f.spans).toHaveLength(0);
        for (const s of f.spans) {
          expect(s.start).toBeGreaterThanOrEqual(0);
          expect(s.end).toBeLessThanOrEqual(c.text.length);
          expect(c.text.slice(s.start, s.end)).toBe(s.text);
        }
      }
      // The brief never states a value that is not Confirmed.
      for (const field of r.brief) {
        if (field.value !== null) expect(field.findingIds.length).toBeGreaterThan(0);
      }
    });
  }

  it('reports the tally', () => {
    // Printed for the evidence log: dataset size beside every result.
    (globalThis as { console?: { log(line: string): void } }).console?.log(`labelled set: ${tally.inputs} inputs, ${tally.mandatory} mandatory items, ${tally.misses} misses, ${tally.falseConfirmations} false confirmations`);
    expect(tally.falseConfirmations).toBe(0);
    expect(tally.misses).toBe(0);
  });
});
