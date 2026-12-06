import { describe, expect, it } from 'vitest';
import { analyze } from '../index';

// Patterns found by reading the first run of locked set 5 (6 Dec 2026). Sentences here are new,
// written for the pattern, so set 5 itself is not copied into the test suite.
const NOW = new Date('2026-12-06T09:00:00');
const live = (text: string) => analyze(text, { now: NOW }).findings.filter((f) => f.kind !== 'missing' && !f.dismissed);
const confirmed = (text: string) => live(text).filter((f) => f.label === 'confirmed');

describe('false confirmations found by reading set 5', () => {
  it('keeps another person\'s suggestion Unclear and says why', () => {
    const f = live('We need a booking site. My uncle suggested we should add a loyalty card but we are not convinced.')
      .find((x) => /loyalty/i.test(x.value) || /loyalty/i.test(x.spans.map((s) => s.text).join(' ')));
    expect(f?.label ?? 'unclear').toBe('unclear');
    const sms = live('need an app. someone said we should add sms alerts but i dont think we need that.')
      .find((x) => x.value === 'Notifications');
    expect(sms?.label).toBe('unclear');
    expect(sms?.reason).toMatch(/someone else/);
    const rohan = live('Build a website. Rohan suggested we should add a blog.')
      .find((x) => /blog/i.test(x.value));
    expect(rohan?.label).toBe('unclear');
    expect(rohan?.reason).toMatch(/someone else/);
    const priya = live('Build a website. Priya thinks we need a newsletter.')
      .find((x) => /newsletter/i.test(x.value));
    expect(priya?.label).toBe('unclear');
    expect(priya?.reason).toMatch(/someone else/);
  });

  it('does not treat first-person or client-team statements as third-party attributions', () => {
    const first = confirmed('We think we need a booking website.');
    expect(first.some((f) => f.decision === 'deliverable' && f.value === 'Website')).toBe(true);
    expect(first.some((f) => f.decision === 'features' && f.value === 'Booking and appointments')).toBe(true);

    const ability = confirmed('We said we should let visitors book a wheel for two hours.');
    expect(ability.some((f) => f.decision === 'features' && /book a wheel for two hours/i.test(f.value))).toBe(true);

    const team = confirmed('Our team thinks we need a contact form.');
    expect(team.some((f) => f.decision === 'features' && f.value === 'Contact form')).toBe(true);

    const client = confirmed('The client said we should add a contact form.');
    expect(client.some((f) => f.decision === 'features' && f.value === 'Contact form')).toBe(true);
  });

  it('emits clean confirmed exclusions without self-conflict on form-label negated answers', () => {
    for (const [text, expected] of [
      ["Payments: we don't need payments, they pay at the studio.", 'Online payments'],
      ["Blog: we don't need a blog.", 'Blog'],
      ["Login: we don't need login.", 'User login and accounts'],
    ] as const) {
      const r = analyze(text, { now: NOW });
      const items = r.findings.filter((f) => f.kind !== 'missing' && !f.dismissed);
      expect(items.some((f) => f.kind === 'conflict')).toBe(false);
      expect(items.some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && f.value === expected)).toBe(true);
      expect(r.grounding.ok).toBe(true);
    }
  });

  it('does not read WhatsApp as a feature when it is how the client approves or talks', () => {
    for (const t of ['need a poster for our gym. i approve on whatsapp', 'Make a flyer. Send the drafts to me via WhatsApp.']) {
      expect(confirmed(t).some((f) => f.value === 'WhatsApp or chat button')).toBe(false);
    }
    expect(confirmed('Add a WhatsApp button to the site.').some((f) => f.value === 'WhatsApp or chat button')).toBe(true);
  });

  it('does not confirm an offline fallback as something to build', () => {
    expect(confirmed('Members book classes in the app. No in-app messaging, they can call.').some((f) => /can call/i.test(f.value))).toBe(false);
    expect(confirmed('Customers can book a table online.').some((f) => /book/i.test(f.value))).toBe(true);
  });
});

