/**
 * Word lists and patterns for the BriefReady rules engine.
 * Written for Round 2 (5 Dec 2026). All patterns are case-insensitive and
 * matched against the original text, so every span stays an exact slice.
 */
import type { DecisionKey, DecisionMeta } from './types';

/* ----------------------------------------------------------------------------
 * The 12 decisions, in the fixed question order of ruling 2.5.
 * ------------------------------------------------------------------------- */
export const DECISIONS: DecisionMeta[] = [
  { key: 'deliverable', title: 'Deliverable', tier: 'P0', order: 1 },
  { key: 'deadline', title: 'Deadline', tier: 'P0', order: 2 },
  { key: 'pages', title: 'Pages or screens', tier: 'P0', order: 3 },
  { key: 'features', title: 'Core features', tier: 'P0', order: 4 },
  { key: 'budget', title: 'Budget', tier: 'P0', order: 5 },
  { key: 'content', title: 'Written content', tier: 'P1', order: 6 },
  { key: 'integrations', title: 'Integrations', tier: 'P1', order: 7 },
  { key: 'platform', title: 'Platform or technology', tier: 'P1', order: 8 },
  { key: 'assets', title: 'Visual assets and brand', tier: 'P1', order: 9 },
  { key: 'hosting', title: 'Hosting and domain', tier: 'P1', order: 10 },
  { key: 'acceptance', title: 'Acceptance and sign-off', tier: 'P2', order: 11 },
  { key: 'exclusions', title: 'Out of scope', tier: 'P2', order: 12 },
];

/** Order in which the brief and decision list are shown (reading order, not question order). */
export const DISPLAY_ORDER: DecisionKey[] = [
  'deliverable', 'pages', 'features', 'integrations', 'exclusions', 'content',
  'assets', 'platform', 'hosting', 'deadline', 'budget', 'acceptance',
];

export const META: Record<DecisionKey, DecisionMeta> = Object.fromEntries(
  DECISIONS.map((d) => [d.key, d]),
) as Record<DecisionKey, DecisionMeta>;

/* ----------------------------------------------------------------------------
 * Requested items. Each pattern yields an item candidate for one decision.
 * ------------------------------------------------------------------------- */
export interface ItemPattern {
  decision: DecisionKey;
  value: string;
  re: RegExp;
  /** Items that count toward a "simple but large" scope tension. */
  complex?: boolean;
  /** Use the matched words (capitalised) as the value, e.g. "Workshop calendar". */
  valueFromMatch?: boolean;
  /** Optional filter on the surrounding text; return false to drop the match. */
  accept?: (ctx: { before: string; after: string; match: string; sentence: string }) => boolean;
}

const notFollowedBy = (re: RegExp) => (ctx: { after: string }) => !re.test(ctx.after);
const notPrecededBy = (re: RegExp) => (ctx: { before: string }) => !re.test(ctx.before);

export const NUMBER_WORDS: Record<string, number> = {
  one: 1, single: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
};
const NUM = '(?:\\d{1,3}|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)';
const PAGE_MOD = '(?:[- ](?:core|main|static|inner|simple|key|principal))?';

export const PAGE_RANGE_RE = new RegExp(
  `\\b${NUM}\\s*(?:-|–|to|or)\\s*${NUM}${PAGE_MOD}[- ]pages?\\b`, 'gi',
);
export const PAGE_COUNT_RE = new RegExp(`\\b${NUM}${PAGE_MOD}[- ]pages?\\b`, 'gi');

