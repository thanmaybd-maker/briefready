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
const INTEGRATE_TARGET_BEFORE_RE =
  /\b(?:integrat(?:e|ed|ing)|connect(?:ed|ing)?|sync(?:ed|ing)?|link(?:ed|ing)?|plug(?:ged|ging)?|hook(?:ed|ing)?\s+up)\s+(?:it\s+|this\s+)?(?:with|to|into)\s+(?:(?:our|my|the|an?)\s+)?(?:(?:existing|current)\s+)?$/i;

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
  { decision: 'deliverable', value: 'Online store', re: /\b(?:online (?:store|shop)|e-?commerce(?: (?:store|site|website|platform))?|web ?shop|shopify store)\b/gi, complex: true,
    accept: (c) => !INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'deliverable', value: 'Web app', re: /\b(?:web[- ]?app(?:lication)?s?|saas|web platform|portal)\b/gi, complex: true,
    accept: (c) => !(/^(?:saas|portal)$/i.test(c.match) && (/\b(?:for|of|about|at|from)\s+(?:our|my|the|a)?\s*(?:new\s+|b2b\s+)?$/i.test(c.before) || /^\s*(?:company|startup|business|brand|product|team|founder)\b/i.test(c.after))) },
  { decision: 'deliverable', value: 'Mobile app', re: /\b(?:(?:mobile|android|ios|iphone|food|delivery|booking|fitness|shopping|learning|grocery|taxi|ride|chat|messaging|banking|finance|health|medical|education|travel|social|dating|music|news|native|hybrid) apps?|apps? for (?:android|ios)|an app|apps?(?=\s*\((?:android|ios|mobile)|\s+on\s+(?:android|ios)))\b/gi, complex: true,
    accept: notPrecededBy(/\bweb\s*$/i) },
  { decision: 'deliverable', value: 'Portfolio website', re: /\bportfolio (?:site|website)\b/gi },
  { decision: 'deliverable', value: 'Website', re: /\b(?:web ?sites?|site)\b/gi,
    accept: (c) => !/\bon-$|\bweb ?$/i.test(c.before) && !(/^sites?$/i.test(c.match) && (/\b(?:construction|building|job|work|camp|dump|landfill|mining|crash|crime|historic|heritage|unesco|burial|archaeological|testing|vaccination|launch|project|field)\s*$/i.test(c.before) || /^\s*(?:safety|visit|inspection|manager|supervisor|engineer|survey|work|plan|office|map)\b/i.test(c.after))) },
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
  { decision: 'features', value: 'Admin dashboard', re: /\b(?:admin(?: dashboard| panel| area| portal)?|dashboard)\b/gi, complex: true,
    accept: (c) => !/^\s*(?:access|guide|credentials|login)/i.test(c.after) && !/^@/.test(c.after) && !/@[\w.-]*$/.test(c.before) },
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
  { decision: 'features', value: 'Responsive mobile layout', re: /\b(?:responsive(?: design| layout)?|mobile[- ](?:friendly|first|responsive)(?: layout| design)?|(?:look|looks|work|works|display|displays) (?:good|great|fine|well|properly|nicely) on (?:phones?|mobiles?|mobile phones?|tablets?|smartphones?))\b/gi },
  { decision: 'features', value: 'Subscriptions', re: /\b(?:subscriptions?|membership plans?|recurring payments?)\b/gi, complex: true },
  { decision: 'features', value: 'Calendar', re: /\b(?:(?:workshop|class|classes|course|event|events|availability|schedule|booking)\s+)?calendar(?: items?)?\b/gi, valueFromMatch: true,
    accept: (c) => !/^\s*(?:year|month|day|week|quarter)\b/i.test(c.after) },
  { decision: 'features', value: 'Online shop', re: /\b(?:shop|store)\b/gi, complex: true,
    accept: (c) => !/(?:app|play|grocery|retail|physical|coffee|flower|bakery|cake|book|gift|print|barber|repair|pet|tea|sweet|clothes|clothing|jewell?ery|bike|auto|car|workshop|wood|furniture|candy|pastry|toy|hardware|thrift|vintage|tailor|shoe|corner|local|small|family|brick-and-mortar|our|my)\s+$/i.test(c.before) && !/\b(?:for|in|at|from)\s+(?:a|an|the|our|my)\s+(?:[\w-]+\s+){1,2}$/i.test(c.before) && !/^\s*(?:page|front|owner|visit|floor|location|hours|address|name)\b/i.test(c.after) },
  // Print sizes are a format requirement of the work ("A5 size", "It should be A3"). Case-sensitive: "a4" in prose is rarely a size.
  { decision: 'features', value: 'Print size', re: /\bA[0-6](?:\s+size)?\b/g, valueFromMatch: true },
  { decision: 'features', value: 'Print finish', re: /\b(?:double[- ]sided|single[- ]sided|two[- ]sided|front and back|tri-?fold|bi-?fold|matte finish|gloss(?:y)? finish|laminated)\b/gi, valueFromMatch: true },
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
  { decision: 'integrations', value: 'Tally forms', re: /\btally\b/gi,
    accept: (c) => !/^\s*(?:the|up|all|our|your|their|results|votes|responses|scores|numbers|it|them)\b/i.test(c.after) && (c.match[0] === 'T' || /\b(?:forms?|integrat(?:e|ion)|embed|connect|with|using|via|on)\s*$/i.test(c.before) || /^\s*forms?\b/i.test(c.after)) },
  { decision: 'integrations', value: 'Shopify', re: /\bshopify(?:\s+store)?\b/gi, complex: true,
    accept: (c) => INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'integrations', value: 'CRM', re: /\bcrm\b/gi, complex: true },
  { decision: 'integrations', value: 'Third-party API', re: /\b(?:third[- ]party|external) apis?\b|\bapi integration\b/gi, complex: true },

  /* platforms */
  { decision: 'platform', value: 'WordPress', re: /\bword ?press\b/gi },
  { decision: 'platform', value: 'WooCommerce', re: /\bwoo ?commerce\b/gi },
  { decision: 'platform', value: 'Webflow', re: /\bwebflow\b/gi },
  { decision: 'platform', value: 'Wix', re: /\bwix\b/gi },
  { decision: 'platform', value: 'Squarespace', re: /\bsquarespace\b/gi },
  { decision: 'platform', value: 'Shopify', re: /\bshopify\b/gi,
    accept: (c) => !/^\s*store/i.test(c.after) && !INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'platform', value: 'Framer', re: /\bframer\b/gi },
  { decision: 'platform', value: 'Elementor', re: /\belementor\b/gi },
  { decision: 'platform', value: 'Divi', re: /\bdivi\b/gi },
  { decision: 'platform', value: 'Joomla', re: /\bjoomla\b/gi },
  { decision: 'platform', value: 'React Native', re: /\breact native\b/gi },
  { decision: 'platform', value: 'React', re: /\breact(?:\.?js)?\b/gi,
    accept: (c) => !/^\s*native/i.test(c.after) && !/^\s*(?:to|with|smoothly|quickly|fast|well|when|on|properly|instantly)\b/i.test(c.after) && (c.match[0] === 'R' || /react\.?js/i.test(c.match)) },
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
    re: /\b(?:(?:haven'?t|have not|not yet|still)\b[^.;\n]{0,20}?\b(?:written|write|writing|ready)\b[^.;\n]{0,20}?\b(?:copy|content|text|wording)\b(?:\s+yet)?|(?:don'?t|do not|doesn'?t) have (?:all |any |our |my |the )?(?:final )?(?:copy|content|text|wording)\b|(?:copy|content|text)\b[^.;\n]{0,15}?\b(?:not (?:ready|written)(?: yet)?|isn'?t ready(?: yet)?|yet to be written)|no (?:copy|content|text) yet)/gi },
  { decision: 'content', value: 'Client provides the text', label: 'confirmed', reason: 'The client says they will supply the written content.',
    re: new RegExp(`\\b(?:${OWN}\\s+(?:supply|provide|send|share|give|have|write)\\b[^.;\\n]{0,50}?\\b(?:copy|content|text|wording|texts)\\b|(?:copy|content|text|wording)\\b[^.;\\n]{0,20}?\\b(?:is|are) (?:ready|written|done|provided))`, 'gi') },
  { decision: 'content', value: 'Client team provides the text', label: 'confirmed', reason: 'The client says someone on their side will supply the written content.',
    re: /\b(?:our|my) [a-z][\w -]{0,25}? (?:will|can|shall) (?:provide|supply|send|write|share)\b[^.;\n]{0,40}?\b(?:copy|content|text|wording)\b/gi },
  { decision: 'content', value: 'Builder writes the text', label: 'confirmed', reason: 'The client asks the builder to write the content.',
    re: /\b(?:(?:you|freelancer|developer|designer)(?:'ll| will| should| would)? (?:write|create|draft)\b[^.;\n]{0,30}?\b(?:copy|content|text)|(?:need|want|include)s? (?:help with )?(?:copy ?writing|content writing)|original (?:copy|text|content))\b/gi },

  /* visual assets */
  { decision: 'assets', value: 'Client has no logo or images yet', label: 'unclear', reason: 'The client says some brand assets do not exist yet.',
    re: /\b(?:(?:don'?t|do not|doesn'?t) have (?:a |any )?(?:\w+ ){0,2}?(?:logo|images|photos|pictures|brand)|no (?:logo|images|photos) yet)\b/gi },
  { decision: 'assets', value: 'Client provides logo and images', label: 'confirmed', reason: 'The client says they will supply brand assets.',
    re: new RegExp(`\\b${OWN}\\s+(?:supply|provide|send|share|give|have|already have|own)\\b[^.;\\n]{0,50}?\\b(?:logos?|images|photos|pictures|imagery|brand (?:colou?rs|guidelines|kit|assets)|palette)\\b|\\b(?:logos?|images|photos|pictures)\\b[^.;\\n]{0,25}?\\b(?:is|are) (?:ready|available|done)\\b`, 'gi') },
  { decision: 'assets', value: 'Client brand assets to use', label: 'confirmed', reason: 'The client asks the builder to use brand assets they already have.',
    re: /\buse (?:our|my|the client'?s) (?:existing |current |own |official )?(?:brand colou?rs|colou?r palette|palette|logo|photos|images|fonts|brand guidelines|brand kit|style guide)\b/gi },
  { decision: 'assets', value: 'Builder sources images', label: 'confirmed', reason: 'The client asks the builder to source or create images.',
    re: /\b(?:stock (?:images|photos|imagery)(?: is| are)? (?:fine|ok|okay|acceptable)|source (?:or create )?(?:the )?(?:images|photos)|licen[cs]e[- ]cleared (?:graphics|images)|(?:you|freelancer)(?:'ll| will)? (?:design|create|source|replace)\b[^.;\n]{0,30}?\b(?:logo|images|photos|graphics))\b/gi },

  /* acceptance and sign-off */
  { decision: 'acceptance', value: 'Acceptance conditions stated', label: 'confirmed', reason: 'The request says how the finished work will be checked or signed off.',
    re: /\b(?:acceptance(?: criteria)?|(?:complete|done|finished)\s+(?:once|when|means)|definition of done|signed[- ]off|considered (?:complete|done)|signs?[- ]?off|signing[- ]off|approv(?:e|al|ed|es)|\d+\s*(?:rounds? of )?(?:free )?revisions?|revisions? (?:based on|included)|before the final (?:milestone|payment)|(?:final )?(?:nod|go-ahead|go ahead|green light|thumbs up) from|test(?:ed|ing)? (?:it |everything )?(?:end[- ]to[- ]end|on (?:desktop|mobile)|before)|must (?:load|work|pass)|deliverable acceptance)\b/gi },
];

/** Hosting and domain: mentioned words, then an ownership cue decides the label. */
export const HOSTING_RE = /\b(?:hosting|domain(?: name)?s?|deploy(?:ed|ment)?|ssl|godaddy|hostinger|bluehost|hostgator|vercel|netlify|aws|cpanel|one\.com)\b/gi;
export const HOSTING_OWNER_RE = /\b(?:my|our|existing|current|already (?:have|own|with|on|at)|(?:is|are) (?:already )?with|i have|we have|you will|you'll|you handle|handles?|set ?up|setup|configur(?:e|ation)|deploy(?:ed)? (?:it )?(?:to|on)|hosted on|host it on|includ(?:e|ing)|upload(?:ed)? (?:the site )?to)\b/i;

/* ----------------------------------------------------------------------------
 * Money.
 * ------------------------------------------------------------------------- */
const CUR = '(?:₹|rs\\.?\\s?|inr\\s?|\\$|usd\\s?|€|eur\\s?|£|gbp\\s?)';
const AMT = '\\d[\\d,]*(?:\\.\\d+)?\\s?(?:k|lakhs?|lacs?|crores?|cr|million|mn|billion|bn|l|thousand)?';
export const MONEY_RE = new RegExp(
  `${CUR}\\s?${AMT}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${AMT})?(?:\\s?(?:\\/|per)\\s?(?:hour|hr|month|page))?\\b|\\b${AMT}\\s?(?:rupees|rs\\.?|inr|usd|dollars|eur|euros)\\b`,
  'gi',
);
export const BARE_BUDGET_RE =
  /(?:\b\d[\d,]*(?:\.\d+)?\s?(?:-|–|to)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand|crores?)\b|\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand|crores?)(?:\s?(?:-|–|to)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand|crores?))?\b|\b\d{1,3}(?:,\d{2,3})+(?:\s?(?:-|–|to)\s?\d{1,3}(?:,\d{2,3})+)?\b|(?<=\bbudget(?:\s*(?:is|of|:|around|about|roughly|approx\.?|approximately|up to|max(?:imum)?))?\s+)\d{4,7}(?:\s?(?:-|–|to)\s?\d{4,7})?\b)/gi;

/* ----------------------------------------------------------------------------
 * Deadlines (chrono-node finds the date; a cue makes it a deadline).
 * ------------------------------------------------------------------------- */
/**
 * The noun a date belongs to. The nearest subject before the date decides:
 * "Copy due 10 Dec, launch 20 Dec" gives a text milestone and a launch date.
 */
export const DATE_SUBJECT_RE = /\b(?:(?<content>copy|content|text|wording|write-?ups?|articles?|blog posts?|bios?|descriptions?|scripts?|tables?|data|exports?|spreadsheets?|records|translations?)|(?<assets>photos?|images?|pictures?|logos?|assets|branding|brand files|graphics|videos?)|(?<other>designs?|mock-?ups?|wireframes?|drafts?|first version|prototype|demo|review|feedback|deposit|advance|invoice|kick-?off|meeting|call)|(?<launch>launch(?:ed|ing)?|live|go[- ]live|site|website|webpage|web app|app|store|portfolio|landing page|project|deadline|delivery|handover))\b/gi;

/** A money mention in a clause like this is a price, turnover, running cost or cart threshold, not the project budget. */
export const PRICE_CONTEXT_RE =
  /\b(?:each|apiece|a piece|per (?:ticket|item|unit|person|head|night|plate|kg|piece|class|session|seat|guest)|tickets?|admission|entry fee|entrance|priced at|prices? (?:is|are|at|of|from|start)|sells? (?:for|at)|selling|mrp|menu|products? (?:cost|at|from|range)|costs? (?=₹|rs|inr|\$|€|£)|turnover|revenue|annual sales|valuation|funding|raised|profit|income|rent|salar(?:y|ies)|wages?|emi|loan|electricity|payroll|expenses?|(?:a|per) (?:month|year)|monthly|yearly|annually|arr|mrr|gmv|free (?:shipping|delivery)|shipping|delivery|minimum order|min\.? order|orders? (?:over|above|under|below)|discount|coupon|voucher|cashback|(?:hosting|server|domain|ssl|maintenance|plugin|subscription|plan|tool|licen[cs]e)s?\s+(?:costs?|is|are|fees?|charges?|at|starts?)|(?:costs?|charges?|fees?)\s+(?:₹|rs\.?|inr|\$|€|£)?\s*\d[\d,.]*\s*(?:\/|per)\s*(?:month|mo|year|yr|week|user|seat))\b/i;
/** Wording that ties a money mention to the project itself. */
export const BUDGET_CUE_RE = /\b(?:budget|spend|afford|quote|total|fee|max(?:imum)?|can do|whole thing|all[- ]in|in total|upper limit|ceiling|not more than|up ?to|pay (?:you|up to|around|about|for (?:the|this))|can pay|willing to pay|for (?:the|this) (?:site|website|project|app|store|build|work)|cost of (?:the|this) (?:site|website|project|app))\b/i;

/** Hedge words that defer an item to a later phase (subset of HEDGE_RE). */
export const DEFER_RE = /\b(?:later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|(?<!(?:build|launch|release|redesign|create|develop|our|the)\s+)(?:v2|version 2)(?!\.\d)|post[- ]launch|after (?:the )?launch)\b/i;

/** A clause that describes how things work today rather than asking for something. */
export const CURRENT_STATE_RE = /\b(?:right now|currently|at the moment|at present|these days|so far|until now|already (?:use|using|run|running|have|working with)|happens? (?:on|through|via|over)|(?:we|i) (?:use|run|manage|handle|take (?:orders|bookings)) (?:it |everything |orders |bookings )?(?:on|through|via|over))\b/i;
/** Wording that asks for something; it overrides CURRENT_STATE_RE. */
export const REQUEST_VERB_RE = /\b(?:need|want|would like|'d like|include|add|build|make|create|should|must|require|set up)\b/i;

export const DEADLINE_CUE_RE = /\b(?:by|before|deadline|due|launch(?:ed|ing)?|live|go[- ]live|ready|deliver(?:ed|y)?|finish(?:ed)?|complete(?:d)?|need (?:it|this|the (?:site|website|app|store))|until|within|in \d+|no later than|turnaround|timeline|done|(?:no )?rush|(?:no )?hurry|not urgent|aim(?:ing)? (?:for|to)|target(?:ing)?|sometime|end of|flexible)\b/i;

/** Non-request sentence cues (past/competitor sites, removals, revision markers). */
export const PAST_OR_COMPETITOR_RE = /\b(?:(?:our|the|my) (?:old|previous|former|last|current) (?:site|website|app|store|system|portal)|used to have|competitor(?:s|'s)?|rival(?:s|'s)?|another agency|previously|formerly|in the past|last (?:year|month|season|time)|(?:we|i|they) (?:had|used|were using|was using)(?! to\b))\b/i;
export const REMOVAL_RE = /\b(?:remove|delete|drop|strip out|get rid of|take down|disable|turn off)\b/i;
export const ALREADY_OR_NO_HAVE_RE = /\b(?:(?:don'?t|do not|doesn'?t) have|already have)\s+(?:a |an |any |our |my )?$/i;
export const POLITE_REQUEST_Q_RE = /^\s*(?:can|could|would|will) (?:you|we|someone)\b/i;
export const REVISION_CUE_RE = /\b(?:actually|instead|scratch that|sorry|change of plan|never ?mind|rather|switch(?:ing)? to|changed (?:our|my) mind|on second thought)\b/i;

/* ----------------------------------------------------------------------------
 * Vague words: no measurable meaning. Each maps to the decision it leaves open.
 * ------------------------------------------------------------------------- */
export interface VagueTerm {
  decision: DecisionKey;
  re: RegExp;
  category: 'style' | 'speed' | 'timing' | 'scope' | 'quality' | 'budget';
  why: string;
}

export const VAGUE_TERMS: VagueTerm[] = [
  { decision: 'acceptance', category: 'quality', why: 'A quality word with no test the client and builder can check.',
    re: /\b(?:user[- ]friendly|easy to (?:use|navigate)|easy[- ]to[- ]navigate|intuitive|seamless(?:ly)?|smooth(?:ly)?|engaging|robust|scalable|high[- ]quality|perfect(?:ly|ion)?|flawless(?:ly)?|world[- ]class|fast[- ]loading|loads? (?:fast|quickly|perfectly))\b/gi },
  { decision: 'deadline', category: 'speed', why: 'Urgency without a date: "soon" means different days to different people.',
    re: /\b(?:a\.?s\.?a\.?p\.?|as soon as possible|quickly|urgent(?:ly)?|right away|immediately|at the earliest|in no time|soon|fast(?: delivery| turnaround)?|quick(?: turnaround| delivery)?)(?![\w-])/gi },
  { decision: 'deadline', category: 'timing', why: 'Flexible or open timing without a fixed launch date.',
    re: /\b(?:no rush|no hurry|not urgent|whenever|flexible (?:timeline|deadline))\b/gi },
  { decision: 'assets', category: 'style', why: 'A style word with no shared picture behind it.',
    re: /\b(?:modern|clean(?![- ]?up)|sleek|professional|premium|elegant|beautiful|attractive|stylish|trendy|fresh|minimal(?:ist)?|classy|high[- ]end|polished|eye[- ]catching|catchy|unique|creative|stunning|aesthetic|good[- ]looking|cool|(?<!would be )nice(?! to have)|luxurious|vibrant)\b/gi },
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
export const HEDGE_RE = /\b(?:maybe|perhaps|probably|possibly|might|ideally|optional(?:ly)?|if possible|if (?:the )?(?:budget|time) allows|if (?:needed|required)|would be nice|nice to have|not sure|unsure|thinking (?:of|about)|considering|i think|(?:i|we) (?:still|really|kind of) (?:think|feel|believe)|i guess|i suppose|kind of|sort of|something like|roughly|approximately|approx\.?|around(?= ?[₹$€£\d])|about(?= ?[₹$€£\d])|later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|(?<!(?:build|launch|release|redesign|create|develop|our|the)\s+)(?:v2|version 2)(?!\.\d)|post[- ]launch|after (?:the )?launch|tbd|tbc|may (?:be|need|want|add|have|include|also)|could (?:also )?(?:add|have|include|use|be))\b/gi;

export const NEGATION_PRE_RE = /\b(?:no(?! later| more| less| matter| one| rush| hurry| worries| problem| doubt)(?=\s+[a-z])|without|exclud(?:e|ing|ed)|skip(?:ping)?|avoid(?:ing)?|hold off(?: on)?|neither|nor|instead of|rather than|don'?t (?:need|want|build|make|create|add|include|launch)|don'?t bother(?: with)?|no need to (?:add|have|include|build|make)|not interested in|leave out|(?:we )?can skip|forget(?: about)?|not necessary|do not (?:need|want|build|make|create|add|include|launch)|never launch|except(?: for)?|doesn'?t need|does not need|won'?t need|will not need|no need for|not looking for|not including)\b|(?:[*_]{0,2})(?:not needed|not required|not wanted|not included|out of scope|excluded|exclude|no need)(?:[*_]{0,2})\s*:/gi;
export const NEGATION_POST_RE = /\b(?:is|are|will be)\s+(?:excluded|not part of (?:the |this )?(?:scope|project|tender|brief))\b|\b(?:nahi|nahin|nai)\s+(?:chahiye|chaiye|chahie|rakhna|dalna|daalna)\b|\b(?:(?:is|are)\s+)?(?:not|n't)\s+(?:needed|required|necessary|wanted|included|in scope)\b|\b(?:isn|aren)'?t (?:needed|required|necessary)\b|\bout of scope\b/gi;
export const NEGATION_COLON_POST_RE = /[*_]*\s*:\s*[*_]*(?:no|none|nope|n\/a|not needed|not required|not included|excluded|skip)\b/gi;

/** Phrases that offer a choice of platform rather than naming one. */
export const OPTIONS_CUE_RE = /\b(?:are all fine|(?:is|are) (?:all )?fine as long|whichever|any (?:cms|platform)|or similar|or (?:a |another )?comparable|or another|your choice|you (?:can )?choose|recommend(?:ed)?)\b/i;

/** Number words for counts. */
export function toNumber(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}