describe('wrong Unclear items found by reading set 5', () => {
  it('does not read "rs" inside a word as rupees', () => {
    expect(live('A report of our order numbers. 4 charts please.').some((f) => f.decision === 'budget')).toBe(false);
    expect(live('Our budget is Rs. 30000 for the site.').some((f) => f.decision === 'budget')).toBe(true);
  });

  it('does not read "2D" or "3D" as a date', () => {
    const res = live('We want a short animated video. 3D style, ready before the fair on 9 May.');
    expect(res.some((f) => (f.decision === 'deadline' || f.label === 'unclear') && /3D/.test(f.value))).toBe(false);
    expect(res.some((f) => f.decision === 'assets' && f.label === 'confirmed' && f.value === '3D style')).toBe(true);
  });

  it('keeps the date of another event out of the deadline', () => {
    const r = live('Need it before 3 March, college reopens 10 March.');
    expect(r.some((f) => f.kind === 'conflict')).toBe(false);
    expect(r.find((f) => f.decision === 'deadline')?.value).toMatch(/3 March/);
    // An event date tied to the launch in the same segment still counts.
    expect(live('Launch: before the season opens on 4 Nov').some((f) => f.decision === 'deadline' && /4 Nov/.test(f.value))).toBe(true);
  });
});

describe('lost facts found by reading set 5', () => {
  it('reads a request after an informal greeting with no comma', () => {
    expect(confirmed('hey need a logo for my bakery').some((f) => f.decision === 'deliverable')).toBe(true);
    expect(confirmed('hii want a menu card for our dhaba').some((f) => f.decision === 'deliverable')).toBe(true);
  });

  it('reads a request after a self-introduction', () => {
    expect(confirmed('We are a small NGO and want a 60 second video for our donors.').some((f) => f.decision === 'deliverable')).toBe(true);
  });

  it('reads a task after "I would like you to" and keeps "clean and merge" as one task', () => {
    const r = live('I would like you to clean and merge the two customer lists.');
    const task = r.find((f) => f.decision === 'features' && f.label === 'confirmed');
    expect(task?.value).toBe('Clean and merge the two customer lists');
    expect(r.some((f) => f.kind === 'vague' && /clean/i.test(f.value))).toBe(false);
    expect(live('Keep the design clean and simple.').some((f) => f.kind === 'vague')).toBe(true);
  });

  it('keeps a day of the month without its month as an Unclear deadline', () => {
    const d = live('need the poster by 20th for the printer.').find((f) => f.decision === 'deadline');
    expect(d?.label).toBe('unclear');
    expect(d?.spans[0]?.text).toBe('by 20th');
    expect(live('The office is on the 2nd floor.').some((f) => f.decision === 'deadline')).toBe(false);
    expect(live('We need it ready on the 1st page, before the 2nd phase, by the 3rd sprint.').some((f) => f.decision === 'deadline')).toBe(false);
    expect(live('need a poster by 15th.').find((f) => f.decision === 'deadline')?.label).toBe('unclear');
    expect(live('need the new poster by 15th.').find((f) => f.decision === 'deadline')?.label).toBe('unclear');
  });

  it('guards named occasions against passive agents, hosts, milestones, and times while reading Diwali launch and around Diwali', () => {
    for (const nonOccasion of [
      'We want the site launched and hosted by Vercel.',
      'The new portal will be built by Acme.',
      'We need everything ready before Launch.',
      'The site must be live by Noon.',
      'The design was approved by Priya.',
      'Launch the brochure reviewed by Priya.',
    ]) {
      expect(live(nonOccasion).some((f) => /named occasion/i.test(f.reason))).toBe(false);
    }
    for (const occasion of [
      'We want a Diwali launch for the store.',
      'We want to go live around Diwali.',
      'We need a logo before Diwali.',
    ]) {
      const d = live(occasion).find((f) => f.decision === 'deadline');
      expect(d?.label).toBe('unclear');
      expect(d?.reason).toMatch(/named occasion/i);
    }
  });

  it('reads deliverable-subject launch dates, launch-relative event deadlines, and non-vague clean database tasks', () => {
    expect(confirmed('Our website opens on 15 May.').find((f) => f.decision === 'deadline')?.value).toMatch(/15 May/);
    expect(confirmed('We need the booking site before the season starts on 10 June.').find((f) => f.decision === 'deadline')?.value).toMatch(/10 June/);
    expect(confirmed('The report has to be ready for the board meeting on 22 June.').find((f) => f.decision === 'deadline')?.value).toMatch(/22 June/);
    expect(confirmed('Launch must precede the summer opening on 2 May.').find((f) => f.decision === 'deadline')?.value).toMatch(/2 May/);
    expect(live('Please clean the customer database.').some((f) => f.kind === 'vague' && /clean/i.test(f.value))).toBe(false);
    expect(confirmed('Please clean the customer database.').some((f) => f.decision === 'features' && /clean the customer database/i.test(f.value))).toBe(true);
  });

  it('drops garbage exclusions and hedges ("Waisa", "To look like that", "Money", "Not reuse it", "Kar sakte ho kya")', () => {
    const r1 = live('Pichli film bahut lambi thi, waisa nahi chahiye. Subtitles nahi chahiye.');
    expect(r1.some((f) => /waisa/i.test(f.value))).toBe(false);
    expect(r1.some((f) => f.kind === 'exclusion' && /subtitles/i.test(f.value))).toBe(true);

    const r2 = live("Last year's video was too corporate, we don't want to look like that.");
    expect(r2.some((f) => /look like that/i.test(f.value))).toBe(false);

    const r3 = live('maybe business cards later when we have money.');
    expect(r3.some((f) => /^money$/i.test(f.value))).toBe(false);
    expect(r3.some((f) => f.kind === 'hedge' && /business cards/i.test(f.value))).toBe(true);

    const r4 = live('Last year a freelancer made a Tableau thing which nobody could use, so please do not reuse it.');
    expect(r4.some((f) => /not reuse it/i.test(f.value))).toBe(false);

    const r5 = live('Drone shots add kar sakte ho kya?');
    expect(r5.some((f) => /kar sakte/i.test(f.value))).toBe(false);
    expect(r5.some((f) => f.label === 'unclear' && /drone shots/i.test(f.value))).toBe(true);
  });

  it('reads non-website specs, formats, counts, Hinglish requests, negative/anaphoric exclusions, Instagram feed embed, and services/prices pages', () => {
    expect(confirmed('The guide shall cover twelve gallery stops and be delivered as a web app accessible by QR code.').some((f) => /twelve gallery stops/i.test(f.value))).toBe(true);
    const screens = confirmed('3 screens: daily collection, per-farmer payout, and village comparison.');
    expect(screens.some((f) => f.decision === 'pages' && /3 screens/i.test(f.value))).toBe(true);
    expect(screens.some((f) => f.decision === 'pages' && /daily collection/i.test(f.value))).toBe(true);

    expect(confirmed('We need the timetable for Term 2 as a spreadsheet, one tab per class.').some((f) => /one tab per class/i.test(f.value))).toBe(true);
    expect(confirmed('Final files in svg and png. Colours dark green and cream.').some((f) => /svg and png/i.test(f.value))).toBe(true);
    expect(confirmed('Final files in svg and png. Colours dark green and cream.').some((f) => f.decision === 'assets' && /dark green and cream/i.test(f.value))).toBe(true);
    expect(confirmed('Delivery 1080p mp4 Google Drive link pe.').some((f) => /1080p mp4/i.test(f.value))).toBe(true);
    expect(confirmed('Deliver MP4 for web, and a version for Instagram.').some((f) => /MP4 for web/i.test(f.value))).toBe(true);
    expect(confirmed('2D style, voiceover in English by a female voice.').some((f) => f.decision === 'assets' && /2D style/i.test(f.value))).toBe(true);
    expect(confirmed('2D style, voiceover in English by a female voice.').some((f) => /voiceover in English by a female voice/i.test(f.value))).toBe(true);
    expect(confirmed('We require English and Welsh recordings.').some((f) => /English and Welsh recordings/i.test(f.value))).toBe(true);
    expect(confirmed('- 3 fillable PDF forms: new patient, consent, medical history').some((f) => f.decision === 'deliverable' && /3 fillable PDF forms/i.test(f.value))).toBe(true);
    expect(confirmed('Add an Instagram feed embed on the homepage.').some((f) => f.decision === 'integrations' && f.value === 'Instagram feed embed')).toBe(true);

    // Hinglish positive requests + exclusions
    expect(confirmed('Bhai namaste, shaadi ka highlight film chahiye, around 5 minutes.').some((f) => f.decision === 'deliverable' && /highlight film/i.test(f.value))).toBe(true);
    expect(confirmed('Sangeet aur pheras ka coverage must hai.').some((f) => f.decision === 'features' && /Sangeet aur pheras/i.test(f.value))).toBe(true);
    expect(confirmed('Booking form zaroori hai.').some((f) => f.decision === 'features')).toBe(true);
    expect(confirmed('Ek poster bana do.').some((f) => f.decision === 'deliverable' && /poster/i.test(f.value))).toBe(true);
    expect(confirmed('Blog mat banana. Subtitles nahi chahiye.').filter((f) => f.kind === 'exclusion').length).toBe(2);

    // Negative & anaphoric exclusions
    expect(confirmed('Nothing with background music, we want it quiet.').some((f) => f.kind === 'exclusion' && /background music/i.test(f.value))).toBe(true);
    expect(confirmed('Payment is not to be linked to ticketing.').some((f) => f.kind === 'exclusion' && /linked to ticketing/i.test(f.value))).toBe(true);
    const anaph = confirmed("Suresh: What about the clash checker from last year's sheet?\nAnita: Leave that out.");
    expect(anaph.some((f) => f.kind === 'exclusion' && /clash checker/i.test(f.value))).toBe(true);

    // Pages: "a simple site with our services and prices"
    const barberPages = confirmed('Need a simple site with our services and prices, and a WhatsApp button for bookings.');
    expect(barberPages.some((f) => f.decision === 'pages' && f.value === 'Services page')).toBe(true);
    expect(barberPages.some((f) => f.decision === 'pages' && f.value === 'Pricing page')).toBe(true);
  });

  it('guards legacy platforms, inventory/daily-rate numbers, and cross-speaker retractions', () => {
    const legacy = confirmed('Our current website was last redesigned on Wix back in 2022. Because our old Wix pages load slowly, build a new website replacing our legacy Wix site on Webflow. Our gear room maintains $220,000 in rental inventory and offers an optional $12/day protection add-on. Fixed project budget is $6,800.');
    expect(legacy.some((f) => f.decision === 'platform' && f.value === 'Webflow')).toBe(true);
    expect(legacy.some((f) => f.decision === 'platform' && f.value === 'Wix')).toBe(false);
    expect(legacy.find((f) => f.decision === 'budget')?.value).toBe('$6,800');
  });

  it('guards form-label positive answers with without/instead-of, modified labels, physical stores, handoff occasions, WhatsApp inflections, Hinglish hedges/past, and format/count false positives', () => {
    // Positive form-label answers containing without / instead of must NOT negate the label itself
    const payStripe = live('Payments: Stripe without PayPal.');
    expect(payStripe.some((f) => f.kind === 'exclusion' && f.value === 'Online payments')).toBe(false);
    expect(payStripe.some((f) => f.decision === 'integrations' && f.label === 'confirmed' && f.value === 'Stripe')).toBe(true);
    expect(payStripe.some((f) => f.kind === 'exclusion' && f.value === 'PayPal')).toBe(true);

    const blogNoComments = live('Blog: simple posts without comments.');
    expect(blogNoComments.some((f) => f.kind === 'exclusion' && f.value === 'Blog')).toBe(false);
    expect(blogNoComments.some((f) => f.decision === 'features' && f.label === 'confirmed' && f.value === 'Blog')).toBe(true);
    expect(blogNoComments.some((f) => f.kind === 'exclusion' && /comments/i.test(f.value))).toBe(true);

    const blogSectionNeg = live("Blog section: we don't need a blog.");
    expect(blogSectionNeg.some((f) => f.kind === 'conflict')).toBe(false);
    expect(blogSectionNeg.some((f) => /we don't/i.test(f.value))).toBe(false);
    expect(blogSectionNeg.some((f) => f.kind === 'exclusion' && f.label === 'confirmed' && f.value === 'Blog')).toBe(true);

    // Physical store opening is NOT a deliverable launch date
    const physStore = live('Our physical store opens on 15 May, and we need the website live by 1 May.');
    expect(physStore.some((f) => f.kind === 'conflict')).toBe(false);
    expect(physStore.find((f) => f.decision === 'deadline')?.value).toMatch(/1 May/);

    // Copy/photo handoffs before Diwali / 15th are NOT launch deadlines; lowercase "before diwali" IS read; "to review drafts" is NOT Testimonials and reviews
    expect(live('Build a website. Copy must be ready before Diwali.').some((f) => f.decision === 'deadline')).toBe(false);
    expect(live('Build a website. Photos will be ready by 15th.').some((f) => f.decision === 'deadline')).toBe(false);
    expect(live('Need a website live before diwali.').find((f) => f.decision === 'deadline')?.label).toBe('unclear');
    expect(confirmed('Build a website. Before Diwali we want to review drafts.').some((f) => f.value === 'Testimonials and reviews')).toBe(false);
    expect(live('Build a website. Nobody said we should add a blog.').some((f) => /someone else/i.test(f.reason))).toBe(false);

    // WhatsApp channel guard across inflected verbs and longer intervening object phrases
    for (const t of [
      "Need a poster. We'll share the brand kit and photos on WhatsApp.",
      'Need a poster. I approved the drafts on WhatsApp.',
      'Need a poster. Sending the logo files on WhatsApp.',
    ]) {
      expect(confirmed(t).some((f) => f.value === 'WhatsApp or chat button')).toBe(false);
    }

    // Hinglish third-party, shayad hedge, past tense, date/budget non-duplication, and question without '?' or with 'Kya aap'
    const thirdH = live('Website bana do. Rohan bol raha tha drone shots chahiye.');
    expect(thirdH.some((f) => f.label === 'confirmed' && /drone shots/i.test(f.value))).toBe(false);
    expect(thirdH.some((f) => f.label === 'unclear' && /someone else/i.test(f.reason) && /drone shots/i.test(f.value))).toBe(true);

    const shayadH = live('Website bana do. Shayad drone shots chahiye.');
    expect(shayadH.some((f) => f.label === 'confirmed' && /drone shots/i.test(f.value))).toBe(false);
    expect(shayadH.some((f) => f.label === 'unclear' && /drone shots/i.test(f.value))).toBe(true);

    const pastH = live('Purani site pe blog chahiye tha. Nayi site bana do.');
    expect(pastH.some((f) => f.label === 'confirmed' && f.value === 'Blog')).toBe(false);

    expect(confirmed('Website bana do. Delivery 15 May tak chahiye.').some((f) => f.decision === 'features' && /15 May/i.test(f.value))).toBe(false);
    expect(confirmed('Website bana do. Budget 40k chahiye.').some((f) => f.decision === 'features' && /40k/i.test(f.value))).toBe(false);
    expect(live('Website bana do. Drone shots add kar sakte ho kya').some((f) => f.label === 'unclear' && f.value === 'Drone shots')).toBe(true);
    expect(live('Website bana do. Kya aap drone shots add kar sakte ho?').some((f) => f.label === 'unclear' && f.value === 'Drone shots')).toBe(true);

    // Format / counted artifact / database cleaning edge cases
    expect(confirmed('Deliver MP4.').some((f) => f.decision === 'features' && f.value === 'Deliver MP4')).toBe(true);
    expect(confirmed('Deliver it in March.').some((f) => f.decision === 'features')).toBe(false);
    expect(confirmed('Share it in Slack.').some((f) => f.decision === 'features')).toBe(false);
    expect(confirmed('Build a website. 12 SKUs in our catalog. 2 stops from the station.').some((f) => f.decision === 'features')).toBe(false);
    expect(confirmed('We need twelve gallery stops.').some((f) => f.decision === 'features' && /twelve gallery stops/i.test(f.value))).toBe(true);
    expect(confirmed('Please clean the old customer database.').some((f) => f.decision === 'features' && /clean the old customer database/i.test(f.value))).toBe(true);
  });
});