export const ITEM_PATTERNS: ItemPattern[] = [
  /* deliverables */
  { decision: 'deliverable', value: 'Website redesign', re: /\b(?:re-?design(?:ed)?|revamp(?:ed)?|makeover|re-?buil[dt]|redo)\b/gi },
  { decision: 'deliverable', value: 'Landing page', re: /\blanding[- ]page\b/gi },
  { decision: 'deliverable', value: 'Online store', re: /\b(?:online (?:store|shop)|e-?commerce(?: (?:store|site|website|platform))?|web ?shop|shopify store)\b/gi, complex: true },
  { decision: 'deliverable', value: 'Web app', re: /\b(?:web[- ]?app(?:lication)?s?|saas|web platform|portal)\b/gi, complex: true },
  { decision: 'deliverable', value: 'Mobile app', re: /\b(?:(?:mobile|android|ios|iphone) apps?|apps? for (?:android|ios)|an app)\b/gi, complex: true },
  { decision: 'deliverable', value: 'Portfolio website', re: /\bportfolio (?:site|website)\b/gi },
  { decision: 'deliverable', value: 'Website', re: /\b(?:web ?sites?|site)\b/gi, accept: notPrecededBy(/\bon-$|\bweb ?$/i) },
  { decision: 'deliverable', value: 'Logo design', re: /\b(?:logo (?:design|creation)|(?:design|create|make) (?:a |our |my )?(?:new )?logo)\b/gi },
  { decision: 'deliverable', value: 'Brochure', re: /\b(?:brochures?|company profile)\b/gi },

  /* features */
  { decision: 'features', value: 'Contact form', re: /\b(?:(?:contact|enquiry|inquiry|lead|quote)[- ]forms?|request a quote)\b/gi },
  { decision: 'features', value: 'Booking and appointments', re: /\b(?:(?:online )?(?:booking|appointment|reservation)s?(?: system| calendar| form| widget)?|book (?:an? |their |your )?(?:trial |free |demo )?(?:appointment|slot|table|session|consultation|call|class|lesson|room|visit)(?:e?s)?)\b/gi, complex: true },
  { decision: 'features', value: 'Class schedule or timetable', re: /\b(?:(?:class|classes|batch|course|workshop|event|session)\s+(?:schedule|timetable)s?|timetables?)\b/gi },
  { decision: 'features', value: 'User login and accounts', re: /\b(?:(?:user |customer |member )?(?:log ?-?in|sign[- ]?in|sign[- ]?up|registration)|(?:user|customer) accounts?|member(?:ship)? area|authentication)\b/gi, complex: true, accept: (c) => !/^\s*(?:details|credentials|access|info|forms?)\b/i.test(c.after) && !/(?:newsletter|e-?mail|mailing list|event|workshop)\s*$/i.test(c.before) },
  { decision: 'features', value: 'Registration or sign-up form', re: /\b(?:registration|sign[- ]?up|rsvp|enrol(?:l?ment)?) forms?\b/gi },
  { decision: 'features', value: 'Online payments', re: /\b(?:(?:online |card |upi )?payments?(?: gateway)?|checkout|pay online)\b/gi, complex: true, accept: (c) => !/(?:milestone|advance|final|upfront|\d+%)\s*$/i.test(c.before) && !/^\s*(?:method|terms|schedule|in advance|on delivery)/i.test(c.after) },
  { decision: 'features', value: 'Online ordering', re: /\b(?:online order(?:ing|s)?|order online|ordering system)\b/gi, complex: true },
  { decision: 'features', value: 'Shopping cart', re: /\b(?:shopping )?cart\b/gi, complex: true },
  { decision: 'features', value: 'Blog', re: /\bblog(?:s|ging)?\b/gi, accept: notFollowedBy(/^\s*page/i) },
  { decision: 'features', value: 'Memberships and subscriptions', re: /\b(?:memberships?|subscriptions?)\b/gi, complex: true, accept: (c) => !/(?:newsletter|email|mailing) $/i.test(c.before) },
  { decision: 'features', value: 'Search and filters', re: /\b(?:search(?: bar| function(?:ality)?| feature)?|filters?)\b/gi, accept: notFollowedBy(/^\s*engines?/i) },
  { decision: 'features', value: 'Admin dashboard', re: /\b(?:admin(?: dashboard| panel| area| portal)?|dashboard)\b/gi, complex: true, accept: notFollowedBy(/^\s*(?:access|guide|credentials|login)/i) },
  { decision: 'features', value: 'Self-editable content (CMS)', re: /\b(?:cms|content management(?: system)?|easy[- ]to[- ](?:update|edit|manage)(?: backend)?|(?:edit|update|change)(?:ing)? (?:the )?(?:text|content|images|photos|posts)\b[^.;\n]{0,40}?\b(?:myself|ourselves|on (?:my|our) own|without (?:touching )?code))\b/gi },
  { decision: 'features', value: 'Newsletter signup', re: /\b(?:newsletter|mailing list|email (?:sign[- ]?up|subscription|list))\b/gi },
  { decision: 'features', value: 'WhatsApp or chat button', re: /\b(?:whats ?app(?: button| chat| link)?|live chat|chat ?bot|click[- ]to[- ]chat)\b/gi },
  { decision: 'features', value: 'Click-to-call button', re: /\b(?:click[- ]to[- ]call|call button)\b/gi },
  { decision: 'features', value: 'Map and location', re: /\b(?:google maps?|(?:location |embedded )?map)\b/gi },
  { decision: 'features', value: 'Testimonials and reviews', re: /\b(?:testimonials?|(?:customer |client )?reviews?(?: section)?)\b/gi },
  { decision: 'features', value: 'Multiple languages', re: /\b(?:multi-?lingual|(?:multiple|two|2|three|3) languages|translation)\b/gi, complex: true },
  { decision: 'features', value: 'SEO', re: /\b(?:seo|search engines?)\b/gi },
  { decision: 'features', value: 'Analytics', re: /\b(?:google )?analytics\b/gi },
  { decision: 'features', value: 'Order tracking', re: /\b(?:order tracking|track (?:their |my )?orders?)\b/gi, complex: true },
  { decision: 'features', value: 'Notifications', re: /\b(?:(?:email |sms |push )?notifications?|sms alerts?)\b/gi },
  { decision: 'features', value: 'File uploads', re: /\b(?:file uploads?|upload (?:files|documents|resumes?|cvs?))\b/gi, complex: true },
  { decision: 'features', value: 'Responsive mobile layout', re: /\b(?:responsive(?: design| layout)?|mobile[- ](?:friendly|first|responsive)(?: layout| design)?)\b/gi },
  { decision: 'features', value: 'Subscriptions', re: /\b(?:subscriptions?|membership plans?|recurring payments?)\b/gi, complex: true },
  { decision: 'features', value: 'Calendar', re: /\b(?:(?:workshop|class|classes|course|event|events|availability|schedule|booking)\s+)?calendar(?: items?)?\b/gi, valueFromMatch: true },
  { decision: 'features', value: 'Online shop', re: /\b(?:shop|store)\b/gi, complex: true, accept: (c) => !/(?:app|play|grocery|retail|physical|coffee|our|my) $/i.test(c.before) && !/^\s*(?:page|front|owner|visit)/i.test(c.after) },
  { decision: 'features', value: 'Product catalogue', re: /\b(?:product (?:catalog(?:ue)?|listings?))\b/gi },
  { decision: 'features', value: 'Social media links', re: /\b(?:social (?:media )?(?:links|icons|feeds?)|instagram feed)\b/gi },

  /* integrations */
  { decision: 'integrations', value: 'Stripe', re: /\bstripe\b/gi, complex: true },
  { decision: 'integrations', value: 'Razorpay', re: /\brazorpay\b/gi, complex: true },
  { decision: 'integrations', value: 'PayPal', re: /\bpaypal\b/gi, complex: true },
  { decision: 'integrations', value: 'UPI', re: /\bupi\b/gi, complex: true },
  { decision: 'integrations', value: 'Paytm', re: /\bpaytm\b/gi, complex: true },
  { decision: 'integrations', value: 'Google Calendar', re: /\bgoogle calendar\b/gi, complex: true },
  { decision: 'integrations', value: 'Calendly', re: /\bcalendly\b/gi },
  { decision: 'integrations', value: 'Mailchimp', re: /\bmailchimp\b/gi },
  { decision: 'integrations', value: 'HubSpot', re: /\bhubspot\b/gi, complex: true },
  { decision: 'integrations', value: 'Zapier', re: /\bzapier\b/gi },
  { decision: 'integrations', value: 'Shiprocket', re: /\bshiprocket\b/gi, complex: true },
  { decision: 'integrations', value: 'Twilio', re: /\btwilio\b/gi, complex: true },
  { decision: 'integrations', value: 'Firebase', re: /\bfirebase\b/gi },
  { decision: 'integrations', value: 'Tally forms', re: /\btally\b/gi },
  { decision: 'integrations', value: 'CRM', re: /\bcrm\b/gi, complex: true },
  { decision: 'integrations', value: 'Third-party API', re: /\b(?:third[- ]party|external) apis?\b|\bapi integration\b/gi, complex: true },

  /* platforms */
  { decision: 'platform', value: 'WordPress', re: /\bword ?press\b/gi },
  { decision: 'platform', value: 'WooCommerce', re: /\bwoo ?commerce\b/gi },
  { decision: 'platform', value: 'Webflow', re: /\bwebflow\b/gi },
  { decision: 'platform', value: 'Wix', re: /\bwix\b/gi },
  { decision: 'platform', value: 'Squarespace', re: /\bsquarespace\b/gi },
  { decision: 'platform', value: 'Shopify', re: /\bshopify\b/gi, accept: notFollowedBy(/^\s*store/i) },
  { decision: 'platform', value: 'Framer', re: /\bframer\b/gi },
  { decision: 'platform', value: 'Elementor', re: /\belementor\b/gi },
  { decision: 'platform', value: 'Divi', re: /\bdivi\b/gi },
  { decision: 'platform', value: 'Joomla', re: /\bjoomla\b/gi },
  { decision: 'platform', value: 'React Native', re: /\breact native\b/gi },
  { decision: 'platform', value: 'React', re: /\breact(?:\.?js)?\b/gi, accept: notFollowedBy(/^\s*native/i) },
  { decision: 'platform', value: 'Next.js', re: /\bnext\.?js\b/gi },
  { decision: 'platform', value: 'Vue', re: /\bvue(?:\.?js)?\b/gi },
  { decision: 'platform', value: 'Angular', re: /\bangular\b/gi },
  { decision: 'platform', value: 'Node.js', re: /\bnode(?:\.?js)?\b/gi },
  { decision: 'platform', value: 'Django', re: /\bdjango\b/gi },
  { decision: 'platform', value: 'Laravel', re: /\blaravel\b/gi },
  { decision: 'platform', value: 'PHP', re: /\bphp\b/gi },
  { decision: 'platform', value: 'Flutter', re: /\bflutter\b/gi },
  { decision: 'platform', value: 'HTML and CSS', re: /\bhtml(?:\s*(?:\/|and|&|,)\s*css)?\b/gi },
];

