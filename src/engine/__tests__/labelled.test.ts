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
  mustNotExclude?: string[];
  mustConfirm?: string[];
  mustExclude?: string[];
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

  /* Round 2 adversarial audit regression cases */
  { name: 'label colon and markdown negation', text: 'Build a website. Payments: no. Blog: yes. **Not needed:** shop. Out of scope: analytics.',
    mustConfirm: ['Website'], mustExclude: ['Online payments', 'Online shop', 'Analytics'], mustNotConfirm: ['Online payments', 'Online shop', 'Analytics'] },
  { name: 'negation stops at em-dash', text: 'No, we do not want a website — build a mobile app.',
    mustConfirm: ['Mobile app'], mustExclude: ['Website'], mustNotConfirm: ['Website'] },
  { name: 'negated fancy design with positive clause', text: 'No need for a fancy design, just a contact form.',
    mustConfirm: ['Contact form'], mustNotConfirm: ['Website'] },
  { name: 'does not have and already have', text: "We don't have a website yet and need a logo design. We already have a website? Wait: actually we already have a booking system and just need SEO.",
    mustConfirm: ['Logo design', 'SEO'], mustNotConfirm: ['Website'] },
  { name: 'do not launch date excluded', text: 'Build a website. Do not launch on 15 March.',
    mustConfirm: ['Website'], mustExclude: ['on 15 March (2027-03-15)'], mustNotConfirm: ['15 March (2027-03-15)', 'on 15 March (2027-03-15)'], open: ['deadline'] },
  { name: 'contrastive replacements and holds', text: "Instead of a mobile app, build a website. Use Webflow rather than WordPress. Exclude the blog. Hold off on booking. Neither login nor payments. Don't build a portal, just a landing page.",
    mustConfirm: ['Website', 'Webflow', 'Landing page'], mustExclude: ['Mobile app', 'WordPress', 'Blog', 'Booking and appointments', 'User login and accounts', 'Online payments', 'Web app'],
    mustNotConfirm: ['Mobile app', 'WordPress', 'Blog', 'Booking and appointments', 'User login and accounts', 'Online payments', 'Web app'] },
  { name: 'parenthetical we think inside negation', text: "We don't need login, we think, or payments.",
    mustExclude: ['User login and accounts', 'Online payments'], mustNotConfirm: ['User login and accounts', 'Online payments'] },
  { name: 'hedged and negated statements', text: "Build a website. Maybe I'll provide the copy and logo later. We might already have hosting on GoDaddy. Maybe 2 rounds of revisions if needed. We don't have our final copy yet.",
    mustConfirm: ['Website'], mustNotConfirm: ['Client provides the text', 'Client provides logo and images', 'Acceptance conditions stated'],
    open: ['content', 'assets', 'hosting', 'acceptance'] },
  { name: 'bare budget 1.5 lakh accepted and conflicting bare budgets stay open', text: 'Build a website. Budget is 50k. Actually budget is 1.5 lakh.',
    mustConfirm: ['Website'], mustNotConfirm: ['50k', '1.5 lakh'], open: ['budget'] },
  { name: 'bare budget 1.5 lakh accepted', text: 'Build a website. Budget is 1.5 lakh.',
    mustConfirm: ['Website', '1.5 lakh'] },
  { name: 'bare budget 25k accepted', text: 'Build a website. Budget is 25k.',
    mustConfirm: ['Website', '25k'] },
  { name: 'date range between months stays single open deadline', text: 'Build a website. Launch between January and March.',
    mustConfirm: ['Website'], open: ['deadline'] },
  { name: 'budget 50,000 accepted', text: 'Build a website. Budget is 50,000.',
    mustConfirm: ['Website', '50,000'] },
  { name: 'budget 2 lakhs accepted', text: 'Build a website. Budget is 2 lakhs.',
    mustConfirm: ['Website', '2 lakhs'] },
  { name: 'turnover hosting cost and shipping threshold rejected as budget', text: 'Build an online store. Our turnover is ₹2 crore. Hosting costs ₹500/month. Offer free shipping over ₹999.',
    mustConfirm: ['Online store'], mustNotConfirm: ['₹2', '₹2 crore', '₹500', '₹500/month', '₹999'], open: ['budget'] },
  { name: 'past competitor removal and interrogatives rejected', text: 'Our old site had a blog. Our competitor has an online shop and a blog. Please remove the analytics. Do we need online payments? Is ₹50,000 enough?',
    mustExclude: ['Analytics'], mustNotConfirm: ['Website', 'Blog', 'Online shop', 'Analytics', 'Online payments', '₹50,000'],
    open: ['deliverable', 'features', 'budget'] },
  { name: 'deliverable precision food app landing saas shopify integration', text: 'Food delivery app (Android + iOS). Also a landing page for our SaaS, and integrate with our Shopify store.',
    mustConfirm: ['Mobile app', 'Landing page', 'Shopify'], mustNotConfirm: ['Web app', 'Online store'] },
  { name: 'complete lowercase page list and signup/login dedupe', text: 'Our school needs a website with pages for admissions, faculty, events, gallery, contact, and signup/login.',
    mustConfirm: ['Website', 'Admissions page', 'Faculty page', 'Events page', 'Gallery page', 'Contact page', 'User login and accounts'],
    mustNotConfirm: ['User login and accounts or User login and accounts'] },
  { name: 'version 2.0 and nice to have and past date and date range', text: 'Build Version 2.0 of our website. Online payments are nice to have. Launch by 12 March 2025.',
    mustConfirm: ['Website'], mustNotConfirm: ['Online payments', '12 March 2025 (2025-03-12)'], open: ['assets', 'features', 'deadline'] },
  { name: 'cross sentence contradictions platform deliverable budget pages', text: 'Build a mobile app for our clinic in WordPress. Actually build a website instead and switch to Webflow. We need 5 pages. Actually maybe 3 pages. Budget is ₹30,000. Actually maybe ₹20,000.',
    mustNotConfirm: ['Mobile app', 'Website', 'WordPress', 'Webflow', '5 pages', '3 pages', '₹30,000', '₹20,000'],
    open: ['deliverable', 'platform', 'pages', 'budget'] },
  { name: 'ordinary English non-technical false positives avoided', text: 'Build a website for a flower shop. We run a construction site safety consultancy and need a logo design. Send leads to admin@company.com where buttons react smoothly and tally the survey responses for the new calendar year. About our bakery: Services include cakes and Contact Priya for orders. Deliver within 2 weeks. Our studio opened on 12 March 2020 and is now ready for a website.',
    mustConfirm: ['Website', 'Logo design'],
    mustNotConfirm: ['Online shop', 'Admin dashboard', 'React', 'Tally forms', 'Calendar', 'About page', 'Services page', 'Contact page', '12 March 2020 (2020-03-12)'],
    open: ['features', 'integrations', 'pages', 'deadline'] },
  { name: 'timestamped and titled chat speakers', text: '[10:15] Priya: hi we need a website\nDr. Priya Nair: include a contact form',
    mustConfirm: ['Website', 'Contact form'] },
  // Claude's second adversarial pass (5 Dec, 20:45 IST): fresh variants, not the audit's exact sentences.
  { name: 'label answer: not required', text: 'Login: not required', mustExclude: ['User login and accounts'], mustNotConfirm: ['User login and accounts'] },
  { name: 'label answer: N/A', text: 'E-commerce: N/A', mustExclude: ['Online store'], mustNotConfirm: ['Online store'] },
  { name: 'label answer: later', text: 'Shop: later', mustNotConfirm: ['Online shop'] },
  { name: 'label answer: yes', text: 'Contact form: yes', mustConfirm: ['Contact form'] },
  { name: "don't bother with", text: "Don't bother with a login.", mustExclude: ['User login and accounts'], mustNotConfirm: ['User login and accounts'] },
  { name: 'rent is not the budget', text: 'Our rent is ₹30,000 a month.', mustNotConfirm: ['₹30,000'], open: ['budget'] },
  { name: 'past platform', text: 'Previously we used Wix.', mustNotConfirm: ['Wix'], open: ['platform'] },
  { name: 'past feature', text: 'Last year we had a booking system.', mustNotConfirm: ['Booking and appointments'] },
  { name: 'old app feature', text: 'The old app had payments.', mustNotConfirm: ['Online payments'] },
  { name: 'tool already in use', text: 'We already use Razorpay for invoices.', mustNotConfirm: ['Razorpay'] },
  { name: 'removal container survives', text: 'Drop the blog section from the website.', mustExclude: ['Blog'], mustNotExclude: ['Website'] },
  { name: 'removal from current site', text: 'Please remove the blog from the current site.', mustExclude: ['Blog'], mustNotExclude: ['Website'] },
  { name: 'page purpose is not a page', text: 'Landing page for our coffee brand.', mustConfirm: ['Landing page'], mustNotConfirm: ['Our coffee brand page'] },
  { name: 'page for an audience is not a page', text: 'Make a page for our fans.', mustNotConfirm: ['Our fans page'] },
  { name: 'SaaS landing page', text: 'Need a landing page for our SaaS product launch on 15th January.', mustConfirm: ['Landing page'], mustNotConfirm: ['Our saas product page', 'Web app'] },
  { name: 'existing store integration', text: 'Connect to our existing Shopify store.', mustConfirm: ['Shopify'], mustNotConfirm: ['Online store', 'Online shop'] },
  { name: 'integrate it with existing Shopify store', text: 'Integrate it with our existing Shopify store.', mustConfirm: ['Shopify'], mustNotConfirm: ['Online store', 'Online shop'] },
  { name: 'integrate store is not a shop feature', text: 'Integrate with our Shopify store.', mustConfirm: ['Shopify'], mustNotConfirm: ['Online shop', 'Online store'] },
  { name: 'bare cap budget', text: 'max 30k', mustConfirm: ['30k'] },
  { name: 'whole-thing budget', text: 'Can do 15k for the whole thing', mustConfirm: ['15k'] },
  { name: 'unit-less range start', text: 'around 50-60k budget', mustNotConfirm: ['60k', '50-60k'], open: ['budget'] },
  { name: 'lowercase page list', text: 'Pages for home, about us, menu and contact.', mustConfirm: ['Home page', 'About page', 'Menu page', 'Contact page'] },
  { name: 'lowercase pages before pages noun', text: 'We need about, services and contact pages.', mustConfirm: ['About page', 'Services page', 'Contact page'] },
  { name: 'lowercase pages with blog before pages noun', text: 'We need home, about us, blog and contact pages.', mustConfirm: ['Home page', 'About page', 'Blog page', 'Contact page'] },
  { name: 'preposition about pages is not a page', text: 'Let us talk about pages later.', mustNotConfirm: ['About page'], open: ['pages'] },
  { name: 'no rush maybe month', text: 'No rush, maybe February.', mustNotConfirm: ['February (2027-02)'], mustNotExclude: ['February (2027-02)'], open: ['deadline'] },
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
      const excluded = r.findings
        .filter((f) => f.kind === 'exclusion' && f.label === 'confirmed')
        .map((f) => f.value.toLowerCase());
      for (const v of c.mustExclude ?? []) {
        expect(excluded, `missed exclusion "${v}"`).toContain(v.toLowerCase());
      }
      for (const v of c.mustNotExclude ?? []) {
        expect(excluded, `unsupported exclusion "${v}"`).not.toContain(v.toLowerCase());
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

  it('marks no rush + maybe February as unclear deadline without urgency tension', () => {
    const r = analyze('No rush, maybe February.', { now: NOW });
    expect(r.decisions.find((d) => d.key === 'deadline')?.label).toBe('unclear');
    const deadlineFindings = r.findings.filter((f) => f.decision === 'deadline');
    const spans = deadlineFindings.flatMap((f) => f.spans.map((s) => s.text));
    expect(spans).toContain('No rush');
    expect(spans).toContain('maybe February');

    const lax = analyze("No rush, we haven't written any copy yet.", { now: NOW });
    expect(lax.findings.some((f) => f.kind === 'tension' && f.decision === 'deadline')).toBe(false);
  });

  it('reports the tally', () => {
    // Printed for the evidence log: dataset size beside every result.
    (globalThis as { console?: { log(line: string): void } }).console?.log(`labelled set: ${tally.inputs} inputs, ${tally.mandatory} mandatory items, ${tally.misses} misses, ${tally.falseConfirmations} false confirmations`);
    expect(tally.falseConfirmations).toBe(0);
    expect(tally.misses).toBe(0);
  });
});
