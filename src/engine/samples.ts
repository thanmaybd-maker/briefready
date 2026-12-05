/**
 * Sample requests for the sample switcher. Written for BriefReady on
 * 5 Dec 2026; they are invented examples, not copies of real posts.
 */
export interface Sample {
  id: string;
  label: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: 'canonical',
    label: 'One-line request',
    text: 'Build a modern website quickly',
  },
  {
    id: 'chat',
    label: 'Messy chat',
    text: [
      'Priya: hi! we run a small bakery in Mysuru and want a website',
      'Priya: probably 4-5 pages, maybe a blog later',
      'Rahul: we need online ordering with payments but no login, customers hate creating accounts',
      'Priya: I will send the logo and some photos. something clean and modern pls',
      'Rahul: budget around ₹25,000. need it ASAP for the Christmas rush',
    ].join('\n'),
  },
  {
    id: 'conflict',
    label: 'Email with conflicts',
    text: [
      'Hello,',
      '',
      'We are a 6-person architecture studio and need our portfolio website rebuilt. We want 5 pages: Home, Projects, About, Team and Contact, plus a contact form.',
      'WordPress or Webflow is fine, whichever you recommend. We already have hosting with Hostinger.',
      'Please launch by 10 Dec. Actually, our partners said the end of January works better.',
      'Our marketing person will provide all the text, but we don\'t have good photos yet.',
      '',
      'Thanks,',
      'Meera',
    ].join('\n'),
  },
  {
    id: 'scoped',
    label: 'Well-scoped brief',
    text: [
      'I need a 4-page WordPress website for my physiotherapy clinic: Home, Services, About and Contact.',
      'Features: a contact form that emails me, an embedded Google Map, a WhatsApp button and online appointment booking with Calendly.',
      'No blog and no online payments needed.',
      'I will provide all copy, our logo and clinic photos. Hosting and domain are already with GoDaddy.',
      'Budget is ₹30,000. It must be live by 20 December 2026.',
      'The project is complete once the site is live, the booking works on mobile and desktop, and I approve it after 2 rounds of revisions.',
    ].join('\n'),
  },
];