/** Page names. Accepted only in a page context (see segment/extract). */
export const PAGE_NAMES: { value: string; re: RegExp; needsCapitalOrPage?: boolean }[] = [
  { value: 'Home page', re: /\bhome ?page\b/gi },
  { value: 'Home page', re: /\bhome\b/gi, needsCapitalOrPage: true },
  { value: 'About page', re: /\babout(?: us| me)?(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Services page', re: /\bservices(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Contact page', re: /\bcontact(?: us)?(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Gallery page', re: /\b(?:photo )?gallery(?: page| section)?\b/gi },
  { value: 'Portfolio page', re: /\bportfolio(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Pricing page', re: /\bpricing(?: page| section)?\b/gi },
  { value: 'FAQ page', re: /\bfaqs?(?: page| section)?\b/gi },
  { value: 'Blog page', re: /\bblog page\b/gi },
  { value: 'Testimonials page', re: /\btestimonials? page\b/gi },
  { value: 'Reviews page', re: /\breviews(?: page)?\b/gi, needsCapitalOrPage: true },
  { value: 'Team page', re: /\b(?:our )?team(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Team page', re: /\bpage about (?:our|the) (?:teachers|team|staff|trainers|instructors|doctors|people)\b/gi },
  { value: 'Projects page', re: /\bprojects(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'News page', re: /\bnews(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Events page', re: /\bevents(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Staff page', re: /\bstaff(?: profiles?| page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Products page', re: /\bproducts(?: page| section)?\b/gi, needsCapitalOrPage: true },
  { value: 'Careers page', re: /\bcareers(?: page)?\b/gi, needsCapitalOrPage: true },
  { value: 'Menu page', re: /\bmenu(?: page)?\b/gi, needsCapitalOrPage: true },
  { value: 'Shop page', re: /\bshop page\b/gi },
  { value: 'Privacy policy page', re: /\bprivacy policy\b/gi },
];

/* ----------------------------------------------------------------------------
 * Statement patterns: decisions settled by a whole phrase rather than a noun.
 * The value shown in the brief is the client's own clause.
 * ------------------------------------------------------------------------- */
export interface StatementPattern {
  decision: DecisionKey;
  value: string;
  re: RegExp;
  label: 'confirmed' | 'unclear';
  reason: string;
}

const OWN = "(?:i|we)(?:'ll| will| can| shall| would)?(?: also)?";
export const STATEMENT_PATTERNS: StatementPattern[] = [
  /* written content */
  { decision: 'content', value: 'Client writes the text', label: 'unclear', reason: 'The client says the text is not written yet, so its owner and date are open.',
    re: /\b(?:(?:haven'?t|have not|not yet|still)\b[^.;\n]{0,20}?\b(?:written|write|writing|ready)\b[^.;\n]{0,20}?\b(?:copy|content|text|wording)\b(?:\s+yet)?|(?:copy|content|text)\b[^.;\n]{0,15}?\b(?:not (?:ready|written)(?: yet)?|isn'?t ready(?: yet)?|yet to be written)|no (?:copy|content|text) yet)/gi },
  { decision: 'content', value: 'Client provides the text', label: 'confirmed', reason: 'The client says they will supply the written content.',
    re: new RegExp(`\\b(?:${OWN}\\s+(?:supply|provide|send|share|give|hand over|have|write)\\b[^.;\\n]{0,50}?\\b(?:copy|content|text|wording|texts)\\b|(?:copy|content|text|wording)\\b[^.;\\n]{0,20}?\\b(?:is|are) (?:ready|written|done|provided)|our (?:final )?(?:copy|content))`, 'gi') },
  { decision: 'content', value: 'Client team provides the text', label: 'confirmed', reason: 'The client says someone on their side will supply the written content.',
    re: /\b(?:our|my) [a-z][\w -]{0,25}? (?:will|can|shall) (?:provide|supply|send|write|share)\b[^.;\n]{0,40}?\b(?:copy|content|text|wording)\b/gi },
  { decision: 'content', value: 'Builder writes the text', label: 'confirmed', reason: 'The client asks the builder to write the content.',
    re: /\b(?:(?:you|freelancer|developer|designer)(?:'ll| will| should| would)? (?:write|create|draft)\b[^.;\n]{0,30}?\b(?:copy|content|text)|(?:need|want|include)s? (?:help with )?(?:copy ?writing|content writing)|original (?:copy|text|content))\b/gi },

  /* visual assets */
  { decision: 'assets', value: 'Client has no logo or images yet', label: 'unclear', reason: 'The client says some brand assets do not exist yet.',
    re: /\b(?:(?:don'?t|do not|doesn'?t) have (?:a |any )?(?:\w+ ){0,2}?(?:logo|images|photos|pictures|brand)|no (?:logo|images|photos) yet)\b/gi },
  { decision: 'assets', value: 'Client provides logo and images', label: 'confirmed', reason: 'The client says they will supply brand assets.',
    re: new RegExp(`\\b${OWN}\\s+(?:supply|provide|send|share|give|have|already have|own)\\b[^.;\\n]{0,50}?\\b(?:logos?|images|photos|pictures|imagery|brand (?:colou?rs|guidelines|kit|assets)|palette)\\b|\\b(?:logos?|images|photos|pictures)\\b[^.;\\n]{0,25}?\\b(?:is|are) (?:ready|available|done)\\b`, 'gi') },
  { decision: 'assets', value: 'Builder sources images', label: 'confirmed', reason: 'The client asks the builder to source or create images.',
    re: /\b(?:stock (?:images|photos|imagery)(?: is| are)? (?:fine|ok|okay|acceptable)|source (?:or create )?(?:the )?(?:images|photos)|licen[cs]e[- ]cleared (?:graphics|images)|(?:you|freelancer)(?:'ll| will)? (?:design|create|source|replace)\b[^.;\n]{0,30}?\b(?:logo|images|photos|graphics))\b/gi },

  /* acceptance and sign-off */
  { decision: 'acceptance', value: 'Acceptance conditions stated', label: 'confirmed', reason: 'The request says how the finished work will be checked or signed off.',
    re: /\b(?:acceptance(?: criteria)?|(?:complete|done|finished)\s+(?:once|when|means)|definition of done|signed[- ]off|considered (?:complete|done)|sign[- ]?off|approv(?:e|al|ed|es)|\d+\s*(?:rounds? of )?(?:free )?revisions?|revisions? (?:based on|included)|before the final (?:milestone|payment)|test(?:ed|ing)? (?:it |everything )?(?:end[- ]to[- ]end|on (?:desktop|mobile)|before)|must (?:load|work|pass)|deliverable acceptance)\b/gi },
];

/** Hosting and domain: mentioned words, then an ownership cue decides the label. */
export const HOSTING_RE = /\b(?:hosting|domain(?: name)?s?|deploy(?:ed|ment)?|ssl|godaddy|hostinger|bluehost|hostgator|vercel|netlify|aws|cpanel|one\.com)\b/gi;
export const HOSTING_OWNER_RE = /\b(?:my|our|existing|current|already (?:have|own|with|on|at)|(?:is|are) (?:already )?with|i have|we have|you will|you'll|you handle|handle|set ?up|setup|configur(?:e|ation)|deploy(?:ed)? (?:it )?(?:to|on)|hosted on|host it on|includ(?:e|ing)|upload(?:ed)? (?:the site )?to)\b/i;

/* ----------------------------------------------------------------------------
 * Money.
 * ------------------------------------------------------------------------- */
const CUR = '(?:₹|rs\\.?\\s?|inr\\s?|\\$|usd\\s?|€|eur\\s?|£|gbp\\s?)';
const AMT = '\\d[\\d,]*(?:\\.\\d+)?\\s?(?:k|lakhs?|l|thousand)?';
export const MONEY_RE = new RegExp(
  `${CUR}\\s?${AMT}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${AMT})?(?:\\s?(?:\\/|per)\\s?(?:hour|hr|month|page))?\\b|\\b${AMT}\\s?(?:rupees|rs\\.?|inr|usd|dollars|eur|euros)\\b`,
  'gi',
);

/* ----------------------------------------------------------------------------
 * Deadlines (chrono-node finds the date; a cue makes it a deadline).
 * ------------------------------------------------------------------------- */
/**
 * The noun a date belongs to. The nearest subject before the date decides:
 * "Copy due 10 Dec, launch 20 Dec" gives a text milestone and a launch date.
 */
export const DATE_SUBJECT_RE = /\b(?:(?<content>copy|content|text|wording|write-?ups?|articles?|blog posts?)|(?<assets>photos?|images?|pictures?|logos?|assets|branding|brand files|graphics|videos?)|(?<other>designs?|mock-?ups?|wireframes?|drafts?|first version|prototype|demo|review|feedback|deposit|advance|invoice|kick-?off|meeting|call)|(?<launch>launch(?:ed|ing)?|live|go[- ]live|site|website|webpage|web app|app|store|portfolio|landing page|project|deadline|delivery|handover))\b/gi;

/** A money mention in a clause like this is a price, not the project budget. */
export const PRICE_CONTEXT_RE = /\b(?:each|apiece|a piece|per (?:ticket|item|unit|person|head|night|plate|kg|piece|class|session|seat|guest)|tickets?|admission|entry fee|entrance|priced at|prices? (?:is|are|at|of|from|start)|sells? (?:for|at)|selling|mrp|menu|products? (?:cost|at|from|range)|costs? (?=₹|rs|inr|\$|€|£))/i;
/** Wording that ties a money mention to the project itself. */
export const BUDGET_CUE_RE = /\b(?:budget|spend|afford|quote|total|fee|pay (?:you|up to|around|about|for (?:the|this))|can pay|willing to pay|for (?:the|this) (?:site|website|project|app|store|build|work)|cost of (?:the|this) (?:site|website|project|app))\b/i;

/** Hedge words that defer an item to a later phase (subset of HEDGE_RE). */
export const DEFER_RE = /\b(?:later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|v2|version 2|post[- ]launch|after (?:the )?launch)\b/i;

/** A clause that describes how things work today rather than asking for something. */
export const CURRENT_STATE_RE = /\b(?:right now|currently|at the moment|at present|these days|so far|until now|happens? (?:on|through|via|over)|(?:we|i) (?:use|run|manage|handle|take (?:orders|bookings)) (?:it |everything |orders |bookings )?(?:on|through|via|over))\b/i;
/** Wording that asks for something; it overrides CURRENT_STATE_RE. */
export const REQUEST_VERB_RE = /\b(?:need|want|would like|'d like|include|add|build|make|create|should|must|require|set up)\b/i;

export const DEADLINE_CUE_RE = /\b(?:by|before|deadline|due|launch(?:ed|ing)?|live|go[- ]live|ready|deliver(?:ed|y)?|finish(?:ed)?|complete(?:d)?|need (?:it|this|the (?:site|website|app|store))|until|within|in \d+|no later than|turnaround|timeline|done)\b/i;

/* ----------------------------------------------------------------------------
 * Vague words: no measurable meaning. Each maps to the decision it leaves open.
 * ------------------------------------------------------------------------- */
export interface VagueTerm {
  decision: DecisionKey;
  re: RegExp;
  category: 'style' | 'speed' | 'scope' | 'quality' | 'budget';
  why: string;
}

export const VAGUE_TERMS: VagueTerm[] = [
  { decision: 'acceptance', category: 'quality', why: 'A quality word with no test the client and builder can check.',
    re: /\b(?:user[- ]friendly|easy to (?:use|navigate)|easy[- ]to[- ]navigate|intuitive|seamless(?:ly)?|smooth(?:ly)?|engaging|robust|scalable|high[- ]quality|perfect(?:ly|ion)?|flawless(?:ly)?|world[- ]class|fast[- ]loading|loads? (?:fast|quickly|perfectly))\b/gi },
  { decision: 'deadline', category: 'speed', why: 'Urgency without a date: "soon" means different days to different people.',
    re: /\b(?:a\.?s\.?a\.?p\.?|as soon as possible|quickly|urgent(?:ly)?|right away|immediately|at the earliest|in no time|soon|fast(?: delivery| turnaround)?|quick(?: turnaround| delivery)?)(?![\w-])/gi },
  { decision: 'assets', category: 'style', why: 'A style word with no shared picture behind it.',
    re: /\b(?:modern|clean|sleek|professional|premium|elegant|beautiful|attractive|stylish|trendy|fresh|minimal(?:ist)?|classy|high[- ]end|polished|eye[- ]catching|catchy|unique|creative|stunning|aesthetic|good[- ]looking|cool|nice|luxurious|vibrant)\b/gi },
  { decision: 'features', category: 'scope', why: 'A size word that does not say which features are included.',
    re: /\b(?:(?:simple|basic|small|straightforward|standard|just a)(?=(?:\s+[\w-]+){0,2}?\s+(?:web ?sites?|site|app|store|shop|project|pages?|landing|forms?|features?|portal|platform|build|one-page|blog)\b)|keep it (?:simple|basic|small)|nothing fancy|no frills|a few(?= (?:\w+ )?(?:pages?|features?|sections?|changes?))|a couple of|etc\.?|and so on|everything|all the usual|full[- ]featured|complete solution|like (?:amazon|airbnb|uber|zomato|swiggy|flipkart|instagram))(?![\w-])/gi },
  { decision: 'budget', category: 'budget', why: 'A price word without an amount.',
    re: /\b(?:cheap|affordable|low[- ]budget|tight budget|reasonable (?:price|budget|cost|rate)|flexible budget|budget is flexible|negotiable|best price|minimal cost|nominal)\b/gi },
];

/** Speed words only count as deadline words near a delivery verb. */
export const SPEED_CONTEXT_RE = /\b(?:build|built|make|made|create|deliver|done|finish|launch|live|ready|need|needs|want|start|move|get (?:it|this|moving|going)|complete|develop|design|turn ?around|wrap)\b/i;

/* ----------------------------------------------------------------------------
 * Hedges and negations.
 * ------------------------------------------------------------------------- */
export const HEDGE_RE = /\b(?:maybe|perhaps|probably|possibly|might|ideally|optional(?:ly)?|if possible|if (?:the )?budget allows|would be nice|nice to have|not sure|unsure|thinking (?:of|about)|considering|i think|i guess|i suppose|kind of|sort of|something like|roughly|approximately|approx\.?|around(?= ?[₹$€£\d])|about(?= ?[₹$€£\d])|later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|v2|version 2|post[- ]launch|after (?:the )?launch|tbd|tbc|may (?:be|need|want|add|have|include|also)|could (?:also )?(?:add|have|include|use|be))\b/gi;

export const NEGATION_PRE_RE = /\b(?:no(?! later| more| less| matter| one)(?=\s+[a-z])|without|excluding|skip|don'?t need|do not need|doesn'?t need|does not need|won'?t need|will not need|no need for|not looking for|don'?t want|do not want|not including)\b/gi;
export const NEGATION_POST_RE = /\b(?:(?:is|are)\s+)?(?:not|n't)\s+(?:needed|required|necessary|wanted|included|in scope)\b|\b(?:isn|aren)'?t (?:needed|required|necessary)\b|\bout of scope\b/gi;

/** Phrases that offer a choice of platform rather than naming one. */
export const OPTIONS_CUE_RE = /\b(?:are all fine|(?:is|are) (?:all )?fine as long|whichever|any (?:cms|platform)|or similar|or (?:a |another )?comparable|or another|your choice|you (?:can )?choose|recommend(?:ed)?)\b/i;

/** Number words for counts. */
export function toNumber(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}
