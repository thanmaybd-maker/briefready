/**
 * Word lists and patterns for the BriefReady rules engine.
 * Written for Round 2 (5 Dec 2026). All patterns are case-insensitive and
 * matched against the original text, so every span stays an exact slice.
 */
import type { DecisionKey, DecisionMeta } from './types';

/* ----------------------------------------------------------------------------
 * The 12 decisions, in the fixed question order of ruling 2.5.
 * ------------------------------------------------------------------------- */
/** Whether an Android or iOS mention names the app's platform. */
function phoneTarget(c: { match: string; before: string; after: string; sentence: string }): boolean {
  if (/^\s*apps?\b/i.test(c.after)) return false;
  // "iPhone users are very few", "iOS not needed": the platform that is ruled out or played down.
  if (/^\s*(?:users?|people|phones?)?\s*(?:are|is)\s+(?:very\s+|too\s+|quite\s+)?(?:few|less|rare|not\s+many|not\s+(?:needed|required|necessary))\b|^\s*(?:not\s+(?:needed|required)|nahi)\b/i.test(c.after)) return false;
  if (/\bapps?\b/i.test(c.sentence)) return true;
  // Without the word "app" in the sentence, only the stated target itself counts ("Android only", "Android and iPhone both").
  return /\bonly$/i.test(c.match) || /^\s*(?:and|&|\/|\+)\s*(?:android|ios|iphone)\b/i.test(c.after) || /\b(?:android|ios|iphone)\s*(?:and|&|\/|\+)\s*$/i.test(c.before);
}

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
/** "like their", "inspired by Apple's": the thing that follows is someone else's example. */
const REFERENCE_LIKE_RE = /\b(?:like|love|loved|liked|admire|admired|saw|seen|similar to|inspired by|as on|as seen on)\s+(?:their|the|that|this|those|his|her|its|[\w-]+['’]s)\s+(?:[\w.-]+\s+){0,2}$/i;
/** "I'd like the", "we would love that": a wish, so the thing that follows is asked for. */
const WANT_LIKE_RE = /\b(?:would|'d|’d)\s+(?:really\s+)?(?:like|love)\s+(?:[\w.-]+\s+){0,3}$/i;
const notAReference = (ctx: { before: string }) => !REFERENCE_LIKE_RE.test(ctx.before) || WANT_LIKE_RE.test(ctx.before);
const INTEGRATE_TARGET_BEFORE_RE =
  /\b(?:integrat(?:e|ed|ing)|connect(?:ed|ing)?|sync(?:ed|ing)?|link(?:ed|ing)?|plug(?:ged|ging)?|hook(?:ed|ing)?\s+up)\s+(?:it\s+|this\s+)?(?:with|to|into)\s+(?:(?:our|my|the|an?)\s+)?(?:(?:existing|current)\s+)?$/i;
/** Someone the product serves. */
const SERVED_ACTOR = '(?:customers?|users?|members?|tenants?|clients?|visitors?|students?|parents?|patients?|applicants?|candidates?|guests?|buyers?|sellers?|vendors?|drivers?|employees?|staff|volunteers?|donors?|participants?|attendees?|teachers?|tutors?|trainers?|coach(?:es)?|residents?|riders?|travell?ers?|subscribers?|shoppers?|families|people|admins?)';
const ACTOR_MODALS = '(?:(?:can|could|should|must|will|may|shall|would|need\\s+to|needs\\s+to|have\\s+to|has\\s+to|want\\s+to|wants\\s+to|are\\s+able\\s+to|is\\s+able\\s+to|be\\s+able\\s+to|to|also|first|then|easily|quickly|just)\\s+)*';
/**
 * The served person does the next thing through the product: "customers can", "each tutor must", "let members",
 * "require tenants to". "I will upload the photos" has no such lead: the client is handing material over.
 */
const SERVED_ACTOR_LEAD_RE = new RegExp(
  `(?:\\b(?:let|lets|letting|allow|allows|allowing|enable|enables|enabling|require|requires|requiring|ask|asks|asking|invite|invites)\\s+(?:(?:the|our|each|every|all|any|new|their|your)\\s+)?(?:[\\w-]+\\s+)?(?:${SERVED_ACTOR}|us|me|them|everyone|anyone)\\s+${ACTOR_MODALS}|\\b(?:${SERVED_ACTOR}|they|everyone|anyone)\\s+${ACTOR_MODALS})$`,
  'i',
);

export const NUMBER_WORDS: Record<string, number> = {
  one: 1, single: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const TENS = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const UNITS = '(?:one|two|three|four|five|six|seven|eight|nine)';
/** A count in figures or words, including "twenty-five". */
const NUM = `(?:\\d{1,3}|${TENS}(?:[- ]${UNITS})?|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)`;
const PAGE_MOD = '(?:[- ](?:core|main|static|inner|simple|key|principal|product|service|category|location|landing|content))?';
/** An amount written in words: "twenty-five thousand rupees", "one and a half lakh". */
export const WORD_MONEY_RE = new RegExp(
  `\\b(?:(?:${TENS}(?:[- ]${UNITS})?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|a|one and a half|two and a half)\\s+(?:thousand|grand|lakhs?|lacs?|crores?))(?:\\s+(?:rupees|rs\\.?|inr|dollars))?\\b`,
  'gi',
);

export const PAGE_RANGE_RE = new RegExp(
  `\\b${NUM}\\s*(?:-|–|to|or)\\s*${NUM}${PAGE_MOD}[- ]pages?\\b`, 'gi',
);
export const PAGE_COUNT_RE = new RegExp(`\\b${NUM}${PAGE_MOD}[- ]pages?\\b`, 'gi');

/** Languages a client may want the content in. */
const LANG = '(?:Kannada|Hindi|English|Tamil|Telugu|Malayalam|Marathi|Gujarati|Bengali|Bangla|Punjabi|Odia|Oriya|Urdu|Assamese|Konkani|Tulu|Sanskrit|Nepali|Sinhala|Arabic|French|Spanish|German|Japanese|Chinese|Mandarin)';
export const ITEM_PATTERNS: ItemPattern[] = [
  /* deliverables */
  { decision: 'deliverable', value: 'Website redesign', re: /\b(?:re-?design(?:ed)?|revamp(?:ed)?|makeover|re-?buil[dt]|redo|refresh(?:ing|ed)?)\b/gi,
    accept: (c) =>
      (!/^refresh/i.test(c.match) || /^\s*(?:(?:our|my|the)\s+)?(?:[\w-]+\s+){0,2}?(?:site|website|storefront|store|shop|app|portal)\b/i.test(c.after))
      && !/\b(?:was|were)\s+(?:last\s+)?$/i.test(c.before)
      // Print and slide work is not a website (Gemini cross-test #30): "a pitch deck redesigned", "redesign our menu card".
      && !(/\b(?:deck|slides?|presentation|logo|brochure|menu|card|poster|flyer|leaflet|packaging|label|catalog(?:ue)?|report|resume|cv|book|cover|banner|thumbnail|invitation|letterhead)s?\s+(?:[\w-]+\s+)?$/i.test(c.before)
        || (/^\s*(?:(?:of\s+)?(?:our|my|the|a|an|this|that)\s+)?(?:[\w-]+\s+){0,2}?(?:deck|slides?|presentation|logo|brochure|menu|card|poster|flyer|leaflet|packaging|label|catalog(?:ue)?|report|resume|cv|book|cover|banner|thumbnail|invitation|letterhead)s?\b/i.test(c.after)
          && !/^\s*(?:(?:of\s+)?(?:our|my|the|a|an|this|that)\s+)?(?:[\w-]+\s+){0,2}?(?:web ?site|site|app|store|shop|page|portal)\b/i.test(c.after))) },
  { decision: 'deliverable', value: 'Landing page', re: /\blanding[- ]page\b/gi },
  { decision: 'deliverable', value: 'Online store', re: /\b(?:online (?:store|shop)|e-?commerce(?: (?:store|site|website|platform))?|web ?shop|shopify store(?:front)?|storefront)\b/gi, complex: true,
    accept: (c) => !INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'deliverable', value: 'Online store', re: /\b(?:[a-z][\w-]{1,20}\s+)?(?:store|shop)\b/gi, complex: true,
    accept: (c) =>
      /\b(?:build|create|develop|launch|set\s+up|make)\s+(?:a|an|our|my|the|this)\s+(?:new\s+)?$/i.test(c.before)
      && !INTEGRATE_TARGET_BEFORE_RE.test(c.before)
      && !/^\s*(?:page|front|owner|visit|floor|location|hours|address|name|web ?site|site|app|landing)\b/i.test(c.after) },
  { decision: 'deliverable', value: 'Web app', re: /\b(?:web[- ]?app(?:lication)?s?|saas|web platform|portal)\b/gi, complex: true,
    accept: (c) =>
      !(/^(?:saas|portal)$/i.test(c.match) && (/\b(?:for|of|about|at|from)\s+(?:our|my|the|a)?\s*(?:new\s+|b2b\s+)?$/i.test(c.before) || /^\s*(?:landing[- ]page|web ?site|site|company|startup|business|brand|product|team|founder|summit|conference|event|meetup|expo|fest(?:ival)?|community|founders|companies|startups|clients|customers|industry|space|market|sector|awards?|webinar)\b/i.test(c.after)))
      && !(/\bmaintenance\s+of\s+(?:(?:its|our|my|the)\s+)?(?:(?:existing|current)\s+)?(?:[\w-]+\s+){0,2}$/i.test(c.before)) },
  { decision: 'deliverable', value: 'Mobile app', re: /\b(?:(?:mobile|android|ios|iphone|food|delivery|booking|fitness|shopping|learning|grocery|taxi|ride|chat|messaging|banking|finance|health|medical|education|travel|social|dating|music|news|native|hybrid) apps?|apps? for (?:android|ios)|an app|apps?(?=\s*\((?:android|ios|mobile)|\s+on\s+(?:android|ios)))\b/gi, complex: true,
    accept: notPrecededBy(/\bweb\s*$/i) },
  { decision: 'deliverable', value: 'Portfolio website', re: /\bportfolio (?:site|website)\b/gi },
  // "requires an online product catalogue", "a catalogue website": the catalogue site is the thing to build.
  { decision: 'deliverable', value: 'Catalogue website', re: /\b(?:(?:online|digital|web)\s+(?:product\s+)?catalog(?:ue)?s?|catalog(?:ue)?\s+(?:web ?site|site))\b/gi },
  { decision: 'deliverable', value: 'Website', re: /\b(?:web ?sites?|micro-?sites?|site)\b/gi,
    accept: (c) => !/\bon-$|\bweb ?$/i.test(c.before) && !(/^sites?$/i.test(c.match) && (/\b(?:construction|building|job|work|camp|dump|landfill|mining|crash|crime|historic|heritage|unesco|burial|archaeological|testing|vaccination|launch|project|field|villa|plot|land|farm|factory|plant|resort|venue|wedding|shoot|filming|location|property|warehouse|godown|quarry|dam|tower|apartment|bungalow)\s*$/i.test(c.before) || /^\s*(?:safety|visit|inspection|manager|supervisor|engineer|survey|work|plan|office|map|photos?|pictures?|footage|drawings?|walkthrough|tour|address|layout)\b/i.test(c.after)
      // A place, not a website: "recording the workshop on site", "an off-site server", "engineers work at site".
      || /\b(?:on|off|at)[-\s]+$/i.test(c.before)
      // Somebody else's website the work only points to or copies from: "the booking form on the booking
      // company's site", "copy the hours from their site". "on our company's site" and an agency's
      // "a booking button on their site" stay the website to build.
      || (/\b(?:from\s+(?:the\s+)?(?:(?:[\w-]+\s+){0,2}?[\w-]+['’]s|their|his|her|its)|(?:on|via|through|at)\s+(?:the\s+)?(?:[\w-]+\s+){0,2}?[\w-]+['’]s)\s+$/i.test(c.before)
        && !/\b(?:our|my)\s+(?:[\w-]+\s+){0,2}?[\w-]+['’]s\s+$/i.test(c.before)))) },
  { decision: 'deliverable', value: 'Web dashboard', re: /\b(?:(?:internal|custom|online|web|analytics|reporting|sales|inventory|stock|operations?|management)\s+){1,3}dashboard\b/gi,
    accept: (c) => /\b(?:need|want|build|create|develop|make|design|require|looking for|commission)\s+(?:(?:a|an|the|our|one)\s+)?$/i.test(c.before) },
  { decision: 'deliverable', value: 'Web dashboard', re: /\b[A-Za-z][\w-]*(?:\s+[A-Za-z][\w-]*){0,2}\s+dashboard\b/gi,
    // A subject line that names the work ("Subject: Cold-storage dashboard").
    accept: (c) => /(?:^|\n)\s*(?:subject|re)\s*:\s*$/i.test(c.before) },
  { decision: 'deliverable', value: 'Logo design', re: /\b(?:logo (?:design|creation)|(?:design|create|make) (?:a |our |my )?(?:new )?logo)\b/gi },
  { decision: 'deliverable', value: 'Brochure', re: /\b(?:brochures?|company profile)\b/gi, accept: notFollowedBy(/^\s*(?:web ?sites?|sites?|pages?|downloads?|pdf)\b/i) },

  /* features */
  { decision: 'features', value: 'Contact form', re: /\b(?:(?:contact|enquiry|inquiry|lead|quote)[- ]forms?|request a quote)\b/gi },
  { decision: 'features', value: 'Booking and appointments', re: /\b(?:(?:online )?(?:booking|appointment|reservation)s?(?: system| calendar| form| widget)?|book (?:an? |their |your )?(?:trial |free |demo )?(?:appointment|slot|table|session|consultation|call|class|lesson|room|visit)(?:e?s)?)\b/gi, complex: true,
    accept: notFollowedBy(/^\s*apps?\b/i) },
  { decision: 'features', value: 'Class schedule or timetable', re: /\b(?:(?:class|classes|batch|course|workshop|event|session)\s+(?:schedule|timetable)s?|timetables?)\b/gi },
  { decision: 'features', value: 'User login and accounts', re: /\b(?:(?:user |customer |member )?(?:log ?-?in|sign[- ]?in|sign[- ]?up|registration)|(?:user|customer) accounts?|members?(?:hip)?(?:[- ]only)? (?:area|section|zone|portal)|authentication)\b/gi, complex: true, accept: (c) => !/^\s*(?:details|credentials|access|info|forms?|ids?|passwords?|ready|links?|will\s+be\s+(?:shared|sent|given)|(?:is|are)\s+(?:shared|attached|ready))\b/i.test(c.after) && !/(?:newsletter|e-?mail|mailing list|event|workshop)\s*$/i.test(c.before)
      // A tool's own login handed over (Gemini cross-test #26), not people signing in to the product.
      && !/\b(?:netlify|vercel|wordpress|wp|cpanel|c-panel|hostinger|godaddy|bluehost|siteground|webflow|wix|squarespace|framer|github|gitlab|figma|canva|notion|gmail|aws|firebase|supabase|cloudflare|razorpay|stripe|zoho|tally|hosting|server|domain|registrar|ftp|sftp|ssh)\s*$/i.test(c.before) },
  // "Each coach must create a personal account", "let members register for an account": someone the product serves
  // gets an account of their own. "I'll create an account for you on Shopify" has no served person leading it.
  { decision: 'features', value: 'User login and accounts', re: /\b(?:creat(?:e|es|ing)|set(?:s|ting)?\s+up|register(?:s|ing)?\s+for)\s+(?:a|an|their|his|her|your|one)\s+(?:own\s+)?(?:(?:personal|individual|user|customer|member|free|private|separate)\s+)?accounts?\b/gi,
    complex: true, accept: (c) => SERVED_ACTOR_LEAD_RE.test(c.before) },
  { decision: 'features', value: 'Registration or sign-up form', re: /\b(?:registration|sign[- ]?up|rsvp|enrol(?:l?ment)?) forms?\b/gi },
  { decision: 'features', value: 'Online payments', re: /\b(?:(?:online |card |upi )?payments?(?: gateway)?|checkout|pay online)\b/gi, complex: true,
    accept: (c) =>
      !/(?:milestone|advance|final|upfront|quarterly|monthly|weekly|full|partial|first|second|late|invoice|service|\d+%)\s*$/i.test(c.before)
      && !/^\s*(?:method|terms|schedule|in advance|on delivery|on signing|on handover|on completion|shall be|will be|is made|are made|upon|quarterly|monthly|weekly|after|before|split)/i.test(c.after)
      // "We'll collect payment at the counter, so leave online payments out": payment taken in person (blind set A3).
      && !/^\s*(?:(?:at|on|in)\s+(?:the\s+)?(?:counter|desk|front\s+desk|till|reception|door|doorstep|pick-?up|collection|venue|gate|shop|store|clinic|studio)|in\s+(?:person|cash)|by\s+cash|offline)\b/i.test(c.after)
      && !/^\s*:\s*(?:half|quarter|\d+%|advance|upfront|monthly|quarterly|weekly|milestone|net\s*\d+|on\s+(?:signing|delivery|handover|completion)|upon\b|split|terms)/i.test(c.after)
      && !(/^checkout$/i.test(c.match) && /\b(?:guest[- ]?(?:only)?|without\s+(?:an?\s+)?(?:account|log\s*-?\s*in|sign\s*-?\s*in|registering|registration))\b/i.test(c.sentence) && !/\b(?:online\s+payments?|card|upi|stripe|razorpay|paypal|paytm|pay\s+online|payment\s+gateway)\b/i.test(c.sentence))
      && !(/\b(?:half on signing|on signing|upon signing|in advance|on handover|on completion|payment terms)\b/i.test(c.sentence) && !/\b(?:online|card|upi|checkout|stripe|razorpay|paypal|pay online|gateway|customers?\s+pay)\b/i.test(c.sentence)) },
  { decision: 'features', value: 'Guest checkout',
    re: /\b(?:guest[- ]?only\s+checkout|guest\s+checkout|checkout\s+(?:must|should|will|can)?\s*(?:be\s+)?guest(?:[- ]only)?|checkout\s+without\s+(?:an?\s+)?(?:account|sign[- ]?up|registration))\b/gi },
  { decision: 'features', value: 'Pay on delivery only',
    re: /\b(?:(?:pay\s+)?cash\s+on\s+delivery|pay(?:ment)?\s+on\s+delivery)\s+only\b/gi },
  { decision: 'features', value: 'Cash on delivery',
    re: /\b(?:cash\s+on\s+delivery|pay(?:ment)?\s+on\s+delivery|\bcod\b(?!\s+(?:fish|fillets?|dish|fry|curry|tacos?|chips)))(?!\s+only\b)\b/gi,
    accept: (c) => !/\bpay\s+in\s*$/i.test(c.before) },
  { decision: 'features', value: 'Online ordering', re: /\b(?:online order(?:ing|s)?|order online|ordering system)\b/gi, complex: true },
  { decision: 'features', value: 'Shopping cart', re: /\b(?:shopping )?cart\b/gi, complex: true },
  { decision: 'features', value: 'Blog', re: /\bblog(?:s|ging)?\b/gi, accept: notFollowedBy(/^\s*page/i) },
  { decision: 'features', value: 'Memberships and subscriptions', re: /\b(?:memberships?|subscriptions?)\b/gi, complex: true, accept: (c) => !/(?:newsletter|email|mailing) $/i.test(c.before) },
  { decision: 'features', value: 'Search and filters', re: /\b(?:search(?: bar| function(?:ality)?| feature)?|searchable|filterable|filters?)\b/gi, accept: notFollowedBy(/^\s*engines?/i) },
  // "a receipt should go on email automatically", "emailed receipts".
  { decision: 'features', value: 'Email receipts', re: /\b(?:e-?mail(?:ed)? receipts?|receipts?\s+(?:should|must|will|to|need to|needs to)\s+(?:go|be sent|be emailed|come|reach)\s+(?:on|by|via|over|through|to)\s+(?:e-?mail|the\s+donor|the\s+customer)|receipts?\s+(?:on|by|via|over)\s+e-?mail)\b/gi },
  { decision: 'features', value: 'Donate button', re: /\bdonate\s+button\b/gi,
    accept: (c) => !/\b(?:last year|received|collected|totall?ed|were|was)\b[^.;\n]{0,30}$/i.test(c.before) && !/^\s*(?:were|was|of\s+(?:₹|rs|inr|\$)|totall?ed|came to)/i.test(c.after) },
  { decision: 'features', value: 'Online donations', re: /\b(?:(?:online\s+)?donations?(?:\s+(?:page|form|button|portal|system|wall))?|donate\s+(?:online|page|form))\b/gi,
    accept: (c) => !/\b(?:last year|received|collected|totall?ed|were|was)\b[^.;\n]{0,30}$/i.test(c.before) && !/^\s*(?:were|was|of\s+(?:₹|rs|inr|\$)|totall?ed|came to)/i.test(c.after) },
  { decision: 'features', value: 'Community forum', re: /\b(?:(?:discussion|community)\s+)?forums?\b|\bcommunity\s+board\b/gi },
  // "I do not want patients writing anything directly on our website": visitors posting on the site (blind set A2-17).
  { decision: 'features', value: 'Visitor posts and comments', re: /\b(?:customers?|patients?|visitors?|users?|people|students?|parents?|guests?|members?|buyers?|strangers|anyone|the\s+public)\s+(?:directly\s+)?(?:writing|posting|leaving|adding|submitting|uploading)\s+(?:anything|comments?|posts?|messages?|content|stuff|their\s+own\s+(?:posts?|content|stories))\b/gi },
  { decision: 'features', value: 'Admin dashboard', re: /\badmin(?: dashboard| panel| area| portal)?\b/gi, complex: true,
    accept: (c) => !/^\s*(?:access|guide|credentials|login)/i.test(c.after) && !/^@/.test(c.after) && !/@[\w.-]*$/.test(c.before)
      // "Two user roles: Admin and Editor" names a role, not a dashboard.
      && !(/^admin$/i.test(c.match) && (/\broles?\b[^.;\n]{0,40}$/i.test(c.before) || /^\s*(?:,|and|&|\/)\s*[A-Z][a-z]+/.test(c.after) || /^\s+(?:users?|role|accounts?)\b/i.test(c.after))) },
  { decision: 'features', value: 'Dashboard', re: /\bdashboard\b/gi, complex: true,
    accept: (c) => !/\b(?:admin|power\s+bi|tableau|looker|metabase|grafana)\s*$/i.test(c.before) && !/^\s*(?:access|guide|credentials|login)/i.test(c.after) && !/^@/.test(c.after) && !/@[\w.-]*$/.test(c.before) },
  { decision: 'features', value: 'Self-editable content (CMS)', re: /\b(?:cms|content management(?: system)?|easy[- ]to[- ](?:update|edit|manage)(?: backend)?|(?:edit|update|change)(?:ing)? (?:the )?(?:text|content|images|photos|posts)\b[^.;\n]{0,40}?\b(?:myself|ourselves|on (?:my|our) own|without (?:touching )?code))\b/gi },
  { decision: 'features', value: 'Newsletter signup', re: /\b(?:newsletter|mailing list|email (?:sign[- ]?up|subscription|list))\b/gi },
  { decision: 'features', value: 'Chatbot', re: /\b(?:chat ?bots?|ai (?:chat )?assistant|virtual assistant)\b/gi },
  { decision: 'features', value: 'WhatsApp or chat button', re: /\b(?:whats ?app(?: button| chat| link| widget)?|live chat|click[- ]to[- ]chat)\b/gi,
    // WhatsApp as the way the client talks to the builder ("I approve on WhatsApp", "send it on WhatsApp") is not a feature.
    // WhatsApp as a verb ("I'll WhatsApp you the photos", "will WhatsApp tomorrow") is how files travel, not a feature.
    accept: (c) =>
      /\b(?:button|widget|link|live chat|click[- ]to[- ]chat)\b/i.test(c.match)
      || /\b(?:customers?|visitors?|users?|buyers?|guests?|patients?|parents?|students?|members?|shoppers?|people)\b/i.test(c.before)
      || /\b(?:button|link|icon|widget)\s+to\s+$/i.test(c.before)
      || !/\b(?:i|we|i'?ll|i’ll|we'?ll|we’ll|will|shall|can|could|to|please|pls|just|then|you)\s+$/i.test(c.before) && !(/\b(?:approv(?:e|ed|es|ing)|approval|sign(?:ed|ing|s)?[- ]?off|discuss(?:ed|es|ing)?|send(?:s|ing)?|sent|shar(?:e|ed|es|ing)|messag(?:e|ed|es|ing)|msg|ping(?:ed|ing|s)?|call(?:ed|ing|s)?|text(?:ed|ing|s)?|updat(?:e|ed|es|ing)|reach(?:ed|ing)?|contact(?:ed|ing)?|talk(?:ed|ing)?|chat(?:ted|ting)?\s+with|tell(?:ing)?|told|forward(?:ed|ing|s)?|deliver(?:ed|ing|s)?|repl(?:y|ied|ies|ying)|confirm(?:ed|ing|s)?|coordinat(?:e|ed|es|ing))\b[\w\s,'-]{0,48}\b(?:on|via|over|through|by)\s+$/i.test(c.before)
        && !/\b(?:customers?|visitors?|users?|buyers?|guests?|patients?|parents?|students?|members?|shoppers?|people)\b/i.test(c.before)) },
  { decision: 'features', value: 'Click-to-call button', re: /\b(?:click[- ]to[- ]call|call button)\b/gi },
  { decision: 'features', value: 'Map and location', re: /\b(?:(?:location |embedded )?map)\b/gi,
    accept: (c) => !/(?:seat|road|heat|site|mind|color|colour|bit|hash|tree)[-\s]$/i.test(c.before) },
  { decision: 'features', value: 'Testimonials and reviews', re: /\b(?:testimonials?|(?:customer |client )?reviews?(?: section)?)\b/gi,
    accept: (c) =>
      !/^review$/i.test(c.match)
      || (!/\b(?:to|will|can|should|must|for|under|in|after|before|final|design|code|peer|stage|weekly|monthly|let(?:'s| us))\s+$/i.test(c.before)
        && !/^\s+(?:drafts?|the|it|them|this|that|our|my|all|every|designs?|copy|pages?|files?|work|before|after|by|with|process|cycle|round|stage|meeting|call|session|period)\b/i.test(c.after)) },
  { decision: 'features', value: 'Language version', valueFromMatch: true, re: new RegExp('\\b(?!English\\b)' + LANG + '\\s+(?:versions?|translations?|language\\s+version)\\b', 'gi'), complex: true },
  { decision: 'features', value: 'Arabic version', re: /(?:ال)?نسخ[ةه]\s+(?:باللغة\s+)?(?:ال)?عربي[ةه]|(?:ال)?ترجم[ةه]\s+(?:إلى\s+|الى\s+)?(?:ال)?عربي[ةه]|الموقع\s+بالعربي[ةه]?/gi, complex: true },
  // "a Hindi version", "the site in Marathi too": one more language is the same feature (critic audit C4). English is
  // left out because "the English version of our menu is attached" is a reference, not a request.
  { decision: 'features', value: 'Multiple languages', re: new RegExp(`\\b(?:multi-?lingual|(?:multiple|two|2|three|3) languages|translation)\\b|\\b(?:site|website|app|pages?|content|menu)\\s+in\\s+(?!English\\b)${LANG}\\s+(?:too|also|as\\s+well)\\b`, 'gi'), complex: true },
  { decision: 'features', value: 'SEO', re: /\b(?:seo|search engines?)\b/gi },
  { decision: 'features', value: 'Analytics', re: /\b(?:google )?analytics\b/gi },
  { decision: 'features', value: 'Order tracking', re: /\b(?:order tracking|track (?:their |my )?orders?)\b/gi, complex: true },
  { decision: 'features', value: 'Notifications', re: /\b(?:(?:email |sms |push |whats ?app )?notifications?|sms (?:alerts?|confirmations?|updates?|messages?)|(?:booking|order|payment|appointment|slot)\s+confirmations?\s+(?:by|via|on|through|over)\s+(?:sms|e-?mail|whats ?app)|automat(?:ed|ic)\s+e-?mails?|confirmation\s+e-?mails?|e-?mail\s+(?:confirmations?|alerts?)|automatically\s+e-?mail\s+(?:(?:the|our|each|every|all|new)\s+)?(?:customers?|users?|members?|clients?|patients?|students?|parents?|guests?|buyers?|donors?|attendees?|subscribers?|applicants?|tenants?|staff|them|people))\b/gi },
  // "reminders for vaccination dates", "fee reminders on WhatsApp", "send due-date reminders".
  { decision: 'features', value: 'Reminders', re: /\b(?:(?:sms|e-?mail|whats ?app|automatic|auto|payment|fee|fees|appointment|vaccination|renewal|due[- ]date|class|medicine|follow[- ]up)\s+)?reminders?\b/gi,
    accept: (c) => !/\b(?:a|just a|friendly|gentle|quick)\s+$/i.test(c.before) && !/^\s+(?:that|to\s+(?:you|me|myself))\b/i.test(c.after) },
  // "an attendance tracker for teachers", "mark attendance", "attendance register".
  { decision: 'features', value: 'Attendance tracking', re: /\b(?:attendance\s+(?:tracker|tracking|register|system|module|records?|sheet|marking|reports?|app)|(?:track|mark|record|take)\s+(?:the\s+)?attendance)\b/gi },
  { decision: 'features', value: 'File uploads', re: /\b(?:file uploads?|upload (?:files|documents|resumes?|cvs?))\b/gi, complex: true },
  // "require tenants to upload a photo of the damage", "customers can upload their receipts", "with photo upload":
  // someone the product serves sends a file through it. "I will upload the photos to Drive" is a handoff, not a feature.
  { decision: 'features', value: 'File uploads', re: /\b(?:(?:photo|image|picture|document|video|receipt)\s+uploads?|upload(?:ing)?\s+(?:(?:a|an|the|their|his|her|your|one|two|three|multiple|several|some|any)\s+)?(?:[\w-]+\s+)?(?:photos?|pictures?|images?|screenshots?|videos?|receipts?|scans?|certificates?|proofs?|documents?|resumes?|cvs?))\b/gi,
    complex: true, accept: (c) => /^(?:photo|image|picture|document|video|receipt)\s/i.test(c.match) || SERVED_ACTOR_LEAD_RE.test(c.before) },
  { decision: 'features', value: 'Responsive mobile layout', re: /\b(?:responsive(?: design| layout)?|mobile[- ](?:friendly|first|responsive)(?: layout| design)?|(?:look|looks|work|works|display|displays) (?:good|great|fine|well|properly|nicely) on (?:phones?|mobiles?|mobile phones?|tablets?|smartphones?))\b/gi },
  { decision: 'features', value: 'Subscriptions', re: /\b(?:subscriptions?|membership plans?|recurring payments?)\b/gi, complex: true },
  { decision: 'features', value: 'Calendar', re: /\b(?:(?:workshop|class|classes|course|event|events|availability|schedule|booking)\s+)?calendar(?: items?)?\b/gi, valueFromMatch: true,
    accept: (c) => !/^\s*(?:year|month|day|week|quarter)\b/i.test(c.after) },
  { decision: 'features', value: 'Online shop', re: /\b(?:shop|store)\b/gi, complex: true,
    accept: (c) =>
      !/(?:app|play|grocery|retail|physical|coffee|flower|bakery|cake|book|gift|print(?:er|ing)?|barber|repair|pet|tea|sweet|clothes|clothing|jewell?ery|bike|auto|car|workshop|wood|furniture|candy|pastry|toy|hardware|thrift|vintage|tailor(?:ing)?|boutique|salon|parlou?r|kirana|medical|pharmacy|optical|watch|textile|garment|saree|fabric|stationery|craft|pottery|ceramics|nursery|dairy|shoe|corner|local|small|family|brick-and-mortar|our|my)\s+$/i.test(c.before)
      && !/\b(?:run|own|have|operate|manage)s?\s+(?:a|an|my|our)\s+(?:[\w'’-]+\s+){0,3}$/i.test(c.before)
      && !/\b(?:for|in|at|from)\s+(?:a|an|the|our|my)\s+(?:[\w'’-]+\s+){1,2}$/i.test(c.before)
      // A place, not a product: "people pay in the shop", "collect it at the store".
      && !/\b(?:in|at|inside)\s+(?:the|our|my)\s+$/i.test(c.before)
      && !/^\s*(?:page|front|owner|visit|floor|location|hours|address|name)\b/i.test(c.after) },
  // Print sizes are a format requirement of the work ("A5 size", "It should be A3"). Case-sensitive: "a4" in prose is rarely a size.
  { decision: 'features', value: 'Print size', re: /\bA[0-6](?:\s+size)?\b/g, valueFromMatch: true },
  { decision: 'features', value: 'Print finish', re: /\b(?:double[- ]sided|single[- ]sided|two[- ]sided|front and back|tri-?fold|bi-?fold|matte finish|gloss(?:y)? finish|laminated)\b/gi, valueFromMatch: true },
  { decision: 'features', value: 'Product catalogue', re: /\b(?:(?:product\s+)?catalog(?:ue)?|product\s+listings?)\b/gi,
    accept: (c) => !/\b(?:print(?:ed)?|redesign|layout|pdf|old|our\s+existing)\b[^.;\n]{0,16}$/i.test(c.before) && !/\b(?:skus?|items?|products?|listings?|dishes|books|articles|posts)\s+in\s+(?:the|our|a)\s*$/i.test(c.before) },
  { decision: 'features', value: 'Product catalogue', valueFromMatch: true, re: /\b\d{1,4}\s+products?\b/gi,
    accept: (c) =>
      /\b(?:store|shop|site|website|catalog(?:ue)?|storefront|app|sell|selling|items)\b/i.test(c.sentence)
      && !/\b(?:per|max(?:imum)?|min(?:imum)?|at\s+most|at\s+least|up\s+to|no\s+more\s+than|under|below|over|above|between|last\s+year|sold|returned|damaged)\s+$/i.test(c.before)
      && !/^\s*(?:max(?:imum)?|min(?:imum)?|or\s+(?:less|fewer|more|above)|per\s+page|ago)\b/i.test(c.after) },
  { decision: 'features', value: 'Downloadable files', valueFromMatch: true,
    re: /\b(?:floor\s+plans?|brochure|price\s+list|menu|catalog(?:ue)?|pdf|syllabus|prospectus|timetable)\s+download(?:s|able)?\b|\bdownload(?:able)?\s+(?:floor\s+plans?|brochure|pdf|prospectus)\b/gi },
  { decision: 'features', value: 'Social media links', re: /\b(?:social (?:media )?(?:links|icons|feeds?))\b/gi },

  // A gallery named as a site section ("a booking calendar and a gallery"); a page list keeps it as a page.
  // Only a bare gallery: "a glaze gallery" keeps its own name through the general object reader.
  { decision: 'features', value: 'Photo gallery',
    accept: (c) => !/\bpages?\b|\bmenu\b|\bnav(?:igation)?\b/i.test(c.sentence)
      && !/\b(?!(?:a|an|the|and|or|our|my|with|plus|also|photo|image|picture)\b)[a-z]+[ \t]+$/i.test(c.before),
    re: /\b(?:photo |image |picture )?galler(?:y|ies)\b/gi },
  // "clinic timings", "opening hours", "batch timings": small businesses list their hours as a site item (blind set L3).
  // Not "call me during office hours", which is about the conversation.
  { decision: 'features', value: 'Opening hours', valueFromMatch: true,
    accept: (c) => !/\b(?:during|in|outside|after|before|within|between|by|till|until)\s+(?:our\s+|my\s+|the\s+)?$/i.test(c.before),
    re: /\b(?:opening|business|working|clinic|shop|store|office|visiting|studio|class|batch|darshan|consultation|delivery|puja|pooja)\s+(?:hours|timings?)\b/gi },
  { decision: 'features', value: 'Price list', valueFromMatch: true,
    re: /\b(?:(?:price|prices|pricing|rate|fee)s?\s+(?:list|card|table|sheet|chart|menu)s?|rate ?cards?|menu with prices)(?:\s+in\s+(?:rupees|inr|₹|dollars|usd|euros?|pounds|aed|dirhams))?\b/gi },
  /* motion and 3D. A library or effect named as someone else's example ("like their Three.js intro") is a
     reference, not the build; "I'd like the Three.js version" is still a request. */
  { decision: 'features', value: 'Scroll-driven animation', complex: true, accept: notAReference,
    re: /\b(?:(?:rotat(?:e|es|ing)|spin(?:s|ning)?|turn(?:s|ing)?|mov(?:e|es|ing)|animat(?:e|es|ing)|zoom(?:s|ing)?|fad(?:e|es|ing)|slid(?:e|es|ing)|tilt(?:s|ing)?|unfold(?:s|ing)?|reveal(?:s|ing)?)\b[^.;:!?\n]{0,40}?\b(?:as|when|while|whenever)\s+(?:i|you|we|they|users?|visitors?|people|someone|customers?|the (?:user|visitor|reader))\s+scroll(?:s|ing)?(?:\s+down)?|scroll[- ](?:driven|triggered|based|linked|activated)(?:\s+(?:animations?|effects?|rotation|motion|transitions?))?|parallax(?:\s+(?:scrolling|effects?|sections?|backgrounds?))?|on[- ]scroll (?:animations?|effects?))\b/gi },
  { decision: 'features', value: '3D animation (Three.js or WebGL)', complex: true, accept: notAReference,
    re: /\b(?:three\.?js|3\.js|webgl|react[- ]three[- ]fiber)(?![\w.])/gi },
  { decision: 'features', value: '3D model viewer', complex: true, accept: notAReference,
    re: /\b(?:3d|360(?:[- ]degree)?)\s+(?:product\s+|model\s+)?(?:viewer|configurator|scene|showcase|walk-?through|tour)\b/gi },
  { decision: 'features', value: 'Animations and hover effects', accept: notAReference,
    re: /\b(?:animated (?:intro|hero|logo|header|banner|transitions?|elements?|icons?|illustrations?|backgrounds?|headlines?)|(?:intro|hero|page|loading|entrance|hover) animations?|hover effects?|micro-?interactions?)\b/gi },
  { decision: 'features', value: 'Pop-ups', re: /\bpop-?ups?(?:\s+ads?)?\b/gi },
  { decision: 'features', value: 'Auto-playing videos', re: /\bauto-?play(?:ing)?\s+videos?\b/gi },

  /* integrations */
  { decision: 'integrations', value: 'Instagram feed embed', re: /\binstagram\s+feed(?:\s+embed)?\b/gi },
  // "Embed our Spotify and Apple Podcasts players": third-party players are integrations, each named.
  { decision: 'integrations', value: 'Spotify', re: /\bspotify\b/gi, accept: (c) => /\b(?:embed|player|playlist|podcast|episode|integrat|connect|link)/i.test(c.sentence) },
  { decision: 'integrations', value: 'Apple Podcasts', re: /\bapple\s+podcasts?\b/gi },
  { decision: 'integrations', value: 'YouTube', re: /\byou ?tube\b/gi, accept: (c) => /\b(?:embed|player|playlist|channel|integrat|feed|videos?\s+(?:on|from))/i.test(c.sentence) && !/\b(?:like|similar to|inspired by)\s*$/i.test(c.before) },
  { decision: 'integrations', value: 'SoundCloud', re: /\bsound ?cloud\b/gi },
  { decision: 'integrations', value: 'Vimeo', re: /\bvimeo\b/gi, accept: (c) => /\b(?:embed|player|videos?|integrat|host)/i.test(c.sentence) },
  { decision: 'integrations', value: 'Google Maps', re: /\bgoogle\s+maps?\b/gi },
  { decision: 'integrations', value: 'Google Sheets', re: /\bgoogle\s+sheets?\b/gi,
    accept: (c) => /\b(?:data|sync|connect|integrat|export|import|pull|push|from|source|database|dashboard|read|write|comes?\s+from|feeds?|into|to)\b/i.test(c.sentence) },
  { decision: 'integrations', value: 'Klaviyo', re: /\bklaviyo\b/gi },
  { decision: 'integrations', value: 'Resend', re: /\bresend\b/gi,
    accept: (c) => c.match[0] === 'R' && /\b(?:through|via|using|with|integrat|email|receipt|send|sent)\b/i.test(c.sentence) },
  { decision: 'integrations', value: 'SendGrid', re: /\bsendgrid\b/gi },
  { decision: 'integrations', value: 'Eventbrite', re: /\beventbrite\b/gi },
  { decision: 'integrations', value: 'Jane App', re: /\bjane\s+app\b/gi },
  { decision: 'integrations', value: 'Booqable', re: /\bbooqable\b/gi },
  { decision: 'integrations', value: 'Smartwaiver', re: /\bsmartwaiver\b/gi },
  { decision: 'integrations', value: 'Stripe', re: /\bstripe\b/gi, complex: true },
  { decision: 'integrations', value: 'Razorpay', re: /\brazorpay\b/gi, complex: true },
  { decision: 'integrations', value: 'PayPal', re: /\bpaypal\b/gi, complex: true },
  { decision: 'integrations', value: 'UPI', re: /\bupi\b/gi, complex: true,
    accept: notFollowedBy(/^\s*app(?:'s|’s|s)?\b/i) },
  { decision: 'integrations', value: 'Paytm', re: /\bpaytm\b/gi, complex: true },
  { decision: 'integrations', value: 'Google Calendar', re: /\bgoogle calendar\b/gi, complex: true },
  { decision: 'integrations', value: 'Calendly', re: /\bcalendly\b/gi },
  { decision: 'integrations', value: 'Mailchimp', re: /\bmailchimp\b/gi },
  { decision: 'integrations', value: 'Brevo', re: /\bbrevo\b/gi },
  { decision: 'integrations', value: 'Sendinblue', re: /\bsendinblue\b/gi },
  { decision: 'integrations', value: 'MailerLite', re: /\bmailerlite\b/gi },
  { decision: 'integrations', value: 'ConvertKit', re: /\bconvertkit\b/gi },
  { decision: 'integrations', value: 'Postmark', re: /\bpostmark\b/gi },
  { decision: 'integrations', value: 'ActiveCampaign', re: /\bactivecampaign\b/gi },
  { decision: 'integrations', value: 'Paddle', re: /\bpaddle\b/gi, accept: (c) => c.match[0] === 'P' || /\b(?:payment|checkout|billing|integrat|subscription|via|with|using)\b/i.test(c.sentence) },
  { decision: 'integrations', value: 'Lemon Squeezy', re: /\blemon\s+squeezy\b/gi },
  { decision: 'integrations', value: 'HubSpot', re: /\bhubspot\b/gi, complex: true },
  { decision: 'integrations', value: 'Zapier', re: /\bzapier\b/gi },
  { decision: 'integrations', value: 'Shiprocket', re: /\bshiprocket\b/gi, complex: true },
  { decision: 'integrations', value: 'Twilio', re: /\btwilio\b/gi, complex: true },
  { decision: 'integrations', value: 'Firebase', re: /\bfirebase\b/gi },
  { decision: 'integrations', value: 'Tally forms', re: /\btally\s+forms?\b/gi },
  { decision: 'integrations', value: 'Tally', re: /\btally\b/gi,
    accept: (c) => !/^\s*(?:forms?|the|up|all|our|your|their|results|votes|responses|scores|numbers|it|them)\b/i.test(c.after) && (c.match[0] === 'T' || /\b(?:integrat(?:e|ion)|embed|connect|export(?:s|ing)?|sync(?:ing)?|to|with|using|via|on)\s*$/i.test(c.before)) },
  { decision: 'integrations', value: 'Shopify', re: /\bshopify(?:\s+store)?\b/gi, complex: true,
    accept: (c) => INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'integrations', value: 'CRM', re: /\b(?:crm|pipedrive|salesforce|zoho\s+(?:crm|bigin)|bigin|freshsales|leadsquared|sales\s+pipeline)\b/gi, complex: true },
  { decision: 'integrations', value: 'Third-party API', re: /\b(?:third[- ]party|external) apis?\b|\bapi integration\b/gi, complex: true },

  /* platforms */
  { decision: 'platform', value: 'WordPress', re: /\bword ?press\b/gi },
  { decision: 'platform', value: 'WooCommerce', re: /\bwoo ?commerce\b/gi },
  { decision: 'platform', value: 'Webflow', re: /\bwebflow\b/gi },
  { decision: 'platform', value: 'Wix', re: /\bwix\b/gi },
  { decision: 'platform', value: 'Squarespace', re: /\bsquarespace\b/gi },
  { decision: 'platform', value: 'Shopify', re: /\bshopify\b/gi,
    accept: (c) => !INTEGRATE_TARGET_BEFORE_RE.test(c.before) },
  { decision: 'platform', value: 'Framer', re: /\bframer\b/gi },
  { decision: 'platform', value: 'Ghost', re: /\bghost(?:\s+cms)?\b/gi,
    accept: (c) => /\bcms\b/i.test(c.match) || (c.match[0] === 'G' && /\b(?:on|in|with|using|drop|replace|switch|migrate|built|build|cms|platform)\b/i.test(c.sentence)) },
  { decision: 'platform', value: 'Canva', re: /\bcanva\b/gi },
  { decision: 'platform', value: 'Figma', re: /\bfigma(?:\s+slides)?\b/gi,
    accept: (c) => /\bslides\b/i.test(c.match) || /\b(?:deliver|build|built|create|make|design|template|interactive|prototype)\b[^.;\n]{0,45}\b(?:as|in|on|with)\b[^.;\n]{0,25}$/i.test(c.before) },
  { decision: 'platform', value: 'Elementor', re: /\belementor\b/gi },
  { decision: 'platform', value: 'Divi', re: /\bdivi\b/gi },
  { decision: 'platform', value: 'Joomla', re: /\bjoomla\b/gi },
  { decision: 'platform', value: 'React Native', re: /\breact native\b/gi },
  // "android only for now", "for iOS and Android": the app's store targets are its platform.
  // "Android only" or "Android and iPhone both" says the platform on its own, even in a chat line that does not
  // repeat the word "app".
  { decision: 'platform', value: 'Android', re: /\bandroid(?:\s+only)?\b/gi, accept: (c) => phoneTarget(c) },
  { decision: 'platform', value: 'iOS', re: /\b(?:ios|iphone)(?:\s+only)?\b/gi, accept: (c) => phoneTarget(c) },
  { decision: 'platform', value: 'React', re: /\breact(?:\.?js)?\b/gi,
    // "built in React with a Node backend": after "in/on/using" it is the framework even when "with" follows.
    accept: (c) => !/^\s*native/i.test(c.after) && (/\b(?:in|on|using|via|built\s+(?:in|on|with))\s*$/i.test(c.before) || !/^\s*(?:to|with|smoothly|quickly|fast|well|when|on|properly|instantly)\b/i.test(c.after)) && (c.match[0] === 'R' || /react\.?js/i.test(c.match)) },
  { decision: 'platform', value: 'Next.js', re: /\bnext\.?js\b/gi },
  { decision: 'platform', value: 'Astro', re: /\bastro\b/gi,
    accept: (c) => c.match[0] === 'A' || /\b(?:to|on|in|with|using|built on|migrate\b[^.;\n]{0,40}\bto)\s*$/i.test(c.before) },
  { decision: 'platform', value: 'SvelteKit', re: /\bsvelte ?kit\b/gi },
  { decision: 'platform', value: 'Svelte', re: /\bsvelte\b/gi, accept: notFollowedBy(/^\s*kit\b/i) },
  { decision: 'platform', value: 'Nuxt', re: /\bnuxt(?:\.?js)?\b/gi },
  { decision: 'platform', value: 'Remix', re: /\bremix\b/gi,
    accept: (c) => c.match[0] === 'R' && /\b(?:on|in|with|using|to|built on)\s*$/i.test(c.before) },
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
  // "a teachers page with bios", "a doctors page": a page about the people.
  { value: 'Team page', re: /\b(?:teachers?|staff|trainers?|instructors?|doctors?|coaches?|faculty|artists?|therapists?|stylists?|lawyers?|consultants?|people)['’]?\s+(?:page|section)\b/gi },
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
    re: new RegExp(`\\b(?:${OWN}\\s+(?:supply|provide|send|share|give|have|write|record|narrate)\\b[^.;\\n]{0,50}?\\b(?:copy|content|text|wording|texts|bios?|case\\s+studies|care\\s+notes|recipe\\s+pdfs?|voice(?:-?over)?s?|narration|script)\\b|(?:copy|content|text|wording|recipe\\s+pdfs?|case\\s+studies)\\b[^.;\\n]{0,30}?\\b(?:is|are) (?:ready|written|done|provided|finali[sz]ed))`, 'gi') },
  // "Mehta Sir will type all the chapter summaries", "write-ups will be dictated by my father".
  { decision: 'content', value: 'Client team provides the text', label: 'confirmed', reason: 'The client says someone on their side will write or type the content.',
    re: /\b(?:[A-Z][a-z]+\s+(?:[Ss]ir|[Mm]a'?am|[Jj]i|[Mm]adam)|(?:[Mm]y|[Oo]ur)\s+[a-z]+(?:\s+[a-z]+)?)\s+(?:will|shall|is\s+going\s+to|can)\s+(?:type|write|draft|dictate|prepare|compile)\b[^.;\n]{0,60}?\b(?:text|copy|content|summar(?:y|ies)|write-?ups?|descriptions?|captions?|chapters?|notes|articles?)\b|\b(?:[Ww]rite-?ups?|[Tt]ext|[Cc]opy|[Cc]ontent|[Dd]escriptions?)\b[^.;\n]{0,30}?\b(?:will\s+be\s+)?(?:dictated|written|typed|drafted)\s+by\b/g },
  { decision: 'content', value: 'Client team provides the text', label: 'confirmed', reason: 'The client says someone on their side will supply the written content.',
    re: /\b(?:our|my) [a-z][\w -]{0,25}? (?:will|can|shall) (?:provide|supply|send|write|share)\b[^.;\n]{0,40}?\b(?:copy|content|text|wording)\b/gi },
  { decision: 'content', value: 'Builder writes the text', label: 'confirmed', reason: 'The client asks the builder to write the content.',
    re: /\b(?:(?:you|freelancer|developer|designer)(?:'ll| will| should| would)? (?:write|create|draft)\b[^.;\n]{0,30}?\b(?:copy|content|text)|(?:copy ?writing|content writing)\s+(?:needs?\s+to\s+be|will\s+be|should\s+be|must\s+be|is)\s+(?:done|written|handled)\s+by\s+(?:you|your\s+(?:side|team)|the\s+(?:freelancer|developer|agency|team))|(?:need|want|include)s? (?:help with )?(?:copy ?writing|content writing)|original (?:copy|text|content))\b/gi },

  { decision: 'content', value: 'Languages of the content', label: 'confirmed', reason: 'The client names the languages the content must be in.',
    re: new RegExp(`\\b(?:(?:available|written|published|shown|displayed|both)\\s+)?in\\s+${LANG}(?:\\s*(?:,|&|\\/|\\band\\b|\\bplus\\b)\\s*${LANG})+\\b|\\b${LANG}(?:\\s*(?:,|&|\\/|\\band\\b)\\s*${LANG})+\\s+(?:pages?|versions?|content|text|site|website|app|screens?|languages?|both)\\b|\\b${LANG}\\s+(?:language\\s+)?only\\b|\\bonly\\s+(?:in\\s+)?${LANG}\\b`, 'gi') },

  /* visual assets */
  { decision: 'assets', value: 'Client has no logo or images yet', label: 'unclear', reason: 'The client says some brand assets do not exist yet.',
    re: /\b(?:(?:don'?t|do not|doesn'?t) have (?:a |any )?(?:\w+ ){0,2}?(?:logo|images|photos|pictures|brand)|(?:i|we)\s+(?:currently\s+|still\s+|right\s+now\s+)?have\s+no\s+(?:[\w-]+\s+){0,2}?(?:logos?|images?|photos?|pictures?|brand(?:ing)?)|no (?:logo|images|photos) yet)\b/gi },
  { decision: 'assets', value: 'No 3D model yet', label: 'unclear', reason: 'The client says the 3D model does not exist yet, so who makes it is open.',
    re: /\b(?:(?:don'?t|do not|doesn'?t) have (?:a |any |the )?(?:\w+ ){0,2}?3d (?:models?|files?|assets?)|no 3d (?:models?|files?|assets?)(?: yet)?|(?:without|lack(?:ing)?) (?:a |any )?3d (?:models?|files?))\b/gi },
  { decision: 'assets', value: 'Client provides logo and images', label: 'confirmed', reason: 'The client says they will supply brand assets.',
    re: new RegExp(`\\b${OWN}\\s+(?:supply|provide|send|share|give|have(?!\\s+no\\b)|already have(?!\\s+no\\b)|own)\\b(?:(?!\\bno\\b)[^.;\\n]){0,55}?\\b(?:logos?|images|photos|photography|pictures|imagery|brand (?:colou?rs|guidelines|kit|assets|style guide)|style guide|palette|dielines?|barcodes?)\\b|\\b(?:logos?|images|photos|photography|pictures|style guide|brand (?:colou?rs|guidelines|kit|assets))\\b[^.;\\n]{0,35}?\\b(?:is|are) (?:ready|available|done|finali[sz]ed)\\b`, 'gi') },
  { decision: 'assets', value: 'Client provides logo and images', label: 'confirmed', reason: 'The client says they already have, or will send, the brand assets.',
    re: /\b(?:logos?|photos?|images|pictures|videos?|footage)\b[^.;?\n]{0,25}?\b(?:hamare|humare|hamaare|mere|apne)\s+paas\s+(?:hai|hain|he)\b|\b(?:logos?|photos?|images|videos?)\s+(?:hai|hain)\s+(?:already|ready)\b|\b(?:the\s+)?(?:logos?|photos?|images|pictures|videos?|footage)\b[^.;?\n]{0,40}?(?:,\s*|\s+)(?:will|'ll|can)\s+(?:send|share|give|provide|mail|forward)\b(?!\s+(?:you\s+)?(?:later|soon)?\s*\?)/gi },
  { decision: 'assets', value: 'Client team makes the photos or videos', label: 'confirmed', reason: 'The client says someone on their side will shoot or record the visual material.',
    re: /\b(?:(?:i|we)|(?:our|my)\s+[a-z][\w -]{0,25}?)\s+(?:will|'ll|can|shall)\s+(?:record|shoot|film|click|take|make|create|capture|provide|supply|send)\s+(?:all\s+)?(?:the\s+|our\s+)?(?:lesson\s+|product\s+|clinic\s+)?(?:videos?|photos?|images|pictures|footage|clips?)\b/gi },
  // "Our photographer has put 25 product shots in a Drive folder with the vector emblem", "handing over 60 PNGs".
  { decision: 'assets', value: 'Client provides logo and images', label: 'confirmed', reason: 'The client says they are handing over the visual material.',
    re: /\b(?:(?:photographer|designer|team|studio|we|i)\b[^.;\n]{0,40}?\b(?:has\s+)?(?:put|uploaded|placed|dropped|shared|added)|handing\s+over|hand\s+over|will\s+hand\s+over)\b[^.;\n]{0,70}?\b(?:shots|photos|images|pictures|pngs?|jpe?gs?|emblem|crest|vector(?:\s+files?)?|brand\s+files?|logos?)\b/gi },
  { decision: 'assets', value: 'Client brand assets to use', label: 'confirmed', reason: 'The client asks the builder to use brand assets they already have.',
    re: /\buse (?:our|my|the client'?s) (?:existing |current |own |official )?(?:brand colou?rs|colou?r palette|palette|logo|photos|images|fonts|brand guidelines|brand kit|style guide)\b/gi },
  { decision: 'assets', value: 'Builder sources images', label: 'confirmed', reason: 'The client asks the builder to source or create images.',
    re: /\b(?:stock (?:images|photos|imagery)(?: is| are)? (?:fine|ok|okay|acceptable)|source (?:or create )?(?:the )?(?:images|photos)|licen[cs]e[- ]cleared (?:graphics|images)|(?:you|freelancer)(?:'ll| will)? (?:design|create|source|replace)\b[^.;\n]{0,30}?\b(?:logo|images|photos|graphics))\b/gi },

  /* acceptance and sign-off */
  { decision: 'acceptance', value: 'Acceptance conditions stated', label: 'confirmed', reason: 'The request says how the finished work will be checked or signed off.',
    re: /\b(?:acceptance(?: criteria)?|(?:complete|done|finished)\s+(?:once|when|means)|definition of done|(?<!\b(?:not|never|no(?:\s{1,2}formal)?)\s{1,4})(?<!n['’]t\s{1,4}(?:yet\s{1,4})?)signed[- ]off|considered (?:complete|done)|(?<!\b(?:not|never|no(?:\s{1,2}formal)?)\s{1,4})(?<!n['’]t\s{1,4}(?:yet\s{1,4})?)signs?[- ]?off|(?<!\b(?:not|never|no(?:\s{1,2}formal)?)\s{1,4})(?<!n['’]t\s{1,4}(?:yet\s{1,4})?)signing[- ]off|(?<!\bbudget\s{1,4}(?:is\s{1,4}|was\s{1,4}|has\s{1,4}been\s{1,4}|been\s{1,4})?)(?<!\b(?:not|never|no)\s{1,4}(?:yet\s{1,4})?(?:been\s{1,4})?)(?<!n['’]t\s{1,4}(?:yet\s{1,4})?(?:been\s{1,4})?)approv(?:ed|es|al|e)\b(?!\s+(?:(?:or\s+reject|budget|amount|quote|price|cost|spend|figure)\b|[₹$€£]\s*\d|\d))|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:rounds?\s+of\s+)?(?:free\s+)?(?:revisions?|changes|edits)|revisions?\s+(?:based\s+on|(?:are\s+|will\s+be\s+)?included)|before the final (?:milestone|payment)|(?:final )?(?:nod|go-ahead|go ahead|green light|thumbs up) from|test(?:ed|ing)? (?:it |everything )?(?:end[- ]to[- ]end|on (?:desktop|mobile)|before)|must (?:load|pass|work\s+(?:on|across)\s+(?:mobile|desktop|\d))|deliverable acceptance)\b/gi },
];

/** Hosting and domain: mentioned words, then an ownership cue decides the label. */
export const HOSTING_RE = /\b(?:hosting|hosted|domain(?: name)?s?|deploy(?:ed|ment)?|ssl|godaddy|hostinger|bluehost|hostgator|vercel|netlify|cloudflare(?:\s+pages)?|aws|cpanel|one\.com|fly\.io|railway|heroku|digitalocean|github\s+pages)\b/gi;
export const HOSTING_OWNER_RE = /\b(?:(?:my|our)\s+(?:own\s+|existing\s+|current\s+|old\s+)?(?:[\w.-]+\s+){0,2}?(?:hosting|host|servers?|domains?|accounts?|aws|cloud|cpanel|godaddy|hostinger|bluehost|vercel|netlify|it\s+(?:team|department|guy|person)|tech\s+team|web\s+team|website|site|plan|vps)|existing|current|already (?:have|own|with|on|at)|(?:is|are) (?:already )?with|(?:i|we) (?:already )?(?:have|own|bought|purchased)|(?:i|we)\s*(?:'ll|will|shall)\s+(?:arrange|handle|provide|manage|buy|purchase|take\s+care\s+of|take\s+on|look\s+after|do|get|sort|organi[sz]e|set\s+up)|(?:need|want|would\s+like|ask(?:ing)?|require)\s+you\s+to\s+(?:provide|set\s+up|arrange|handle|manage|buy|purchase|host|supply|sort)|(?:on\s+)?(?:our|my)\s+own\b(?!\s+(?:idea|risk|choice))|ourselves|myself|in[- ]house|(?:hum|ham)\s+khud|khud\s+(?:karenge|kar\s+lenge|dekh\s+lenge)|you will|you'll|you handle|you\s+(?:provide|supply|arrange|manage|host|buy)|handles?|set ?up|setup|configur(?:e|ation)|deploy(?:ed)? (?:it )?(?:to|on)|hosted on|host it on|includ(?:e|ing)|upload(?:ed)? (?:the site )?to|(?:'s|’s)\s+own\b|own\s+(?:aws|server|hosting|account|domain))\b/i;

/* ----------------------------------------------------------------------------
 * Money.
 * ------------------------------------------------------------------------- */
const CUR = '(?:₹|(?<![A-Za-z])rs\\.?\\s?|(?<![A-Za-z])inr\\s?|\\$|(?<![A-Za-z])usd\\s?|€|(?<![A-Za-z])eur\\s?|£|(?<![A-Za-z])gbp\\s?)';
const NUM_TOKEN = '(?:\\d{1,3}(?:\\.\\d{3})+,\\d{1,2}|\\d{1,3}(?:\\.\\d{3}){2,}|\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?)';
const AMT = `${NUM_TOKEN}\\s?(?:k|lakhs?|lacs?|crores?|cr|million|mn|billion|bn|l|thousand)?`;
export const MONEY_RE = new RegExp(
  `${CUR}\\s?${AMT}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${AMT})?(?:\\s?(?:\\/|per)\\s?(?:hour|hr|month|page))?\\b|\\b${AMT}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${AMT})?\\s?(?:rupees|rs\\.?|inr|usd|dollars?|eur|euros?|gbp|pounds?)\\b|\\b${AMT}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${AMT})?\\s*(?:روبية|روبيات|روبيه)(?![\\u0600-\\u06FF])`,
  'gi',
);
export const BARE_BUDGET_RE =
  /(?:(?<=\bbetween\s{1,3}(?:[₹$€£]\s?)?)\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|l|thousand)?\s+and\s+(?:[₹$€£]\s?)?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|l|thousand|crores?|cr)\b|\b\d[\d,]*(?:\.\d+)?\s?(?:-|–|to)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|l|thousand|crores?|cr)\b|\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|l|thousand|crores?|cr)(?:\s?(?:-|–|to)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|l|thousand|crores?|cr))?\b|\b\d{1,3}(?:,\d{2,3})+(?:\s?(?:-|–|to)\s?\d{1,3}(?:,\d{2,3})+)?\b|(?<=\bbudget(?:\s{0,3}(?:is|of|:|around|about|roughly|approx\.?|approximately|up to|max(?:imum)?))?\s{1,3})\d{4,7}(?:\s?(?:-|–|to)\s?\d{4,7})?\b|(?<=(?:ال|ب|ل)?ميزاني[ةه](?:\s{0,3}(?:حوالي|تقريبا|:))?\s{1,3})\d{4,7}(?:\s?(?:-|–|to)\s?\d{4,7})?\b)/gi;

/* ----------------------------------------------------------------------------
 * Deadlines (chrono-node finds the date; a cue makes it a deadline).
 * ------------------------------------------------------------------------- */
/**
 * The noun a date belongs to. The nearest subject before the date decides:
 * "Copy due 10 Dec, launch 20 Dec" gives a text milestone and a launch date.
 */
export const DATE_SUBJECT_RE = /\b(?:(?<content>copy|content|text|wording|write-?ups?|articles?|blog posts?|bios?|descriptions?|scripts?|tables?|data|exports?|spreadsheets?|records|translations?|care\s+notes|case\s+studies|recipe\s+pdfs?|csv\s+numbers|summar(?:y|ies)|chapters?|captions?)|(?<assets>photos?|photography|images?|pictures?|pics?|stills?|logos?|assets|branding|brand files|style\s+guide|dielines?|barcodes?|graphics|videos?|raw\s+(?:clips?|footage|files?|pics?)|clips?|footage|recordings?)|(?<other>(?:rough|first|initial|early)\s+(?:sketch(?:es)?|drafts?|cuts?|layouts?|versions?|concepts?|pass|look|round)|proofs?|previews?|designs?|mock-?ups?|wireframes?|drafts?|first version|prototype|beta|alpha|staging|demo|review|feedback|deposit|advance|invoice|kick-?off|meeting|call|present(?:ation|ing)?\s+to|retreat\s+runs?|event\s+runs?)|(?<launch>final\s+(?:art(?:work)?|files?|designs?|versions?|deliverables?|cut|edit|prints?|illustrations?|logo|video|film|deck)|public\s+launch|launch(?:ed|ing)?|live|go[- ]live|up\s+by|site|website|storefront|webpage|web app|app|store|portfolio|landing page|page(?=\s+(?:should|must|needs?|has|will)\s+be\s+(?:up|live|ready))|project|deadline|delivery|handover|pilot|report|guide|template|packaging|portal|timetable))\b/gi;

/** A money mention in a clause like this is a price, turnover, running cost or cart threshold, not the project budget. */
export const PRICE_CONTEXT_RE =
  /\b(?:each|apiece|a piece|per (?:ticket|item|unit|person|head|night|plate|kg|piece|class|session|seat|guest|booking|order|consultation|delivery|registration|appointment|lead|patient|student|transaction|day|week|month|year)|tickets?|admission|entry fee|entrance|priced at|prices? (?:is|are|at|of|from|start)|sells? (?:for|at)|selling|mrp|menu|products? (?:cost|at|from|range)|costs? (?=₹|rs|inr|\$|€|£)|turnover|revenue|annual sales|valuation|funding|raised|profit|income|rent|lease|salar(?:y|ies)|wages?|emi|loan|electricity|payroll|expenses?|inventory|retail[- ]value|stock\s+value|insurance|permits?|damage\s+protection|protection\s+(?:plan|add-?on)|add-?on|retainer|(?:a|per) (?:day|week|month|year)|daily|weekly|monthly|yearly|annually|arr|mrr|gmv|free (?:shipping|delivery)|(?:shipping|delivery)(?!\s+(?:date|deadline|by|on|before|in|within|of)\b|\s+\d|\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)|minimum order|min\.? order|orders? (?:over|above|under|below)|discount|coupon|voucher|cashback|upfront|in advance|on handover|on completion|on sign-?off|upon (?:delivery|completion|handover|signing)|installments?|instalments?|deposit|milestone|(?:hosting|server|domain|ssl|maintenance|plugin|subscription|plan|tool|licen[cs]e)s?\s+(?:costs?|is|are|fees?|charges?|at|starts?)|(?:costs?|charges?|fees?)\s+(?:₹|rs\.?|inr|\$|€|£)?\s*\d[\d,.]*\s*(?:\/|per)\s*(?:day|week|month|mo|year|yr|user|seat))\b/i;
/** Wording that ties a money mention to the project itself. */
export const BUDGET_CUE_RE = /\b(?:budget|spend|afford|quote|total|fee|fixed\s+fee|hard\s+cap|(?:sanctioned|allocated|approved|allotted|earmarked)\s+(?:fund|funds|amount|grant|money)|(?:we|i)\s+(?:have|got|can\s+spend|have\s+kept|have\s+set\s+aside|can\s+manage|can\s+give)\s+(?:only\s+|just\s+|around\s+|about\s+)?(?:rs\.?\s*|₹\s*|inr\s*)?\d[\d,.]*\s*(?:k|lakhs?|lacs?|thousand|crores?)?\s*(?:rupees)?(?=\s*(?:[,.;!]|$|that'?s|only|max|maximum|in\s+total|total|for\s+(?:this|the|it)))|cap(?:ped)?(?:\s+at)?|max(?:imum)?|can do|whole thing|all[- ]in|in total|upper limit|ceiling|not more than|up ?to|se\s+upar\s+(?:bilkul\s+)?nahi|pay (?:you|up to|around|about|for (?:the|this))|can pay|willing to pay|for (?:the|this) (?:site|website|project|app|store|build|work)|cost of (?:the|this) (?:site|website|project|app))\b|(?:ال|ب|ل)?ميزاني[ةه](?![\u0600-\u06FF])|(?:^|[^\u0600-\u06FF])(?:التكلفة|تكلفة|السعر|سعر|حد\s+أقصى|بحدود|لا\s+يتجاوز)(?![\u0600-\u06FF])/i;

/** Hedge words that defer an item to a later phase (subset of HEDGE_RE). */
export const DEFER_RE = /\b(?:later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|(?<!(?:build|launch|release|redesign|create|develop|our|the)\s{1,4})(?:v2|version 2)(?!\.\d)|post[- ]launch|after (?:the )?launch)\b/i;

/** A clause that describes how things work today rather than asking for something. */
export const CURRENT_STATE_RE = /\b(?:right now|currently|at the moment|at present|these days|so far|until now|already (?:use|using|run|running|have|working with)|happens? (?:on|through|via|over)|(?:we|i) (?:use|run|manage|handle|take (?:orders|bookings)) (?:it |everything |orders |bookings )?(?:on|through|via|over))\b/i;
/** Wording that asks for something; it overrides CURRENT_STATE_RE. */
export const REQUEST_VERB_RE = /\b(?:needs?|wants?|would like|'d like|includes?|add|adds|build|builds|make|create|should|must|requires?|set up|(?:just|only)\s+(?:ship|launch))\b/i;

export const DEADLINE_CUE_RE = /\b(?:by|before|deadline|due|launch(?:ed|ing)?|live|go[- ]live|ready|deliver(?:ed|y)?|finish(?:ed)?|complete(?:d)?|need (?:it|this|the (?:site|website|app|store))|until|within|in \d+|no later than|turnaround|timeline|done|(?:no )?rush|(?:no )?hurry|not urgent|aim(?:ing)? (?:for|to)|target(?:ing)?|sometime|end of|flexible)\b/i;

/** Non-request sentence cues (past/competitor sites, removals, revision markers). */
export const PAST_OR_COMPETITOR_RE = /\b(?:(?:(?:our|the|my|a)\s+)?(?:old|previous|former|last|current|legacy) (?:[\w-]+\s+)?(?:site|website|microsite|app|store|system|portal|pages?)|(?:purani|purana|pichli|pichla)\s+(?:site|website|app|film|video|sheet|logo|design)|was\s+last\s+(?:re-?designed|built|created|made|updated)|used to have|competitor(?:s|'s)?|rival(?:s|'s)?|another agency|previously|formerly|in the past|last (?:year|month|season|time)|(?:we|i|they) (?:had|used|were using|was using)(?! to\b)|earlier,?\s+(?:we|i|they)\s+(?:had|ran|used|tried|did|made|built)|(?:just\s+)?like\s+(?:how\s+)?[A-Z][\w.&'’-]*(?:\s+[A-Z][\w.&'’-]*){0,3}\s+(?:has|have|had|does|did|uses|used|shows|showed|offers|offered|lets|gives)|[A-Z][\w.&'’-]*(?:\s+[A-Z][\w.&'’-]*){0,2}\s+jaise)\b/i;
export const REMOVAL_RE = /\b(?:remove|delete|drop|strip out|get rid of|take down|disable|turn off|scratch(?:\s+the)?|retir(?:e|ing)|moving\s+away\s+from)\b/i;
export const ALREADY_OR_NO_HAVE_RE = /\b(?:(?:don'?t|do not|doesn'?t) have|already have)\s+(?:a |an |any |our |my )?$/i;
export const POLITE_REQUEST_Q_RE = /^\s*(?:(?:can|could|would|will) (?:you|u|someone)\b(?!\s+(?:please\s+)?also\b)|(?:can|could) we\s+(?:please\s+)?(?:get|have|make|build|create|start)\s+(?:a|an|our|my|the)\s+(?:new\s+)?(?:website|site|web\s?app|app|online\s+(?:store|shop)|store|portal|landing\s+page)\b)/i;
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
    re: /\b(?:a\.?s\.?a\.?p\.?|as soon as possible|quickly|urgent(?:ly)?|right away|immediately|at the earliest|in no time|soon|fast(?: delivery| turnaround)|quick(?: turnaround| delivery)?)(?![\w-])/gi },
  { decision: 'deadline', category: 'timing', why: 'Flexible or open timing without a fixed launch date.',
    // "email customers a confirmation whenever they open a ticket": "whenever" before someone the product serves (or
    // "there is") names the event that triggers a feature, not open timing (blind set A3).
    re: new RegExp(`\\b(?:no rush|no hurry|not urgent|whenever(?!\\s+(?:(?:a|an|the|any|each|every|new|our)\\s+)?(?:${SERVED_ACTOR}|they|someone|somebody|anyone|anybody|there)\\b)|flexible (?:timeline|deadline))\\b`, 'gi') },
  { decision: 'assets', category: 'style', why: 'A style word with no shared picture behind it.',
    re: /\b(?:modern|clean(?![- ]?up)(?!\s+(?:and\s+(?:merge|dedupe|standardi[sz]e|format|sort|fix|organi[sz]e|combine|validate)|(?:(?:the|our|my|this|these|those|all)\s+)?(?:[\w-]+\s+){0,2}?(?:data|dataset|files?|sheets?|spreadsheets?|records|lists?|database|db|tables?|entries|contacts|leads|audio|footage|csv|excel)))|sleek|professional|premium|elegant|beautiful|attractive|stylish|trendy|(?<!\bstart(?:ing|ed)?\s{1,4})fresh(?!\s+(?:(?:alkaline|lithium|aa|aaa|9v)\s+)?(?:batter(?:y|ies)|produce|ingredients?|food|flowers?|bread|coffee|milk|fruit|vegetables?|fish|meat|bake|baked|air|water|coat|paint|install(?:ation)?)\b)|minimal(?:ist)?|classy|high[- ]end|polished|eye[- ]catching|catchy|unique|creative|stunning|aesthetic|good[- ]looking|cool|(?<!would be )nice(?! to have)|luxurious|vibrant)\b/gi },
  { decision: 'features', category: 'scope', why: 'A size word that does not say which features are included.',
    re: /\b(?:(?:simple|basic|small|straightforward|standard|just a)(?=(?:\s+[\w-]+){0,2}?\s+(?:web ?sites?|site|app|store|shop|project|pages?|landing|forms?|features?|portal|platform|build|one-page|blog)\b)|keep it (?:simple|basic|small)|nothing fancy|no frills|a few(?= (?:\w+ )?(?:pages?|features?|sections?|changes?))|a couple of|etc\.?|and so on|everything|all the usual|full[- ]featured|complete solution|like (?:amazon|airbnb|uber|zomato|swiggy|flipkart|instagram))(?![\w-])/gi },
  { decision: 'budget', category: 'budget', why: 'A price word without an amount.',
    re: /\b(?:cheap|affordable|low[- ]budget|tight budget|reasonable (?:price|budget|cost|rate)|flexible budget|budget is flexible|(?<!\bnon[- ])negotiable|best price|minimal cost|nominal)\b/gi },
];

/** Speed words only count as deadline words near a delivery verb. */
export const SPEED_CONTEXT_RE = /\b(?:build|built|make|made|create|deliver|done|finish|launch|live|ready|need|needs|want|start|move|do (?:it|this)|get (?:it|this|moving|going)|complete|develop|design|turn ?around|wrap)\b/i;

/* ----------------------------------------------------------------------------
 * Hedges and negations.
 * ------------------------------------------------------------------------- */
/** Family and friends whose ideas are theirs until the client adopts them. */
const RELATIVE = '(?:(?:cousin|brother|sister|father|mother|son|daughter)(?:-in-law)?|friend|nephew|niece|uncle|aunt|aunty|auntie|dad|mom|mum|husband|wife|neighbou?r|colleague|bhai|bhaiya|didi|chacha|mama|mausi|jiju|bhabhi|grand(?:father|mother|son|daughter|pa|ma))';
/** People other than the client whose view is reported: relatives, colleagues, advisers, a board. */
const OTHER_PERSON = `(?:${RELATIVE}s?|partners?|co-?founders?|founders?|co-?hosts?|cohosts?|boss|manager|accountant|lawyer|investors?|board(?:\\s+members)?|committee(?:\\s+members)?|trustees?|members|coach|coaches|designer|developer|consultant|advis[eo]r|mentor|director|chairman|chairperson|(?:vice\\s+)?president|secretary|treasurer|principal|landlord|relatives|family|engineers?|staff|team\\s+lead|marketing\\s+(?:guy|person|team)|tech\\s+(?:guy|person)|owner|proprietor|warden|dean|teachers?|priest|pujari|sarpanch|collector|officers?|CEO|CFO|CTO|COO|MD|HOD|MLA|ceo|md|hod|CA|C\\.A\\.|auditor|IT\\s+(?:guy|person|team|head|vendor|advis[eo]r)|(?:computer|web|tech|seo|website)\\s+(?:guy|person|wala)|agency)`;
/** A role named without "my" or "the", as people type it in chats: "sec treasurer says", "principal wants". */
const BARE_ROLE = '(?:(?:[a-z]+\\.?\\s+)?(?:treasurer|secretary|sec|president|chairman|chairperson|principal|director|manager|boss|owner|coach|trustees?|committee|board|warden|dean|sarpanch|ceo|md|hod|madam|ma\'am))';
/** Verbs that report an idea, not a decision. */
export const SUGGEST_VERB = '(?:says|said|suggested|suggests|thinks|think|thought|recommended|recommends|proposed|proposes|reckons|feels|felt|mentioned|floated|pitched|keeps\\s+saying|kept\\s+saying|is\\s+saying|are\\s+saying|believes|believe)';
/** Verbs of wanting: someone else's wish, open only when an outsider or a doubt makes it so. */
export const WANT_VERB = '(?:wants|want|wanted|would\\s+like|asked\\s+for|asked\\s+us\\s+to|is\\s+asking\\s+for|requested|requests|insists\\s+on|insisted\\s+on|is\\s+insisting\\s+on|is\\s+pushing\\s+for|prefers|is\\s+keen\\s+on|told\\s+us\\s+to|wants\\s+us\\s+to)';
/**
 * "My co-founder says we should add a blog", "The board suggested a gallery", "A friend wants a chatbot",
 * "Some members are saying add streaming": the subject and the reporting verb at the start of a clause.
 * Group `kind` tells an outsider (relatives, friends, someone) from a role inside the client's organisation.
 */
export const THIRD_PARTY_RE = new RegExp(
  `^\\s*(?:(?:[Aa]nd|[Bb]ut|[Aa]lso|[Ss]o|[Pp]lus|[Uu]mm*|[Uu]hh*|[Ee]rm?|[Hh]mm*|[Oo]k(?:ay)?|[Bb]asically|[Aa]ctually|[Aa]nyway|[Ww]ell|[Aa]ur|[Pp]hir|[Oo]ne\\s+more\\s+thing)(?:,\\s*|\\s+)){0,4}(?:(?<outsider>(?:(?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir|[Tt]he)\\s+)(?:[a-z-]+\\s+)?(?:${OTHER_PERSON}|friends?)(?:'s|’s)\\s+(?:[a-z-]+\\s+)?(?:${OTHER_PERSON}|friends?)|(?:(?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir|[Aa]|[Aa]n)\\s+)(?:${RELATIVE}s?|friends?|relatives|family)|[Ss]omeone|[Ss]omebody|[Pp]eople|(?:[Ss]ome|[Aa]\\s+few|[Mm]any)\\s+(?:of\\s+(?:our|the)\\s+)?(?:[a-z]+\\s+)?(?:people|friends|relatives|members|parents|investors|trustees|partners)|[A-Z][a-z]+(?:'s|’s)\\s+${RELATIVE})|(?<insider>(?:[Mm]y|[Oo]ur|[Tt]he|[Aa]|[Aa]n|[Hh]is|[Hh]er|[Tt]heir)\\s+(?:[A-Z][\\w-]*\\s+){0,3}(?:[a-z-]+\\s+)?${OTHER_PERSON}|${BARE_ROLE}|(?:Mr|Mrs|Ms|Dr)\\.?\\s+[A-Z][a-z]+|(?!(?:We|They|You|Our|My|The|This|That|Also|Then|And|But|So|Please|Maybe|Perhaps|Client|Everyone|Everybody|All|I|Nobody|None|No|Nothing|Neither|Hi|Hello|Dear|Thanks|Regards|Note|Update|Budget|Deadline|Hosting|Platform|Customers|Users|Visitors|Students|Parents|Guests|Patients)\\b)[A-Z][a-z]+))\\s+(?:(?:also|really|still|strongly|personally|already|has|have|had|is|was|keeps|kept)\\s+)*(?<verb>${SUGGEST_VERB}|${WANT_VERB})\\b`,
);
/** The client takes the idea on: "…, and I agree", "…, which we want too", "…, so let's add it". */
export const ADOPTED_RE = /\b(?:(?:i|we)\s+(?:agree|agreed|like\s+(?:that|the\s+idea|it)|love\s+(?:that|the\s+idea|it)|are\s+going\s+with|will\s+go\s+with|want\s+(?:that|it|this)\s+too|approve|approved|are\s+fine\s+with\s+it)|which\s+(?:i|we)\s+(?:want|need|agree\s+with)|so\s+(?:let'?s|let’s|please)\s+(?:add|include|do|have)|agreed|final(?:ised|ized)?|confirmed|decided)\b/i;

/** Another person's suggestion the client has not adopted ("my cousin says we should", "Rohan suggested we should"). Case-sensitive so first-person "We think we need" never matches. */
const ATTRIBUTED_SRC =
  '\\b(?:'
  + '(?:[Ss]omeone|[Ss]omebody|[Pp]eople|[Aa]\\s+[Ff]riend|[Aa]\\s+[Cc]olleague)\\s+(?:said|says|suggested|suggests|thinks|think|recommended|recommends|feels|reckons)'
  + '|(?:[Mm]y|[Oo]ur)\\s+(?!(?:team|company|studio|agency|clinic|shop|store|org|organisation|organization|business|firm|group|client|clients|brand|department|office)\\b)[a-z]+(?:\\s+(?:(?:Mr|Mrs|Ms|Dr)\\.?\\s+)?[A-Z][a-z]+)?\\s+(?:said|says|suggested|suggests|thinks|recommended|recommends|feels|reckons)'
  + '|(?<!\\b[Tt]he\\s{1,4})(?!(?:We|They|You|Our|My|The|This|That|These|Those|Here|There|Also|Then|And|But|So|Still|Really|Just|Actually|Currently|Today|Now|Yes|No|Not|Nobody|Nothing|None|Never|Neither|Either|Anyone|Anybody|Maybe|Perhaps|Client|Team|Everyone|Everybody|All|Both|Most|Many|Some)\\b)(?:(?:Mr|Mrs|Ms|Dr)\\.?\\s+)?[A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?\\s+(?:said|says|suggested|suggests|thinks|recommended|recommends|feels|reckons)'
  + ')\\s+(?:that\\s+)?(?:we|We|i|I)\\s+(?:should|need|must|ought)\\b'
  // A proposal that names its object and no agreement ("Someone suggested an Instagram feed", "Mr. Menon proposed
  // a Razorpay integration", "Ravi's brother says Mailchimp is good", "Some investors have discussed a checkout").
  + '|\\b(?:[Ss]omeone|[Ss]omebody|[Aa]\\s+[Ff]riend|[Aa]\\s+[Cc]olleague|[Ss]ome\\s+(?:of\\s+(?:our|the)\\s+)?(?:[a-z]+\\s+)?(?:sponsors|investors|members|partners|parents|friends|relatives|people|committee members|board members|trustees))\\s+(?:(?:has|have|had)\\s+)?(?:suggested|proposed|recommended|discussed|floated|pitched|mentioned)\\b'
  + '|\\b(?:(?:[Mm]y|[Oo]ur|[A-Z][a-z]+(?:\'s|’s))\\s+)' + RELATIVE + '\\s+(?:(?:has|had)\\s+)?(?:says|said|suggested|suggests|thinks|recommended|recommends|proposed|reckons|feels)\\b'
  + '|\\b(?:Mr|Mrs|Ms|Dr)\\.?\\s+[A-Z][a-z]+\\s+(?:(?:has|had)\\s+)?(?:suggested|proposed|recommended|floated|pitched)\\b'
  + '|\\b(?!(?:We|They|You|Our|My|Hum|Main|Mein|Maine|Humne|Nobody|None)\\b)(?:(?:[Mm]er[aei]\\s+[a-z]+|[Kk]oi)|[A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?|(?:[Hh]u?mar[aei]\\s+)?' + RELATIVE + ')\\s+(?:bol\\s+rah[aei]\\s+(?:tha|thi|the|hai|hain)|bola\\s+tha|boli\\s+thi|keh\\s+rah[aei]\\s+(?:tha|thi|the|hai|hain)|kaha\\s+tha|suggest\\s+kiya|ne\\s+(?:bola|boli|kaha|kahaa|bataya|batayi|(?:suggest|recommend)\\s+(?:kiya|kiyaa|kari)))\\b';
/**
 * A clause that only doubts what came just before it in the same sentence: "..., I am not sure about it",
 * "..., but nobody has agreed to it", "..., we will look at it later", "..., not decided", "..., let's see".
 */
export const TRAILING_DOUBT_RE = /^(?:(?:but|and|though|although|yet)\s+)?(?:(?:i|we)(?:'m|’m|\s+am|'re|’re|\s+are)?\s+(?:still\s+|really\s+)?(?:not\s+sure|unsure|undecided)(?:\s+(?:about|on|of)\s+(?:it|that|this|them|those))?|(?:i|we)\s+(?:can|could|will|might|may|should|'ll|’ll)\s+(?:look\s+(?:at|into)|think\s+about|decide(?:\s+on)?|see\s+about|discuss|revisit)\s+(?:it|that|this|them)\b|(?:the\s+[a-z]+(?:\s+[a-z]+)?|we|they|i)\s+(?:has|have|had)\s*(?:not|n't|n’t)\s+(?:yet\s+)?(?:decided|agreed|approved|confirmed)|(?:has|have)n'?t\s+(?:yet\s+)?decided|not\s+(?:yet\s+)?(?:decided|agreed(?:\s+to)?|finali[sz]ed)|undecided|nothing\s+(?:is|has\s+been)\s+(?:decided|final(?:i[sz]ed)?|confirmed|agreed)(?:\s+yet)?|no\s+decision\s+(?:yet|has\s+been\s+(?:taken|made))|(?:i|we)(?:'m|’m|\s+am|'re|’re|\s+are)?\s+(?:still\s+|really\s+)?not\s+(?:convinced|keen|sold(?:\s+on\s+(?:it|that))?)|(?:still\s+)?(?:on\s+the\s+fence|thinking\s+about\s+it|to\s+be\s+decided)|let\s+me\s+(?:think|check|confirm|ask)|(?:i|we)\s*(?:'ll|’ll|\s+will|\s+shall|\s+need\s+to|\s+have\s+to|\s+must)\s+(?:first\s+)?(?:confirm|check|discuss|ask|talk|consult|decide)(?:\s+(?:it|this|that))?(?:\s+(?:with|to)\s+[^,.;]{1,60}?)?\s+(?:first|before|later|and\s+(?:let\s+you\s+know|revert|tell\s+you))|(?:subject|pending)\s+(?:to\s+)?(?:[\w-]+\s+)?approval|(?:nobody|no\s+one)\s+(?:has\s+)?agreed|(?:we|they|i)\s+did(?:\s+not|n't|n’t)\s+agree|(?:i\s+said\s+)?(?:let'?s|let’s)\s+see|(?:we|i)(?:'ll|’ll|\s+will)\s+see|no\s+promises?|(?:(?:phir|fir|baad\s+(?:mein|me|main)|abhi|pehle)\s+)?(?:dekh\s+(?:lenge|lete\s+hain|lena)|dekhenge|dekhte\s+hain|soch\s+(?:lenge|ke\s+bata(?:yenge|unga|te\s+hain))|sochenge|sochte\s+hain|decide\s+(?:karenge|karte\s+hain|kar\s+lenge)|baat\s+karke\s+bata(?:yenge|unga|te\s+hain)|pakka\s+nahi|confirm\s+nahi|tay\s+nahi))\b/i;
export const ATTRIBUTED_RE = new RegExp(ATTRIBUTED_SRC);
export const ATTRIBUTED_ALL_RE = new RegExp(ATTRIBUTED_SRC, 'g');
export const HEDGE_RE = /\b(?:maybe|shayad|lagbhag|takreeban|taqreeban|aas\s*paas|aaspaas|ke\s+around|(?:abhi\s+)?(?:fix|final|tay|pakka|decided?)\s+(?:nahi|nahin|nai|nhi)|pata\s+nahi|perhaps|probably|possibly|might|ideally|optional(?:ly)?|tentative(?:ly)?|provisional(?:ly)?|not\s+(?:mandatory|compulsory|essential)|non-?essential|good to have|if possible|if (?:the )?(?:budget|time|money) (?:allows|permits)|(?:budget|time) permitting|if (?:there(?:'s| is) )?(?:budget|money|time) (?:left|remaining|to spare)|if (?:needed|required)|would be nice|nice to have|not sure|unsure|thinking (?:of|about)|considering|(?:wondering|wonder)\s+(?:whether|if)|wants?\s+to\s+know\s+(?:whether|if)|asking\s+(?:whether|if)|i think|(?:i|we) (?:still|really|kind of) (?:think|feel|believe)|i guess|i suppose|kind of|sort of|something like|roughly|approximately|approx\.?|around(?= ?(?:[₹$€£]|\d(?!(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b)))|about(?= ?[₹$€£\d])|later|eventually|in (?:the )?future|down the line|phase (?:2|two|ii)|second phase|next phase|later phase|(?<!(?:build|launch|release|redesign|create|develop|our|the)\s{1,4})(?:v2|version 2)(?!\.\d)|post[- ]launch|after (?:the )?launch|tbd|tbc|(?:i|we)\s*(?:'ll|’ll|will|shall|need to|have to)\s+(?:confirm|check|decide)(?=\s+(?:with|first|later|after|once|and\s+(?:let|tell|revert)))|let me (?:check|confirm|ask|think)|subject to (?:[\w-]+\s+)?approval|pending (?:[\w-]+\s+)?approval|once (?:it(?:'s| is)\s+)?approved|may (?:be|need|want|add|have|include|also)|(?<!\b(?:nobody|no\s{1,4}one|none|nothing|never|not)\s{1,4})could (?:also )?(?:add|have|include|use|be))\b/gi;

// Check for the short “No:” label before looking back for a line boundary. Node 22 otherwise
// walks back across a padded column once for each space, even when the row has no label.
export const NEGATION_PRE_RE = /\b(?:bina(?=\s+(?:kisi\s+)?(?:login|log-in|account|registration|sign[\s-]?up)\b)|anything\s+but|(?:cannot|can['’]?t|can\s+not)(?!\s+be\b)(?!\s+(?:[\w'-]+\s+){0,3}?(?:without|skip(?:ping)?|omit(?:ting)?|exclud(?:e|ing)|avoid(?:ing)?|leave\s+out|exceed|wait|afford)\b)|(?:do\s+not|don'?t|(?:must|should|shall|will)\s+not|(?:mustn|shouldn|won)'t|never)\s+(?:list|accept|show|display|sell|offer|allow|collect|store|feature|stock|carry|take|keep|ask\s+for|put\s+up)|no\s+need\s+(?:for|to\s+(?:add|have|include|build|make))|no(?! later| earlier| more| less| matter| one| rush| hurry| worries| problem| doubt| wait\b| decisions?\b| idea\b| clue\b| update\b| reply\b| response\b| word\b| news\b| final\b)(?=\s+(?:[^\w\s,.;:!?()[\]{}"'“”‘’/\\-]+\s+)?[a-z])|zero(?!\s+(?:downtime|errors?|bugs?|lag|delay|maintenance|cost|fees?|commission|hassle|stress|issues?|complaints?|waste|budget))(?=\s+[a-z])|nothing\s+(?:with|containing|involving|using|featuring)|free\s+of(?=\s+(?!(?:charge|cost|costs|fees?|tax(?:es)?|errors?|mistakes?|typos?|bugs?)\b)[a-z])|leave(?=\s+(?:[\w'’-]+\s+){1,4}out\b)|(?:never|(?:must|should|shall|will)\s+not|(?:mustn|shouldn|won)'t|do\s+not|don'?t)\s+send(?=\s+(?:(?:out|us|them|our|the|an?|any)\s+)?(?:[\w-]+\s+){0,2}?(?:e-?mails?|sms|texts?|messages?|notifications?|alerts?|reminders?|newsletters?|confirmations?|push)\b)|(?:(?:is|are)\s+not\s+to\s+be|(?:must|should|shall|will)\s+not\s+be)\s+(?=(?:linked|connected|integrated|tied|coupled|bundled|combined|merged)\b)|(?:must|should|shall|will)\s+not\s+(?:connect|link|integrate)(?=\s+(?:to|with)\b)|without|exclud(?:e|ing|ed)|skip(?:ping)?|avoid(?:ing)?|hold off(?: on)?|neither|nor|instead of|rather than|never\s+(?:ever\s+)?(?:need|want|build|re-?build|recreate|make|create|add|include|have|launch|put)\b|(?:don'?t|do\s+not)\s+ever\s+(?:need|want|build|make|create|add|include|have)\b|don'?t (?:need|want|build|re-?build|recreate|reuse|copy|touch|make|create|add|include|launch)|don'?t bother(?: with)?|not interested in|leave out|(?:we )?can skip|forget(?: about)?|not necessary|do\s+not(?=\s+(?:design|develop|host|set\s+up)\b)|do not (?:need|want|build|re-?build|recreate|reuse|copy|touch|make|create|add|include|launch)|(?:am|is|are|'m|'re|'s)\s+not\s+(?:building|re-?building|making|creating|adding|including|using|doing|shipping|launching|supporting|linking)|refus(?:e|es|ing|ed)\s+to\s+(?:use|manage|have|create|deal\s+with|remember|set\s+up|log\s+in)|(?:must|should|shall|will)\s+not\s+(?:need|want|build|re-?build|make|create|add|include|have|launch)|(?:mustn|shouldn|won)'t\s+(?:need|want|build|re-?build|make|create|add|include|have|launch)|never launch|except(?: for)?|doesn'?t need|does not need|won'?t need|will not need|not looking for|not including|(?:do|does|did|will)\s+not\s+require|(?:don|doesn|won)'?t\s+require|not\s+(?:doing|building|adding|making|offering|launching)(?=\s+(?!(?:well|great|good|much|so|too|that|this|it|anything|everything)\b)[a-z]))\b|(?<=,\s{0,4})not(?=\s+(?!(?:later|earlier|more|less|sure|certain|decided|yet|so|too|very|really|always|often|usually|just|only|for\b|on\b|by\b|before\b|after\b|until\b|till\b|in\s+(?:this|the|scope)\b|needed|required|wanted|included|necessary|possible|mandatory|compulsory|essential|a\s+(?:problem|big|priority|must)\b|an?\s+issue\b|my\b|our\b|their\b)\b)(?:(?:on|in|with|using|via)\s+)?[a-zA-Z])|^\s*not\s+(?:a|an)\b|(?:[*_]{0,2})(?:not needed|not required|not wanted|not included|out of scope|excluded|exclude|no need)(?:[*_]{0,2})\s*:|(?=[*_]{0,2}no)(?<=(?:^|\n)[ \t]{0,16}(?:[-*•][ \t]{0,4})?)[*_]{0,2}no[*_]{0,2}\s*:/gi;
export const NEGATION_POST_RE = /\b(?:nahi|nahin|nai|nhi)(?=\s*(?:[,.;!?]|$))|\b(?:is|are|will be)\s+(?:excluded|not part of (?:the |this )?(?:scope|project|tender|brief))\b|\b(?:nahi|nahin|nai|nhi)\s+(?:(?:hona|hone|honi|hoga|hogi)\s+)?(?:chahiye|chaiye|chahie)\b|\b(?:nahi|nahin|nai|nhi)\s+(?:rakhna|dalna|daalna|banana|banwana|lagana|lagwana|karna|dena)\b|\b(?:ki\s+)?(?:zaroorat|zarurat|jaroorat|jarurat|zarorat)\s+(?:nahi|nahin|nai|nhi)\b|\bmat\s+(?:banana|banao|lagana|lagao|dalna|daalna|daalo|dalo|rakhna|rakho|karna|karo|add\s+karna|add\s+karo|dena|rakh)\b|\b(?:(?:is|are)\s+)?(?:not|n't)\s+(?:needed|required|necessary|wanted|included|in scope)\b|\b(?:isn|aren)'?t (?:needed|required|necessary)\b|\b(?:out of\s+|outside\s+(?:of\s+)?(?:the\s+)?)(?:scope|v1|version\s*1|phase\s*1|launch|this\s+(?:version|release|phase|contract|scope)|the\s+(?:scope|contract|project|mvp|first\s+version))\b/gi;
// The extractor checks the preceding label gap (whitespace, emphasis and closing parentheses).
export const NEGATION_COLON_POST_RE = /:\s*[*_]*(?:no|none|nope|n\/a|na(?=[ \t*_]*(?:[.!?;\n]|$))|not (?:needed|required|included|wanted|necessary|in scope)|out of scope|excluded|skip)\b/gi;

/** Phrases that offer a choice of platform rather than naming one. */
export const OPTIONS_CUE_RE = /\b(?:are all fine|(?:is|are) (?:all )?fine as long|whichever|any (?:cms|platform)|or similar|or (?:a |another )?comparable|or another|your choice|you (?:can )?choose|recommend(?:ed)?)\b/i;

/** Number words for counts. */
export function toNumber(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (/^\d+$/.test(w)) return Number(w);
  const parts = w.split(/[- ]+/);
  if (parts.length === 2 && NUMBER_WORDS[parts[0]!] !== undefined && NUMBER_WORDS[parts[1]!] !== undefined && NUMBER_WORDS[parts[0]!]! >= 20 && NUMBER_WORDS[parts[1]!]! < 10) {
    return NUMBER_WORDS[parts[0]!]! + NUMBER_WORDS[parts[1]!]!;
  }
  return NUMBER_WORDS[w] ?? null;
}
