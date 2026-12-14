/**
 * Round 3 · Improvement 3 — implied conflicts between features (written 11 Dec 2026).
 *
 * A wanted feature can need something the request rules out somewhere else: "customers see their past orders" needs
 * accounts, and "nobody should have to create an account" rules accounts out. Neither clause is wrong on its own, so
 * the engine confirms neither side of the gap. It raises one Unclear tension that quotes both clauses and asks one
 * question.
 *
 * Each rule has three parts: `want` finds a clause that asks for the feature, `rulesOut` finds a clause that excludes
 * what the feature needs, and `unless` finds an answer already given anywhere in the request (a magic link, a hosted
 * form service) that closes the gap. This table generalises the Round 2 "personal dashboard + no login" rule.
 */
import { DATA_DEPENDENCIES } from './data-dependencies';
import { PRODUCTION_DEPENDENCIES } from './production-dependencies';
import type { Preliminary } from './interpret';
import { phraseAround, rangeAt, trimRange, type Range, type Structure } from './segment';
import type { ClauseContext, DecisionKey, Finding } from './types';
import { PAST_OR_COMPETITOR_RE } from './lexicon';

export interface DependencyRule {
  id: string;
  /** Short name of the gap, used as the finding's value. */
  title: string;
  /** Decision the open point is filed under. */
  decision: DecisionKey;
  /** What the wanted feature needs, in a few plain words (used in the finding's value). */
  needs: string;
  /** The feature can also be requested as a direct 'Can you ...?' question. */
  allowRequestQuestion?: boolean;
  want: RegExp;
  rulesOut: RegExp;
  unless?: RegExp;
  /** A wanted clause that also says this is not the thing ("Kannada help is available on phone") is skipped. */
  wantVeto?: RegExp;
  /** A wanted clause and a ruling-out clause that are about different things ("a map of our shop" / "my home address"). */
  pairVeto?: (want: string, out: string, text: string) => boolean;
  /** Ruling-out wording to prefer when several clauses match (default: an explicit negation). */
  strongOut?: RegExp;
  /** The one question for the client, quoting the wanted clause and the ruling-out clause. */
  ask: (want: string, out: string) => string;
}

const LANGS = String.raw`(?:hindi|kannada|tamil|telugu|marathi|bengali|bangla|gujarati|malayalam|punjabi|urdu|odia|oriya|assamese|konkani|tulu|arabic|french|german|spanish|portuguese|japanese|chinese|mandarin|russian|italian|korean|nepali|sinhala)`;
const NO_VERB = String.raw`(?:don'?t|do\s+not|won'?t|will\s+not|never|cannot|can'?t|shouldn'?t|should\s+not|mustn'?t|must\s+not)`;
const STATIC_SITE = String.raw`(?:(?:plain|pure|simple|basic|just\s+a|fully|purely|completely|only\s+a)\s+)?static\s+(?:site|website|html(?:\s+brochure)?|pages?|brochure)|(?:purely|fully|completely|only)\s+static\b|(?:just|only|plain|pure)\s+html(?:\s+(?:and|&)\s+css)?(?:\s+brochure)?|hand-?coded\s+html|github\s+pages`;

const re = (src: string) => new RegExp(src, 'i');
/** The business place is the home: "my office is the front room of our own flat", "home bakery", "I work from home". */
const SAME_PLACE_RE = /\b(?:office|shop|studio|clinic|workshop|salon|store|bakery|kitchen|centre|center|business)\s+(?:is|runs?|operates?|works?|sits?)\s+(?:\w+\s+){0,6}?(?:in|at|from|inside|of)\s+(?:our|my)\s+(?:own\s+)?(?:flat|home|house|residence|apartment)\b|\bhome[\s-](?:based|office|studio|kitchen|bakery|business|salon|clinic)\b|\bwork(?:s|ing)?\s+(?:out\s+of|from)\s+(?:home|(?:our|my)\s+(?:own\s+)?(?:flat|house|home))\b/i;

