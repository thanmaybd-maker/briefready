/**
 * Critic-audit regression gate for BriefReady's deterministic rules engine.
 * Every case below represents a concrete defect observed on realistic unseen
 * client messages: inverted exclusions, speaker-prefix leakage, lexicon false
 * positives, bad date/duration parsing, broken list splits, and missed constraints.
 */
import { describe, expect, it } from 'vitest';
import { analyze, type Review } from '../index';

const NOW = new Date('2026-12-06T10:00:00Z');
const run = (text: string) => analyze(text, { now: NOW });
const live = (r: Review) => r.findings.filter((f) => f.kind !== 'missing');
const confirmed = (r: Review) => live(r).filter((f) => f.label === 'confirmed');
const exclusions = (r: Review) => live(r).filter((f) => f.kind === 'exclusion');

describe('P0 engine gate: speaker stripping & negation scope', () => {
  it('strips real chat speakers even when their message starts with must/no/maybe/numbers', () => {
    const text = [
      'Rohit: need a simple mobile app for my laundry business',
      'Rohit: no online payment for now, cash/UPI on delivery only',
      'Sneha: must work offline when delivery boy has weak signal',
      'Priya: maybe add a blog later',
      'Meera: 5 pages total',
    ].join('\n');
    const r = run(text);

    expect(r.speakers.map((s) => s.text)).toEqual(['Rohit:', 'Rohit:', 'Sneha:', 'Priya:', 'Meera:']);
    for (const f of live(r)) {
      expect(f.value).not.toMatch(/^(?:Rohit|Sneha|Priya|Meera):/i);
      for (const s of f.spans) {
        expect(s.text).not.toMatch(/^(?:Rohit|Sneha|Priya|Meera):/i);
      }
    }
    expect(r.grounding.ok).toBe(true);
  });

  it('does not leak pre-negation across a comma into a positive alternative ("no online payment for now, cash/UPI on delivery only")', () => {
    const r = run('Need a mobile app for our laundry business. No online payment for now, cash/UPI on delivery only.');
    expect(exclusions(r).some((f) => /online payment/i.test(f.value))).toBe(true);
    expect(exclusions(r).some((f) => /\bupi\b/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('treats "Keep SSO out of v1" as an exclusion, never a confirmed feature', () => {
    const r = run('Build an internal expense tracker. Keep SSO out of v1.');
    expect(confirmed(r).some((f) => f.kind !== 'exclusion' && /sso/i.test(f.value))).toBe(false);
    expect(exclusions(r).some((f) => /sso/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not turn "no wait" filler or redirected target into confirmed exclusions', () => {
    const text = [
      'Arjun: we need a newsletter template for our monthly updates',
      'Kavya: no wait, job openings go on the careers page, not in the newsletter',
      'Arjun: fair, drop that',
    ].join('\n');
    const r = run(text);
    expect(exclusions(r).some((f) => /^wait$/i.test(f.value))).toBe(false);
    expect(exclusions(r).some((f) => /careers page/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('keeps hedged-later exclusions ("don\'t need X for now but may need it later") Unclear, not hard-confirmed exclusions', () => {
    const r = run("Build a Power BI dashboard. We don't need row-level security for now but may need it once we add franchise partners.");
    const rlsHardExcl = exclusions(r).find((f) => /row-level security/i.test(f.value) && f.label === 'confirmed');
    expect(rlsHardExcl).toBeUndefined();
    expect(r.grounding.ok).toBe(true);
  });
});

describe('P0 engine gate: lexicon false-positive & word-boundary traps', () => {
  it('never matches "non-negotiable" as vague budget word "negotiable"', () => {
    const r = run('Need a Shopify store live by 14 February, that is non-negotiable. Budget cap is 15000 rupees, non-negotiable.');
    expect(live(r).some((f) => f.kind === 'vague' && /negotiable/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm Online shop for a physical "tailoring shop"', () => {
    const r = run("I run a ladies' tailoring shop in Hubballi since 2011. I want a small website so customers can see my blouse designs.");
    expect(confirmed(r).some((f) => /online shop/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm Online shop or create a deliverable conflict for a sister-company Shopify store', () => {
    const r = run('Our sister company runs a Shopify store doing 5 lakh/month. For our new consulting practice, we want a clean 5-page site on Framer (Home, Work, Approach, Team, Contact) with a Calendly embed. No e-commerce.');
    expect(confirmed(r).some((f) => f.kind !== 'exclusion' && /online shop|online store/i.test(f.value))).toBe(false);
    expect(exclusions(r).some((f) => /online store/i.test(f.value))).toBe(true);
    expect(live(r).some((f) => f.kind === 'conflict' && f.decision === 'deliverable')).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not map a personal student dashboard to Admin dashboard', () => {
    const r = run('Each student should get a personal dashboard showing the events they registered for.');
    expect(confirmed(r).some((f) => /^admin dashboard$/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not map a Power BI sales dashboard to Admin dashboard', () => {
    const r = run('Build a Power BI dashboard for our sales team showing monthly revenue by region.');
    expect(confirmed(r).some((f) => /^admin dashboard$/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not map contractor payment terms to Online payments feature', () => {
    const r = run('This office requires annual maintenance of its existing intranet portal. Payment shall be made quarterly upon submission of a service report.');
    expect(confirmed(r).some((f) => /online payments/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /^web app$/i.test(f.value))).toBe(false);
  });

  it('does not confirm UPI integration on an explainer video about a UPI app', () => {
    const r = run("We want an explainer animation, 45 seconds, for our UPI app's new bill-split feature.");
    expect(confirmed(r).some((f) => f.decision === 'integrations' && /^upi$/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm Tally forms for accounting CSV export to Tally', () => {
    const r = run('We need an internal expense tracker. Finance exports monthly CSVs to Tally.');
    expect(confirmed(r).some((f) => f.decision === 'integrations' && /tally forms/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm the legacy source platform during a migration ("Migrate our legacy PHP blog to Astro")', () => {
    const r = run('Migrate our legacy PHP blog (200 posts) to Astro. Pages must load in under 1.5 seconds on slow 3G. Comments are not required.');
    expect(confirmed(r).some((f) => f.decision === 'platform' && /^php$/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'platform' && /^astro$/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('recognizes third-party org AWS ownership ("Hosting on the Institute\'s own AWS account is mandatory")', () => {
    const r = run("Hosting on the Institute's own AWS account is mandatory.");
    expect(confirmed(r).some((f) => f.decision === 'hosting')).toBe(true);
  });
});

describe('P0 engine gate: dates, durations, handoffs & milestones', () => {
  it('never parses rates or load latencies ("3,000 visitors a month", "loads in 9 seconds") as deadlines', () => {
    const r = run('Our current WordPress site gets about 3,000 visitors a month and loads in 9 seconds. Rebuild it on Next.js so pages load in under 2 seconds on 4G.');
    expect(live(r).filter((f) => f.decision === 'deadline')).toHaveLength(0);
    expect(confirmed(r).some((f) => f.facet === 'constraint' && /2 seconds/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm an event date or compute "two days before" relative to today', () => {
    const r = run('Please design a 6-slide pitch deck. We present to investors on 9 January, so I need the deck two days before that.');
    const dl = live(r).filter((f) => f.decision === 'deadline');
    expect(dl.some((f) => f.label === 'confirmed' && /9 January/i.test(f.value))).toBe(false);
    expect(dl.some((f) => /2026-12-0[34]/.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm raw GoPro clip upload timing as the project launch deadline', () => {
    const r = run('Need three 60-second Instagram Reels edited from raw GoPro footage. Raw clips will be on Google Drive by Tuesday.');
    expect(confirmed(r).some((f) => f.decision === 'deadline')).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not confirm a cousin copywriting handoff date as the project launch deadline', () => {
    const r = run("Looking for a portfolio site. My cousin Tanvi is writing the about text, she'll have it ready by 18 Jan.");
    expect(confirmed(r).some((f) => f.decision === 'deadline')).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('distinguishes beta milestone from public launch date without inventing a conflict', () => {
    const r = run('Build a web app for expense tracking. Need beta by 15 Feb, public launch 1 March.');
    expect(live(r).some((f) => f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'deadline' && /1 March/i.test(f.value))).toBe(true);
  });

  it('keeps event dates ("retreat runs 10 to 17 March") out of launch deadline when launch date is stated', () => {
    const r = run('We need a landing page for our yoga retreat. The retreat runs 10 to 17 March, so the page should be up by 15 January.');
    expect(live(r).filter((f) => f.decision === 'deadline' && /10 to 17 March/i.test(f.value))).toHaveLength(0);
    expect(confirmed(r).some((f) => f.decision === 'deadline' && /15 January/i.test(f.value))).toBe(true);
  });
});

describe('P0 engine gate: list splitting, greeting prefixes, acceptance precision & non-web deliverables', () => {
  it('does not split quantity modifiers ("250 g, 500 g and 1 kg") into standalone checklist deliverables', () => {
    const r = run('We need a Shopify store. Keep the product pages simple with a weight selector for 250 g, 500 g and 1 kg.');
    expect(confirmed(r).some((f) => /^(?:500\s*g|1\s*kg)$/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not classify product-feature "approve or reject" workflow as project sign-off acceptance', () => {
    const r = run('Build an internal expense tracker. Employees submit receipts and managers approve or reject in one click.');
    expect(confirmed(r).some((f) => f.decision === 'acceptance')).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not classify "must work without any login" as project sign-off acceptance', () => {
    const r = run('We need a registration website. It must work without any login, students hate creating accounts.');
    expect(confirmed(r).some((f) => f.decision === 'acceptance')).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('handles greeting prefix on logo request ("Hi, need a logo... Give me 3 options. Final files in PNG and SVG. Can you do it quickly?")', () => {
    const r = run("Hi, need a logo for my cloud kitchen 'Tiffin Tales'. Give me 3 options. Final files in PNG and SVG. Can you do it quickly?");
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /logo/i.test(f.value))).toBe(true);
    expect(live(r).some((f) => f.decision === 'deadline' && /quickly/i.test(f.value))).toBe(true);
    expect(r.questions.some((q) => /\bpages?\b|WordPress|Webflow/i.test(q.text))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('recognizes "Priya handles all copywriting" as content responsibility', () => {
    const r = run('We want a 5-page site on Framer. Priya handles all copywriting.');
    expect(confirmed(r).some((f) => f.decision === 'content' && /Priya handles all copywriting/i.test(f.value))).toBe(true);
  });

  it('recognizes non-web video deliverables ("Instagram Reels") and suppresses web-page questions', () => {
    const r = run('Need three 60-second Instagram Reels edited from raw GoPro footage. Burn in English subtitles and add our intro bumper.');
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /reel/i.test(f.value))).toBe(true);
    expect(r.questions.some((q) => /\bpages?\b|domain|hosting|WordPress|Webflow/i.test(q.text))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('does not flag "starting fresh" as a visual style vague word or "clean and fast" app speed as a launch deadline', () => {
    const r = run("Make our gym's app feel like Cult.fit, clean and fast. Our old app on the Play Store has 1.2 stars, so we're starting fresh.");
    expect(live(r).some((f) => f.decision === 'assets' && /^fresh$/i.test(f.value))).toBe(false);
    expect(live(r).some((f) => f.decision === 'deadline' && /^fast$/i.test(f.value))).toBe(false);
  });
});

describe('P0 torture audit: WhatsApp timestamps, double negation, budget ranges/splits, constraints, Hinglish, regex purity', () => {
  it('strips real WhatsApp date+time speaker prefixes without turning chat export dates into deadline conflicts', () => {
    const text = [
      '[09:14, 06/12/2026] Rahul Mehta: Hi bro need a website for our dental clinic',
      '[09:15, 06/12/2026] Dr. Kavita: No blog and no online payments please',
      '[09:16, 06/12/2026] Rahul Mehta: Launch by 15 Feb 2027',
    ].join('\n');
    const r = run(text);
    expect(r.speakers).toHaveLength(3);
    expect(live(r).some((f) => f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'deadline' && /15 Feb 2027/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('treats double negations ("cannot launch without", "do not skip") as mandatory requirements', () => {
    const r = run('We cannot launch without online payments and Razorpay. Do not skip SEO.');
    expect(exclusions(r).some((f) => /online payments|razorpay|seo/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'features' && /online payments/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.decision === 'integrations' && /razorpay/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.decision === 'features' && /^seo$/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('treats "Must not include a blog" as an exclusion rather than a confirmed feature', () => {
    const r = run('We cannot launch without online payments and Razorpay. Do not skip SEO. Must not include a blog.');
    expect(exclusions(r).some((f) => /^blog$/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.kind !== 'exclusion' && /^blog$/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('ignores "Email questions to <address>" as builder instructions, not a product feature', () => {
    const r = run('Check https://competitor.com/shop/login/blog for inspiration. Email questions to admin@myshop.in. We only need a 1-page landing page with a contact form.');
    expect(confirmed(r).some((f) => /admin@myshop/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /landing page/i.test(f.value))).toBe(true);
  });

  it('keeps currency budget ranges ("₹40,000 - ₹55,000") Unclear', () => {
    const r = run('Build a website. Budget: ₹40,000 - ₹55,000.');
    expect(confirmed(r).some((f) => f.decision === 'budget')).toBe(false);
    expect(live(r).some((f) => f.decision === 'budget' && f.label === 'unclear')).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('keeps shorthand budget ranges ("30 to 40k") Unclear', () => {
    const r = run('Build a website. Our budget range is 30 to 40k.');
    expect(confirmed(r).some((f) => f.decision === 'budget')).toBe(false);
    expect(live(r).some((f) => f.decision === 'budget' && f.label === 'unclear')).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('separates upfront/handover installment splits from the confirmed total budget', () => {
    const r = run('Build a mobile app. We will pay ₹25,000 upfront and ₹25,000 on handover. Total budget is ₹50,000.');
    expect(live(r).some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'budget' && /₹50,000/.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('strips "Client:" speaker prefix on chat utterances', () => {
    const text = 'Client: Build a website with a contact form and live chat.\nClient: Actually forget the live chat, we do not need it.';
    const r = run(text);
    expect(r.speakers).toHaveLength(2);
    for (const f of live(r)) {
      for (const sp of f.spans) {
        expect(sp.text).not.toMatch(/^Client:/i);
      }
    }
  });

  it('parses "must not exceed 500 KB" as a confirmed <= constraint', () => {
    const r = run('Build a web app. Images must not exceed 500 KB.');
    const kb = confirmed(r).find((f) => f.facet === 'constraint' && /500 KB/i.test(f.value));
    expect(kb?.constraint).toEqual({ object: 'Images', comparator: '<=', value: 500, unit: 'KB' });
    expect(r.grounding.ok).toBe(true);
  });

  it('parses Lighthouse score minimum and max clicks limits as confirmed constraints', () => {
    const r = run('Build a web app. At least 95 Lighthouse score. Max 3 clicks to checkout.');
    expect(confirmed(r).some((f) => f.facet === 'constraint' && /95/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.facet === 'constraint' && /3 clicks/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('excludes Hinglish imperative negation "Online payment mat lagana"', () => {
    const r = run('Bhaiya mere restaurant ke liye website chahiye. Online payment mat lagana, sirf cash on delivery.');
    expect(exclusions(r).some((f) => /online payment/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.kind !== 'exclusion' && /online payment/i.test(f.value))).toBe(false);
    expect(r.grounding.ok).toBe(true);
  });

  it('excludes Hinglish imperative negation "Fees page mat banana"', () => {
    const r = run('Sir hume coaching centre ke liye website chahiye. Fees page mat banana.');
    expect(exclusions(r).some((f) => /fees page/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('keeps plural actor abilities ("Teachers can upload marks and export CSV") as features, not client content responsibilities', () => {
    const r = run('Build a student portal. Students must not be able to edit grades. Teachers can upload marks and export CSV.');
    expect(confirmed(r).some((f) => f.decision === 'features' && /Teachers can upload marks/i.test(f.value))).toBe(true);
    expect(confirmed(r).some((f) => f.decision === 'content' && /Teachers/i.test(f.value))).toBe(false);
  });

  it('identifies "SaaS landing page" as Landing page rather than Web app', () => {
    const r = run('Build a SaaS landing page. Launch by 03/04/2027 or maybe end of Q1.');
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /^web app$/i.test(f.value))).toBe(false);
    expect(confirmed(r).some((f) => f.decision === 'deliverable' && /landing page/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('keeps quarter deadline alternatives ("03/04/2027 or maybe end of Q1") Unclear', () => {
    const r = run('Build a SaaS landing page. Launch by 03/04/2027 or maybe end of Q1.');
    expect(confirmed(r).some((f) => f.decision === 'deadline')).toBe(false);
    expect(live(r).some((f) => f.decision === 'deadline' && f.label === 'unclear')).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('treats "Not a mobile layout" as an exclusion', () => {
    const r = run('Build a Power BI dashboard. Not a mobile layout, desktop only.');
    expect(exclusions(r).some((f) => /mobile layout/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('treats "outside the scope of this contract" as an exclusion', () => {
    const r = run('Annual maintenance of existing intranet portal. New feature development is outside the scope of this contract.');
    expect(exclusions(r).some((f) => /new feature development/i.test(f.value))).toBe(true);
    expect(r.grounding.ok).toBe(true);
  });

  it('stays pure and stateless across consecutive analyze() calls (no global regex lastIndex leak)', () => {
    // First call triggers temporary-exclusion + tentative-next-clause check
    run("Build a Power BI dashboard. We don't need row-level security for now but may need it once we add franchise partners.");
    // Second call starts with "Thinking of" at index 0 — must remain hedged/unclear!
    const r = run('Thinking of getting a website for my dental clinic.');
    expect(confirmed(r).some((f) => f.decision === 'deliverable')).toBe(false);
    expect(live(r).some((f) => f.decision === 'deliverable' && f.kind === 'hedge' && f.label === 'unclear')).toBe(true);
  });

  it('confirms project budget for "Budget: 60,000 rupees" while keeping "Payment: half on signing" out of Online payments', () => {
    const budgetCase = run('Budget: 60,000 rupees. Payment: half on signing.');
    expect(confirmed(budgetCase).some((f) => f.decision === 'budget' && /60,000 rupees/i.test(f.value))).toBe(true);
    expect(confirmed(budgetCase).some((f) => /online payments/i.test(f.value))).toBe(false);
    expect(budgetCase.grounding.ok).toBe(true);
  });

  it('rejects "Turnover: 60,000 rupees" as project budget and keeps "Payment: half on signing" out of Online payments', () => {
    const turnoverCase = run('Turnover: 60,000 rupees. Payment: half on signing.');
    expect(confirmed(turnoverCase).some((f) => f.decision === 'budget')).toBe(false);
    expect(confirmed(turnoverCase).some((f) => /online payments/i.test(f.value))).toBe(false);
    expect(turnoverCase.grounding.ok).toBe(true);
  });

  it('confirms Online payments on positive checkout control "Customers pay online at checkout"', () => {
    const checkoutControl = run('Build an online store. Customers pay online at checkout.');
    expect(confirmed(checkoutControl).some((f) => /online payments/i.test(f.value))).toBe(true);
    expect(checkoutControl.grounding.ok).toBe(true);
  });

  it('attaches "They are due on 16 May" to photo handoff and confirms "Launch on 2 June" without deadline conflict', () => {
    const assetDate = run('The photographer will supply the images. They are due on 16 May. Launch on 2 June.');
    expect(live(assetDate).some((f) => f.decision === 'deadline' && f.kind === 'conflict')).toBe(false);
    expect(confirmed(assetDate).some((f) => f.decision === 'deadline' && /2 June/i.test(f.value))).toBe(true);
    expect(assetDate.grounding.ok).toBe(true);
  });

  it('confirms "It is due on 16 May" as launch deadline when prior sentence names the website deliverable', () => {
    const siteDate = run('The website is the final deliverable. It is due on 16 May. The photographer supplies the images on 2 June.');
    expect(confirmed(siteDate).some((f) => f.decision === 'deadline' && /16 May/i.test(f.value))).toBe(true);
    expect(siteDate.grounding.ok).toBe(true);
  });

  it('surfaces bare "PDF only" as an Unclear clarification question', () => {
    const shortC = run('A booking website. No SMS. PDF only.');
    expect(live(shortC).some((f) => f.label === 'unclear' && /pdf only/i.test(f.value))).toBe(true);
    expect(shortC.questions.some((q) => /pdf only/i.test(q.text))).toBe(true);
    expect(shortC.grounding.ok).toBe(true);
  });

  it('captures "Change its output to CSV" while keeping historical "The old export is a PDF" out of confirmed findings', () => {
    const fmtChange = run('The old export is a PDF. Keep its layout. Change its output to CSV.');
    expect(confirmed(fmtChange).some((f) => /change its output to csv/i.test(f.value))).toBe(true);
    expect(confirmed(fmtChange).some((f) => /\bpdf\b/i.test(f.value))).toBe(false);
    expect(fmtChange.grounding.ok).toBe(true);
  });
});