export const DEPENDENCIES: DependencyRule[] = [
  {
    id: 'accounts',
    title: 'Personal data without accounts',
    decision: 'features',
    needs: 'customer accounts or a login',
    want: re(String.raw`\b(?:(?:see|view|check|track|access|manage|download)\s+(?:all\s+)?(?:their|your|his|her)\s+(?:own\s+)?(?:past\s+|previous\s+|old\s+)?(?:orders?|order\s+history|purchases?|bookings?|appointments?|progress|results?|marks|grades|(?:test\s+|exam\s+)?scores|report\s+cards?|attendance|homework|remarks|invoices?|receipts?|subscriptions?|applications?|fees?|dues|certificates?|courses?)|(?:pause|skip|cancel|reschedule|modify)\s+(?:[\w'-]+\s+){0,4}?(?:deliver(?:y|ies)|subscriptions?|orders?|bookings?|memberships?)\s+(?:\w+\s+){0,3}?themselves|(?:see|view|check|track|access|manage|download|get)\s+(?:all\s+)?(?:(?:their|your|his|her)\s+(?:own\s+)?)?(?:past|previous|old|earlier)\s+(?:visits?|prescriptions?|(?:lab\s+|test\s+|scan\s+|medical\s+)?reports?|(?:medical\s+|health\s+|patient\s+)?records?|consultations?|treatments?|bills?|orders?|bookings?|appointments?|invoices?|receipts?|results?)|(?:see|view|check|track|access|manage|download)\s+(?:all\s+)?(?:their|your|his|her)\s+(?:own\s+)?(?:visits?|prescriptions?|(?:medical\s+|health\s+)?records?|(?:lab|test|scan|medical)\s+reports?|(?:visit|medical|treatment|appointment|consultation)\s+history)|(?:(?:apni|apne|apna|unki|unke|unka)\s+)?(?:purani|purane|purana|pichli|pichle|pichla)\s+(?:prescriptions?|reports?|records?|orders?|bookings?|appointments?|visits?|bills?|invoices?|history)\s+(?:download|dekh|check|access|track|nikal)|(?:past|previous)\s+orders|(?:order|purchase|booking)\s+history|saved\s+(?:addresses|address|cards?|details|carts?|items|preferences|favou?rites)|reuse\s+(?:their\s+|saved\s+)(?:\w+\s+)?(?:addresses|address|details|cards?)|wish\s?lists?|(?:personal|individual|member(?:s'?)?|customer|client|student|patient|user|parent|private)\s+(?:\w+\s+)?(?:dashboard|portal|account|area|zone|profile|space)|my\s+account\s+(?:page|area|section)|(?:members|subscribers|students|paying\s+customers|enrolled\s+students)[\s-]+only\s+(?:content|videos?|area|section|downloads?|courses?|pages?)|(?:loyalty|reward)\s+points)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:user\s+|customer\s+|member\s+)?(?:login|log-?ins?|logins|sign[\s-]?ins?|sign[\s-]?ups?|signups|registrations?|accounts?|passwords?|user\s+accounts)\b|(?:do\s+not|don'?t|never|avoid|skip)\s+(?:build|add|include|create|want|have)\s+(?:a[n]y\s+)?(?:user\s+|customer\s+|member\s+)?(?:sign[\s-]?ins?|log-?ins?|accounts?)|without\s+(?:creating\s+(?:an?\s+)?accounts?|(?:a\s+|an\s+|any\s+)?(?:login|logging\s+in|log-?in|sign(?:ing)?[\s-]?(?:in|up)|accounts?|registration|registering|passwords?))\b|(?:nobody|no\s+one|no-one)\s+(?:should|must|will|has\s+to|needs?\s+to|wants?\s+to)\s+(?:have\s+to\s+|need\s+to\s+)?(?:create|make|open|register|sign\s+up|log\s*in|remember)|${NO_VERB}\s+(?:want\s+to\s+|wish\s+to\s+)?(?:make|force|ask|require|expect|want)\s+(?:\w+\s+){0,4}?(?:to\s+)?(?:create|make|open|register|sign\s+up|log\s*in)|(?:customers|users|visitors|people|guests|buyers|patients|students|parents|donors|members)\s+${NO_VERB}\s+(?:have\s+to\s+|need\s+to\s+|want\s+to\s+)?(?:create|make|open|register|sign\s+up|log\s*in)|(?:hate|hates)\s+(?:creating|making|having)\s+(?:an?\s+)?(?:accounts?|logins?|passwords?)|login[\s-]free|account[\s-]free|guest\s+checkout\s+only|(?:koi\s+)?(?:login|log-?in|accounts?|sign[\s-]?ups?|registration|passwords?)(?:\s+(?:ya|or|aur|and|\/)\s+(?:login|log-?in|accounts?|sign[\s-]?ups?|registration|passwords?))?\s+(?:bhi\s+)?(?:nahi|nahin|nai|nhi|mat)\b|bina\s+(?:kisi\s+)?(?:login|log-?in|account|sign[\s-]?up|registration))`),
    unless: re(String.raw`\b(?:magic\s+link|private\s+link|access\s+link|login\s+link|e-?mailed\s+link|link\s+(?:by|via|over|on)\s+(?:e-?mail|sms|whatsapp)|unique\s+(?:link|url)|shareable\s+link|one[\s-]time\s+(?:link|code|pin|password)|otp|passcode|access\s+code|sso|oauth|(?:order|booking|reference|tracking)\s+(?:number|id|code)\s+(?:and|\+|with)\s+(?:their\s+)?(?:phone|mobile|e-?mail)|(?:look\s*up|lookup|find|check)\s+(?:their\s+|an?\s+|the\s+)?(?:orders?|bookings?)\s+(?:by|with|using)\s+(?:their\s+)?(?:phone|mobile|e-?mail|order\s+(?:number|id))|tracking\s+link|(?:members?|customers?|users?|students?|patients?|parents?|clients?)\s+(?:can\s+|will\s+|must\s+|should\s+|need\s+to\s+)?(?:log\s*in|sign\s*in)\b|log\s*in\s+(?:only\s+)?for\s+(?:members?|customers?|students?|patients?|clients?))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Customers usually need an account to come back to their own orders and details. How should they access them without one: simple accounts, or a private (magic) link sent by email or WhatsApp?`,
  },
  {
    id: 'email-list',
    title: 'Newsletter without collecting emails',
    decision: 'features',
    needs: 'the email addresses of people who sign up',
    want: re(String.raw`\b(?:(?:e-?mail\s+)?newsletters?|mailing\s+lists?|e-?mail\s+(?:updates|alerts|offers|campaigns?|marketing|digests?|subscriptions?|subscribers|blasts?|list)|(?:subscribe|sign\s*up|signup)\s+(?:for|to)\s+(?:our\s+|the\s+)?(?:updates|offers|news|newsletter|e-?mails?|mailing\s+list)|(?:send|e-?mail)\s+(?:them|customers|subscribers|visitors|members|people|users|our\s+customers)\s+(?:(?:our|the|regular|weekly|monthly|special)\s+)?(?:offers|updates|news|newsletters?|promotions?|deals|coupons?)|abandoned[\s-]cart\s+e-?mails?|drip\s+e-?mails?)`),
    rulesOut: re(String.raw`\b(?:${NO_VERB}\s+(?:want\s+to\s+)?(?:collect|store|ask\s+for|keep|take|save|capture|gather|request|hold)\s+(?:a[n]y\s+)?(?:\w+\s+)?(?:e-?mails?|e-?mail\s+(?:addresses|ids?)|personal\s+(?:data|information|details|info)|contact\s+details|customer\s+data|user\s+data|visitor\s+data)|no\s+(?:e-?mail\s+(?:collection|capture|signups?|sign-ups?|lists?|addresses|ids?)|personal\s+data|data\s+collection|collecting\s+(?:e-?mails?|data))|without\s+(?:collecting|asking\s+for|storing)\s+(?:a[n]y\s+)?(?:e-?mails?|e-?mail\s+addresses|personal\s+(?:data|information|details)))`),
    unless: re(String.raw`\b(?:opt[\s-]?in|except\s+(?:for\s+)?(?:the\s+)?newsletter|only\s+(?:for|from)\s+(?:people|those|subscribers)\s+who\s+(?:sign\s+up|subscribe|opt\s+in))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". A newsletter needs the email addresses of the people who sign up. Is an opt-in signup that stores only those addresses fine, or should updates go out another way (for example a WhatsApp channel)?`,
  },
  {
    id: 'booking-calendar',
    title: 'Online booking without a booking calendar',
    decision: 'features',
    needs: 'a booking calendar',
    want: re(String.raw`\b(?:(?:book|schedule|reserve|pick|choose|select)\s+(?:an?\s+|their\s+|the\s+|a\s+free\s+)?(?:\w+\s+){0,3}?(?:appointments?|slots?|time\s?slots?|tables?|sessions?|classes|consultations?|demos?|visits?|check-?ups?|rooms?|seats?|tours?|test\s+drives?)|(?:online|appointment|table|slot|class|room)\s+(?:bookings?|reservations?|scheduling)|book\s+online|available\s+(?:slots|times|dates)|reservations?\s+(?:system|form|online)|booking\s+(?:system|calendar|form|engine|widget|page))`),
    rulesOut: re(String.raw`\b(?:no\s+(?:online\s+)?(?:calendars?|scheduling|booking|bookings|appointments?|reservations?)(?:\s+(?:system|tool|software|app|widget|feature|module|calendar|engine|page|form)s?)?\b|(?:avoid|skip|forbid|ban|disallow)\s+(?:a\s+|an\s+|any\s+)?(?:online\s+)?(?:calendars?|scheduling|booking|appointment|reservation|availability)(?:\s+(?:management|system|tool|software|app|widget|feature|calendar)){0,2}|${NO_VERB}\s+(?:want|need|use|have|take)\s+(?:a\s+|an\s+|any\s+)?(?:online\s+)?(?:calendars?|scheduling|booking|appointment|reservation)s?(?:\s+(?:system|tool|software|app|widget|feature))?|without\s+(?:a\s+|an\s+|any\s+)?(?:calendar|scheduling|booking)\b|(?:bookings?|appointments?|reservations?)\s+(?:only\s+)?(?:by|via|over|through|on)\s+(?:phone|call|calls|walk-?in)(?:\s+only)?|walk-?ins?\s+only|call\s+(?:us\s+)?to\s+book|(?:not|never|won'?t|don'?t|do\s+not)\s+(?:be\s+)?pay(?:ing)?\s+for\s+(?:a[n]y\s+)?(?:\w+\s+)?(?:software|plugins?|subscriptions?|tools?|apps?))`),
    unless: re(String.raw`\b(?:calendly|cal\.com|setmore|acuity|simplybook|zoho\s+bookings|square\s+appointments)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Letting people pick a slot online needs some kind of booking calendar behind it. Should we add a simple booking form with nothing for staff to learn, or keep bookings by phone or WhatsApp only?`,
  },
  {
    id: 'self-editing',
    title: 'Self-editing without an editor',
    decision: 'features',
    needs: 'an editor or CMS',
    want: re(String.raw`\b(?:(?:staff|team|employees|teachers|artists?|sellers?|vendors?|doctors?|instructors?|editors?|owner|manager|admins?|we|i|they|(?:the|our|my)\s+(?:\w+\s+)?(?:staff|team|owner|manager|employees))\s+(?:(?:should|must|will|need\s+to|want\s+to|would\s+like\s+to)\s+(?:be\s+able\s+to\s+)?|(?:can|be\s+able\s+to)\s+)(?:(?:log\s*in|login|sign\s+in)\s+(?:and|to)\s+)?(?:update|edit|change|add|manage|upload|post|publish|adjust|remove|maintain)\s+(?:the\s+|our\s+|new\s+|their\s+)?(?:\w+\s+){0,3}?(?:menus?|prices?|rates?|timings?|fees|availability|catalogu?es?|banners?|deals|products?|prints?|content|text|pages?|blog\s+posts?|posts|photos|images|listings?|events?|news|notices?|courses?|jobs?|properties|offers|specials|items|stock|inventory|schedules?|timetables?|galler(?:y|ies)|announcements?)|(?:update|edit|change|manage|add|publish|adjust)\s+(?:the\s+|our\s+|new\s+)?(?:\w+\s+){0,3}?(?:menus?|prices?|products?|prints?|content|text|pages?|posts|photos|images|listings?|events?|news|items|specials|offers|timings?|times|hours|dates|calendars?|notices?|circulars?|rates|fees|results|schedules?|timetables?|it|everything)\s+(?:\w+\s+){0,4}?(?:ourselves|themselves|myself|himself|herself|on\s+(?:our|their|my|his|her)\s+own)|without\s+(?:calling|asking|contacting|needing|paying)\s+(?:me|us|you|a\s+developer|developers|the\s+developer)|self[\s-]editable|easy\s+(?:for\s+(?:us|me|them)\s+)?to\s+(?:update|edit)|content\s+management)`),
    rulesOut: re(String.raw`\b(?:${STATIC_SITE}|(?:no|zero)\s+(?:admin(?:\s+(?:panel|area|section|login|dashboard|backend))?|cms|back-?\s?end|database|server(?:-side)?|dynamic\s+(?:pages|content))\b|without\s+(?:a\s+|an\s+|any\s+)?(?:admin(?:\s+(?:panel|area))?|cms|back-?\s?end|database|server)\b)`),
    unless: re(String.raw`\b(?:decap|netlify\s+cms|tina\s?cms|sanity|contentful|strapi|storyblok|prismic|headless\s+cms|google\s+sheets?|airtable|notion|firebase\s+console|(?:edit|update|manage)\s+(?:it\s+|things\s+|them\s+|everything\s+)?(?:in|via|through|from)\s+(?:a\s+|the\s+)?(?:google\s+sheet|spreadsheet|console|github)|(?:send|e-?mail|whatsapp)\s+(?:you|us|the\s+developer)\s+(?:the\s+)?(?:changes|updates|new\s+prices)|by\s+(?:e-?mailing|sending|whatsapp(?:ing)?|messaging|texting|calling|telling|asking)\s+(?:it\s+to\s+)?(?:you|u|us|the\s+developer|the\s+freelancer)|you\s+(?:will|can|would|should|could)\s+(?:then\s+)?(?:update|change|edit|add|upload|put\s+up|make)\s+(?:it|them|the\s+(?:changes|site|website|pages?|prices))\b)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Changing content yourselves needs some kind of editor, and a plain static site has none. Is a simple editor that keeps the site static fine (for example a Google Sheet or a headless CMS), or will every change come to us?`,
  },
  {
    id: 'data-storage',
    title: 'Stored data without a database',
    decision: 'features',
    needs: 'somewhere to store data',
    want: re(String.raw`\b(?:(?:track|manage|update)\s+(?:the\s+|our\s+)?(?:stock|inventory)|stock\s+(?:levels?|counts?|tracking|management)|inventory\s+(?:tracking|management)|(?:save|store|keep|collect)\s+(?:all\s+)?(?:the\s+)?(?:customer|user|form|order|booking|enquiry|inquiry|registration|student|patient|member|donor|volunteer|applicant)s?'?\s+(?:details|data|records|submissions|entries|info|information|responses)|(?:admin|staff|we|i|the\s+owner)\s+(?:can\s+|should\s+|must\s+|want\s+to\s+|need\s+to\s+)?(?:be\s+able\s+to\s+)?(?:see|view|download|export|access)\s+(?:all\s+)?(?:the\s+)?(?:orders|bookings|registrations|submissions|enquiries|inquiries|entries|applications|responses|sign-?ups)|export\s+(?:all\s+)?(?:the\s+)?(?:orders|registrations|bookings|submissions|data|entries|responses)\s+(?:to|as|into)\s+(?:csv|excel|a\s+spreadsheet)|real[\s-]time\s+(?:stock|availability|inventory)|leaderboards?|(?:customers|users|students|applicants|candidates|patients|members|visitors|teachers|instructors|staff|doctors|authors)\s+(?:can\s+|should\s+|must\s+|will\s+)?(?:be\s+able\s+to\s+)?(?:upload|attach)\s+(?:\w+\s+){0,2}?(?:files?|photos?|images?|documents?|pdfs?|notes?|recordings?|resumes?|cvs?|prescriptions?|reports?|designs?|artwork|videos?)|file\s+uploads?)`),
    rulesOut: re(String.raw`\b(?:${STATIC_SITE}|(?:no|without|zero)\s+(?:file\s+)?uploads?\b|no\s+(?:cms|back-?\s?end|database|db|server(?:-side)?(?:\s+code)?)\b|without\s+(?:a\s+|an\s+|any\s+)?(?:back-?\s?end|database|server)\b)`),
    unless: re(String.raw`\b(?:google\s+(?:sheets?|forms?)|airtable|firebase|supabase|formspree|netlify\s+forms|getform|tally|typeform|jotform|zoho\s+forms|(?:forms?|submissions?|entries)\s+(?:go|are\s+sent|get\s+sent|are\s+e-?mailed)\s+(?:to|into)\s+(?:an?\s+|our\s+|my\s+)?(?:e-?mail|inbox|sheet|spreadsheet))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". This needs somewhere to keep the data, and a static site has no database. Is a hosted form or sheet service fine (for example Google Sheets or Formspree), or should it wait for a later phase?`,
  },
  {
    id: 'third-party-script',
    title: 'Third-party feature with no third-party scripts',
    decision: 'integrations',
    needs: 'a third-party script or service',
    want: re(String.raw`\b(?:live\s+chat|chat\s+(?:widget|bubble|box|window)|chat\s?bots?|tawk(?:\.to)?|intercom|crisp|zendesk|freshchat|tidio|google\s+maps?|embedded\s+(?:google\s+)?map|maps?\s+embed|calendly|(?:instagram|insta|facebook|youtube|tiktok|linkedin)\s+(?:feed|embed|widget)|embed(?:ded)?\s+(?:our\s+)?(?:youtube|instagram|vimeo)\s+(?:videos?|posts?|reels?|feed)|re-?captcha|google\s+reviews?\s+(?:widget|feed|embed)|disqus|social\s+(?:login|sign[\s-]?in)|(?:log|sign)\s*in\s+with\s+(?:google|facebook|apple|gmail)|google\s+translate\s+widget|embed(?:ded|ding)?\s+(?:our\s+|the\s+|a\s+|an\s+)?(?:own\s+)?(?:youtube|vimeo|instagram|facebook|google\s+maps?)|interactive\s+google\s+maps?|google\s+maps?\s+(?:pin|widget|embed|directions)|instagram\s+(?:reels?\s+)?(?:grid|feed|wall)|(?:instagram|youtube|google\s+maps?)[^.;:\n]{0,100}?\bembed\s+kar)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:third[\s-]?party|external|outside)\s+(?:scripts?|plugins?|services?|tools?|trackers?|code|widgets?|embeds?|dependencies|javascript|js|apis?|content|calls|anything)|(?:forbids?|bans?|prohibits?|disallows?|blocks?)\s+(?:loading\s+|using\s+|embedding\s+|any\s+){0,2}(?:(?:external|outside)\s+)?(?:third[\s-]?party|external|outside)\s+(?:scripts?|code|services?|plugins?|tools?|widgets?|embeds?|apis?)|(?:everything|all\s+(?:of\s+it|code|assets|scripts))\s+(?:must\s+be\s+|should\s+be\s+|has\s+to\s+be\s+)?self[\s-]?hosted|(?:fully|completely|100%)\s+self[\s-]?hosted|without\s+(?:a[n]y\s+)?(?:external|third[\s-]?party)\s+(?:requests|connections|dependencies|scripts?|plugins?|services?)|(?:must|should|has\s+to|needs?\s+to)\s+(?:run|work|load)\s+(?:with\s+no|without)\s+(?:a[n]y\s+)?(?:third[\s-]?party|external)|${NO_VERB}\s+(?:load|use|allow|include|embed|want)\s+(?:a[n]y\s+)?(?:third[\s-]?party|external|outside)\s+(?:scripts?|code|services?|plugins?|tools?|widgets?|anything)|${NO_VERB}\s+(?:load|use|pull|fetch|call|include)\s+(?:a[n]y\s*thing|a[n]y\s+(?:scripts?|code|files?|content|resources?))\s+from\s+(?:a[n]y\s+)?(?:outside|external|third[\s-]?party|other)\s+(?:companies|company|servers?|sites?|websites?|domains?|services?|sources?|providers?|parties)|(?:every|each|all)\s+(?:of\s+the\s+)?(?:scripts?|fonts?|images?|files?|assets?)(?:[\s,]+(?:and\s+)?(?:scripts?|fonts?|images?|files?|assets?|icons?))*\s+(?:should|must|has\s+to|have\s+to|needs?\s+to|will)\s+(?:come|load|be\s+(?:served|loaded|hosted))\s+from\s+(?:our|my)\s+own\s+(?:server|servers|hosting|domain|site)|zero\s+(?:third[\s-]?party|external)\s+(?:scripts?|code|requests|embeds?|iframes?)|(?:load|use|allow)\s+zero\s+(?:third[\s-]?party|external)|no\s+(?:external|third[\s-]?party|outside)\s+(?:iframes?|embeds?)|(?:every|all)\s+(?:single\s+)?(?:assets?|files?|scripts?|images?)\s+(?:\w+\s+){0,3}?self[\s-]?hosted|(?:external|third[\s-]?party|outside)\s+(?:scripts?|iframes?|embeds?)[^.;\n]{0,60}?\b(?:nahi|nahin|mat)\b|sab\s+kuch\s+self[\s-]?hosted)`),
    unless: re(String.raw`\b(?:self[\s-]?hosted\s+(?:live\s+)?(?:chat|maps?|comments|captcha)|chatwoot|openstreetmap|leaflet)`),
    // "Just a link to our Google Maps listing": a link opens their site; nothing of theirs loads on ours (tester report).
    wantVeto: /^(?![\s\S]*\b(?:embed\w*|widgets?|iframes?|interactive|feed|grid|pin|plugin|bubble|bots?|chat)\b)[\s\S]*\b(?:links?|linking|hyperlinks?|urls?|buttons?)\b/i,
    ask: (a, b) => `You wrote "${a}" and "${b}". That feature normally loads a script from another company's servers. Is a self-hosted version acceptable, or should it be left out of the launch?`,
  },
  {
    id: 'analytics-cookies',
    title: 'Analytics without cookies or tracking',
    decision: 'integrations',
    needs: 'cookies or a tracking script',
    want: re(String.raw`\b(?:(?:google|web|site|visitor|traffic|website)\s+analytics|analytics\s+(?:dashboard|tracking|to\s+(?:see|track|know|measure))|track\s+(?:\w+\s+){0,3}?(?:visitors?|traffic|visits|users?|clicks|conversions)|track\s+where\s+(?:visitors|customers|people)\s+come\s+from|(?:returning|repeat|unique)\s+visitors|how\s+many\s+(?:visitors|people|users)\s+(?:return|come\s+back)|visitor\s+(?:stats|statistics|counts?|tracking)|conversion\s+tracking|(?:facebook|meta|google\s+ads|linkedin|tiktok)\s+(?:pixel|tag)|heat\s?maps?|retargeting|remarketing|hotjar)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:cookies|tracking|trackers|tracking\s+(?:scripts?|pixels?|cookies)|analytics|data\s+tracking)\b|cookie[\s-]?(?:free|less)\b|${NO_VERB}\s+(?:want\s+to\s+)?(?:track\s+(?:visitors|users|people|anyone)|use\s+cookies|set\s+cookies|store\s+cookies)|${NO_VERB}\s+want\s+(?:a[n]y\s+)?(?:cookies|tracking|trackers)|without\s+(?:a[n]y\s+)?(?:cookies|tracking)\b)`),
    unless: re(String.raw`\b(?:plausible|fathom|umami|simple\s+analytics|cookie[\s-]?(?:free|less)\s+analytics|server[\s-]?(?:side\s+)?(?:logs?|analytics)|privacy[\s-]friendly\s+analytics|matomo)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Visitor tracking normally needs cookies or a tracking script. Is cookie-free analytics fine (for example Plausible), or should analytics be left out?`,
  },
  {
    id: 'online-payments',
    title: 'Online payment without a payment gateway',
    decision: 'features',
    needs: 'a payment gateway',
    want: re(String.raw`\b(?:(?:pay|paying|payments?)\s+(?:\w+\s+){0,3}?online|online\s+(?:payments?|donations?|checkout)|accept\s+(?:card|upi|online|credit\s+card|debit\s+card)\s+payments?|(?:pay|paying)\s+(?:\w+\s+){0,5}?(?:by|with|via|using|through)\s+(?:card|cards|upi|stripe|razorpay|paypal|gpay|google\s+pay|phonepe|paytm|net\s?banking)|stripe|razorpay|paypal|paytm|instamojo|cashfree|ccavenue|payu|payment\s+gateway|(?:pay|collect|take)\s+(?:a\s+)?(?:deposit|advance|booking\s+fee)\s+online|checkout)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:online\s+)?(?:payments?|payment\s+(?:gateway|integration|processing)|gateways?|card\s+payments?|checkout|transactions)\b(?!\s+(?:fees?|charges?))|(?:cash|cod|cash\s+on\s+delivery|bank\s+transfers?)\s+only|only\s+(?:cash|cod|cash\s+on\s+delivery|bank\s+transfers?|offline\s+payments?)|strictly\s+(?:cash|cod|cash\s+on\s+delivery|offline)|(?:${NO_VERB}|not)\s+(?:want\s+to\s+)?(?:take|accept|collect|handle|process|want|need)\s+(?:a[n]y\s+)?(?:online\s+|card\s+|digital\s+)?payments?|payments?\s+(?:will\s+be\s+|are\s+|happen\s+)?(?:only\s+)?(?:offline|in\s+person|in-store|at\s+the\s+(?:store|shop|clinic|counter|venue))|not\s+taking\s+(?:a[n]y\s+)?(?:online\s+)?payments)`),
    unless: re(String.raw`\b(?:upi\s+qr|qr\s+code|scan\s+(?:and|&)\s+pay|payment\s+link)`),
    // "Customers pay on delivery by UPI": the money changes hands offline, not on the site (tester report).
    wantVeto: /\b(?:on|upon|at|after)\s+(?:the\s+)?(?:delivery|pick-?up|collection|arrival|visit)\b|\bcash\s+on\s+delivery\b|\bcod\b|\bin\s+person\b|\bin-?store\b|\bat\s+the\s+(?:shop|store|counter|clinic|desk|door|venue|garage|gym|studio|salon|temple|office)\b|\boffline\b/i,
    ask: (a, b) => `You wrote "${a}" and "${b}". Taking payment on the site needs a payment gateway. Should customers pay online at launch, or only offline (cash, UPI QR code or bank transfer)?`,
  },
  {
    id: 'second-language',
    title: 'Second language with single-language content',
    decision: 'content',
    needs: 'text in each language',
    want: re(String.raw`\b(?:${LANGS}\s+(?:and|&|\+)\s+(?:english|${LANGS})|english\s+(?:and|&|\+)\s+${LANGS}|(?:two|2|three|3|multiple|several|both)\s+languages|bi-?lingual|multi-?lingual|multi-?language|(?:must|should|will|to|can)\s+(?:also\s+)?(?:show|appear|be\s+shown|be\s+available|be\s+displayed|read)\s+in\s+${LANGS}|language\s+(?:switcher|toggle|selector)|translat(?:e|ed|ions?)\s+(?:into|to|in)\s+${LANGS}|${LANGS}\s+(?:version|translation)|(?:read|speak|understand|know)\s+only\s+${LANGS}|only\s+(?:read|speak|understand|know)\s+${LANGS}|${LANGS}[\s-]speaking\s+(?:audience|customers|parents|users|people|families|visitors)|(?:do\s+not|don'?t|cannot|can'?t)\s+(?:read|understand)\s+english)`),
    rulesOut: re(String.raw`\b(?:english[\s-]only|only\s+(?:in\s+)?english|(?:just|only)\s+english|single[\s-]language|one\s+language\s+only|no\s+(?:translations?(?!\s+(?:widgets?|plugins?|tools?|bars?|pop-?ups?|buttons?|apps?|extensions?|integrations?|services?|apis?)\b)|other\s+languages|regional\s+languages|multilingual|multi-?language|language\s+(?:switcher|toggle|options?)\b)|${NO_VERB}\s+(?:need|want|have|provide|write|supply|afford|do)\s+(?:a[n]y\s+)?(?:translations?(?!\s+(?:widgets?|plugins?|tools?|bars?|pop-?ups?|buttons?|apps?|extensions?|integrations?|services?|apis?)\b)|other\s+languages|(?:the\s+)?${LANGS}\s+(?:text|version|content|copy))|(?:text|content|copy)\s+(?:will\s+be\s+|is\s+)?(?:only\s+)?in\s+english\s+only)`),
    unless: re(String.raw`\b(?:google\s+translate|auto[\s-]?translat|machine\s+translat)`),
    wantVeto: /\b(?:on|over)\s+(?:the\s+)?(?:phone|calls?)\b|\bphone\s+support\b|\b(?:speak|spoken|talk)\b/i,
    ask: (a, b) => `You wrote "${a}" and "${b}". A second language needs its own text and a way to switch between them. Is the second language needed at launch, and who will write or check that text?`,
  },
  {
    id: 'user-posts',
    title: 'Visitor posts without accounts or moderation',
    decision: 'features',
    needs: 'accounts or someone to approve posts',
    want: re(String.raw`\b(?:(?:customers?|users?|clients?|guests?|students?|patients?|visitors?|buyers?|members?|parents?|people|anyone)\s+(?:can\s+|should\s+|must\s+|will\s+|could\s+)?(?:be\s+able\s+to\s+)?(?:leave|write|post|submit|add|give|share)\s+(?:a\s+|an\s+|their\s+|own\s+)?(?:reviews?|ratings?|comments?|feedback|testimonials?|stories|questions)|(?:customer|product|user)\s+reviews?\s+(?:and|&)\s+ratings?|ratings?\s+(?:and|&)\s+reviews?|comment\s+(?:section|box)|comments\s+on\s+(?:the\s+)?(?:posts|articles|blogs?|recipes)|(?:community|discussion)\s+(?:forum|board)|user[\s-]generated)`),
    rulesOut: re(String.raw`\b(?:(?:no|without)\s+(?:time|one|staff|anyone|bandwidth|capacity)\s+to\s+(?:moderate|approve|check|monitor|manage)|${NO_VERB}\s+(?:have\s+time\s+to\s+)?(?:moderate|approve|monitor|police)\s+(?:a[n]y\s+)?(?:the\s+)?(?:comments|reviews|posts|content|anything|submissions)|no\s+moderation|nobody\s+(?:will\s+|can\s+)?(?:moderate|approve|monitor)|no\s+(?:user[\s-]generated\s+content|ugc)\b|(?:no|without)\s+(?:logins?|accounts?|sign[\s-]?ups?|registrations?)\b)`),
    unless: re(String.raw`\b(?:(?:we|i|staff|admin|the\s+owner)\s+(?:will|'ll|can|must|should)\s+(?:approve|moderate|check|review)\s+(?:them|reviews|comments|posts|each)|(?:approved|moderated|checked)\s+(?:by\s+(?:us|me|staff|admin)|before\s+(?:they\s+)?(?:go\s+live|appear|show))|(?:show|display|pull|embed|import)\s+(?:our\s+)?(?:google|zomato|justdial|practo|tripadvisor|facebook|trustpilot)\s+reviews|verified\s+(?:buyers?|purchases?))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". If anyone can post reviews or comments, someone has to check them, or people need accounts. Who will approve posts before they appear, or should reviews come from Google instead?`,
  },
  {
    id: 'push-notifications',
    title: 'Push notifications without an app',
    decision: 'platform',
    needs: 'an app or browser notification permission',
    want: re(String.raw`\b(?:push\s+(?:notifications?|alerts?|messages?)|(?:app|mobile)\s+notifications?|notif(?:y|ications?)\s+(?:\w+\s+){0,3}?on\s+(?:their|the|your)\s+(?:phones?|mobiles?)|(?:alerts?|reminders?)\s+(?:sent\s+)?(?:to|on)\s+(?:their|the)\s+(?:phones?|mobiles?|lock\s?screens?))`),
    rulesOut: re(String.raw`\b(?:no\s+(?:mobile\s+|native\s+|android\s+|ios\s+|separate\s+)?apps?\b|not\s+(?:an?\s+)?(?:mobile\s+|native\s+)?app\b|${NO_VERB}\s+(?:need|want|build|make)\s+(?:an?\s+)?(?:mobile\s+|native\s+|android\s+|ios\s+)?apps?\b|(?:website|web)[\s-]+only\b|(?:just|only)\s+a\s+(?:simple\s+)?(?:website|web\s?site)\b|no\s+(?:play|app)\s+store)`),
    unless: re(String.raw`\b(?:web\s+push|browser\s+notifications?|pwa|progressive\s+web\s+app|installable|whatsapp\s+(?:notifications?|reminders?|alerts?|messages?)|sms\s+(?:notifications?|reminders?|alerts?)|e-?mail\s+(?:notifications?|reminders?|alerts?))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Push notifications usually come from an app. A website can send them only after the visitor allows browser notifications, and they are less reliable on iPhones. Are browser notifications or WhatsApp/SMS reminders enough, or do you need an app?`,
  },
  {
    id: 'delivery',
    title: 'Delivery with pickup only',
    decision: 'features',
    needs: 'delivery or shipping',
    want: re(String.raw`\b(?:(?:ship|shipping|deliver|delivery|deliveries)\s+(?:all\s+)?(?:across|all\s+over|throughout)\s+(?:india|the\s+country|the\s+state|the\s+world)|(?:nationwide|pan[\s-]india|all[\s-]india|international|worldwide)\s+(?:shipping|delivery|deliveries|orders)|home\s+delivery|doorstep\s+delivery|courier\s+(?:charges?|partners?|integration|rates?)|(?:cash|pay)\s+on\s+delivery|\bcod\b|(?:track|tracking)\s+(?:their\s+|the\s+)?(?:shipments?|deliver(?:y|ies)|parcels?|couriers?)|deliver\s+(?:it\s+|them\s+|orders\s+)?to\s+(?:their|your|the\s+customer'?s?)\s+(?:door|home|address))`),
    rulesOut: re(String.raw`\b(?:(?:pick[\s-]?up|collection|take[\s-]?away|in[\s-]store\s+pick[\s-]?up|self[\s-]pick[\s-]?up)\s+only|only\s+(?:pick[\s-]?up|collection|take[\s-]?away|in[\s-]store)|no\s+(?:home\s+)?(?:delivery|deliveries|shipping|couriers?)\b|${NO_VERB}\s+(?:do\s+)?(?:ship|deliver|do\s+(?:home\s+)?deliver(?:y|ies)))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". That needs delivery or shipping to the customer. Do you deliver or ship, or is it pickup only for now?`,
  },
  {
    id: 'own-domain',
    title: 'Domain email without a domain',
    decision: 'hosting',
    needs: 'your own domain',
    want: re(String.raw`\b(?:(?:business|professional|company|custom|branded|official)\s+e-?mails?(?:\s+(?:addresses|ids?|accounts?))?|e-?mail\s+(?:ids?|addresses|accounts?)\s+(?:on|with|for|using)\s+(?:our|the|my)\s+(?:own\s+)?domain|(?:info|contact|hello|sales|support)@[\w.-]+)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:custom\s+|own\s+|separate\s+|new\s+)?domain(?:\s+name)?\b|${NO_VERB}\s+(?:want\s+to\s+|going\s+to\s+)?(?:buy|purchase|pay\s+for|need|get)\s+(?:a\s+|our\s+own\s+|any\s+)?(?:custom\s+)?domain|without\s+(?:a\s+|our\s+own\s+)?(?:custom\s+)?domain|free\s+sub-?domain|sub-?domain\s+(?:is\s+)?(?:fine|ok|okay|enough))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Addresses like info@yourbrand need your own domain. Should we buy a domain, or use free email addresses for now?`,
  },
  {
    id: 'search-visibility',
    title: 'Search visibility on a private site',
    decision: 'features',
    needs: 'public pages search engines can index',
    want: re(String.raw`\b(?:seo|search\s+engine\s+optimi[sz]ation|(?:rank|show\s+up|appear|be\s+found|come\s+up)\s+(?:high(?:er)?\s+|first\s+|on\s+top\s+)?(?:on|in)\s+google|google\s+(?:search\s+)?(?:ranking|visibility)|(?:customers|people|patients|clients)\s+(?:can\s+|should\s+)?find\s+us\s+(?:on|through|via)\s+google)`),
    rulesOut: re(String.raw`\b(?:(?:private|hidden|unlisted|password[\s-]protected|invite[\s-]only)\s+(?:site|website|page|portal)|(?:not|never)\s+(?:be\s+)?(?:public|indexed|searchable|on\s+google)\b|no\s+(?:indexing|search\s+engines?)\b|${NO_VERB}\s+(?:want\s+)?(?:google|search\s+engines?)\s+(?:to\s+)?(?:index|find|show|list|crawl)|noindex|internal\s+use\s+only)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Showing up on Google needs public pages that search engines can index. Which pages should be public, and which should stay private?`,
  },
  {
    id: 'running-costs',
    title: 'Paid messaging with no running costs',
    decision: 'features',
    needs: 'a small running cost per message or month',
    want: re(String.raw`\b(?:sms\s+(?:alerts?|notifications?|reminders?|otps?|confirmations?|updates)|send\s+(?:an?\s+)?(?:sms|text\s+messages?|otps?)|otp\s+(?:login|verification|sign[\s-]?in)|whatsapp\s+(?:api|business\s+api|automated\s+messages?|notifications?|reminders?|alerts?|confirmations?)|automated\s+whatsapp|twilio|msg91|textlocal|gupshup|interakt|wati)`),
    rulesOut: re(String.raw`\b(?:no\s+(?:monthly|recurring|running|ongoing|subscription|annual|yearly|hidden)\s+(?:costs?|fees?|charges?|bills?|expenses?)|(?:zero|no)\s+(?:running|maintenance)\s+costs?|(?:must|should|has\s+to)\s+(?:be\s+)?(?:completely\s+|totally\s+|100%\s+)?free\s+(?:to\s+run|forever)|${NO_VERB}\s+(?:want\s+to\s+)?(?:pay|afford|spend)\s+(?:a[n]ything\s+|any\s+money\s+|for\s+)?(?:every\s+month|monthly|recurring|per\s+month|a\s+month|subscriptions?)|one[\s-]time\s+(?:cost|payment|fee)\s+only|nothing\s+recurring|no\s+subscriptions?\b)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". SMS and automated WhatsApp messages are charged per message by the provider, so there will be a small running cost. Is that acceptable, or should reminders go by email instead?`,
  },
  {
    id: 'whatsapp-number',
    title: 'WhatsApp button without a public number',
    decision: 'integrations',
    needs: 'a phone number visible to visitors',
    want: re(String.raw`\b(?:whatsapp\s+(?:button|chat|link|order(?:ing)?\s+button|click[\s-]to[\s-]chat|us\s+button|floating\s+button|icon)|click[\s-]to[\s-](?:chat|whatsapp)|(?:order|book|enquire|chat|message)\s+(?:us\s+)?(?:via|on|through|over)\s+whatsapp|wa\.me)`),
    rulesOut: re(String.raw`\b(?:${NO_VERB}\s+(?:want\s+to\s+)?(?:show|share|publish|display|list|reveal|give\s+out|put)\s+(?:our|my|the|any)\s+(?:personal\s+|own\s+|mobile\s+|contact\s+)?(?:phone\s+)?(?:numbers?|mobile|phone)|no\s+(?:phone|mobile|contact)\s+numbers?\b|without\s+(?:a\s+|any\s+)?(?:phone|mobile|contact)\s+numbers?\b|(?:phone|mobile)\s+(?:number\s+)?(?:must|should)\s+(?:stay|be|remain)\s+(?:private|hidden|secret)|keep\s+(?:our|my)\s+(?:phone\s+|mobile\s+)?numbers?\s+(?:private|hidden|off\s+the\s+site))`),
    unless: re(String.raw`\b(?:whatsapp\s+business\s+(?:number|account)|(?:separate|second|new|business|office)\s+(?:whatsapp\s+)?(?:number|sim))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". A WhatsApp button shows the number it opens a chat with. Should we use a separate business number, or a contact form instead?`,
  },
  {
    id: 'map-address',
    title: 'Map with a private address',
    decision: 'features',
    needs: 'your address on a map',
    want: re(String.raw`\b(?:(?:google\s+)?maps?\s+(?:with\s+)?directions|maps?\s+(?:with|showing|of|to)\s+(?:our|my)\s+(?:\w+\s+)?(?:location|address|office|shop|store|clinic|studio|place|restaurant|salon)|(?:show|mark|pin)\s+(?:our|my)\s+(?:\w+\s+)?(?:location|address|shop|store|clinic|studio|office)\s+on\s+(?:a|the)\s+map|locate\s+us|directions\s+to\s+(?:our|my|us)\b|store\s+locator)`),
    rulesOut: re(String.raw`\b(?:${NO_VERB}\s+(?:want\s+to\s+)?(?:show|share|publish|display|list|reveal|put)\s+(?:our|my|the)\s+(?:home\s+|exact\s+|full\s+)?(?:address|location)|${NO_VERB}\s+want\s+(?:our|my|the)\s+(?:home\s+|exact\s+|full\s+|office\s+)?(?:address|location)|(?:home|exact|full|our|my)\s+(?:address|location)\s+(?:must|should)\s+(?:stay|be|remain)\s+(?:private|hidden|secret)|no\s+(?:address|location)\s+(?:on\s+the\s+(?:site|website)|shown|public|listed)|keep\s+(?:our|my|the)\s+(?:home\s+)?(?:address|location)\s+(?:private|hidden|off\s+the\s+site))`),
    // "Show a map of our shop" and "my home address must stay private": two different places (tester report).
    // Unless the business sits in the home ("my office is the front room of our own flat", blind set A2-10).
    pairVeto: (w, o, text) => !SAME_PLACE_RE.test(text) && /\b(?:home|house|residen\w*|personal|private\s+residence|flat)\b/i.test(o)
      && /\b(?:shop|store|studio|clinic|office|restaurant|salon|showroom|branch|outlet|cafe|café|bakery|gym|school|academy|centre|center|temple|workshop|factory|warehouse|godown)\b/i.test(w)
      && !/\b(?:home|house)\b/i.test(w),
    ask: (a, b) => `You wrote "${a}" and "${b}". A map with directions shows where you are. Should the map show only the area without an exact pin, or should we leave it out?`,
  },
  {
    id: 'offline-live',
    title: 'Live content on an offline screen',
    decision: 'features',
    needs: 'an internet connection',
    want: re(String.raw`\b(?:(?:latest|live|new|newest|fresh|real[\s-]time)\s+(?:\w+\s+){0,2}?(?:instagram|facebook|twitter|social(?:\s+media)?|youtube|news|posts?|feeds?|updates|prices|stock|scores|reviews|tweets|traffic)|(?:embedded\s+)?google\s+maps?[^.;!?]{0,48}?\b(?:live\s+traffic|commute|real[\s-]?time)\b|\blive\s+traffic\b|as\s+(?:they|it)\s+(?:come|comes|happen|happens|update|updates|change|changes)|auto[\s-]?(?:refresh(?:ing)?|updat(?:e|ing))|live\s+(?:[\w-]+\s+){0,4}?(?:prices?|rates?|auction|ticker|scores?|status|data|traffic)|minute[\s-]by[\s-]minute|(?:updating|updated|updates?)\s+(?:automatically|live|in\s+real[\s-]?time)|real[\s-]?time\s+(?:prices?|rates?|updates?|data|status|tracking|traffic))`),
    rulesOut: re(String.raw`\b(?:(?:work|works|working|run|runs|running|load|loads|open|opens|usable)\s+(?:\w+\s+){0,4}?offline|with\s+(?:the\s+)?(?:internet|wi-?fi|network)\s+(?:switched|turned)\s+off|without\s+(?:an?\s+|any\s+)?(?:internet|wi-?fi|network)(?:\s+connection)?|no\s+(?:internet|wi-?fi|network)\s+(?:connection|access|at\s+all)|offline[\s-]only|(?:100\s*(?:%|percent)|fully|completely|totally|entirely)\s+offline|(?:zero|no)\s+(?:internet(?:\s+calls?)?|connectivity|server\s+calls?|external\s+(?:[\w-]+\s+)?apis?)|with\s+(?:no|zero)\s+(?:internet(?:\s+calls?)?|connectivity|network|server\s+calls?|external\s+(?:[\w-]+\s+)?apis?))`),
    unless: re(String.raw`\b(?:(?:last|latest)\s+(?:saved|cached|downloaded)|cache[sd]?\s+(?:posts|copy|version)|when\s+(?:back\s+)?online|sync(?:s|ed)?\s+when)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". New posts and live data need an internet connection. Should the screen show the last saved copy while offline and refresh when it reconnects, or does it need to stay online?`,
  },
  {
    id: 'heavy-media',
    title: 'Heavy video on slow connections',
    decision: 'acceptance',
    needs: 'a fast connection',
    want: re(String.raw`\b(?:(?:full[\s-]screen|background|autoplay(?:ing)?|hd|4k|high[\s-]res(?:olution)?|high[\s-]definition|cinematic)\s+(?:\w+\s+){0,2}?(?:videos?|footage|video\s+background|reels?)|video\s+(?:background|playing\s+in\s+the\s+background)|(?:lots|plenty|loads)\s+of\s+(?:videos?|animations?))`),
    rulesOut: re(String.raw`\b(?:2g|3g|edge\s+network|slow\s+(?:internet|connections?|networks?|data|mobile\s+data|phones)|weak\s+(?:signal|network|connections?)|(?:old|cheap|low[\s-]end|basic)\s+(?:phones|mobiles|devices|smartphones)|(?:every|each)\s+page\s+(?:small|light|tiny|under\s+\d))`),
    strongOut: /\b(?:2g|3g|edge)\b/i,
    unless: re(String.raw`\b(?:(?:image|photo|picture|poster)\s+(?:instead|on\s+(?:slow|mobile|2g|3g))|only\s+on\s+(?:wi-?fi|fast|desktop)|tap\s+to\s+play|(?:no|without)\s+autoplay)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Full-screen HD video is too heavy for slow connections. Should the video play only on fast connections, with a still photo on slow ones, or should we use photos instead?`,
  },
  {
    id: 'sync-without-server',
    title: 'Cross-device use with no server storage',
    decision: 'features',
    needs: 'data stored where both devices can reach it',
    want: re(String.raw`\b(?:(?:continue|resume|pick\s+up|carry\s+on|sync|open|access|see)\s+(?:\w+\s+){0,4}?(?:on|from|across)\s+(?:your|their|another|a\s+different|any|other|both)\s+(?:\w+\s+)?(?:laptops?|phones?|devices?|computers?|tablets?)|across\s+(?:all\s+)?(?:their\s+|your\s+)?devices|sync(?:ed|ing|s)?\s+(?:between|across)\s+(?:\w+\s+){0,2}?(?:devices|phone|laptop))`),
    rulesOut: re(String.raw`\b(?:(?:never|not|nothing|no\s+data|no\s+notes?)\s+(?:\w+\s+){0,8}?(?:sent\s+to|stored\s+on|saved\s+on|uploaded\s+to|leaves?|goes?\s+to)\s+(?:our|the|a|a[n]y)\s+(?:own\s+)?(?:servers?|cloud)|(?:stays?|kept|stored|saved|lives?)\s+(?:only\s+)?(?:inside|on|in)\s+(?:the|your|their|each)\s+(?:own\s+)?(?:device|phone|browser|computer)|no\s+(?:server|cloud)\s+(?:storage|sync|backend|copy))`),
    unless: re(String.raw`\b(?:end[\s-]to[\s-]end\s+encrypt|encrypted\s+(?:sync|backup)|(?:qr|export|import)\s+(?:code\s+)?(?:to\s+)?(?:move|transfer|copy))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Continuing on another device needs the data stored somewhere both devices can reach. Is an end-to-end encrypted sync that only the user can read acceptable, or should notes stay on one device?`,
  },
  {
    id: 'contact-alerts',
    title: 'Alerts with no contact details collected',
    decision: 'features',
    needs: 'a phone number or email address for each person',
    want: re(String.raw`\b(?:(?:sms|text|whatsapp|e-?mail)\s+(?:and\s+(?:sms|whatsapp|e-?mail)\s+)?(?:alerts?|reminders?|notifications?|updates?|confirmations?)|(?:alerts?|reminders?|notifications?|updates?)\s+(?:by|via|over|through)\s+(?:sms|text|whatsapp|e-?mail)(?:\s+(?:and|or)\s+(?:sms|text|whatsapp|e-?mail))?|(?:automated|automatic|auto)\s+(?:sms|whatsapp|text|e-?mail)|(?:get|receive|send)\s+(?:\w+\s+){0,3}?(?:an?\s+)?(?:sms|whatsapp|text)\s+(?:alerts?|reminders?|messages?|updates?)|(?:booster|renewal|due[\s-]date|fee|payment|appointment|pickup|delivery)\s+reminders?)`),
    rulesOut: re(String.raw`\b(?:(?:(?:must|should|shall|will|do|does)\s+not|mustn'?t|shouldn'?t|don'?t|doesn'?t|won'?t|never)\s+(?:ask\s+for|collect|store|save|take|keep|request|record|capture)(?:\s*,\s*(?:ask\s+for|collect|store|save|take|keep|request|record|capture))*(?:\s*,?\s*(?:or|and)\s+(?:ask\s+for|collect|store|save|take|keep|request|record|capture))?\s+(?:a[n]y\s+)?(?:\w+\s+){0,2}?(?:phone\s+numbers?|mobile\s+numbers?|numbers|e-?mails?(?:\s+address(?:es)?)?|contact\s+(?:details|info(?:rmation)?|numbers?))(?:\s+(?:or|and)\s+(?:phone\s+numbers?|mobile\s+numbers?|e-?mail\s+address(?:es)?|e-?mails?|contact\s+(?:details|numbers?)))?|no\s+(?:phone|mobile)\s+numbers?\s+(?:collected|asked|stored|taken|required)|no\s+(?:e-?mail\s+address(?:es)?|contact\s+details)\s+(?:collected|asked|stored|taken|required)|without\s+(?:asking\s+for|collecting)\s+(?:a[n]y\s+)?(?:phone|mobile|contact|e-?mail))`),
    unless: re(String.raw`\b(?:whatsapp\s+(?:group|community|channel)s?\s+(?:they|people|members|parents|customers)\s+join|(?:they|people|members|parents|customers)\s+(?:join|follow)\s+(?:our\s+|a\s+)?(?:whatsapp|telegram)\s+(?:group|channel|community)|opt[\s-]?in)`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Sending those messages needs each person's number or email. Can the site ask for it only for alerts (with their consent), or should alerts go out another way?`,
  },
  {
    id: 'shared-state',
    title: 'Shared availability with no server',
    decision: 'features',
    needs: 'one shared record every visitor can reach',
    want: re(String.raw`\b(?:(?:lock|block|hold|reserve)(?:ed)?\s+(?:that|the|this|a)\s+(?:date|slot|seat|room|item|table|set|hall)\s+for\s+(?:every|all|each)\s+(?:other\s+)?(?:visitors?|users?|customers?|people)|(?:nobody|no\s+one)\s+(?:else\s+)?can\s+double[\s-]?book|(?:prevent|stop|avoid)\s+double[\s-]?book(?:ing|s)?|(?:every|all|other)\s+(?:visitors?|users?|customers?)\s+(?:can\s+|should\s+|must\s+)?see\s+(?:the\s+)?(?:same|updated|latest|live)\s+(?:availability|stock|slots?|dates?|seats?))`),
    rulesOut: re(String.raw`\b(?:(?:do\s+not|don'?t|no|without)\s+(?:set\s+up\s+|use\s+|have\s+)?(?:a[n]y\s+)?(?:database|db|cloud\s+back-?end|back-?end|remote\s+server|server)s?|local\s+browser\s+storage|localstorage|(?:inside|in)\s+(?:each|every)\s+(?:visitor|user|customer)['’]?s?\s+(?:own\s+)?(?:local\s+)?browser)`),
    unless: re(String.raw`\b(?:calendly|google\s+calendar|zoho\s+bookings|simplybook|setmore|booking\s+(?:tool|widget|service))`),
    ask: (a, b) => `You wrote "${a}" and "${b}". Stopping a double booking needs one shared record that every visitor's browser checks. Is a booking tool or a small hosted backend acceptable, or should availability be confirmed by hand?`,
  },
  ...DATA_DEPENDENCIES,
  ...PRODUCTION_DEPENDENCIES,
];

/** A clause or the phrase around a match, so a quote stays readable. */
function quoteRange(st: Structure, text: string, clause: Range, m: Range): Range {
  const c = trimRange(text, clause);
  if (c.end - c.start <= 140) return c;
  const p = trimRange(text, phraseAround(st, clause, m.start, m.end));
  return p.end - p.start >= m.end - m.start ? p : m;
}

const EXPLICIT_OUT_RE = /\b(?:no|not|never|without|nothing|none|nobody)\b|n't\b/i;

/** The "unless" answer counts only when the client says it, not when they rule it out too ("No magic links"). */
const UNLESS_NEGATED_RE = /\b(?:no|not|never|without|don'?t|do\s+not|won'?t|will\s+not|doesn'?t|nor|neither)\b(?:\s+[^\s.!?;]+){0,3}\s*$/i;

/** True when the request answers the rule's need in so many words, outside a negation of that answer. */
export function ruleAnswered(rule: DependencyRule, text: string): boolean {
  if (!rule.unless) return false;
  for (const m of text.matchAll(new RegExp(rule.unless.source, 'gi'))) {
    const lineStart = Math.max(text.lastIndexOf('\n', m.index - 1), ...['.', '!', '?', ';'].map((p) => text.lastIndexOf(p, m.index - 1))) + 1;
    if (!UNLESS_NEGATED_RE.test(text.slice(lineStart, m.index))) return true;
  }
  return false;
}

/** Someone else's site or the client's old one: "I like how Zomato lets customers…", "My competitor's site has no login". */
const REFERENCE_CLAUSE_RE = /\b(?:(?:i|we)\s+(?:really\s+)?(?:like|love|liked|loved|admire)\s+(?:how|the\s+way)|competitors?['’]?s?\b|rivals?['’]?s?\b|(?:zomato|swiggy|amazon|flipkart|airbnb|practo|myntra|nykaa|meesho|urban\s?company|justdial)\s+(?:has|have|does|lets|shows|gives|uses))/i;
/**
 * Only the words up to the hit count: "a plain static site with no admin area, … because our last WordPress site got
 * hacked" still rules the admin out. And only from the last turn to the present: "We used a calendar tool before and
 * staff hated it, so no calendar this time" rules the calendar out now (L10).
 */
const TURN_RE = /;|\b(?:so|but|hence|therefore|however|this\s+time|now)\b/gi;
const isReference = (text: string, clause: Range, hit: Range) => {
  let from = clause.start;
  for (const m of text.slice(clause.start, Math.max(clause.start, hit.start)).matchAll(TURN_RE)) from = clause.start + m.index + m[0].length;
  const c = text.slice(from, Math.max(from, hit.end));
  return REFERENCE_CLAUSE_RE.test(c) || PAST_OR_COMPETITOR_RE.test(c);
};

const WANT_NEGATED_RE = /\b(?:no|not|never|without|don'?t|do\s+not|won'?t|will\s+not|skip|avoid|neither|nor|instead\s+of|rather\s+than|except|other\s+than)\b[^,;:.!?]*$/i;

interface Hit { clause: Range; match: Range; quote: Range }

function roleAt(roles: Preliminary[], pos: number): Preliminary | undefined {
  return roles.find((p) => p.start <= pos && pos < Math.max(p.end, p.start + 1));
}

function contextAt(st: Structure, contexts: ClauseContext[], pos: number): ClauseContext | undefined {
  const i = st.clauses.findIndex((c) => c.start <= pos && pos < c.end);
  return i >= 0 ? contexts[i] : undefined;
}

/** Every clause a rule's regex matches, in reading order; within a clause the first `prefer` match wins, else the first. */
function hits(st: Structure, text: string, rx: RegExp, prefer?: RegExp): Hit[] {
  const byClause = new Map<number, { clause: Range; match: Range; strong: boolean }>();
  for (const s of st.sentences) {
    const body = text.slice(s.start, s.end);
    const g = new RegExp(rx.source, 'gi');
    for (const m of body.matchAll(g)) {
      if (!m[0].trim()) continue;
      const start = s.start + m.index;
      const match = { start, end: start + m[0].length };
      const clause = rangeAt(st.clauses, start) ?? s;
      const strong = Boolean(prefer && prefer.test(m[0]));
      const had = byClause.get(clause.start);
      if (!had || (strong && !had.strong)) byClause.set(clause.start, { clause, match, strong });
    }
  }
  return [...byClause.values()]
    .sort((a, b) => a.match.start - b.match.start)
    .map(({ clause, match }) => ({ clause, match, quote: quoteRange(st, text, clause, match) }));
}

function overlaps(a: Range, b: Range): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Implied conflicts in a request: for every rule whose wanted feature and ruling-out clause both appear (and no answer
 * is already given), one Unclear tension quoting both. Wanted clauses must be plain requests (not negated, tentative,
 * a question, context or for a later phase); ruling-out clauses must not be a question, tentative or about the past.
 */
export function dependencyTensions(text: string, st: Structure, roles: Preliminary[], contexts: ClauseContext[], findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  const taken: [Range, Range][] = [];
  const existing = findings.filter((f) => !f.dismissed && (f.kind === 'conflict' || f.kind === 'tension') && f.spans.length >= 2);
  for (const rule of DEPENDENCIES) {
    if (ruleAnswered(rule, text)) continue;
    const wants = hits(st, text, rule.want).filter((h) => {
      const role = roleAt(roles, h.match.start);
      // A required observation period *after launch* is a timing anchor for the report.
      // Restrict this exception to explicit requests with no hedge or alternative.
      const duration = rule.id === 'collection-window'
        && /^\s*(?:please\s+)?(?:(?:we|i)\s+(?:need|require)|(?:base|build)\s+(?:the|our)\s+(?:report|findings|analysis)\s+on|collect)\s*$/i.test(text.slice(h.clause.start, h.match.start))
        && /^\s*[.!]?\s*$/.test(text.slice(h.match.end, h.clause.end));
      if (role && role.role !== null && !(duration && role.role === 'tentative')) {
        const directQuestion = rule.allowRequestQuestion && role.role === 'question'
          && /^\s*(?:can|could|would)\s+(?:you|we|it|the\s+\w+)\b/i.test(text.slice(h.clause.start, h.clause.end));
        // 'Without a scale, measure ...' contains a constraint and an explicit positive request.
        const imperative = role.role === 'exclusion'
          && /\bwithout\s+[^,;.!?]+,\s*(?:please\s+)?(?:measure|calculate|compute|estimate)\b/i.test(text.slice(h.clause.start, h.match.start));
        if (!directQuestion && !imperative) return false;
      }
      if (isReference(text, h.clause, h.match)) return false;
      if (rule.wantVeto && rule.wantVeto.test(text.slice(h.clause.start, h.clause.end))) return false;
      const ctx = contextAt(st, contexts, h.match.start);
      if (ctx && ((!duration && ctx.phaseCue === 'later') || ctx.phaseCue === 'historical')) return false;
      return !WANT_NEGATED_RE.test(text.slice(h.clause.start, h.match.start));
    });
    if (!wants.length) continue;
    const outs = hits(st, text, rule.rulesOut, rule.strongOut ?? EXPLICIT_OUT_RE).filter((h) => {
      const role = roleAt(roles, h.match.start);
      if (role && (role.role === 'question' || role.role === 'tentative')) return false;
      if (isReference(text, h.clause, h.match)) return false;
      const ctx = contextAt(st, contexts, h.match.start);
      return !(ctx && ctx.phaseCue === 'historical');
    });
    if (!outs.length) continue;
    // The clearest ruling-out clause first: an explicit negation (or the rule's own strong wording), then reading order.
    const strong = (h: Hit) => (rule.strongOut ?? EXPLICIT_OUT_RE).test(text.slice(h.match.start, h.match.end));
    outs.sort((a, b) => Number(strong(b)) - Number(strong(a)) || a.match.start - b.match.start);
    let pair: [Hit, Hit] | null = null;
    for (const w of wants) {
      const o = outs.find((x) => !overlaps(x.match, w.match)
        && !(rule.pairVeto && rule.pairVeto(text.slice(w.clause.start, w.clause.end), text.slice(x.clause.start, x.clause.end), text)));
      if (o) { pair = [w, o]; break; }
    }
    if (!pair) continue;
    let [w, o] = pair;
    // Said twice in one sentence ("we are strictly cash on delivery, I don't want any payment gateway"): quote both
    // parts, so the ruling-out side reads in full. Only contiguous text, never the wanted clause.
    const sent = rangeAt(st.sentences, o.match.start);
    if (sent && !overlaps(w.quote, o.quote)) {
      for (const x of outs) {
        if (x === o || x.match.start < sent.start || x.match.start >= sent.end) continue;
        const u = { start: Math.min(o.quote.start, x.quote.start), end: Math.max(o.quote.end, x.quote.end) };
        if (u.end - u.start <= 220 && !overlaps(u, w.quote)) o = { ...o, quote: u };
      }
    }
    // Same clause: quote the two matches themselves so the quotes do not overlap.
    if (overlaps(w.quote, o.quote)) {
      w = { ...w, quote: w.match };
      o = { ...o, quote: o.match };
      if (overlaps(w.quote, o.quote)) continue;
    }
    if (taken.some(([a, b]) => overlaps(a, w.quote) && overlaps(b, o.quote))) continue;
    if (existing.some((f) => f.spans.some((s) => overlaps(s, w.quote)) && f.spans.some((s) => overlaps(s, o.quote)))) continue;
    taken.push([w.quote, o.quote]);
    const spans = [w.quote, o.quote].map((r) => ({ doc: 'request' as const, start: r.start, end: r.end, text: text.slice(r.start, r.end) }));
    out.push({
      id: `${rule.decision}-tension-${w.quote.start}-${rule.id}`,
      decision: rule.decision,
      kind: 'tension',
      label: 'unclear',
      value: rule.title,
      spans,
      reason: `This needs ${rule.needs}, but another part of the request rules that out.`,
      source: 'rules',
      dependency: rule.id,
      relation: { subject: rule.title, polarity: 'unclear', phase: 'current', ambiguous: true },
    });
  }
  return out;
}

/** The question for a dependency tension, or undefined for any other finding. */
export function dependencyQuestion(f: Finding, quotes: string[]): string | undefined {
  if (f.kind !== 'tension' || !f.dependency || quotes.length < 2) return undefined;
  const rule = DEPENDENCIES.find((r) => r.id === f.dependency);
  return rule?.ask(quotes[0]!, quotes[1]!);
}
