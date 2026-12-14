/**
 * Turns a request into findings. Every finding carries exact spans of the
 * original text; nothing here invents a value the text does not state.
 */
import * as chrono from 'chrono-node';
import type {
  ClauseContext, ClauseReading, DecisionKey, Finding, FindingKind, FindingRelation, Label, MilestoneRole, MonetaryRole, ScopePhase, SourceSpan,
} from './types';
import {
  ADOPTED_RE, ALREADY_OR_NO_HAVE_RE, ATTRIBUTED_ALL_RE, ATTRIBUTED_RE, THIRD_PARTY_RE, BARE_BUDGET_RE, BUDGET_CUE_RE, CURRENT_STATE_RE, DATE_SUBJECT_RE,
  REQUEST_VERB_RE, DEADLINE_CUE_RE, DEFER_RE, HEDGE_RE, PRICE_CONTEXT_RE, HOSTING_OWNER_RE, HOSTING_RE,
  ITEM_PATTERNS, MONEY_RE, WORD_MONEY_RE, SUGGEST_VERB, TRAILING_DOUBT_RE, NEGATION_COLON_POST_RE, NEGATION_POST_RE, NEGATION_PRE_RE, OPTIONS_CUE_RE,
  PAGE_COUNT_RE, PAGE_NAMES, PAGE_RANGE_RE, PAST_OR_COMPETITOR_RE, POLITE_REQUEST_Q_RE, REMOVAL_RE,
  REVISION_CUE_RE, SPEED_CONTEXT_RE, STATEMENT_PATTERNS, VAGUE_TERMS, toNumber,
} from './lexicon';
import { buildScopeIndex, excludedSectionLines, findCues, hasRealHedge, isExcludedSection, isLaterTrap, scopedPieces, scopeFor, type ScopeIndex } from './scope';
import { overlapsAny, phraseAround, rangeAt, segment, trimRange, type Range, type Structure } from './segment';
import { buildClauseContexts, finalRoles, interpret, isHandoff, preliminaryRoles, type Candidate } from './interpret';
import { dependencyTensions } from './dependencies';
import { listItemCandidates } from './list-items';
import { currencyOf, isRejectedScalar, REJECT_VALUE_RE } from './scalar';

function subClauseAt(text: string, clause: Range, start: number, end: number): string {
  const seg = text.slice(clause.start, clause.end);
  const relStart = start - clause.start;
  const relEnd = end - clause.start;
  let lo = 0;
  let hi = seg.length;
  for (const m of seg.matchAll(/[,.;!\n،؛](?=\s|$)|\b(?:but|however)\b/gi)) {
    const cut = m.index + m[0].length;
    if (cut <= relStart) lo = cut;
    else if (m.index >= relEnd && m.index < hi) { hi = m.index; break; }
  }
  return seg.slice(lo, hi);
}

const ACCEPTANCE_RE = new RegExp(STATEMENT_PATTERNS.find((p) => p.decision === 'acceptance')!.re.source, 'i');
const HEDGE_ONE = new RegExp(HEDGE_RE.source, 'i');
const DOUBLE_NEG_BEFORE_RE = /\b(?:cannot|can'?t|won'?t|will not|must not|mustn'?t|don'?t|do not|never|shouldn'?t|should not)\b(?:\s+[\w'-]+){0,3}\s*$/i;
const DOUBLE_NEG_TRIGGER_RE = /^(?:without|skip(?:ping)?|omit(?:ting)?|exclud(?:e|ing)|avoid(?:ing)?|leave out)$/i;
/** Reason for a hedged finding: another person's suggestion reads differently from the client's own "maybe". */
function hedgeReason(hedgeText: string, fallback: string): string {
  return ATTRIBUTED_RE.test(hedgeText) || THIRD_PARTY_RE.test(hedgeText) ? 'Suggested by someone else; the client has not agreed to it yet.' : fallback;
}

/**
 * Someone else's view, read once for the whole engine: the clause opens with another person and a reporting
 * verb before the item ("The board says we should add a blog"). A reported idea stays open unless the client
 * adopts it in the same sentence. A wish ("my partner wants X") is open when it comes from an outsider, or when
 * the sentence also doubts it ("… but nothing is decided"); "The board wants a fee page" is the client's
 * organisation asking, so it stands.
 */
/**
 * "Live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which":
 * a sentence that names two or more calendar dates for the launch and says the client does not know which is right.
 * Every date in it is a candidate for the deadline, so an event-style lead ("the launch event is on") must not hide
 * one of them; the dates then meet in the ordinary conflict check. One date, or no doubt, reads as before.
 */
const WHICH_DOUBT_RE = /\b(?:(?:not\s+(?:so\s+|really\s+|quite\s+)?(?:sure|certain)|unsure|undecided|confused|(?:do\s+not|don['’]?t)\s+know|(?:can['’]?t|cannot)\s+(?:decide|tell))\s*(?:about\s+(?:the\s+)?)?(?:which|what|when)?\s*(?:one|ones|date|dates|day|is|are|of\b|to\s+pick|[.,!?;)]|$)|which\s+(?:one|date)\s+(?:is|it\s+is)\s+(?:right|correct|real|true)|either\s+(?:one|date|could|may|might|of\s+(?:them|these|the\s+(?:two|dates)))|one\s+of\s+(?:these|the)\s+(?:two\s+)?dates)/i;
const DATE_CHOICE_LAUNCH_RE = /\b(?:live|launch(?:ed|ing)?|go[- ]?live|deadline|ready|deliver(?:y|ed)?|release|open(?:ing)?|up\s+and\s+running)\b/i;

function isDoubtedDateChoice(st: Structure, at: number): boolean {
  const i = st.sentences.findIndex((s) => at >= s.start && at < s.end);
  if (i < 0) return false;
  const textOf = (k: number) => (st.sentences[k] ? st.text.slice(st.sentences[k]!.start, st.sentences[k]!.end) : '');
  const own = textOf(i);
  const next = textOf(i + 1);
  // The doubt sits in the sentence with the dates, or in the next one when that one says "which one"/"either".
  const doubted = WHICH_DOUBT_RE.test(own) || (/\b(?:which|either)\b/i.test(next) && WHICH_DOUBT_RE.test(next));
  if (!doubted) return false;
  const window = [textOf(i - 1), own, next];
  if (!window.some((t) => DATE_CHOICE_LAUNCH_RE.test(t))) return false;
  const days = new Set<string>();
  for (const t of window) {
    for (const d of chrono.en.GB.parse(t, new Date(2026, 0, 1), { forwardDate: true })) {
      if (d.start.isCertain('day') && d.start.isCertain('month')) days.add(`${d.start.get('month')}-${d.start.get('day')}`);
    }
  }
  return days.size >= 2;
}

function thirdPartyLead(st: Structure, clause: Range, c: Candidate): Range | null {
  // "The board says | we should add a blog": the reporting clause can be split off just before the item's.
  const sentenceOf = st.sentences.find((s) => s.start <= clause.start && s.end >= clause.end);
  const prev = sentenceOf ? st.clauses.filter((x) => x.end <= clause.start && x.start >= sentenceOf.start).pop() : undefined;
  let from = clause;
  let m = THIRD_PARTY_RE.exec(st.text.slice(clause.start, clause.end));
  if (!m && prev) {
    const pm = THIRD_PARTY_RE.exec(st.text.slice(prev.start, prev.end));
    if (pm && /^\s*(?:that\s*)?[,:]?\s*$/.test(st.text.slice(prev.start + pm.index + pm[0].length, prev.end))) {
      m = pm;
      from = prev;
    }
  }
  if (!m?.groups) return null;
  const end = from.start + m.index + m[0].length;
  if (c.start < end) return null; // the item is the speaker, not what they asked for
  const sentence = st.sentences.find((s) => s.start <= clause.start && s.end >= clause.end) ?? clause;
  const sentenceText = st.text.slice(sentence.start, sentence.end);
  const after = st.text.slice(clause.end, sentence.end);
  if (ADOPTED_RE.test(after)) return null;
  const suggestion = new RegExp(`^${SUGGEST_VERB}$`, 'i').test(m.groups.verb!.replace(/\s+/g, ' '));
  const doubted = /\b(?:not\s+(?:sure|convinced|decided|agreed|approved|keen)|nothing\s+(?:is|has\s+been)\s+decided|no\s+decision|undecided|let'?s\s+see|we'?ll\s+see|on\s+the\s+fence|haven'?t\s+(?:decided|agreed)|has\s+not\s+(?:approved|agreed|decided)|up\s+to\s+you|(?:i|we)\s*(?:'ll|will|shall|need\s+to|have\s+to)\s+(?:confirm|check|decide|discuss|ask|talk)\b(?=[^.]*\b(?:first|later|with|before)\b)|let\s+me\s+(?:check|confirm|ask)|subject\s+to\s+(?:[\w-]+\s+)?approval|pending\s+(?:[\w-]+\s+)?approval|i\s+don'?t\s+care)\b/i.test(sentenceText);
  if (!suggestion && !m.groups.outsider && !doubted) return null;
  // The pattern's own leading whitespace is not part of the quote.
  const start = from.start + m.index + (m[0].length - m[0].trimStart().length);
  return { start, end: Math.max(end, c.start <= clause.start ? end : clause.start) };
}
const TODAY_WORD_RE = /^(?:today|this\s+(?:morning|afternoon|evening)|tonight)$/i;
const NARRATIVE_EVENT_RE =
  /\b(?:arrived|came|reached|landed|received|bought|purchased|ordered|paid|collected|picked\s+up|shipped|dispatched|uploaded|signed|met|spoke|talked|chatted|visited|e-?mailed|messaged|happened|occurred|opened|founded|started|established|created|was\s+built|were\s+built|since|got|had)\b|(?<!\b(?:the|a|an|our|my|this|that|send|deliver|submit|give|share|upload)\s{1,4})\b(?:delivered|sent|shared|finished|completed)\b/i;
const FUTURE_DEADLINE_INTENT_RE =
  /\b(?:will|shall|must|should|needs?\s+to|have\s+to|has\s+to|going\s+to|aim(?:ing)?\s+to|target(?:ing)?|to\s+be\s+(?:live|ready|delivered|finished|completed|launched)|(?:want|need)\s+(?:it|this|that|(?:the|our|my)\s+[\w-]+)\s+(?:live|ready|delivered|finished|completed|launched)|(?:launch|go[- ]?live|live|deadline|due)\s+(?:is\s+)?(?:on|by|before)?)\b/i;
const QUARTER_DEADLINE_RE = /\b(?:(?:end of |early |mid[- ]?|late )?Q[1-4](?:\s+\d{4})?)\b/gi;
/** The verb of another event right before its date: "school reopens", "the board meets on". */
const EVENT_DATE_LEAD_RE = /\b(?:we|i|they)\s+(?:have|'ve\s+got|have\s+got|got)\s+(?:a|an|the|our|my|one)\s+(?:[\w-]+\s+){0,3}?(?:(?:on|at)\s+)?$|\b(?:tender|submission|audit|inspection|exams?|interviews?|visit|demo\s+day|pitch|presentation|meeting|hearing|camp|drive|auction|admissions?|intake|trial|competition|contest|match|tournament|seminar|webinar|workshop|expo|exhibition|fair|ceremony|reception|inauguration)\s+(?:(?:on|at)\s+)?$|\b(?:re)?(?:opens?|starts?|begins?|closes?|ends?|meets?|happens?|takes place|is held|reopens?|resumes?|runs?|falls|go(?:es)?\s+on\s+sale|hits?\s+(?:the\s+)?shelves)\s+(?:on\s+)?$|\b(?:wedding|conference|festival|event|retreat|ceremony|party|concert|exhibition|expo|fair|show|summit|workshop|seminar|webinar|tournament|marathon|celebration|function|reception|anniversary|birthday|inauguration|convocation|graduation|induction|orientation|rathotsava|puja|pooja|mela|utsav)\s+(?:itself\s+)?(?:is|will be|falls|happens|takes place|is held|runs|starts|begins)\s+(?:on\s+)?$/i;
/** Who a rule is for: the public side of the site and the people who run it. */
const PUBLIC_AUDIENCE_RE = /\b(?:visitors?|customers?|users?|guests?|(?:the\s+)?public|buyers?|shoppers?|members?|students?|patients?|parents?|readers?|viewers?|end[\s-]users?)\b/i;
const TEAM_NOUN_RE = /\b(?:staff|admins?|administrators?|owners?|team|employees?|managers?|editors?|moderators?|back[\s-]?office|our\s+(?:team|people|staff))\b/i;
const EVENT_LAUNCH_AMBIGUOUS_RE =
  /\b(?:public\s+(?:showcase|opening|unveiling)|showcase\s+(?:opening|night|event|date)|opening\s+(?:night|day|evening|date|ceremony|reception)|grand\s+opening|exhibition\s+opens?|gallery\s+opens?)\b/i;
const INDIRECT_CEILING_CUE_RE =
  /\b(?:pocket\s+(?:ceiling|cap|limit)|spending\s+(?:cap|ceiling|limit)|ceiling\s+for\s+(?:this|the)\s+(?:build|site|project)|can\s+stretch\s+to)\b/i;
/** Direct deliverable-subject launch date ("Our website opens on 15 May") is NOT an external event. */
const DELIVERABLE_OPEN_LEAD_RE =
  /\b(?:our|my|the|new)\s+(?:[\w-]+\s+){0,2}?(?:web ?site|site|web ?app|mobile\s+app|app|storefront|online\s+(?:store|shop)|e-?commerce\s+(?:store|site)|portal|platform)\s+(?:opens?|goes?\s+live|starts?)\s+(?:on\s+)?$/i;
/** Launch/readiness explicitly tied to an upcoming event ("ready for the board meeting on 22 June", "Launch must precede the summer opening on 2 May"). */
const LAUNCH_RELATIVE_EVENT_RE =
  /\b(?:launch(?:ed|ing)?|go[- ]?live|live|ready|deliver(?:ed|y)?|finish(?:ed)?|complete(?:d)?|done|up)\s+(?:(?:is|are)\s+)?(?:must\s+precede|(?:in\s+time\s+)?for|before|ahead\s+of|prior\s+to)\b|\b(?:launch|deliverable|report|site|website|storefront|app|store|guide|video|film)\s+(?:must|should|has\s+to|needs?\s+to|will)\s+(?:precede|be\s+(?:ready|live|done|finished|delivered|complete))\s+(?:(?:in\s+time\s+)?for|before|ahead\s+of|prior\s+to)\b/i;
/** "by 15th", "before the 3rd": a day of the month without the month. */
const ORDINAL_DAY_DEADLINE_RE =
  /\b(?:by|before|on|until|till)\s+(?:the\s+)?(?<day>[1-9]|[12]\d|3[01])(?:st|nd|rd|th)\b(?!\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)(?!\s+of\s+(?:each|every|the)\s+month\b)(?!\s+(?:floor|time|anniversary|birthday|edition|version|draft|revision|page|phase|sprint|round|screen|step|stage|tab|stop|slide|item|line|row|column|part|section|level|tier|option|choice|try|attempt|pass|call|visit|month|week|year|quarter|day)s?\b)/gi;
/** Known festivals/holidays/occasions (matched case-insensitively so lowercase "before diwali" works). */
const KNOWN_FESTIVAL_ALT =
  '(?:Makar\\s+Sankranti|Sankranti|Diwali|Deepavali|Pongal|Onam|Holi|Navratri|Dussehra|Dasara|Ugadi|Gudi\\s+Padwa|Baisakhi|Vaisakhi|Lohri|Bihu|Rakhi|Raksha\\s+Bandhan|Janmashtami|Ganesh\\s+Chaturthi|Durga\\s+Puja|Karva\\s+Chauth|Chhath|Mahashivratri|Shivratri|Ram\\s+Navami|Akshaya\\s+Tritiya|Akha\\s+Teej|Dhanteras|Bhai\\s+Dooj|Vasant\\s+Panchami|Basant\\s+Panchami|Vishu|Gurpurab|Guru\\s+Nanak\\s+Jayanti|Good\\s+Friday|Vinayaka\\s+Chaturthi|Mahavir\\s+Jayanti|Buddha\\s+Purnima|Guru\\s+Purnima|Hanuman\\s+Jayanti|Varalakshmi\\s+Vratham|Karthigai\\s+Deepam|Eid|Ramadan|Ramzan|Bakrid|Muharram|Christmas|Xmas|Easter|Thanksgiving|Halloween|Hanukkah|Chanukah|Passover|Kwanzaa|Valentine[\'’]?s(?:\\s+Day)?|New\\s+Year(?:[\'’]?s)?(?:\\s+(?:Day|Eve))?|Black\\s+Friday|Cyber\\s+Monday|Boxing\\s+Day|Memorial\\s+Day|Labou?r\\s+Day|Independence\\s+Day|Republic\\s+Day|Mother[\'’]?s\\s+Day|Father[\'’]?s\\s+Day|Lunar\\s+New\\s+Year|Chinese\\s+New\\s+Year|Festive\\s+Season|Holiday\\s+Season)';
/** "Ram Navami is on 6 April", "Diwali is 1 November": the festival's own date. */
const FESTIVAL_DATE_LEAD_RE = new RegExp(`\\b${KNOWN_FESTIVAL_ALT}\\s+(?:itself\\s+)?(?:is|falls|will be|comes|this year is)\\s+(?:on\\s+)?$`, 'i');
const PROPER_OCCASION_ALT = '[A-Z][a-z]{2,}\\s+(?:Day|Eve|Sale|Season|Festival|Week|Puja|Chaturthi|Expo|Fair|Show|Conference|Summit)';
/** Case-insensitive known-festival occasion deadlines ("before diwali", "a Diwali launch", "around Sankranti"). */
const KNOWN_FESTIVAL_DEADLINE_RE = new RegExp(
  `\\b(?:before|by|ahead of|in time for|until|till|around)\\s+(?:the\\s+|our\\s+)?(?<name>${KNOWN_FESTIVAL_ALT})\\b(?!\\s*['’]s\\b)|\\b(?:(?:a|an|the|our|my)\\s+)?(?<launchName>${KNOWN_FESTIVAL_ALT})\\s+(?:launch|release|go[- ]?live|deadline|opening|delivery)\\b`,
  'gi',
);
/** Case-sensitive proper-noun occasion deadlines ("in time for Vishu", "before Tech Expo"). */
const NAMED_OCCASION_DEADLINE_RE = new RegExp(
  `\\b(?:before|by|ahead of|in time for|until|till|around)\\s+(?:the\\s+|our\\s+)?(?<name>${PROPER_OCCASION_ALT})\\b(?!\\s*['’]s\\b)|\\b(?:(?:a|an|the|our|my)\\s+)?(?<launchName>${PROPER_OCCASION_ALT})\\s+(?:launch|release|go[- ]?live|deadline|opening|delivery)\\b|\\b(?:ahead of|in time for)\\s+(?:the\\s+)?(?<genericName>[A-Z][a-z]{2,})\\b(?!\\s*['’]s\\b)`,
  'g',
);
const PASSIVE_BY_BEFORE_RE =
  /\b(?:hosted|built|made|designed|developed|created|written|produced|managed|run|owned|powered|supplied|provided|approved|approval|acceptance|reviewed|signed(?:\s+off)?|tested|maintained|deployed|handled|delivered|sent|shared|uploaded|prepared|filmed|shot|edited|recorded|published|operated|supported|backed|funded|sponsored|led|driven|followed|used|chosen|selected|picked|checked|verified|cleared|accepted|commissioned|authored|drawn|illustrated|translated|voiced|narrated)\s+$/i;
const NOT_AN_OCCASION_RE =
  /^(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Today|Tomorrow|Tonight|Noon|Midnight|Morning|Afternoon|Evening|Night|Midday|Launch|Release|Kickoff|Delivery|Handover|Staging|Beta|Alpha|Production|Draft|Review|Approval|Deadline|Phase|Sprint|Version|Milestone|Start|End|Opening|Closing|Next|This|Mid|Early|Late|The|Then|Now|Email|Phone|WhatsApp|Google|Admin|Client|Owner|Me|Us|Them|Him|Her|Vercel|Netlify|Cloudflare|Shopify|Webflow|WordPress|Framer|Wix|Squarespace|Stripe|Razorpay|PayPal|HubSpot|Calendly|Adobe|Apple|Amazon|Microsoft|Meta|Instagram|Facebook|Tableau|Power|Acme)$/;
const MONEY_RANGE_RE = /(?:-|–|\bto\b|\band\b)/i;
const INSTALLMENT_AFTER_RE = /^\s*(?:upfront|in advance|now|on handover|at handover|on delivery|at delivery|on completion|at completion|on sign-?off|on signing|at signing|upon signing|on approval|on launch|at launch|upon launch|on go[- ]live|at go[- ]live|deposit|at kickoff)\b/i;

const TURNOVER_ROLE_RE =
  /\b(?:turnover|revenue|annual sales|gross sales|net sales|sales volume|valuation|funding|raised|profit|income|arr|mrr|gmv)\b/i;
const INSTALLMENT_ROLE_RE =
  /\b(?:upfront|in advance|on handover|at handover|on delivery|at delivery|on completion|at completion|on sign-?off|on signing|at signing|upon (?:delivery|completion|handover|signing|launch)|on launch|at launch|on go[- ]live|at go[- ]live|half on signing|payable as|paid as|split as|installments?|instalments?|deposit|milestone|retainer|payment terms)\b/i;
const OPERATING_COST_ROLE_RE =
  /\b(?:each|apiece|a piece|per (?:ticket|item|unit|person|head|night|plate|kg|piece|class|session|seat|guest|booking|order|consultation|delivery|registration|appointment|lead|patient|student|transaction|day|week|month|year|user|hour|hr)|tickets?|admission|entry fee|entrance|priced at|prices? (?:is|are|at|of|from|start)|sells? (?:for|at)|selling|mrp|menu|products? (?:cost|at|from|range)|costs? (?=₹|rs|inr|\$|€|£)|rent|lease|salar(?:y|ies)|wages?|emi|loan|electricity|payroll|expenses?|inventory|retail[- ]value|stock\s+value|asset\s+value|insurance|permits?|damage\s+protection|protection\s+(?:plan|add-?on)|add-?on|retainer|ad spend|advertising|marketing spend|monthly spend|annual spend|operating costs?|overhead|(?:a|per) (?:day|week|month|year)|daily|weekly|monthly|yearly|annually|free (?:shipping|delivery)|minimum order|min\.? order|orders? (?:over|above|under|below)|discount|coupon|voucher|cashback|(?:hosting|server|domain|ssl|maintenance|plugin|subscription|plan|tool|licen[cs]e)s?\s+(?:costs?|is|are|fees?|charges?|at|starts?)|\/\s*(?:day|week|wk|month|mo|year|yr|hour|hr|user|seat|booking|order|transaction))\b/i;
const RATE_AFTER_MONEY_RE =
  /^\s*(?:\/\s*|per\s+|an?\s+)(?:day|week|wk|month|mo|year|yr|hour|hr|night|user|seat|person|guest|booking|order|consultation|delivery|registration|appointment|lead|patient|student|transaction|unit|item|ticket|sku|copy|copies|print|piece|head|plate|class|session|visit|page|tile|slide|post|poster|image|illustration|photo|video|clip|design|reel|word|minute|(?:printed\s+)?card|episodes?|eps?|lessons?|chapters?|modules?|songs?|tracks?|articles?|blogs?|newsletters?|issues?|products?(?:\s+pages?)?|listings?|banners?|flyers?|thumbnails?|stor(?:y|ies)|carousels?|pops?)\b|^\s*(?:hourly|daily|weekly|monthly|yearly|annually|nightly)\b/i;
/**
 * A cap on one cost line of the work, not on the whole project ("Printing is capped at ₹10,000",
 * "Our printing budget is capped at $400"). The first word names the line; a bare budget, total,
 * cost or "it" is the project itself and stays out.
 */
const COMPONENT_CAP_RE =
  /\b(?!(?:the|our|my|a|an|this|that|it|its|total|overall|whole|entire|project|budget|cost|costs|price|fee|fees|quote|amount|spend|spending|everything|work|job)\b)[a-z][\w-]*(?:\s+(?:costs?|spend(?:ing)?|budget|charges?|fees?))?\s+(?:is|are|will\s+be|must\s+be|should\s+be)\s+(?:capped|limited|restricted)\s+(?:at|to)\b/i;
/** A fee the client charges its own customers ("Consultation fee is ₹500"), not what this project costs. */
const SERVICE_FEE_RE =
  /\b(?:consult(?:ation)?|registration|entry|entrance|joining|admission|membership|course|class(?:es)?|tuition|delivery|service|booking|cancellation|late|session|appointment|visit|ticket|cover|subscription|monthly|annual)\s+(?:fees?|charges?|rates?|prices?|costs?)\b/i;
/** A figure about another job or another time ("The previous agency quoted ₹90,000", "Last year the event cost ₹5 lakh"). */
const OTHER_PRICE_RE =
  /\b(?:(?:my|our|his|her|their|a|one|the|some)\s+(?:[\w-]+\s+)?(?:friend|cousin|brother|sister|uncle|aunt|aunty|neighbou?r|relative|colleague|competitor|competition|rival|bhai)s?(?:\s+(?:also|just|recently))?\s+(?:paid|pays|spent|spends|invested|got\s+(?:one|it|theirs|his|hers|a\s+[\w-]+)\s+(?:made|done|built|designed)|was\s+charged|were\s+charged)|(?:they|he|she)\s+(?:paid|spent)|(?:neighbou?ring|nearby|other)\s+(?:[\w-]+\s+){0,2}?(?:panchayat|school|clinic|shop|hospital|hotel|college|branch|trust|society|company|business)\s+(?:paid|spent|invested)|competitor\s+ne|ne\s+[^.;\n]{0,20}?mein\s+banwaya|(?:previous|last|earlier|old|other|another|former)\s+(?:agency|vendor|developer|designer|freelancer|editor|studio|company|firm|contractor|team|guy|person|quote|quotation|trailer|site|website|app|video|project|event|festival|edition|campaign)|last\s+(?:time|year|season|month)|(?:quoted|charged|billed|asked\s+for)\b[^.;\n]{0,40}?\b(?:which|that)\s+(?:we|i)\s+(?:declined|rejected|refused|turned\s+down)|cost\s+(?:me|us)\b|cost\b[^.;\n]{0,20}?\bto\s+(?:run|conduct|organi[sz]e|host|hold|stage|produce|make|build))\b/i;

const CONTRACT_PAYMENT_RE =
  /\b(?:half\s+on\s+signing|on\s+signing|upon\s+signing|in\s+advance|upfront|on\s+handover|on\s+delivery|on\s+completion|on\s+sign-?off|upon\s+submission|service\s+report|payment\s+(?:shall|will)\s+be\s+made|quarterly|net\s*\d+|milestone\s+payments?|advance\s+payments?|final\s+payments?|partial\s+payments?|payment\s+(?:terms|schedule|split)|retainer|invoice\s+payments?)\b/i;
const CONTRACT_PAYMENT_LABEL_RE =
  /^(?:payment|payment terms|payment schedule|payment split|billing|invoicing|invoice|deposit|advance|installment|instalment|terms)$/i;
const USER_PAYMENT_EVIDENCE_RE =
  /\b(?:online\s+payments?|pay\s+online|checkout|payment\s+gateway|card\s+payments?|upi\s+payments?|stripe|razorpay|paypal|paytm|customers?\s+pay|users?\s+pay|buyers?\s+pay|members?\s+pay|guests?\s+pay|shoppers?\s+pay|visitors?\s+pay|students?\s+pay|patients?\s+pay|accept(?:ing)?\s+(?:online\s+)?payments?|collect(?:ing)?\s+(?:online\s+)?payments?|take\s+(?:online\s+)?payments?|process(?:ing)?\s+payments?|payments?\s+(?:via|through|with|by|in|on)\s+(?:card|upi|stripe|razorpay|paypal|paytm|app|site|website|portal|store|checkout)|(?<!\b(?:don't|dont|do\s{1,4}not|never|not)\s{1,4})(?:need|want|include|add|support|enable|with)\s+(?:[\w-]+\s+){0,2}payments?\b)/i;

const LAUNCH_MILESTONE_RE =
  /\b(?:launch(?:ed|ing)?|live|go[- ]live|deadline|deliver(?:ed|y)?|handover|up\s+by|ready|finish(?:ed)?|complete(?:d)?|(?:need|want|require)\s+(?:it|this|(?:a|an|the|our|my)\s+(?:[\w-]+\s+){0,2}?(?:site|website|storefront|app|store|deck|film|video|explainer|brochure|workbook|logo|report|page|poster|flyer|menu|banner|cards?|dashboard|sheet|spreadsheet|timetable|forms?|guide|template|packaging|portal|pilot))|(?:need|needed|want|wanted|require|required)\s+(?:by|before|latest\s+by|in\s+time\s+for)|target(?:ing)?|aim(?:ing)?\s+(?:for|to)|timeline|turnaround)\b/i;
const PRONOUN_DUE_RE =
  /^(?:they|these|those|it|this)\s+(?:are|is|will be|should be|must be)\s+(?:due|ready|expected|delivered|sent|shared|supplied)\b/i;
const ANAPHORIC_CHALLENGE_RE =
  /^(?:(?:actually|no|nope|wait|sorry)[,\s]+)?(?:that|this|those)\s+(?:is|was|were|are)\s+(?:not\s+(?:for|in)\s+this\s+(?:release|version|phase|scope)|out\s+of\s+scope|for\s+(?:the\s+)?(?:old|previous|legacy|other|next|later)\b)/i;


/** A bracketed aside with its own subject ("(our team edits later)", "(we will update it later)"). */
export const ASIDE_RE = /\((?:our|my|the|we|i|they|he|she)\b[^()\n]{2,60}\)/gi;

/** Decisions whose items can be excluded by a negation ("no login", "do not launch on 15 March"). */
const EXCLUDABLE = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'platform', 'deadline']);

export interface ExtractResult {
  findings: Finding[];
  speakers: SourceSpan[];
  /** Every clause with what it is doing (request, exclusion, tentative, context, question, unresolved). */
  clauses: ClauseReading[];
  /** Single-parser per-clause context shared across rules and optional on-device AI. */
  clauseContexts: ClauseContext[];
}

export function extract(request: string, now: Date = new Date()): ExtractResult {
  const st = segment(request);
  const speakers: SourceSpan[] = st.speakers.map((r) => span(request, r));
  if (!request.trim()) return { findings: [], speakers, clauses: [], clauseContexts: [] };

  // Decide what each clause is doing before trusting familiar nouns, and build single-parser ClauseContext.
  const pre = preliminaryRoles(st);
  let clauseContexts = buildClauseContexts(st, pre);

  let cands = collect(st, now, clauseContexts);
  cands = cands.filter((c) => !overlapsAny(st.speakers, c.start, c.end));
  clauseContexts = buildClauseContexts(st, pre, cands);
  const reading = interpret(st, pre, cands, clauseContexts);
  cands = [...cands.filter((c) => !reading.drop.has(c)), ...reading.add];
  cands = resolveOverlaps(cands);
  // Listed requirements no lexicon entry knows ("must have: donate button, 80G receipt email"): ordinary items from here on.
  cands = [...cands, ...listItemCandidates(request, st, cands)];
  clauseContexts = buildClauseContexts(st, pre, cands);

  // "Layout in Canva please (our team edits later)": an aside with its own subject says when they edit, not that
  // the layout is deferred, so a hedge inside it does not hedge the clause around it.
  const asides = [...request.matchAll(ASIDE_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const hedges = [...matches(request, HEDGE_RE), ...matches(request, ATTRIBUTED_ALL_RE)]
    .filter((h) => !asides.some((a) => h.start >= a.start && h.end <= a.end))
    .filter((h) => !isLaterTrap(request, h.start, h.end))
    .sort((a, b) => a.start - b.start);
  const negPre = matches(request, NEGATION_PRE_RE);
  for (const cl of st.clauses) {
    const t = trimRange(request, cl);
    const m = /^not\s+(?:a|an)\b/i.exec(request.slice(t.start, t.end));
    if (m) negPre.push({ start: t.start, end: t.start + m[0].length });
  }
  const negPost = matches(request, NEGATION_POST_RE);
  const negColonPost = matches(request, NEGATION_COLON_POST_RE);

  const scopeIdx = buildScopeIndex(st);
  const laterPieces = scopedPieces(scopeIdx, st).filter((p) => p.side === 'later');
  const findings: Finding[] = [];
  const itemFindings: { f: Finding; c: Candidate; clause: Range }[] = [];

  // The quote for a scoped item reaches its cue only when no other item sits between them, so a list
  // ("a shop, a blog and a chatbot in phase 2") keeps one finding per item instead of one swallowing the rest.
  const cueSpan = (cue: { start: number; end: number } | null, c: { start: number; end: number }) => {
    if (!cue) return { start: c.start, end: c.end };
    const lo = Math.min(cue.start, c.start);
    const hi = Math.max(cue.end, c.end);
    const clauseOf = rangeAt(st.clauses, c.start);
    if (!clauseOf || cue.start < clauseOf.start || cue.end > clauseOf.end) return { start: c.start, end: c.end };
    const other = cands.some((o) => o !== c && o.kind === 'item' && SCOPED_KEYS.has(o.decision) && o.start >= lo && o.end <= hi);
    return other ? { start: c.start, end: c.end } : union(cue, c);
  };
  for (const c of cands) {
    const clauseIdx = st.clauses.findIndex((cl) => c.start >= cl.start && c.start < cl.end);
    const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
    const candPhase: ScopePhase = clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current';
    const candRanges = (): Range[] => [{ start: c.start, end: c.end }, ...(c.extraSpans ?? [])];

    if (c.kind === 'review') {
      findings.push(tag(make(request, c.decision, 'review', 'unclear', c.value, candRanges(), c.reason ?? 'Needs your review.'), c));
      continue;
    }
    const clause = rangeAt(st.clauses, c.start) ?? { start: 0, end: request.length };
    const sentence = rangeAt(st.sentences, c.start) ?? clause;
    const phrase = phraseAround(st, clause, c.start, c.end);
    const clauseText = request.slice(clause.start, clause.end);
    const sentenceText = request.slice(sentence.start, sentence.end);
    const endPunct = request.slice(sentence.end, Math.min(request.length, sentence.end + 2));
    const isQuestion = (endPunct.includes('?') || (clauseIdx >= 0 && pre[clauseIdx]?.role === 'question')) && !POLITE_REQUEST_Q_RE.test(sentenceText);
    const describesToday = CURRENT_STATE_RE.test(clauseText) && !REQUEST_VERB_RE.test(clauseText);

    if (c.kind === 'statement' && c.decision === 'exclusions') {
      findings.push({
        ...tag(make(request, 'exclusions', 'exclusion', c.label ?? 'confirmed', c.value, candRanges(), c.reason ?? 'The client explicitly does not want this.'), c),
        isExclusion: true,
      });
      continue;
    }

    if (describesToday && c.kind === 'vague') continue; // "Right now everything happens on WhatsApp"
    if (c.kind === 'vague') {
      findings.push(make(request, c.decision, 'vague', 'unclear', c.value, [{ start: c.start, end: c.end }], c.reason ?? 'Vague wording.'));
      continue;
    }

    // A clause right after it in the same sentence that only doubts it ("..., I am not sure about it") hedges it too.
    const hedge = hedgeFor(st, clause, phrase, c, hedges, c.kind === 'statement') ?? trailingDoubt(st, clause) ?? (c.decision !== 'exclusions' ? thirdPartyLead(st, clause, c) : null)
      ?? trailingHedge(request, clause, c, hedges, cands) ?? lineHedge(request, sentence) ?? conditionDoubt(st, clause, sentence);
    // A client who wrote "Login — No" should see the answer in the source highlight too.
    const labelDenial = EXCLUDABLE.has(c.decision) && negColonPost.find(n =>
      n.start >= c.end && n.end <= clause.end && /^[\s*_)]*$/.test(request.slice(c.end, n.start)));
    const negated = labelDenial || (c.kind === 'date' && isRejectedScalar(request, c.start)) ||
      (EXCLUDABLE.has(c.decision) && (isExcludedSection(scopeIdx, c.start) || isNegated(request, clause, phrase, c, negPre, negPost)));

    if (negated) {
      // "not building a WordPress site" / "no Wix site": excluding a platform-qualified site excludes the platform, not having a website at all.
      if (c.decision === 'deliverable' && c.value === 'Website'
        && /\b(?:word ?press|wix|webflow|squarespace|shopify|framer|ghost|joomla|drupal)\s+$/i.test(request.slice(clause.start, c.start))) {
        continue;
      }
      // "Login: No?" asks for a decision. Keep the punctuation in the quoted evidence.
      const question = labelDenial && /^[ \t*_]*[?？]/.exec(request.slice(labelDenial.end));
      const uncertain = hedge || question;
      const canNegMatch =
        !labelDenial && !isExcludedSection(scopeIdx, c.start) && EXCLUDABLE.has(c.decision)
          ? negPre
              .filter(
                (n) =>
                  n.start >= clause.start &&
                  n.end <= c.start &&
                  /^(?:cannot|can['’]?t|can\s+not)$/i.test(request.slice(n.start, n.end).trim()),
              )
              .find((n) => !cands.some((o) => o !== c && o.kind !== 'vague' && o.start >= n.end && o.end <= c.start))
          : undefined;
      const evidence = {
        start: canNegMatch ? canNegMatch.start : c.start,
        end: labelDenial ? labelDenial.end + (question ? question[0].length : 0) : c.end,
      };
      const sp = [hedge ? union(hedge, evidence) : evidence];
      findings.push({
        ...make(request, 'exclusions', 'exclusion', uncertain ? 'unclear' : 'confirmed', c.value, sp,
          uncertain ? 'An exclusion stated tentatively.' : 'The client explicitly does not want this.'),
        isExclusion: true,
        relation: {
          ...(clauseCtx?.speakerName ? { actor: clauseCtx.speakerName } : {}),
          subject: c.value,
          polarity: 'exclude',
          phase: candPhase,
          ...(c.relation?.milestoneRole ? { milestoneRole: c.relation.milestoneRole } : {}),
          ...(uncertain ? { ambiguous: true } : {}),
        },
      });
      continue;
    }

    if (describesToday && c.kind === 'item' && (c.decision === 'features' || c.decision === 'integrations' || c.decision === 'platform')) {
      const f = make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }], 'Described as how things work today, not asked for.');
      f.relation = { subject: c.value, polarity: 'unclear', phase: 'historical', ambiguous: true };
      findings.push(f);
      continue;
    }

    // Explicit removal directives ("Please remove the blog") are exclusions, never additions.
    if (c.kind === 'item' && EXCLUDABLE.has(c.decision) && c.decision !== 'deadline') {
      const lead = request.slice(clause.start, c.start);
      // "Drop the blog from the website": the website is where it is removed from, not removed itself.
      // "Drop Ghost entirely and build this on Framer": positive transition after "and" starts a new request.
      const remMatch = REMOVAL_RE.exec(lead);
      const afterRemoval = remMatch ? lead.slice(remMatch.index + remMatch[0].length) : '';
      const switchedToPositive = /\b(?:and|then)\s+(?:build|use|switch\s+to|move\s+to|go\s+with|make|create|keep|add|include|replace(?:\s+\w+)?\s+with)\b/i.test(afterRemoval);
      if (remMatch && /\bfrom\s+(?:the\s+|our\s+|my\s+|this\s+)?(?:current\s+|existing\s+|old\s+)?$/i.test(lead)) continue;
      if (remMatch && !DOUBLE_NEG_BEFORE_RE.test(lead.slice(0, remMatch.index)) && !switchedToPositive && !/\bdrop\s+(?:by|in|us|me|a line)\b/i.test(clauseText)) {
        findings.push({
          ...make(request, 'exclusions', 'exclusion', 'confirmed', c.value, [{ start: c.start, end: c.end }],
            'The client asked to remove this rather than include it.'),
          isExclusion: true,
          relation: {
            ...(clauseCtx?.speakerName ? { actor: clauseCtx.speakerName } : {}),
            subject: c.value,
            polarity: 'exclude',
            phase: candPhase,
          },
        });
        continue;
      }
    }

    // User-facing payment feature gate: contract billing wording ("Payment: half on signing") never confirms Online payments.
    if (c.kind === 'item' && c.decision === 'features' && c.value === 'Online payments') {
      const matchText = request.slice(c.start, c.end);
      const userPay = hasUserPaymentEvidence(clauseText, matchText, clauseCtx?.fieldLabel);
      if (!userPay) continue;
      c.relation = {
        ...(c.relation ?? { polarity: 'include', phase: candPhase }),
        userPaymentEvidence: true,
      };
    }

    // "Shop: later", "Blog: maybe" — an answer after a label colon qualifies the item before it.
    const namedPart = c.kind === 'item' || (c.kind === 'statement' && c.facet === 'requirement' && c.decision === 'features');
    const colonHedge = namedPart && colonAnswerAfter(request, c, clause, COLON_HEDGE_RE);
    if (colonHedge) {
      const deferred = DEFER_RE.test(request.slice(colonHedge.start, colonHedge.end));
      const f = make(request, c.decision, 'hedge', 'unclear', c.value, [union(colonHedge, c)],
        deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : 'Stated tentatively, so it may not be needed at launch.');
      f.relation = { polarity: 'unclear', phase: deferred ? 'later' : 'unknown', ambiguous: true };
      findings.push(f);
      continue;
    }

    if (c.kind === 'statement') {
      if (c.label !== 'unclear' && hedge && !(c.decision === 'budget' && c.facet === 'constraint' && DEFER_RE.test(request.slice(hedge.start, hedge.end)))) {
        const deferred = DEFER_RE.test(request.slice(hedge.start, hedge.end));
        // "Phase 2 we will add a mood tracker and a recipe archive": firm later pieces name each item as a Later entry,
        // so the whole-clause statement gives way to them (spent Gemini sets). A doubted clause stays one question.
        if (deferred && laterPieces.some((p) => p.side === 'later' && !p.hedged && p.start >= clause.start && p.end <= clause.end && p.start < c.end && p.end > c.start)) continue;
        const f = tag(make(request, c.decision, 'hedge', 'unclear', c.value, candRanges(),
          deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : hedgeReason(request.slice(hedge.start, hedge.end), 'Stated tentatively, so confirm before relying on it.')), c);
        f.relation = { ...(f.relation ?? { polarity: 'unclear', phase: deferred ? 'later' : 'unknown' }), polarity: 'unclear', phase: deferred ? 'later' : 'unknown', ambiguous: true };
        findings.push(f);
        continue;
      }
      if (c.label !== 'unclear' && isQuestion) {
        const f = tag(make(request, c.decision, 'hedge', 'unclear', c.value, candRanges(),
          'Asked as a question rather than confirmed.'), c);
        f.relation = { ...(f.relation ?? { polarity: 'unclear', phase: 'unknown' }), polarity: 'unclear', ambiguous: true };
        findings.push(f);
        continue;
      }
      findings.push(tag(make(request, c.decision, 'item', c.label ?? 'confirmed', c.value, candRanges(), c.reason ?? ''), c));
      continue;
    }

    // "Migrate our legacy PHP blog to Astro" / "replacing our legacy Wix site" / "Replace Mailchimp with Brevo":
    // skip confirming the legacy platform or integration being replaced.
    if (c.kind === 'item' && (c.decision === 'platform' || c.decision === 'integrations')
      && /\b(?:migrat(?:e|ing|ion)|mov(?:e|ing)|switch(?:ing)?|port(?:ing)?|re-?build(?:ing)?|replac(?:e|ing)|retir(?:e|ing)|off|instead\s+of|rather\s+than)\b/i.test(clauseText)) {
      const beforeTarget = request.slice(clause.start, c.start);
      const afterTarget = request.slice(c.end, clause.end);
      if (
        (/\b(?:legacy|old|existing|current|previous|from(?:\s+(?:our|my|the))?(?:\s+(?:old|legacy|existing|current))?)\s+$/i.test(beforeTarget)
          && (/\b(?:to|with|into)\b/i.test(afterTarget) || /\breplac(?:e|ing)\s+(?:our|my|the)\s+(?:legacy|old|existing|current|previous)\s+$/i.test(beforeTarget)))
        || (/\b(?:replac(?:e|ing)|migrat(?:e|ing|ion)\s+(?:from|off)|mov(?:e|ing)(?:\s+away)?\s+from|switch(?:ing)?\s+(?:from|off)|port(?:ing)?(?:\s+from)?|retir(?:e|ing)|dropping|off)\s+(?:(?:our|my|the|an?)\s+)?(?:(?:old|legacy|existing|current|previous)\s+)?$/i.test(beforeTarget)
          && /^\s+(?:to|with|into|over\s+to)\b/i.test(afterTarget))
        || /\b(?:instead\s+of|rather\s+than)\s+(?:using\s+|keeping\s+)?(?:(?:our|my|the)\s+)?(?:(?:old|legacy|existing|current|previous)\s+)?$/i.test(beforeTarget)
      ) {
        continue;
      }
    }

    // "Connect to our existing Shopify store": an integration with something they own, not a new build.
    if (c.kind === 'item' && (c.decision === 'deliverable' || c.decision === 'features')
      && INTEGRATE_VERB_RE.test(clauseText)
      && /\b(?:our|my|existing|current)\s+(?:\w+\s+)?$/i.test(request.slice(clause.start, c.start))) continue;

    if (c.kind === 'pagerange') {
      findings.push(make(request, 'pages', 'alternative', 'unclear', c.value, [hedge ? union(hedge, c) : { start: c.start, end: c.end }],
        'A range or choice of page counts, not one number.'));
      continue;
    }

    // Current-possession or past/competitor references ("We don't have a website yet", "Our old site had a blog")
    if (c.kind === 'item' && c.value !== 'Website redesign') {
      const phraseLead = request.slice(phrase.start, c.start);
      const pastRedesign = /\b(?:was|were)\s+(?:last\s+)?(?:re-?designed|re-?built|revamped|updated)\b/i.test(clauseText);
      const hasRedesign = !pastRedesign && /\b(?:re-?design|revamp|re-?buil[dt]|redo|upgrade|updat(?:e|ing)|refresh(?:ing)?)\b/i.test(clauseText);
      if (!hasRedesign && ALREADY_OR_NO_HAVE_RE.test(phraseLead)) {
        const f = make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Described as current status rather than a new item to build.');
        f.relation = { subject: c.value, polarity: 'unclear', phase: 'historical', ambiguous: true };
        findings.push(f);
        continue;
      }
      if (!hasRedesign && PAST_OR_COMPETITOR_RE.test(clauseText) && !REQUEST_VERB_RE.test(clauseText)
        && !(c.decision === 'integrations' && INTEGRATE_VERB_RE.test(clauseText))) {
        const f = make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Mentioned as past or competitor context, not requested.');
        f.relation = { subject: c.value, polarity: 'unclear', phase: 'historical', ambiguous: true };
        findings.push(f);
        continue;
      }
    }

    // "Once we get funding we will build a native Android routing app": a platform named only for a later app is
    // not the launch platform; the later piece keeps the whole item (spent Gemini set g2-L).
    if (c.kind === 'item' && c.decision === 'platform') {
      const v = scopeFor(scopeIdx, st, c.start, c.end, {});
      if (v && v.side === 'later' && !v.hedged && !v.past) continue;
    }

    // Round 3: the client's own scope words. A firm "phase 2" / "after launch" / heading makes a confirmed item
    // that is kept out of the launch scope; doubt about the item itself ("maybe later") stays a question.
    if (c.kind === 'item' && SCOPED_KEYS.has(c.decision)) {
      const v = scopeFor(scopeIdx, st, c.start, c.end, { decision: c.decision });
      if (v && v.past) {
        const f = make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Described as something that already happened, not asked for now.');
        f.relation = { subject: c.value, polarity: 'unclear', phase: 'historical', ambiguous: true };
        findings.push(f);
        continue;
      }
      if (v && (v.side === 'tentative' || (v.side === 'later' && (v.hedged || isQuestion)))) {
        let sp = cueSpan(v.cue, c);
        if (hedge) sp = union(sp, hedge);
        const f = make(request, c.decision, 'hedge', 'unclear', c.value, [sp],
          v.side === 'tentative' ? 'Listed under a tentative heading, so confirm whether it is needed.' : 'Mentioned for later but stated tentatively: ask whether it belongs in the launch or later.');
        f.relation = { subject: c.value, polarity: 'unclear', phase: 'unknown', ambiguous: true };
        findings.push(f);
        continue;
      }
      if (v && v.side === 'later') {
        const sp = cueSpan(v.cue, c);
        const f = tag(make(request, c.decision, 'item', c.label ?? 'confirmed', c.value, [sp], 'The client asked for this, but for a later phase, so it is kept out of the launch scope.'), c);
        f.relation = { ...(c.relation ?? {}), ...(clauseCtx?.speakerName ? { actor: clauseCtx.speakerName } : {}), subject: c.value, polarity: 'include', phase: 'later' };
        findings.push(f);
        continue;
      }
    }

    if (hedge && !(c.decision === 'budget' && c.facet === 'constraint' && DEFER_RE.test(request.slice(hedge.start, hedge.end)))) {
      const deferred = DEFER_RE.test(request.slice(hedge.start, hedge.end));
      const f = tag(make(request, c.decision, 'hedge', 'unclear', c.value, [union(hedge, c)],
        deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : hedgeReason(request.slice(hedge.start, hedge.end), c.decision === 'budget' ? 'The amount is approximate, so the exact budget still needs confirming.' : c.decision === 'deadline' ? 'The date is approximate, so the exact deadline still needs confirming.' : 'Stated tentatively, so it may not be needed at launch.')), c);
      f.relation = { ...(f.relation ?? { polarity: 'unclear', phase: deferred ? 'later' : 'unknown' }), polarity: 'unclear', phase: deferred ? 'later' : 'unknown', ambiguous: true };
      findings.push(f);
      continue;
    }

    if (isQuestion && (c.label ?? 'confirmed') === 'confirmed') {
      const f = tag(make(request, c.decision, 'hedge', 'unclear', c.value, [{ start: c.start, end: c.end }],
        'Asked as a question rather than confirmed.'), c);
      f.relation = { ...(f.relation ?? { polarity: 'unclear', phase: 'unknown' }), polarity: 'unclear', ambiguous: true };
      findings.push(f);
      continue;
    }

    const label: Label = c.label ?? 'confirmed';
    if (c.reason === 'The stated payment milestones do not add up to the total budget.') {
      findings.push(tag(make(request, c.decision, 'conflict', 'unclear', c.value, candRanges(), c.reason), c));
      continue;
    }
    const f = tag(make(request, c.decision, 'item', label, c.value, candRanges(), c.reason ?? 'Stated in the request.'), c);
    itemFindings.push({ f, c, clause });
  }

  findings.push(...groupAlternatives(request, st, itemFindings));
  // A temporary exclusion immediately followed by a tentative clause in the same sentence
  // ("We don't need row-level security for now but may need it once...") stays Unclear.
  for (const f of findings) {
    if (f.kind !== 'exclusion' || f.label !== 'confirmed' || !f.spans[0]) continue;
    const cl = rangeAt(st.clauses, f.spans[0].start);
    if (!cl) continue;
    const clText = request.slice(cl.start, cl.end);
    if (!/\b(?:for now|at this stage|at the moment|in v1|initially|right now)\b/i.test(clText)) continue;
    const ci = st.clauses.findIndex((x) => x.start === cl.start && x.end === cl.end);
    const nextCl = ci >= 0 ? st.clauses[ci + 1] : undefined;
    if (!nextCl) continue;
    const sameSentence = st.sentences.some((s) => s.start <= cl.start && nextCl.end <= s.end);
    if (sameSentence && (hasRealHedge(request.slice(nextCl.start, nextCl.end), HEDGE_RE) || ATTRIBUTED_RE.test(request.slice(nextCl.start, nextCl.end)))) {
      f.label = 'unclear';
      f.reason = 'Excluded for now, but mentioned as possible later — confirm launch scope.';
      f.relation = { ...(f.relation ?? { polarity: 'exclude', phase: 'current' }), ambiguous: true };
    }
  }
  let out = resolveAnaphoricChallenges(request, clauseContexts, findings);
  out = applyRetractions(request, st, out);
  out = resolveIncludeExclude(request, st, out);
  out = linkAvailabilityToAssignment(out);
  out = resolveConflicts(request, st, out);
  out = addTensions(request, st, out, cands);
  out = [...out, ...dependencyTensions(request, st, pre, clauseContexts, out)];
  out = [...out, ...synthesizeExcluded(request, scopeIdx, out)];
  out = [...out, ...synthesizeScoped(request, st, scopeIdx, out)];
  out = dedupe(out);
  return { findings: out, speakers, clauses: finalRoles(pre, cands), clauseContexts };
}

/** Carries the clause-level shape (ability, owner, limit, typed relation) from a candidate onto its finding. */
function tag(f: Finding, c: Candidate): Finding {
  if (c.facet) f.facet = c.facet;
  if (c.constraint) f.constraint = c.constraint;
  if (c.relation) f.relation = c.relation;
  return f;
}

/** What an amount in this clause is for. Shared with the on-device AI router so both paths read money the same way. */
export function classifyMonetaryRole(clauseText: string, rawMoney = '', afterMoney = '', fieldLabel?: string): MonetaryRole {
  const labelNorm = fieldLabel?.toLowerCase().trim() ?? '';
  if (labelNorm && /^(?:turnover|revenue|sales|income|profit|valuation|funding|annual turnover|monthly turnover|annual revenue|monthly revenue)$/i.test(labelNorm)) {
    return 'turnover';
  }
  if (labelNorm && /^(?:deposit|advance|installment|instalment|payment|payment terms|payment schedule|payment split|billing|invoicing|invoice)$/i.test(labelNorm)) {
    return 'installment';
  }
  if (labelNorm && /^(?:rent|salary|expenses|operating cost|operating costs|monthly rent|ad spend|monthly spend)$/i.test(labelNorm)) {
    return 'operating_cost';
  }
  const isRate = RATE_AFTER_MONEY_RE.test(afterMoney) || /(?:\/|\bper\s+)\s*(?:day|week|wk|month|mo|year|yr|hour|hr|page)\b/i.test(rawMoney);
  if (isRate) return 'operating_cost';
  // One cost line's cap is part of the total, so it never competes with the project budget (A27 follow-up).
  if (COMPONENT_CAP_RE.test(clauseText)) return 'operating_cost';
  if (INSTALLMENT_AFTER_RE.test(afterMoney)) return 'installment';
  const hasExplicitBudgetPhrase =
    /\b(?:total\s+budget|project\s+budget|our\s+budget|budget\s*(?:is|of|:|cap|range)|(?:sanctioned|allocated|approved|allotted|earmarked)\s+(?:fund|funds|amount|budget|grant|money)|approved\s+(?:a\s+[^,.;]{0,20}?\bfixed\s+fee|[₹$€£]?\s*\d[\d,.]*(?:\s*(?:k|lakhs?|lacs?|crores?))?)\s+for\s+(?:this|the)\s+(?:build|project|site|website|app|work)|hard\s+(?:fixed\s+)?(?:budget\s+)?cap|fixed\s+(?:budget|fee)\s+(?:cap\s+)?for\s+(?:this|the)\s+(?:build|project|site|website|app|work))\b/i.test(clauseText);
  if (OTHER_PRICE_RE.test(clauseText) && !hasExplicitBudgetPhrase) return 'other_price';
  if (SERVICE_FEE_RE.test(clauseText) && !hasExplicitBudgetPhrase) return 'operating_cost';
  if (INSTALLMENT_ROLE_RE.test(clauseText) && !hasExplicitBudgetPhrase) {
    return 'installment';
  }
  if (TURNOVER_ROLE_RE.test(clauseText) && !hasExplicitBudgetPhrase) {
    return 'turnover';
  }
  if ((OPERATING_COST_ROLE_RE.test(clauseText) || PRICE_CONTEXT_RE.test(clauseText)) && !hasExplicitBudgetPhrase) {
    return 'operating_cost';
  }
  if (labelNorm && /^(?:budget|project budget|total budget|target budget|price|cost|pricing)$/i.test(labelNorm)) {
    return 'project_price';
  }
  if (BUDGET_CUE_RE.test(clauseText)) return 'project_price';
  return 'unknown';
}

const SUBCLAUSE_SEP_RE = /[:,;()]|\b(?:and|with|but)\b/gi;

/**
 * The role of the amount at `start`. Evaluates the smallest sub-clause containing the amount first so
 * "Our budget is tight and our annual turnover is ₹40 lakh" does not promote the turnover into the budget.
 */
function roleAt(text: string, clause: Range, start: number, raw: string, after: string, fieldLabel?: string): MonetaryRole {
  const lead = text.slice(clause.start, start);
  const local = lead.slice(Math.max(lead.lastIndexOf(','), lead.lastIndexOf(';'), lead.lastIndexOf('،'), lead.lastIndexOf('؛')) + 1);
  if (OTHER_PRICE_RE.test(local) && !/\bbudget\b/i.test(local)) return 'other_price';
  const clauseText = text.slice(clause.start, clause.end);
  const relStart = start - clause.start;
  let segStart = 0;
  let segEnd = clauseText.length;
  for (const m of clauseText.matchAll(SUBCLAUSE_SEP_RE)) {
    const idx = m.index ?? 0;
    const mEnd = idx + m[0].length;
    if (mEnd <= relStart && mEnd > segStart) segStart = mEnd;
    if (idx >= relStart + raw.length && idx < segEnd) { segEnd = idx; break; }
  }
  const sub = clauseText.slice(segStart, segEnd);
  if (sub.trim() && sub.length < clauseText.length) {
    const subRole = classifyMonetaryRole(sub, raw, after, fieldLabel);
    if (subRole !== 'unknown' && subRole !== 'project_price') return subRole;
  }
  if (OTHER_PRICE_RE.test(clauseText)) {
    const tail = text.slice(start + raw.length, clause.end);
    const cut = tail.search(/[,;]/);
    const segment = `${local}${raw}${cut < 0 ? tail : tail.slice(0, cut)}`;
    if (!OTHER_PRICE_RE.test(segment)) return classifyMonetaryRole(segment, raw, after, fieldLabel);
  }
  return classifyMonetaryRole(clauseText, raw, after, fieldLabel);
}

function hasUserPaymentEvidence(clauseText: string, matchText: string, fieldLabel?: string): boolean {
  const explicitUser =
    USER_PAYMENT_EVIDENCE_RE.test(clauseText) ||
    /^(?:online\s+payments?|card\s+payments?|upi\s+payments?|payment\s+gateway|checkout|pay\s+online)$/i.test(matchText.trim());
  if (explicitUser) return true;
  if (CONTRACT_PAYMENT_RE.test(clauseText)) return false;
  if (fieldLabel && CONTRACT_PAYMENT_LABEL_RE.test(fieldLabel.trim())) return false;
  return false;
}

/**
 * Demotes an earlier confirmed request when a later anaphoric clause challenges it as historical
 * or out of this release ("Rina: Please include a supplier directory. Omar: That was for the old portal.").
 */
function resolveAnaphoricChallenges(request: string, clauseContexts: ClauseContext[], findings: Finding[]): Finding[] {
  const out = [...findings];
  for (const ctx of clauseContexts) {
    if (!ctx.needsContext || !ctx.antecedentSpan) continue;
    const isChallenge =
      ctx.phaseCue === 'historical' ||
      ctx.phaseCue === 'later' ||
      ANAPHORIC_CHALLENGE_RE.test(ctx.cleanSpan.text);
    if (!isChallenge) continue;

    const antCtx = clauseContexts.find(
      (c) => c.cleanSpan.start === ctx.antecedentSpan!.start && c.cleanSpan.end === ctx.antecedentSpan!.end,
    );
    if (!antCtx) continue;

    const crossSpeaker = Boolean(
      ctx.speakerName &&
        antCtx.speakerName &&
        ctx.speakerName.toLowerCase() !== antCtx.speakerName.toLowerCase(),
    );

    const broadRetraction =
      crossSpeaker && (ctx.phaseCue === 'historical' || ctx.phaseCue === 'later');
    for (let i = 0; i < out.length; i++) {
      const f = out[i]!;
      if (f.label !== 'confirmed' || f.kind === 'exclusion' || f.kind === 'missing') continue;
      const s0 = f.spans[0];
      if (!s0 || s0.start < antCtx.cleanSpan.start || s0.end > antCtx.cleanSpan.end) continue;
      if (!broadRetraction && ctx.antecedentDecision && f.decision !== ctx.antecedentDecision) continue;

      const phase: ScopePhase = ctx.phaseCue === 'later' ? 'later' : 'historical';
      const reason = crossSpeaker
        ? `${antCtx.speakerName} requested this, but ${ctx.speakerName} said "${ctx.cleanSpan.text}". Confirm who has authority to include or remove it for this release.`
        : `The request first asked for this, then said "${ctx.cleanSpan.text}". Confirm whether it belongs in this release.`;

      out[i] = {
        ...f,
        kind: 'conflict',
        label: 'unclear',
        spans: [
          span(request, { start: antCtx.cleanSpan.start, end: antCtx.cleanSpan.end }),
          span(request, { start: ctx.cleanSpan.start, end: ctx.cleanSpan.end }),
        ],
        reason,
        relation: {
          ...(antCtx.speakerName ? { actor: antCtx.speakerName } : {}),
          subject: f.value,
          polarity: 'unclear',
          phase,
          ambiguous: true,
        },
      };
    }
  }
  return out;
}

/* ------------------------------------------------------------------ collect */

const HANDOFF_VERB_RE = /\b(?:send|sending|share|sharing|give|giving|e-?mail|mail|upload|provide|forward|whatsapp|hand\s+over|bhej(?:enge|unga|ungi|dunga|dungi|du|do|dena)?)\b/i;

/** True when the words at `at` are the object of a handoff clause ("I will share price list tomorrow"). */
function handedOver(st: Structure, at: number): boolean {
  const cl = rangeAt(st.clauses, at);
  if (!cl) return false;
  return HANDOFF_VERB_RE.test(st.text.slice(cl.start, at)) && isHandoff(st.text.slice(cl.start, cl.end));
}

const GST_QUALIFIER_RE = /^(?:\s*\+\s*(?:\d+(?:\.\d+)?%\s*)?gst|\s+(?:plus|excl(?:uding|\.)?|incl(?:usive|\.)?(?:\s+of)?)\s+(?:\d+(?:\.\d+)?%\s*)?gst)\b/i;
const BUDGET_CEILING_BEFORE_RE = /\b(?:do\s+not\s+spend\s+more\s+than|don['’]?t\s+spend\s+more\s+than|(?:not|no)\s+more\s+than|up\s*to|at\s+most|capped\s+at|a\s+maximum\s+of|maximum\s+of|ceiling(?:\s+of)?|upper\s+limit(?:\s+of)?)\s+$/i;
const DEADLINE_BOUND_BEFORE_RE = /\b(?:no\s+later\s+than|not\s+later\s+than|latest\s+by|on\s+or\s+before)\s+$/i;
const DEADLINE_STRICT_BEFORE_RE = /\bstrictly\s+before\s+$/i;
const DEADLINE_LOWER_BOUND_RE = /\b(?:no\s+earlier\s+than|not\s+earlier\s+than|not\s+before|on\s+or\s+after)\s+$/i;
const AMBIGUOUS_DOT_THOUSANDS_RE = /^(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)?\s*\d{1,3}\.\d{3}$/i;
const INVOICE_WINDOW_CLAUSE_RE = /\b(?:all\s+)?invoices?\b[^.;\n]{0,35}\b(?:payable|due)\s+within\b/i;
const RANGE_BETWEEN_BEFORE_RE = /\bbetween\s+$/i;
const RANGE_FROM_BEFORE_RE = /\bfrom\s+$/i;
const INSTALLMENT_TIMING_TAIL_RE = /^\s*(?:upfront|in\s+advance|now|on\s+(?:handover|delivery|completion|sign-?off|signing|launch|approval|go[- ]live)|at\s+(?:handover|delivery|completion|signing|launch|kickoff|go[- ]live)|upon\s+(?:delivery|completion|handover|signing|launch)|deposit)/i;
const OFFERED_RATE_RE = /(?:(?:i|we)\s+(?:can|will|are\s+willing\s+to)\s+pay|(?:our\s+)?(?:hourly|daily|weekly|monthly)\s+(?:rate|budget)\s+(?:is|of)|(?:my|our)\s+rate\s+(?:is|of))\s+(?<rate>(?:[₹$€£]|rs\.?\s*|inr\s*|usd\s*|eur\s*|gbp\s*)\d[\d,]*(?:\.\d+)?\s*(?:\/|per|an?)\s*(?:hour|hr|day|week|month))(?:\s+(?:for\s+)?(?<cap>(?:up\s+to|max(?:imum)?(?:\s+of)?|capped\s+at|at\s+most)\s+\d+(?:\.\d+)?\s*(?:hours?|hrs?|days?|weeks?|months?)))?/gi;

function collect(st: Structure, now: Date, clauseContexts: ClauseContext[]): Candidate[] {
  const text = st.text;
  const out: Candidate[] = [];

  for (const p of ITEM_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const start = m.index;
      const end = start + m[0].length;
      const sentence = rangeAt(st.sentences, start) ?? { start: 0, end: text.length };
      // "shop-floor footage", "app-based booking": a word joined by a hyphen to the next word modifies it,
      // so it is not that item ("-only" still names it: "Android-only").
      if (/^-(?!only\b)[a-z]/i.test(text.slice(end, end + 8))) continue;
      // "I will share price list tomorrow": the client hands the material over; it is not a feature to build.
      if ((p.decision === 'features' || p.decision === 'pages') && handedOver(st, start)) continue;
      if (p.accept && !p.accept({
        before: text.slice(Math.max(0, start - 48), start),
        after: text.slice(end, end + 30),
        match: m[0],
        sentence: text.slice(sentence.start, sentence.end),
      })) continue;
      const value = p.valueFromMatch ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : p.value;
      out.push({ decision: p.decision, value, start, end, kind: 'item', complex: p.complex });
    }
  }

  for (const m of text.matchAll(PAGE_RANGE_RE)) {
    out.push({ decision: 'pages', value: `${m[0].replace(/[- ]pages?$/i, '').trim()} pages`, start: m.index, end: m.index + m[0].length, kind: 'pagerange' });
  }
  // Beside a stated total ("max 24 pages in total"), "6 pages each" and "4 pages for audited financials"
  // are parts of that total, not competing page counts (A7 a7-011).
  const hasPageTotal = /\b(?:total|overall|altogether|max(?:imum)?|at\s+most|up\s+to|no\s+more\s+than)\b[^.!?;\n]{0,25}?\b\d+\s*[- ]?pages?\b|\b\d+\s*[- ]?pages?\b[^.!?;\n]{0,12}?\b(?:in\s+total|total|overall|altogether|max(?:imum)?)\b/i.test(text);
  for (const m of text.matchAll(PAGE_COUNT_RE)) {
    const numWord = m[0].replace(/^a /i, '').split(/[- ]/)[0] ?? '';
    const n = toNumber(numWord);
    if (n === null) continue;
    if (hasPageTotal) {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (/^\s*(?:each|apiece|per\s+\w+)\b/i.test(after) || /^\s*for\s+(?:the\s+)?(?!(?:whole|entire|full|complete|total)\b)[a-z]/i.test(after)) continue;
    }
    out.push({ decision: 'pages', value: n === 1 ? '1 page' : `${n} pages`, start: m.index, end: m.index + m[0].length, kind: 'pagecount', key: String(n) });
  }
  for (const m of text.matchAll(SCREEN_TAB_COUNT_RE)) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (/^\s+per\b/i.test(after)) continue; // "one tab per class" handled as a full requirement
    const numWord = m[0].replace(/^a /i, '').split(/[- ]/)[0] ?? '';
    const n = toNumber(numWord);
    if (n === null) continue;
    const unit = /tab/i.test(m[0]) ? (n === 1 ? 'tab' : 'tabs') : (n === 1 ? 'screen' : 'screens');
    out.push({ decision: 'pages', value: `${n} ${unit}`, start: m.index, end: m.index + m[0].length, kind: 'item' });
  }
  const names = pageNames(st);
  const droppedNames = new Set<Candidate>();
  for (const single of out) {
    if (single.decision !== 'pages' || single.kind !== 'pagecount' || single.key !== '1') continue;
    const sent = rangeAt(st.sentences, single.start);
    if (!sent) continue;
    const sentText = text.slice(sent.start, sent.end);
    if (!/\bsections?\b/i.test(sentText) || /\b\d+\s+sections?\b/i.test(sentText)) continue;
    const inSent = names.filter((n) => n.start >= sent.start && n.end <= sent.end);
    if (inSent.length < 2) continue;
    const labels = inSent.map((n) => text.slice(n.start, n.end).replace(/\s*(?:page|section)s?$/i, '').trim()).filter(Boolean);
    const tailSec = /\bsections?\b/i.exec(text.slice(inSent.at(-1)!.end, sent.end));
    if (tailSec && labels.length >= 2) {
      single.value = `1 page (${labels.join(', ')} sections)`;
      single.end = inSent.at(-1)!.end + tailSec.index + tailSec[0].length;
      for (const n of inSent) droppedNames.add(n);
    }
  }
  out.push(...names.filter((n) => !droppedNames.has(n)));
  // "Home and About, maybe a blog": a blog listed with page names is a page.
  const pageSentences = new Set(names.filter((n) => !droppedNames.has(n)).map((c) => (rangeAt(st.sentences, c.start) ?? { start: 0 }).start));
  for (const c of out) {
    if (c.decision === 'features' && c.value === 'Blog' && pageSentences.has((rangeAt(st.sentences, c.start) ?? { start: 0 }).start)) {
      c.decision = 'pages';
      c.value = 'Blog page';
    }
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Speaker prefixes are blanked (same length) before dates are read: a chat export's message time
  // ("12/12/26, 9:43 pm - Riya:") is never a deadline, and the parser glued "1 Feb." across the line break onto the
  // next message's time ("Feb.\n12/12"), so the real deadline was lost to a feature (critic audit C3, 12 Dec).
  // Dates are read line by line (soft wraps are already joined): across a hard break the parser returned "Feb.\n  "
  // without its day.
  let dateText = text;
  for (const sp of st.speakers) dateText = dateText.slice(0, sp.start) + ' '.repeat(sp.end - sp.start) + dateText.slice(sp.end);
  const dateResults: Pick<chrono.ParsedResult, 'index' | 'text' | 'start' | 'end'>[] = [];
  let lineStart = 0;
  for (const line of dateText.split('\n')) {
    for (const r of chrono.en.GB.parse(line, now, { forwardDate: true })) {
      dateResults.push({ index: r.index + lineStart, text: r.text, start: r.start, end: r.end });
    }
    lineStart += line.length + 1;
  }
  for (const r of dateResults) {
    const rawDate = r.text.trim();
    if (/^(?:right\s+)?now$/i.test(rawDate)) continue;
    // "book a tractor by the hour", "3,000 visitors a month", "before the HR Tech Expo": a rate or acronym, not a date.
    if (/^(?:the|a|an|per|every|each)\s+(?:second|sec|minute|min|hour|hr|day|week|month|year|night|weekend)s?$/i.test(rawDate)) continue;
    if (/^(?:sec|secs|min|mins|hr|hrs|hour|day|week|month|minute|night|weekend|weekends)$/i.test(rawDate)) continue;
    // Past-relative references ("last week's notes", "yesterday"): historical, never a launch deadline.
    if (/^(?:(?:last|past|previous)\s+(?:week|month|year|night|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|yesterday)$/i.test(rawDate)) continue;
    // "2D style", "3D model": a dimension, not the 2nd or 3rd of a month.
    if (/^\d\s?d$/i.test(rawDate)) continue;
    // "loads in 9 seconds", "takes less than three minutes": sub-day performance/duration, never a launch deadline.
    if (/^(?:(?:within|in|under|less than|below|over|more than|about|around|roughly|at most|at least)\s+)*(?:\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty)\s*(?:ms|milliseconds?|seconds?|secs?|s|minutes?|mins?|hours?|hrs?)\b/i.test(rawDate)) continue;
    // "cancel up to 2 hours before the slot", "the evening before": an offset from an event, not a launch date.
    if (/^(?:\d+|an?|one|two|three)\s*(?:minutes?|mins?|hours?|hrs?)\s+(?:before|after|earlier|later|prior)\b/i.test(rawDate)
      || /^(?:the\s+)?(?:evening|night|morning|day)\s+(?:before|after)$/i.test(rawDate)) continue;
    const isRelativeOffset = /^(?:\d+|an?|one|two|three|four|five|six|seven|ten|fourteen)\s+(?:days?|weeks?|months?)\s+(?:before|after|earlier|later|prior)\b/i.test(rawDate);
    const certainDay = r.start.isCertain('day') || r.start.isCertain('weekday');
    if (!isRelativeOffset && !certainDay && !r.start.isCertain('month')) continue;
    let start = r.index;
    const end = r.index + r.text.replace(/\.$/, '').length;
    // Message header timestamps like "Message 2 (Dec 4):" are not launch deadlines.
    if (/\bmessage\s+\d+\s*\(\s*$/i.test(text.slice(Math.max(0, start - 22), start))) continue;
    const before = text.slice(Math.max(0, start - 8), start);
    const endOf = /end of\s*$/i.exec(before);
    if (endOf && !/^end of/i.test(r.text)) start -= endOf[0].length;
    const clauseIdx = st.clauses.findIndex((cl) => r.index >= cl.start && r.index < cl.end);
    const clause = clauseIdx >= 0 ? st.clauses[clauseIdx]! : { start: 0, end: text.length };
    const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
    const clauseText = text.slice(clause.start, clause.end);
    if (INVOICE_WINDOW_CLAUSE_RE.test(clauseText)) continue;
    // Recurring weekday or seasonal range ("typical Thursday or Friday afternoon between November and May", "every Friday"): not a launch date.
    if (/\b(?:typical|every|each)\s+(?:[\w-]+\s+){0,2}$/i.test(text.slice(clause.start, start))) continue;
    // Attributive weekday modifier ("Saturday morning reservations", "Friday afternoon pickup"): operational copy, not a launch deadline.
    if (!r.start.isCertain('day') && r.start.isCertain('weekday') && !isRelativeOffset) {
      const afterDay = text.slice(end, Math.min(text.length, end + 30));
      if (/^\s+(?:reservations?|appointments?|bookings?|sessions?|classes?|deliveries?|pickups?|drop-?offs?|shifts?|hours?|slots?|tours?|trips?|check-?ins?|orders?|rentals?|meetings?)\b/i.test(afterDay)) {
        continue;
      }
      if (!DEADLINE_CUE_RE.test(clauseText)) continue;
    }
    // Attributive month modifier ("our February neighborhood mailers", "April edition") or non-launch seasonal span ("between November and May").
    if (!certainDay && !isRelativeOffset) {
      const afterMonth = text.slice(end, Math.min(text.length, end + 35));
      const beforeMonth = text.slice(Math.max(clause.start, start - 25), start);
      // "because December is peak season": the month described, not a date to deliver by.
      if (/^\s+(?:is|was|will\s+be|being)\s+(?:our\s+|the\s+|a\s+|usually\s+)?(?:peak|busy|off|slow|holiday|festive|wedding|tourist|high|low|exam|rush|main|lean)\b/i.test(afterMonth)) continue;
      if (/^\s+(?:[\w-]+\s+)?(?:mailers?|campaigns?|newsletters?|editions?|issues?|sales?|events?|shows?|expos?|meetings?|retreats?|promos?|ads|classes|batch|term|semester|bookings?)\b/i.test(afterMonth)
        && !/\b(?:in|by|before|until|till|end\s+of)\s*$/i.test(beforeMonth)) {
        continue;
      }
      if (/\bbetween\s+(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+and\s+)?$/i.test(beforeMonth)
        && !LAUNCH_MILESTONE_RE.test(clauseText)) {
        continue;
      }
    }
    // "school reopens 8 April", "after the board meets on 9 May": the date of some other event, not a deadline,
    // unless the same comma segment ties it to the launch ("Launch: before the admissions open on 1 Oct")
    // or the subject itself is the deliverable ("Our website opens on 15 May").
    let isDeliverableOpen = false;
    const isOpeningEvent = EVENT_LAUNCH_AMBIGUOUS_RE.test(clauseText);
    // "Our launch event is on 2 January and the site has to be ready for the event": the rest of the sentence ties
    // the event's date to the launch.
    const eventSentence = rangeAt(st.sentences, r.index);
    const tiedLater = Boolean(eventSentence) && /\b(?:ready|live|up|done|launched|finished|complete)\s+(?:(?:in\s+time\s+)?for|before|by)\s+(?:the|that|this|our)\s+(?:event|day|date|launch|party|function|opening|show|celebration)\b|\b(?:ready|live|up)\s+(?:by\s+then|before\s+(?:then|that|it))\b/i
      .test(text.slice(end, eventSentence!.end));
    {
      const beforeSeg = text.slice(clause.start, r.index);
      const segment = beforeSeg.slice(Math.max(beforeSeg.lastIndexOf(','), beforeSeg.lastIndexOf(';')) + 1);
      isDeliverableOpen = DELIVERABLE_OPEN_LEAD_RE.test(segment);
      // "The launch party is on 9 April" names an event called a launch party, not the launch itself.
      const milestoneText = segment.replace(/\blaunch\s+(?:party|event|celebration|function|dinner|night|show)\b/gi, '');
      if ((EVENT_DATE_LEAD_RE.test(segment) || FESTIVAL_DATE_LEAD_RE.test(segment)) && !LAUNCH_MILESTONE_RE.test(milestoneText) && !isDeliverableOpen
        && !isOpeningEvent && !tiedLater && !isDoubtedDateChoice(st, r.index)) continue;
    }
    const nearby = text.slice(Math.max(0, start - 60), Math.min(text.length, end + 20));
    const isTodayWord = TODAY_WORD_RE.test(rawDate);
    const isDuration = isRelativeOffset || /^(?:within|in)\s+\d+/i.test(rawDate) || /\bfrom now\b/i.test(rawDate) || /^within\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:days?|weeks?|months?)\b/i.test(rawDate);
    if (isTodayWord && !DEADLINE_CUE_RE.test(clauseText) && !isDeliverableOpen) continue;
    if (!isDuration && !isDeliverableOpen && !isOpeningEvent && !DEADLINE_CUE_RE.test(clauseText) && !DEADLINE_CUE_RE.test(nearby)) continue;
    if (isDuration && !LAUNCH_MILESTONE_RE.test(clauseText) && !/\b(?:deliver(?:ed|y)?|launch|live|ready|finish(?:ed)?|complete(?:d)?|turnaround|timeline|done)\b/i.test(clauseText)) {
      continue;
    }
    // "Meera will send the jingle file by 9 Nov": the date belongs to a handoff, not to the launch.
    // Only the stretch of the clause that leads to this date counts: "Photos will be shared by 20 Dec and the site must be live by 10 Jan".
    const leadText = text.slice(clause.start, start);
    const cut = [...leadText.matchAll(/[,;]|\b(?:but|while|then|so\s+(?:the|our|we|i|it)|and (?=the|our|we|i|it|launch|go|site|app))\b/gi)].pop();
    const localLeadOffset = cut ? (cut.index ?? 0) + cut[0].length : 0;
    const localLead = leadText.slice(localLeadOffset);
    const rawDateDay = r.start.date();
    const isTodayOrPast = new Date(rawDateDay.getFullYear(), rawDateDay.getMonth(), rawDateDay.getDate()) <= today;
    if ((isTodayOrPast || isTodayWord) && NARRATIVE_EVENT_RE.test(localLead) && !FUTURE_DEADLINE_INTENT_RE.test(localLead)) continue;
    if (!isDuration && isHandoff(localLead)) continue;
    const subject = lastSubject(localLead) ?? lastSubject(leadText);
    const launchTiedToEvent = LAUNCH_RELATIVE_EVENT_RE.test(localLead) || LAUNCH_RELATIVE_EVENT_RE.test(clauseText);
    if (subject && subject.group !== 'launch') {
      if (subject.group === 'other' && launchTiedToEvent) {
        // "The report has to be ready for the board meeting on 22 June": launch tied to an event date.
      } else {
        // Interim preview / staging milestone ("Provide a staging preview by 1 March 2027"): keep as launch task without conflicting with public go-live.
        const subjSlice = text.slice(clause.start + (lastSubject(localLead) ? localLeadOffset : 0) + subject.index, start);
        if (subject.group === 'other' && certainDay && /^(?:staging|preview|first\s+version|prototype|beta|alpha|wireframes?|mock-?ups?|drafts?|demo)\b/i.test(subjSlice)
          && !/\b(?:after|later|optional|maybe)\b/i.test(clauseText)) {
          let msStart = clause.start + (lastSubject(localLead) ? localLeadOffset : 0) + subject.index;
          const preMod = /\b(?:staging|initial|first|early|beta|alpha|rough)\s+$/i.exec(text.slice(Math.max(clause.start, msStart - 20), msStart));
          if (preMod) msStart -= preMod[0].length;
          const msVal = text.slice(msStart, end).trim();
          out.push({
            decision: 'features',
            kind: 'statement',
            label: 'confirmed',
            facet: 'requirement',
            start: msStart,
            end,
            value: msVal.charAt(0).toUpperCase() + msVal.slice(1),
            reason: 'A stated interim milestone before launch.',
          });
        }
        // A date for the text, images, a draft or a payment is a milestone, not the launch deadline.
        if (subject.group === 'content' || subject.group === 'assets') {
          const s0 = clause.start + (lastSubject(localLead) ? localLeadOffset : 0) + subject.index;
          out.push({
            decision: subject.group, value: text.slice(s0, end), start: s0, end, kind: 'statement', label: 'unclear', category: 'milestone',
            reason: subject.group === 'content'
              ? 'A date for the text is given, but not who writes it.'
              : 'A date for images or brand files is given, but not who provides them.',
            relation: {
              polarity: 'include',
              phase: 'current',
              milestoneRole: subject.group === 'content' ? 'content_handoff' : 'asset_handoff',
              ambiguous: true,
            },
          });
        }
        continue;
      }
    }
    // Pronoun-led date sentence ("They are due on 16 May", "It is due on 16 May") resolves against bounded antecedent context:
    // if the antecedent is images/copy ("The photographer will supply the images"), 16 May is a handoff milestone;
    // if the antecedent is a deliverable ("The website is the final deliverable"), 16 May is the launch deadline;
    // if there is no antecedent at all, milestoneRole stays 'unknown' and the deadline cannot be Confirmed.
    let pronounLaunchSubject: string | undefined;
    let pronounUnknownMilestone = false;
    if (!subject && PRONOUN_DUE_RE.test(clauseText.trim())) {
      const antDec = clauseCtx?.antecedentDecision;
      if (antDec === 'content' || antDec === 'assets') {
        const tr = trimRange(text, clause);
        out.push({
          decision: antDec, value: text.slice(tr.start, tr.end), start: tr.start, end: tr.end, kind: 'statement', label: 'unclear', category: 'milestone',
          reason: antDec === 'content'
            ? 'This date appears to refer to the written content from the sentence before; confirm.'
            : 'This date appears to refer to the visual assets from the sentence before; confirm.',
          relation: {
            ...(clauseCtx?.antecedentSubject ? { subject: clauseCtx.antecedentSubject } : {}),
            polarity: 'include',
            phase: 'current',
            milestoneRole: antDec === 'content' ? 'content_handoff' : 'asset_handoff',
            ambiguous: true,
          },
        });
        continue;
      }
      if (antDec === 'deliverable') {
        pronounLaunchSubject = clauseCtx?.antecedentSubject;
      } else {
        // Fallback check on prior sentence when preliminary clause context has no explicit decision yet.
        const sIdx = st.sentences.findIndex((s) => s.start <= clause.start && clause.start < s.end);
        const prevSubj = sIdx > 0 ? lastSubject(text.slice(st.sentences[sIdx - 1]!.start, st.sentences[sIdx - 1]!.end)) : null;
        if (prevSubj && (prevSubj.group === 'content' || prevSubj.group === 'assets')) {
          const tr = trimRange(text, clause);
          out.push({
            decision: prevSubj.group, value: text.slice(tr.start, tr.end), start: tr.start, end: tr.end, kind: 'statement', label: 'unclear', category: 'milestone',
            reason: prevSubj.group === 'content'
              ? 'This date appears to refer to the written content from the sentence before; confirm.'
              : 'This date appears to refer to the visual assets from the sentence before; confirm.',
            relation: {
              polarity: 'include',
              phase: 'current',
              milestoneRole: prevSubj.group === 'content' ? 'content_handoff' : 'asset_handoff',
              ambiguous: true,
            },
          });
          continue;
        } else if (prevSubj?.group === 'launch') {
          pronounLaunchSubject = clauseCtx?.antecedentSubject;
        } else {
          pronounUnknownMilestone = true;
        }
      }
    }
    if (isDuration) {
      out.push({
        decision: 'deadline',
        value: text.slice(start, end),
        start, end, kind: 'date', key: `duration:${rawDate.toLowerCase()}`,
        label: 'unclear',
        reason: isRelativeOffset
          ? 'A relative offset from another date without a single written calendar date.'
          : 'A relative duration without a fixed calendar launch date.',
        relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
      });
      continue;
    }
    let d = r.start.date();
    // "Launch is Saturday" written on a Saturday means the coming Saturday, not today (blind set L3).
    if (!r.start.isCertain('day') && r.start.isCertain('weekday') && d.toDateString() === now.toDateString()) d = new Date(d.getTime() + 7 * 86400000);
    const isPastDate = r.start.isCertain('year') && d < today;
    if (isPastDate && /\b(?:opened|founded|started|established|created|was built|since)\b/i.test(text.slice(clause.start, start))) {
      continue;
    }
    if (r.end) {
      out.push({
        decision: 'deadline',
        value: text.slice(start, end),
        start, end, kind: 'date', key: `range:${text.slice(start, end).toLowerCase()}`,
        label: 'unclear',
        reason: 'A date range is given, not one fixed date.',
        relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
      });
      continue;
    }
    // A rejected launch date followed immediately by "but on …" or "Make it …" carries its role
    // into the replacement. A handoff or a new subject must not supply that role.
    const prior = out.at(-1);
    const rawDateText = text.slice(start, end);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const priorSent = prior ? rangeAt(st.sentences, prior.start) : null;
    const curSent = rangeAt(st.sentences, start);
    if (prior?.decision === 'deadline' && prior.kind === 'date' && priorSent && curSent && priorSent.start === curSent.start
      && /^\s*,\s*not\s+(?:on\s+)?$/i.test(text.slice(prior.end, start))) {
      const priorMd = prior.key?.slice(5, 10);
      const beforeWord = /\bbefore\s+$/i.exec(text.slice(Math.max(curSent.start, prior.start - 16), prior.start));
      if (priorMd && iso.slice(5, 10) === priorMd && beforeWord) {
        const priorBare = prior.value.replace(/^before\s+/i, '').replace(/\s*\(\d{4}-\d{2}-\d{2}\)$/, '');
        prior.start = prior.start - beforeWord[0].length;
        prior.end = end;
        const cleanSecondDate = rawDateText.replace(/^(?:on|by)\s+/i, '');
        prior.value = `before ${priorBare}, not on ${cleanSecondDate} (${prior.key})`;
        prior.reason = 'A strict deadline before this date (not on the date itself).';
        continue;
      }
    }
    const curSentText = curSent ? text.slice(curSent.start, curSent.end) : '';
    const finalPrefixLaunch = /^\s*(?:final(?:\s+final)?|confirmed|agreed|locked|updated)\s*[:\-–—]/i.test(curSentText)
      && /\b(?:by|before|on|latest\s+by|until|till)\s+$/i.test(text.slice(clause.start, start));
    const correctsLaunchDate = prior?.kind === 'date' && prior.relation?.milestoneRole === 'launch'
      && isRejectedScalar(text, prior.start)
      && /^[., \t]*(?:but|make it|instead|use|let['’]s do)\s+(?:on\s+|by\s+)?$/i.test(text.slice(prior.end, start));
    const milestoneRole: MilestoneRole = pronounUnknownMilestone || isOpeningEvent
      ? 'unknown'
      : (subject?.group === 'launch' || correctsLaunchDate || finalPrefixLaunch || launchTiedToEvent || tiedLater || Boolean(pronounLaunchSubject) || LAUNCH_MILESTONE_RE.test(clauseText))
        ? 'launch'
        : 'unknown';
    const beforeLead = text.slice(clause.start, start);
    const lowerBound = DEADLINE_LOWER_BOUND_RE.exec(beforeLead);
    if (lowerBound) {
      out.push({
        decision: 'deadline',
        value: `no earlier than ${rawDateText} (${certainDay ? iso : iso.slice(0, 7)})`,
        start: clause.start + lowerBound.index,
        end,
        kind: 'date',
        key: certainDay ? iso : iso.slice(0, 7),
        label: 'unclear',
        reason: 'An earliest possible date is stated, not the target launch date.',
        relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
      });
      continue;
    }
    if (REJECT_VALUE_RE.test(subClauseAt(text, clause, start, end))) continue;
    const unclearDate = isPastDate || !certainDay || milestoneRole !== 'launch';
    const boundBefore = !unclearDate ? DEADLINE_BOUND_BEFORE_RE.exec(beforeLead) : null;
    const strictBefore = !unclearDate && !boundBefore ? DEADLINE_STRICT_BEFORE_RE.exec(beforeLead) : null;
    const candStart = boundBefore ? clause.start + boundBefore.index : strictBefore ? clause.start + strictBefore.index : start;
    const displayDate = boundBefore ? `by ${rawDateText}` : strictBefore ? `before ${rawDateText}` : rawDateText;
    out.push({
      decision: 'deadline',
      value: `${displayDate} (${certainDay ? iso : iso.slice(0, 7)})`,
      start: candStart, end, kind: 'date', key: certainDay ? iso : iso.slice(0, 7),
      label: unclearDate ? 'unclear' : 'confirmed',
      reason: isPastDate
        ? 'This date is in the past; confirm the intended launch year.'
        : isOpeningEvent
          ? 'An opening or showcase event date is stated; confirm whether the site must go live by then.'
        : milestoneRole !== 'launch'
          ? 'A date is stated, but it is unclear which deliverable or milestone it applies to.'
          : certainDay
            ? 'A date is stated.'
            : 'Only a month is given, not a date.',
      relation: {
        ...(pronounLaunchSubject ? { subject: pronounLaunchSubject } : {}),
        polarity: 'include',
        phase: 'current',
        milestoneRole,
        ...(unclearDate ? { ambiguous: true } : {}),
      },
    });
  }

  for (const m of text.matchAll(QUARTER_DEADLINE_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    if (!DEADLINE_CUE_RE.test(clauseText) || isHandoff(clauseText)) continue;
    if (/\b(?:edition|numbers|spec|plan|report|results|sales|revenue|data)\b/i.test(clauseText) && !LAUNCH_MILESTONE_RE.test(clauseText)) continue;
    out.push({
      decision: 'deadline',
      value: m[0],
      start, end, kind: 'date', key: `quarter:${m[0].toLowerCase().replace(/\s+/g, '')}`,
      label: 'unclear',
      reason: 'A calendar quarter is given, not one fixed date.',
      relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
    });
  }

  // "go live before Sankranti", "ready by Diwali", "before diwali", "a Diwali launch", "around Diwali", "in time for Vishu":
  // a named occasion the date parser cannot place. Always Unclear so the client supplies the exact date.
  const occasionMatches = [
    ...text.matchAll(KNOWN_FESTIVAL_DEADLINE_RE),
    ...text.matchAll(NAMED_OCCASION_DEADLINE_RE),
  ].sort((a, b) => a.index - b.index);
  for (const m of occasionMatches) {
    const name = (m.groups!.name ?? m.groups!.launchName ?? m.groups!.genericName ?? '').trim();
    if (!name || NOT_AN_OCCASION_RE.test(name)) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (/^by\s+/i.test(m[0]) && PASSIVE_BY_BEFORE_RE.test(text.slice(Math.max(0, start - 36), start))) continue;
    if (out.some((c) => c.decision === 'deadline' && c.start < end && c.end > start)) continue;
    const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
    // If this clause already carries a concrete calendar deadline ("live by 22 Jan before HR Tech Expo"), do not add a conflicting occasion.
    if (out.some((c) => c.decision === 'deadline' && c.start >= clause.start && c.end <= clause.end)) continue;
    const clauseText = text.slice(clause.start, clause.end);
    const leadText = text.slice(clause.start, start);
    if (!m.groups!.launchName && isHandoff(leadText)) continue;
    const occSubject = lastSubject(leadText);
    const isCommissionedSubject = Boolean(
      occSubject &&
        /\b(?:need|want|require|build|create|design|make|deliver)\s+(?:a|an|the|our|my)\s+(?:[\w-]+\s+){0,2}$/i.test(
          leadText.slice(0, occSubject.index),
        ),
    );
    if (!m.groups!.launchName && occSubject && occSubject.group !== 'launch' && !isCommissionedSubject) {
      if (!(occSubject.group === 'other' && LAUNCH_RELATIVE_EVENT_RE.test(clauseText))) continue;
    }
    if (!m.groups!.launchName && !LAUNCH_MILESTONE_RE.test(clauseText)) continue;
    out.push({
      decision: 'deadline',
      value: m[0],
      start, end, kind: 'date', key: `occasion:${name.toLowerCase()}`,
      label: 'unclear',
      reason: 'Tied to a named occasion, not a calendar date; confirm the exact date.',
      relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
    });
  }

  // "need it by 15th": a day of the month with no month. Kept as Unclear so the month is asked, never guessed.
  for (const m of text.matchAll(ORDINAL_DAY_DEADLINE_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    if (out.some((c) => c.decision === 'deadline' && c.start < end && c.end > start)) continue;
    const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    const leadText = text.slice(clause.start, start);
    if (isHandoff(leadText)) continue;
    const ordSubject = lastSubject(leadText);
    const isCommissionedOrdSubject = Boolean(
      ordSubject &&
        /\b(?:need|want|require|build|create|design|make|deliver)\s+(?:a|an|the|our|my)\s+(?:[\w-]+\s+){0,2}$/i.test(
          leadText.slice(0, ordSubject.index),
        ),
    );
    if (ordSubject && ordSubject.group !== 'launch' && !isCommissionedOrdSubject) {
      if (!(ordSubject.group === 'other' && LAUNCH_RELATIVE_EVENT_RE.test(clauseText))) continue;
    }
    if (!LAUNCH_MILESTONE_RE.test(clauseText)) continue;
    out.push({
      decision: 'deadline',
      value: m[0],
      start, end, kind: 'date', key: `day:${m.groups!.day}`,
      label: 'unclear',
      reason: 'A day of the month is given without the month; confirm the full date.',
      relation: { polarity: 'include', phase: 'current', milestoneRole: 'launch', ambiguous: true },
    });
  }

  // R08a: Reconcile explicit payment milestones with the same sentence's project total.

  const moneyRanges: Range[] = [];
  const moneyMatches = [...text.matchAll(MONEY_RE)];
  const skippedInstallments: { raw: string; start: number; end: number; after: string; sentenceStart: number }[] = [];
  for (let mi = 0; mi < moneyMatches.length; mi++) {
    const m = moneyMatches[mi]!;
    const baseRaw = m[0].trim();
    const baseEnd = m.index + baseRaw.length;
    const clauseIdx = st.clauses.findIndex((cl) => m.index >= cl.start && m.index < cl.end);
    const clause = clauseIdx >= 0 ? st.clauses[clauseIdx]! : { start: 0, end: text.length };
    const nextM = moneyMatches[mi + 1];
    if (nextM && nextM.index >= clause.start && nextM.index < clause.end) {
      const m2Raw = nextM[0].trim();
      const m2End = nextM.index + m2Raw.length;
      const beforeM1 = text.slice(clause.start, m.index);
      const between = text.slice(baseEnd, nextM.index);
      const betweenLead = RANGE_BETWEEN_BEFORE_RE.exec(beforeM1);
      const fromLead = !betweenLead ? RANGE_FROM_BEFORE_RE.exec(beforeM1) : null;
      const linked =
        (betweenLead && /^\s+and\s+$/i.test(between)) ||
        (fromLead && /^\s+(?:to|-|–)\s+$/i.test(between));
      if (linked && !isRejectedScalar(text, m.index) && !isRejectedScalar(text, nextM.index)) {
        const rangeLead = betweenLead ?? fromLead!;
        const rangeStart = clause.start + rangeLead.index;
        const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
        const rangeRole = roleAt(text, clause, m.index, baseRaw, '', clauseCtx?.fieldLabel);
        if (rangeRole === 'turnover' || rangeRole === 'operating_cost' || rangeRole === 'installment' || rangeRole === 'other_price') {
          moneyRanges.push({ start: rangeStart, end: m2End });
          mi++;
          continue;
        }
        moneyRanges.push({ start: rangeStart, end: m2End });
        out.push({
          decision: 'budget',
          value: `${baseRaw} to ${m2Raw}`,
          start: rangeStart,
          end: m2End,
          kind: 'money',
          key: `${baseRaw}-${m2Raw}`.toLowerCase().replace(/\s+/g, ''),
          label: 'unclear',
          reason: 'A budget range is given, not one fixed amount.',
          relation: {
            polarity: 'include',
            phase: clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current',
            monetaryRole: rangeRole,
            ambiguous: true,
          },
        });
        mi++;
        continue;
      }
    }
    if (isRejectedScalar(text, m.index) || REJECT_VALUE_RE.test(subClauseAt(text, clause, m.index, baseEnd))) {
      moneyRanges.push({ start: m.index, end: baseEnd });
      continue;
    }
    const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
    const afterMoney = text.slice(baseEnd, baseEnd + 28);
    let monetaryRole = roleAt(text, clause, m.index, baseRaw, afterMoney, clauseCtx?.fieldLabel);
    if (monetaryRole === 'installment') {
      const sentence = rangeAt(st.sentences, m.index) ?? clause;
      skippedInstallments.push({ raw: baseRaw, start: m.index, end: baseEnd, after: text.slice(baseEnd, sentence.end), sentenceStart: sentence.start });
      moneyRanges.push({ start: m.index, end: baseEnd });
      continue;
    }
    if (monetaryRole === 'turnover' || monetaryRole === 'operating_cost' || monetaryRole === 'other_price') continue;
    if (monetaryRole === 'unknown') {
      const prevBudget = [...out].reverse().find((c) => c.decision === 'budget' && c.end <= m.index);
      if (prevBudget && m.index - prevBudget.end <= 90) {
        const gap = text.slice(prevBudget.end, m.index);
        if (CORRECTION_GAP_RE.test(gap) && !/\b(?:or|either|between)\b/i.test(gap)) {
          monetaryRole = 'project_price';
        }
      }
    }
    const isRange = MONEY_RANGE_RE.test(baseRaw);
    const gstMatch = monetaryRole === 'project_price' && !isRange ? GST_QUALIFIER_RE.exec(text.slice(baseEnd, clause.end)) : null;
    let start = m.index;
    let end = gstMatch ? baseEnd + gstMatch[0].length : baseEnd;
    const raw = gstMatch ? text.slice(m.index, end) : baseRaw;
    let displayValue = raw;
    if (monetaryRole === 'project_price' && !isRange && !/^up\s+to\b/i.test(raw)) {
      const ceilBefore = BUDGET_CEILING_BEFORE_RE.exec(text.slice(clause.start, m.index));
      if (ceilBefore) {
        start = clause.start + ceilBefore.index;
        displayValue = `up to ${raw}`;
      }
    }
    moneyRanges.push({ start, end });
    const ambiguousSep = AMBIGUOUS_DOT_THOUSANDS_RE.test(raw.trim());
    const unknownRole = monetaryRole !== 'project_price';
    const relation: FindingRelation = {
      polarity: 'include',
      phase: clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current',
      monetaryRole,
      ...(isRange || unknownRole || ambiguousSep ? { ambiguous: true } : {}),
    };
    out.push({
      decision: 'budget',
      value: displayValue,
      start,
      end,
      kind: 'money',
      key: raw.toLowerCase().replace(/\s+/g, ''),
      relation,
      ...(isRange
        ? { label: 'unclear' as Label, reason: 'A budget range is given, not one fixed amount.' }
        : ambiguousSep
          ? { label: 'unclear' as Label, reason: 'Ambiguous thousands or decimal separator; confirm the exact budget.' }
          : unknownRole
            ? { label: 'unclear' as Label, reason: 'An amount is mentioned, but its role as the project budget is unclear.' }
            : {}),
    });
  }

  for (const m of text.matchAll(BARE_BUDGET_RE)) {
    const baseStart = m.index;
    if (isRejectedScalar(text, baseStart)) continue;
    const raw = m[0].trim();
    const baseEnd = baseStart + raw.length;
    if (overlapsAny(moneyRanges, baseStart, baseEnd)) continue;
    const after = text.slice(baseEnd, baseEnd + 28);
    if (/^\s*(?:pages?|screens?|products?|items?|users?|members?|days?|weeks?|months?|years?|rounds?|revisions?|hours?|%|px|mb|gb|words?|characters?|chars?|slides?|posts?|videos?|photos?|images?|e-?mails?|sequences?|copies|views?|followers?|downloads?|visitors?|students?|people|participants?|attendees?|guests?|seats?|tickets?|orders?|leads?|units?|skus?|minutes?|mins?|seconds?|kg|km)\b/i.test(after)) continue;
    const clauseIdx = st.clauses.findIndex((cl) => baseStart >= cl.start && baseStart < cl.end);
    const clause = clauseIdx >= 0 ? st.clauses[clauseIdx]! : { start: 0, end: text.length };
    if (REJECT_VALUE_RE.test(subClauseAt(text, clause, baseStart, baseEnd))) continue;
    const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
    const monetaryRole = roleAt(text, clause, baseStart, raw, after, clauseCtx?.fieldLabel);
    if (monetaryRole !== 'project_price') continue;
    const isRange = MONEY_RANGE_RE.test(raw);
    let start = baseStart;
    let end = baseEnd;
    let displayValue = raw;
    if (!isRange && !/^up\s+to\b/i.test(raw)) {
      const ceilBefore = BUDGET_CEILING_BEFORE_RE.exec(text.slice(clause.start, baseStart));
      if (ceilBefore) {
        start = clause.start + ceilBefore.index;
        displayValue = `up to ${raw}`;
      }
    }
    moneyRanges.push({ start, end });
    out.push({
      decision: 'budget',
      value: displayValue,
      start,
      end,
      kind: 'money',
      key: raw.toLowerCase().replace(/\s+/g, ''),
      relation: {
        polarity: 'include',
        phase: clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current',
        monetaryRole: 'project_price',
        ...(isRange ? { ambiguous: true } : {}),
      },
      ...(isRange ? { label: 'unclear' as Label, reason: 'A budget range is given, not one fixed amount.' } : {}),
    });
  }

  // Amounts in words ("twenty-five thousand rupees"): a project budget only when the clause, or failing that
  // its sentence ("Budget, I was thinking sixty thousand, actually fifty thousand"), says so.
  for (const m of text.matchAll(WORD_MONEY_RE)) {
    const start = m.index;
    if (isRejectedScalar(text, start)) continue;
    const raw = m[0].trim();
    const end = start + raw.length;
    if (overlapsAny(moneyRanges, start, end)) continue;
    const clauseIdx = st.clauses.findIndex((cl) => start >= cl.start && start < cl.end);
    const clause = clauseIdx >= 0 ? st.clauses[clauseIdx]! : { start: 0, end: text.length };
    if (REJECT_VALUE_RE.test(subClauseAt(text, clause, start, end))) continue;
    const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
    const sentence = rangeAt(st.sentences, start) ?? clause;
    const after = text.slice(end, end + 28);
    let role = roleAt(text, clause, start, raw, after, clauseCtx?.fieldLabel);
    if (role !== 'project_price' && role !== 'turnover' && role !== 'operating_cost' && role !== 'other_price' && BUDGET_CUE_RE.test(text.slice(sentence.start, sentence.end))) {
      role = classifyMonetaryRole(text.slice(sentence.start, sentence.end), raw, after, clauseCtx?.fieldLabel);
    }
    if (role !== 'project_price') continue;
    const colloquialGrand = /\bgrand\b/i.test(raw);
    if (colloquialGrand && !INDIRECT_CEILING_CUE_RE.test(text.slice(clause.start, clause.end))) continue;
    moneyRanges.push({ start, end });
    out.push({
      decision: 'budget',
      value: raw,
      start,
      end,
      kind: 'money',
      key: raw.toLowerCase().replace(/\s+/g, ' '),
      ...(colloquialGrand
        ? { label: 'unclear' as Label, reason: 'Colloquial budget amount without an explicit currency; confirm the exact budget.' }
        : {}),
      relation: {
        polarity: 'include',
        phase: clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current',
        monetaryRole: 'project_price',
        ...(colloquialGrand ? { ambiguous: true } : {}),
      },
    });
  }

  // R08a: Reconcile explicit payment milestones with the same sentence's project total.
  for (const totalCand of [...out]) {
    if (totalCand.decision !== 'budget' || totalCand.relation?.monetaryRole !== 'project_price' || totalCand.relation?.ambiguous) continue;
    const sentence = rangeAt(st.sentences, totalCand.start);
    if (!sentence) continue;
    const insts = skippedInstallments.filter((x) => x.sentenceStart === sentence.start && x.start >= totalCand.end);
    if (insts.length < 2) continue;
    const leadBetween = text.slice(totalCand.end, insts[0]!.start);
    const hasSplitCue = /\b(?:payable\s+as|paid\s+as|split\s+(?:as|into)|broken\s+down|installments?|instalments?|:)\b/i.test(leadBetween);
    const timedCount = insts.filter((x) => INSTALLMENT_TIMING_TAIL_RE.test(x.after)).length;
    if (!hasSplitCue && timedCount < 2) continue;
    const totalParsed = parseMinorMoney(totalCand.value);
    const instParsed = insts.map((x) => parseMinorMoney(x.raw));
    if (!totalParsed || instParsed.some((p) => !p || p.cur !== totalParsed.cur)) continue;
    const sumMinor = instParsed.reduce((acc, p) => acc + p!.minor, 0);
    if (sumMinor === totalParsed.minor) {
      const parts = insts.map((x) => {
        const tm = INSTALLMENT_TIMING_TAIL_RE.exec(x.after);
        return tm ? `${x.raw} ${tm[0].trim()}` : x.raw;
      });
      totalCand.value = `${totalCand.value} (${parts.join(' + ')})`;
      totalCand.extraSpans = insts.map((x) => ({ start: x.start, end: x.end }));
    } else {
      totalCand.value = `${totalCand.value} vs ${insts.map((x) => x.raw).join(' + ')}`;
      totalCand.label = 'unclear';
      totalCand.reason = 'The stated payment milestones do not add up to the total budget.';
      totalCand.relation = { ...totalCand.relation, ambiguous: true };
      totalCand.extraSpans = insts.map((x) => ({ start: x.start, end: x.end }));
    }
  }

  // R09: When no fixed project total was given, capture an offered billing/hourly rate + cap as budget billing terms.
  if (!out.some((c) => c.decision === 'budget' && c.relation?.monetaryRole === 'project_price')) {
    for (const rm of text.matchAll(OFFERED_RATE_RE)) {
      const rate = rm.groups?.rate?.trim();
      if (!rate) continue;
      const start = rm.index;
      if (isRejectedScalar(text, start)) continue;
      const clauseIdx = st.clauses.findIndex((cl) => start >= cl.start && start < cl.end);
      const clause = clauseIdx >= 0 ? st.clauses[clauseIdx]! : { start: 0, end: text.length };
      if (REJECT_VALUE_RE.test(subClauseAt(text, clause, start, start + rm[0].length))) continue;
      const clauseCtx = clauseIdx >= 0 ? clauseContexts[clauseIdx] : undefined;
      const cap = rm.groups?.cap?.trim();
      const val = cap ? `${rate} (${cap})` : rate;
      out.push({
        decision: 'budget',
        value: val,
        start,
        end: start + rm[0].length,
        kind: 'money',
        key: val.toLowerCase().replace(/\s+/g, ''),
        relation: {
          polarity: 'include',
          phase: clauseCtx?.phaseCue && clauseCtx.phaseCue !== 'unknown' ? clauseCtx.phaseCue : 'current',
          monetaryRole: 'project_price',
        },
      });
    }
  }

  for (const p of STATEMENT_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const clause = rangeAt(st.clauses, m.index) ?? { start: m.index, end: m.index + m[0].length };
      const r = trimRange(text, { start: Math.min(clause.start, m.index), end: Math.max(clause.end, m.index + m[0].length) });
      out.push({ decision: p.decision, value: text.slice(r.start, r.end), start: r.start, end: r.end, kind: 'statement', label: p.label, reason: p.reason });
    }
  }

  // Cases 05, 06, 15, 17, 18, 20, 23, 24: handover obligations, recurring/add-on/invoice commercial terms,
  // fulfillment/shipping/cutoff/lead-routing rules, and warranty/change-billing terms.
  for (const clause of st.clauses) {
    const r = trimRange(text, clause);
    if (r.start >= r.end) continue;
    const clText = text.slice(r.start, r.end);
    if (/\?$/.test(clText)) continue;
    // Case 18: attach time range ("9 AM to 5 PM") onto an Opening hours item when present.
    const timeRange = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:to|-|–|—)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.exec(clText);
    if (timeRange) {
      const oh = out.find((c) => c.decision === 'features' && /hours|timings/i.test(c.value) && c.start >= r.start && c.end <= r.end);
      if (oh && !oh.value.toLowerCase().includes(timeRange[0].toLowerCase())) {
        oh.value = `${oh.value}: ${timeRange[0]}`;
        oh.end = Math.max(oh.end, r.start + timeRange.index + timeRange[0].length);
      }
    }
    // Case 05: Handover obligations ("Give us source files and admin access at handover.")
    if ((/\b(?:give\s+us|hand\s+over|handover|provide|deliver|transfer|share|send\s+us)\b[^.;\n]{0,60}?\b(?:source\s+(?:files?|code)|editable\s+files?|working\s+files?|raw\s+files?|admin\s+(?:access|credentials|login)|root\s+access|git\s+access)\b/i.test(clText)
      || /\b(?:source\s+(?:files?|code)|admin\s+access)\b[^.;\n]{0,40}?\b(?:at|on|upon)\s+(?:handover|delivery|completion)\b/i.test(clText))
      && !/\b(?:don'?t|do\s+not|no\s+need|not\s+needed|exclude)\b/i.test(clText)) {
      out.push({
        decision: 'acceptance',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'responsibility',
        reason: 'The request specifies a handover deliverable transfer obligation.',
      });
    }
    // Case 23: Warranty & billable new features
    if (/\b(?:\d+|one|two|three|six|twelve)[-\s]+(?:month|year|day|week)s?\s+(?:of\s+)?(?:bug[- ]?fix(?:ing)?\s+|post[- ]?launch\s+|free\s+)?warranty\b/i.test(clText)
      && !/\b(?:no\s+warranty|without\s+warranty|not\s+included)\b/i.test(clText)) {
      out.push({
        decision: 'acceptance',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'constraint',
        reason: 'A stated post-launch warranty term.',
      });
    } else if (/\b(?:new|additional|extra)\s+features?\s+(?:are|will\s+be)\s+(?:billable|billed\s+separately|charged\s+extra)\b|\b(?:billable|billed\s+separately)\s+(?:as\s+extra|for\s+new\s+features?)\b/i.test(clText)) {
      out.push({
        decision: 'acceptance',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'constraint',
        reason: 'New features are outside included work and billable.',
      });
    }
    // Cases 06, 15, 24: Recurring maintenance fee, add-on per-page rate, invoice due terms
    if (!REJECT_VALUE_RE.test(clText) && !OTHER_PRICE_RE.test(clText)) {
      const isMaintenance = /\b(?:maintenance|retainer|care\s+plan)\b/i.test(clText)
        && /(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*[\d,]+(?:\.\d+)?/i.test(clText)
        && /\b(?:per\s+(?:month|mo|year|yr)|monthly|yearly|annually|after\s+launch)\b|\/\s*(?:mo|month|yr|year)\b/i.test(clText);
      const isExtraUnit = /\b(?:each|every|per)\s+(?:extra|additional|more)\s+(?:page|screen|section)\b[^.;\n]{0,40}?(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*[\d,.]+|\b(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*[\d,.]+\s+(?:per|for\s+each)\s+(?:extra|additional)\s+(?:page|screen|section)\b/i.test(clText);
      const isInvoiceTerm = INVOICE_WINDOW_CLAUSE_RE.test(clText)
        || /\b(?:all\s+)?invoices?\s+(?:are\s+|will\s+be\s+|must\s+be\s+)?(?:payable|due)\s+(?:on\s+receipt|net\s*\d+)\b/i.test(clText);
      if (isMaintenance || isExtraUnit || isInvoiceTerm) {
        out.push({
          decision: 'budget',
          value: clText,
          start: r.start,
          end: r.end,
          kind: 'statement',
          label: 'confirmed',
          facet: 'constraint',
          reason: isInvoiceTerm
            ? 'A stated invoice payment window.'
            : isExtraUnit
              ? 'An add-on unit rate kept separate from the base project fee.'
              : 'A recurring maintenance term kept separate from the one-time fee.',
          relation: { polarity: 'include', phase: 'current', monetaryRole: 'project_price' },
        });
      }
    }
    // Case 17: Local pickup is free + conditional shipping charge
    if (/\b(?:local\s+|in[- ]store\s+|store\s+|shop\s+)?pick-?up\s+(?:is|will\s+be)\s+(?:free|offered|available)\b/i.test(clText)) {
      out.push({
        decision: 'features',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'requirement',
        reason: 'A stated local pickup fulfilment option.',
      });
    } else if (/\b(?:charge|shipping|delivery\s+(?:fee|charge))\b[^.;\n]{0,45}?(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*[\d,.]+[^.;\n]{0,45}?\b(?:orders?\s+(?:below|under|over|above)\s+(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*[\d,.]+|per\s+order)\b/i.test(clText)) {
      out.push({
        decision: 'features',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'requirement',
        reason: 'A stated store shipping rate rule.',
      });
    }
    // Case 18: Booking / cancellation cutoff ("Bookings close 24 hours before each visit", "at least 24 hours before", "up to 24 hours after")
    if (/\b(?:bookings?|appointments?|reservations?|cancellations?|rescheduling)\s+(?:close|closes|closed|must\s+be\s+(?:made|requested)|allowed|permitted|open)\s+(?:at\s+least\s+|up\s+to\s+|within\s+)?\d+\s+(?:hours?|hrs?|minutes?|mins?|days?)\s+(?:before|after|prior\s+to|in\s+advance)\b/i.test(clText)) {
      out.push({
        decision: 'features',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'requirement',
        reason: 'A stated booking or cancellation cutoff rule.',
      });
    }
    // Case 20: Internal form lead email routing ("leads emailed to sales@example.com")
    if (/\b(?:leads?|enquir(?:y|ies)|inquir(?:y|ies)|submissions?|form\s+responses?|orders?|bookings?)\b[^.;\n]{0,35}?\b(?:e-?mailed|sent|forwarded|delivered|routed)\s+to\s+[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/i.test(clText)) {
      out.push({
        decision: 'features',
        value: clText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'confirmed',
        facet: 'requirement',
        reason: 'Internal form submission delivery setting.',
      });
    }
  }

  const hostingClauses = new Set<number>();
  for (const m of text.matchAll(HOSTING_RE)) {
    const clause = rangeAt(st.clauses, m.index);
    if (!clause || hostingClauses.has(clause.start)) continue;
    hostingClauses.add(clause.start);
    const r = trimRange(text, clause);
    const clauseText = text.slice(r.start, r.end);
    if (ACCEPTANCE_RE.test(clauseText)) continue; // "Done means all pages live on our domain"
    // "My friend pays ₹9,000 a year for her site hosting": someone else's hosting is context, not this decision.
    if (OTHER_PERSON_HOSTING_RE.test(clauseText)) {
      out.push({ decision: 'hosting', value: clauseText, start: r.start, end: r.end, kind: 'statement', label: 'unclear',
        reason: 'About someone else\'s hosting, not who hosts this project.' });
      continue;
    }
    // "I have no idea about hosting", "my partner says use AWS", "Can you do hosting?", "hosting maybe later":
    // not knowing, someone else's idea, a question or a hedge leaves hosting open, whatever words it contains.
    const open = HOSTING_UNKNOWN_RE.test(clauseText) ? 'The client does not know yet who hosts the project.'
      : THIRD_PARTY_RE.test(clauseText) || ATTRIBUTED_RE.test(clauseText) ? 'Suggested by someone else; the client has not agreed to it yet.'
        : /\?\s*$/.test(clauseText) || /^\s*(?:can|could|would|will|do|does|is|are|should|what|which|how|where|who)\b/i.test(clauseText) ? 'Asked as a question, not settled.'
          : HEDGE_ONE.test(clauseText) ? 'Hedged, so hosting is not settled.' : null;
    // "Don't host it on GoDaddy", "never on Wix hosting": the named host is ruled out; who hosts is still open.
    const ruledOut = /\b(?:[Dd]o\s+not|[Dd]on['’]?t|[Nn]ever|[Nn]ot|[Aa]void|[Nn]o)\s+(?:want\s+(?:to\s+)?|(?:to\s+)?)(?:host(?:ed|ing)?|put|deploy(?:ed)?|keep|use)\b[^.,;!?]{0,30}?\b(?:on|with|at|via|in)\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?)/.exec(clauseText);
    if (ruledOut && ruledOut[1]) {
      const at = r.start + ruledOut.index;
      const nameAt = r.start + ruledOut.index + ruledOut[0].length - ruledOut[1].length;
      out.push({ decision: 'exclusions', value: ruledOut[1], start: at, end: nameAt + ruledOut[1].length, kind: 'statement', label: 'confirmed',
        reason: `The client does not want ${ruledOut[1]} for hosting.` });
      out.push({ decision: 'hosting', value: clauseText, start: r.start, end: r.end, kind: 'statement', label: 'unclear',
        reason: `${ruledOut[1]} is ruled out, but not who hosts the project.` });
      continue;
    }
    const exclHost = /^(?:please\s+)?(?:exclud(?:e|ing)|skip(?:ping)?|omit(?:ting)?|leave\s+out|no\s+need\s+(?:for|to)|do\s+not\s+(?:include|add|handle|set\s+up)|don['’]?t\s+(?:include|add|handle|set\s+up)|no)\s+(.+)$/i.exec(clauseText);
    const exclHostPost = /^\s*(hosting|domains?|domain\s+setup|ssl|deployment)\s+(?:is|are)\s+(?:excluded|out\s+of\s+scope|outside\s+(?:of\s+)?(?:the\s+|this\s+)?(?:scope|project|contract|brief)|not\s+(?:needed|required|included|in\s+scope))\b/i.exec(clauseText);
    const hostSentence = rangeAt(st.sentences, r.start);
    const isOwnershipLackHost =
      /^\s*(?:(?:i|we|the\s+client|our\s+(?:team|company|studio|shop|store|business))\s+(?:currently\s+|still\s+|right\s+now\s+)?(?:have|has|got)\s+no\s+|(?:i|we)\s+(?:currently\s+|still\s+)?(?:don['’]?t|do\s+not)\s+have\s+(?:a|an|any|our|my)?\s*)(?:hosting|domains?|servers?|ssl)\b/i.test(clauseText) ||
      (/^\s*no\s+(?:hosting|domains?|servers?|ssl)\b/i.test(clauseText) &&
        Boolean(hostSentence) &&
        /\b(?:i|we)\s+(?:already\s+|currently\s+)?(?:have|own)\b[^.;\n]{0,60}?\bbut\s+no\s+(?:hosting|domains?|servers?|ssl)\b/i.test(
          text.slice(hostSentence!.start, hostSentence!.end),
        ));
    if (isOwnershipLackHost) {
      out.push({
        decision: 'hosting',
        value: clauseText,
        start: r.start,
        end: r.end,
        kind: 'statement',
        label: 'unclear',
        reason: 'The client does not have hosting yet; confirm who will set it up.',
      });
      continue;
    }
    const exclTarget = exclHost?.[1] ?? exclHostPost?.[1];
    if (exclTarget && !open && !/\balready\b/i.test(clauseText) && !/\bsub-?domain\b/i.test(clauseText)) {
      const target = exclTarget.replace(/[.;!?]+$/, '').trim();
      out.push({ decision: 'exclusions', value: target.charAt(0).toUpperCase() + target.slice(1), start: r.start, end: r.end, kind: 'statement', label: 'confirmed',
        reason: 'The client explicitly does not want this.' });
      continue;
    }
    const owned = !open && HOSTING_OWNER_RE.test(clauseText);
    out.push({
      decision: 'hosting', value: clauseText, start: r.start, end: r.end, kind: 'statement',
      label: owned ? 'confirmed' : 'unclear',
      reason: owned ? 'The request says who provides or sets up hosting and domain.' : open ?? 'Hosting or domain is mentioned, but not who provides it.',
    });
  }

  for (const v of VAGUE_TERMS) {
    for (const m of text.matchAll(v.re)) {
      const start = m.index;
      const word = /^asap\.$/i.test(m[0]) ? m[0].slice(0, -1) : m[0]; // "ASAP." ends a sentence
      const end = start + word.length;
      const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
      const clauseText = text.slice(clause.start, clause.end);
      if (v.category === 'speed' && !/^(?:a\.?s\.?a\.?p\.?|as soon as possible|urgent(?:ly)?|rush(?:ed)?)$/i.test(m[0]) && !SPEED_CONTEXT_RE.test(clauseText)) continue;
      let decision = v.decision;
      if (v.category === 'scope' && /^\s*(?:\w+\s+){0,2}pages?\b/i.test(text.slice(end, end + 30))) decision = 'pages';
      out.push({ decision, value: word, start, end, kind: 'vague', category: v.category, reason: v.why });
    }
  }

  return out;
}

const SCREEN_TAB_COUNT_RE =
  /\b(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:[- ](?:main|core|key|separate|distinct))?[- ](?:screens?|tabs?)\b/gi;
const PAGE_LIST_CUE_RE =
  /\b(?:pages?|sections?|screens?|tabs?)\s+(?:for|including|include|such as|like|(?:are|will\s+be|should\s+be|would\s+be)(?=\s+[a-z][\w'’-]*(?:\s+[a-z][\w'’-]*)?\s*(?:,|&|\band\b|\bn\b)))\s+|\b(?:pages?|sections?|screens?|tabs?)\s*(?:\(\s*\d+\s*\))?\s*(?:only\s*)?:\s*/gi;
const SITE_COLON_HOME_LIST_RE =
  /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ]page\b[^.:\n]{0,60}:\s*(?=Home\b)/gi;
const SITE_PAREN_HOME_LIST_RE =
  /\b(?:web ?sites?|site|landing[- ]page|storefront)\b[^()\n]{0,45}\(\s*(?=Home\b)/gi;
const SITE_WITH_PAGES_RE =
  /\b(?:web ?sites?|site|landing[- ]page|storefront)\s+with\s+(?:(?:our|my|the)\s+)?/gi;
const SITE_WITH_PAGE_TOPICS: { value: string; re: RegExp }[] = [
  { value: 'Home page', re: /^home$/i },
  { value: 'About page', re: /^about(?:\s+(?:us|me))?$/i },
  { value: 'Services page', re: /^services$/i },
  { value: 'Pricing page', re: /^(?:pricing|prices)$/i },
  { value: 'Contact page', re: /^contact(?:\s+us)?$/i },
  { value: 'Gallery page', re: /^(?:photo\s+)?gallery$/i },
  { value: 'Portfolio page', re: /^portfolio$/i },
  { value: 'Menu page', re: /^menu$/i },
  { value: 'Team page', re: /^(?:our\s+)?team$/i },
  { value: 'FAQ page', re: /^faqs?$/i },
  { value: 'Reviews page', re: /^reviews$/i },
  { value: 'Testimonials page', re: /^testimonials?$/i },
  { value: 'Products page', re: /^products$/i },
  { value: 'Projects page', re: /^projects$/i },
  { value: 'Events page', re: /^events$/i },
  { value: 'News page', re: /^news$/i },
  { value: 'Careers page', re: /^careers$/i },
];
const INTEGRATE_VERB_RE = /\b(?:connect(?:ed|ing)?|integrat(?:e|ed|ion|ing)|sync(?:ed|ing)?|link(?:ed)? (?:to|with)|plug(?:ged)? into|hook(?:ed)? up)\b/i;
// The caller already checks the gap between the label and the separator. Starting at the
// separator avoids rescanning long pasted columns for every possible starting space.
const COLON_HEDGE_RE = /[:\-–—]\s*[*_]*(?:later|maybe|perhaps|optional|tbd|tbc|not sure|nice to have|undecided|if possible|phase (?:2|two|ii)|future|eventually)\b/gi;

/** A label answer such as ": later" directly after the item, within its clause. */
function colonAnswerAfter(text: string, c: Candidate, clause: Range, re: RegExp): Range | null {
  re.lastIndex = c.end;
  const m = re.exec(text);
  if (!m || m.index + m[0].length > clause.end) return null;
  if (!/^[\s*_)]*$/.test(text.slice(c.end, m.index))) return null;
  return { start: m.index, end: m.index + m[0].length };
}
const PAGE_STOP_RE = /\b(?:with|that|where|need|want|budget|launch|deadline|should|plus|also)\b/i;

const PRE_PAGES_ITEMS: { value: string; re: RegExp; checkHome?: boolean }[] = [
  { value: 'Home page', re: /\bhome$/i, checkHome: true },
  { value: 'About page', re: /\babout(?: us| me)?$/i },
  { value: 'Services page', re: /\bservices$/i },
  { value: 'Contact page', re: /\bcontact(?: us)?$/i },
  { value: 'Gallery page', re: /\b(?:photo )?gallery$/i },
  { value: 'Portfolio page', re: /\bportfolio$/i },
  { value: 'Pricing page', re: /\bpricing$/i },
  { value: 'FAQ page', re: /\bfaqs?$/i },
  { value: 'Blog page', re: /\bblog$/i },
  { value: 'Testimonials page', re: /\btestimonials?$/i },
  { value: 'Reviews page', re: /\breviews$/i },
  { value: 'Team page', re: /\b(?:our )?team$/i },
  { value: 'Projects page', re: /\bprojects$/i },
  { value: 'News page', re: /\bnews$/i },
  { value: 'Events page', re: /\bevents$/i },
  { value: 'Staff page', re: /\bstaff(?: profiles?)?$/i },
  { value: 'Products page', re: /\bproducts$/i },
  { value: 'Careers page', re: /\bcareers$/i },
  { value: 'Menu page', re: /\bmenu$/i },
  { value: 'Shop page', re: /\bshop$/i },
  { value: 'Privacy policy page', re: /\bprivacy policy$/i },
];

const PRE_PAGES_SEP_RE = /(?:,\s*(?:\band\b|\bor\b|\baur\b)|,|&|\/|\band\b|\bor\b|\baur\b)\s*$/i;

function pageNames(st: Structure): Candidate[] {
  const text = st.text;
  const raw: { c: Candidate; sentence: Range }[] = [];
  for (const p of PAGE_NAMES) {
    for (const m of text.matchAll(p.re)) {
      const start = m.index;
      const end = start + m[0].length;
      const word = m[0];
      const after = text.slice(end, end + 20);
      if (/^\s*(?:forms?|buttons?|details|block|info(?:rmation)?|me\b|you\b|bar\b)/i.test(after)) continue;
      if (/^home\b/i.test(word) && /^\s*(?:d[ée]cor|owners?|loans?|delivery|made|-based|services|linen)/i.test(after)) continue;
      if (p.needsCapitalOrPage) {
        const capital = /^[A-Z]/.test(word);
        const qualified = /\b(?:page|section|us|me)\b/i.test(word);
        if (!capital && !qualified) continue;
        if (!qualified && !/^\s*(?:$|[,;/&|\n.)]|(?:and|or|aur)\b)/.test(after)) continue;
      }
      // "6 landing sections (Hero, Logos, 3-Card Features, Pricing Toggle, FAQ, Footer)": names inside a
      // parenthetical headed by "section(s)" are page sections, not separate pages (KF-57).
      if (!/\b(?:page|section)\b/i.test(word)) {
        const beforeMatch = text.slice(0, start);
        const openParen = beforeMatch.lastIndexOf('(');
        if (openParen > beforeMatch.lastIndexOf(')') && /\bsections?\s*$/i.test(beforeMatch.slice(Math.max(0, openParen - 30), openParen))) {
          continue;
        }
      }
      const sentence = rangeAt(st.sentences, start) ?? { start: 0, end: text.length };
      raw.push({ c: { decision: 'pages', value: p.value, start, end, kind: 'pagename' }, sentence });
    }
  }
  const explicit: Candidate[] = [];
  const pushListedPageItem = (rawStart: number, rawEnd: number, unitSuffix: 'page' | 'screen' | 'tab' | 'section' = 'page') => {
    const r = trimRange(text, { start: rawStart, end: rawEnd });
    while (r.start < r.end && /["'“”‘’]/.test(text[r.start]!)) r.start++;
    while (r.end > r.start && /["'“”‘’]/.test(text[r.end - 1]!)) r.end--;
    if (r.start >= r.end) return;
    const chunk = text.slice(r.start, r.end).trim();
    if (!chunk || chunk.length > 35 || chunk.split(/\s+/).length > 4) return;
    if (/^(?:a|an|the)\s+(?:contact|booking|enquiry|inquiry|order|registration|sign-?up|search|login)\b/i.test(chunk)) return;
    if (raw.some((x) => x.c.start < r.end && x.c.end > r.start)) return;
    if (explicit.some((x) => x.start < r.end && x.end > r.start)) return;
    if (unitSuffix === 'page') {
      const named = PAGE_NAMES.find((p) => new RegExp(`^(?:${p.re.source})$`, 'i').test(chunk));
      if (named) {
        explicit.push({ decision: 'pages', value: named.value, start: r.start, end: r.end, kind: 'pagename' });
        return;
      }
    }
    if (/^(?:more|etc\.?|others?|soon|no|none|nope|n\/a|na|not\b|don'?t\b|do\s+not\b|we\b|i\b|they\b|skip\b)/i.test(chunk)) return;
    if (/^(?:my|your|their|his|her|its|the|a|an)\b/i.test(chunk)) return;
    if (/^our\b/i.test(chunk) && chunk.split(/\s+/).length === 2 && !/^[A-Z]/.test(chunk.split(/\s+/)[1] ?? '')) return;
    const val = chunk.charAt(0).toUpperCase() + chunk.slice(1).toLowerCase();
    const hasUnit = new RegExp(`\\b${unitSuffix}s?$`, 'i').test(val);
    const value = hasUnit ? val : `${val} ${unitSuffix}`;
    explicit.push({ decision: 'pages', value, start: r.start, end: r.end, kind: 'pagename' });
  };
  const parseListRange = (listStart: number, listEnd: number, unitSuffix: 'page' | 'screen' | 'tab' | 'section' = 'page') => {
    let cursor = listStart;
    const listSlice = text.slice(listStart, listEnd);
    // "home, about, treatments n contact": chat English writes "n" for "and".
    const sepRe = /\s*(?:,\s*(?:and|or|aur|n)\s+|,|&|\band\b|\bor\b|\baur\b|\s\bn\b(?=\s))\s*/gi;
    for (const s of listSlice.matchAll(sepRe)) {
      pushListedPageItem(cursor, listStart + s.index, unitSuffix);
      cursor = listStart + s.index + s[0].length;
    }
    pushListedPageItem(cursor, listEnd, unitSuffix);
  };
  for (const m of text.matchAll(PAGE_LIST_CUE_RE)) {
    const listStart = m.index + m[0].length;
    const clause = rangeAt(st.clauses, listStart) ?? { start: listStart, end: text.length };
    const slice = text.slice(listStart, clause.end);
    const stop = PAGE_STOP_RE.exec(slice);
    const listEnd = stop ? listStart + stop.index : clause.end;
    const listSlice = text.slice(listStart, listEnd);
    if (/^\s*(?:(?:we|i|they)\s+(?:don'?t|do\s+not|won'?t|will\s+not|never)\b|no\b|none\b|nope\b|not\s+(?:needed|required|wanted|included)|skip\b|out\s+of\s+scope)/i.test(listSlice)) continue;
    const unitSuffix: 'page' | 'screen' | 'tab' | 'section' = /\bscreens?\b/i.test(m[0]) ? 'screen' : /\btabs?\b/i.test(m[0]) ? 'tab' : /\bsections?\b/i.test(m[0]) ? 'section' : 'page';
    // "Landing page for our coffee brand": a singular cue with one item names a purpose, not a page list.
    const plural = /\b(?:pages|sections|screens|tabs)\b/i.test(m[0]) || m[0].includes(':');
    // "a merch section for t-shirts and mugs" / "a page for our bakery, Webflow only": one section described, not a list.
    if (!plural) continue;
    parseListRange(listStart, listEnd, unitSuffix);
  }
  // "4-page marketing website built on Squarespace: Home, Treatments, Clinicians, and Book a Visit"
  for (const m of text.matchAll(SITE_COLON_HOME_LIST_RE)) {
    const listStart = m.index + m[0].length;
    const clause = rangeAt(st.clauses, listStart) ?? { start: listStart, end: text.length };
    const slice = text.slice(listStart, clause.end);
    const stop = PAGE_STOP_RE.exec(slice);
    const listEnd = stop ? listStart + stop.index : clause.end;
    parseListRange(listStart, listEnd, 'page');
  }
  // "landing site on Webflow (Home, Corporate Training, Case Studies)" / "Framer site (Home, Film Lineup, ...)"
  for (const m of text.matchAll(SITE_PAREN_HOME_LIST_RE)) {
    const listStart = m.index + m[0].length;
    const close = text.indexOf(')', listStart);
    if (close < 0 || close - listStart > 140) continue;
    parseListRange(listStart, close, 'page');
  }
  // "a simple site with our services and prices" -> Services page, Pricing page
  for (const m of text.matchAll(SITE_WITH_PAGES_RE)) {
    const listStart = m.index + m[0].length;
    const clause = rangeAt(st.clauses, listStart) ?? { start: listStart, end: text.length };
    const listSlice = text.slice(listStart, clause.end);
    const sepRe = /\s*(?:,\s*(?:and|&)\s+|,\s*|\s+and\s+|\s*&\s*)/gi;
    const matched: Candidate[] = [];
    let cursor = listStart;
    const tryTopic = (a: number, b: number): boolean => {
      const r = trimRange(text, { start: a, end: b });
      if (r.start >= r.end) return false;
      const chunk = text.slice(r.start, r.end).replace(/^(?:our|my|the)\s+/i, '');
      const offset = text.slice(r.start, r.end).length - chunk.length;
      const topic = SITE_WITH_PAGE_TOPICS.find((t) => t.re.test(chunk));
      if (!topic) return false;
      matched.push({ decision: 'pages', value: topic.value, start: r.start + offset, end: r.end, kind: 'pagename' });
      return true;
    };
    let stopped = false;
    for (const s of listSlice.matchAll(sepRe)) {
      if (!tryTopic(cursor, listStart + s.index)) { stopped = true; break; }
      cursor = listStart + s.index + s[0].length;
    }
    if (!stopped) tryTopic(cursor, clause.end);
    if (matched.length >= 2) {
      for (const c of matched) {
        if (!raw.some((x) => x.c.start < c.end && x.c.end > c.start) && !explicit.some((x) => x.start < c.end && x.end > c.start)) {
          explicit.push(c);
        }
      }
    }
  }
  for (const m of text.matchAll(/\b(?:pages|sections)\b/gi)) {
    const clause = rangeAt(st.clauses, m.index) ?? { start: 0, end: text.length };
    // General capitalized list ending before "pages": "Home, New Arrivals, Kurtas, Home Linen, Our Weavers, aur Size Guide pages"
    const beforePages = text.slice(clause.start, m.index);
    const homeLead = /\bHome\s*,\s*/.exec(beforePages);
    if (homeLead && beforePages.length - homeLead.index <= 140) {
      parseListRange(clause.start + homeLead.index, m.index, 'page');
    }
    let cursor = m.index;
    const found: Candidate[] = [];
    while (cursor > clause.start) {
      let slice = text.slice(clause.start, cursor);
      if (found.length > 0) {
        const sep = PRE_PAGES_SEP_RE.exec(slice);
        if (!sep) break;
        cursor -= sep[0].length;
        slice = text.slice(clause.start, cursor);
      }
      const trimmedEnd = slice.replace(/\s+$/, '').length;
      if (trimmedEnd === 0) break;
      const trimmedSlice = slice.slice(0, trimmedEnd);
      const itemEnd = clause.start + trimmedEnd;
      let bestMatch: { value: string; len: number; checkHome?: boolean } | null = null;
      for (const item of PRE_PAGES_ITEMS) {
        const im = item.re.exec(trimmedSlice);
        if (im && (!bestMatch || im[0].length > bestMatch.len)) {
          bestMatch = { value: item.value, len: im[0].length, checkHome: item.checkHome };
        }
      }
      if (!bestMatch) break;
      const itemStart = itemEnd - bestMatch.len;
      if (bestMatch.checkHome && /^\s*(?:d[ée]cor|owners?|loans?|delivery|made|-based|services|linen)/i.test(text.slice(itemEnd, itemEnd + 20))) {
        break;
      }
      found.push({ decision: 'pages', value: bestMatch.value, start: itemStart, end: itemEnd, kind: 'pagename' });
      cursor = itemStart;
    }
    if (found.length === 1 && /^about$/i.test(text.slice(found[0]!.start, found[0]!.end))) {
      found.length = 0;
    }
    found.reverse();
    for (const c of found) {
      if (!raw.some((x) => x.c.start < c.end && x.c.end > c.start) && !explicit.some((x) => x.start < c.end && x.end > c.start)) {
        explicit.push(c);
      }
    }
  }
  const filtered = raw
    .filter(({ c, sentence }) => {
      const s = text.slice(sentence.start, sentence.end);
      if (/\b(?:pages?|sections?|navigation|menu|structure|sitemap)\b/i.test(s)) return true;
      if (/page|section/i.test(text.slice(c.start, c.end))) return true;
      const sameSentence = raw.filter((o) => o.sentence.start === sentence.start && o.c.value !== c.value);
      return sameSentence.length >= 1;
    })
    .map(({ c }) => c);
  return [...filtered, ...explicit];
}

/* ------------------------------------------------------------- context rules */

/** The next clause of the same sentence, when all it does is doubt this one ("but nobody has agreed to it"). */
export function trailingDoubt(st: Structure, clause: Range): Range | null {
  const i = st.clauses.findIndex((cl) => cl.start <= clause.start && clause.start < cl.end);
  const next = i >= 0 ? st.clauses[i + 1] : undefined;
  if (!next) return null;
  if (!st.sentences.some((s) => s.start <= clause.start && next.end <= s.end)) return null;
  const t = trimRange(st.text, next);
  return t.start < t.end && TRAILING_DOUBT_RE.test(st.text.slice(t.start, t.end)) ? t : null;
}

function hedgeFor(st: Structure, clause: Range, phrase: Range, c: Candidate, hedges: Range[], includeInside = false): Range | null {
  const text = st.text;
  let lead: Range | null = null;
  let best: Range | null = null;
  // Hedges are sorted by start: jump to this clause (a long paste can carry hundreds of them; critic review, 11 Dec).
  let lo = 0;
  let hi = hedges.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (hedges[mid]!.start < clause.start) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < hedges.length; i++) {
    const h = hedges[i]!;
    if (h.start >= clause.end) break;
    if (!includeInside && h.start >= c.start && h.end <= c.end) continue; // hedge word inside the item itself
    if (h.end > clause.end) continue;
    if (h.start >= phrase.start && h.end <= phrase.end) {
      best = best ? union(best, h) : h;
      continue;
    }
    if (lead || h.end > c.start) continue;
    const between = text.slice(h.end, c.start);
    const afterComma = between.includes(',') ? between.slice(between.lastIndexOf(',') + 1) : '';
    if (
      !/[;]|,\s*(?:but|however|though|yet)\b/i.test(between) &&
      (!afterComma || !NEW_POSITIVE_CLAUSE_RE.test(afterComma)) &&
      !/,\s*(?:we|i|they)\s+(?:definitely|must|certainly|for\s+sure)\b/i.test(between)
    ) {
      lead = h;
    }
  }
  return best ?? lead ?? conditionLead(st, clause, hedges);
}

/**
 * "Blog (maybe).", "Gallery, maybe.", "Newsletter signup (optional)": a doubt that follows the item with nothing
 * between them but punctuation, and nothing after it in the clause, is about that item (critic review, 11 Dec).
 */
function trailingHedge(text: string, clause: Range, c: Candidate, hedges: Range[], others: Candidate[]): Range | null {
  let lo = 0;
  let hi = hedges.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (hedges[mid]!.start < c.end) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < hedges.length; i++) {
    const h = hedges[i]!;
    if (h.start >= clause.end + 2) break;
    // "Newsletter signup (optional)": the item's own last words may sit between it and the doubt, another item may not.
    const gap = text.slice(c.end, h.start);
    if (!/^[\s,(\[–—-]*$/.test(gap) && !/^\s+[\w-]+(?:\s+[\w-]+)?\s*[,(\[–—-]+\s*$/.test(gap)) continue;
    if (h.start - c.end > 40 || others.some((o) => o !== c && o.start >= c.end && o.start < h.start)) continue;
    const tail = text.slice(h.end, Math.max(h.end, clause.end));
    if (/^[\s)\].!?,;:]*$/.test(tail) || /^\s*\)/.test(tail)) return h;
  }
  return null;
}

/** A line that is only a doubt ("Maybe", "Optional:") with the item on the next line: "Maybe\r\na blog". */
const HEDGE_ONLY_LINE_RE = /(?:^|[.!?]\s+|\n)\s*((?:and\s+|or\s+)?(?:maybe|perhaps|possibly|probably|optional(?:ly)?|tentatively|ideally|if possible|not sure|maybe later|later))\s*[:,–—-]?[ \t]*\r?\n[ \t]*$/i;
function lineHedge(text: string, sentence: Range): Range | null {
  const before = text.slice(Math.max(0, sentence.start - 80), sentence.start);
  const m = HEDGE_ONLY_LINE_RE.exec(before);
  if (!m || !m[1]) return null;
  const at = sentence.start - before.length + m.index + m[0].indexOf(m[1]);
  return { start: at, end: at + m[1].length };
}

/**
 * "Online payments only if it is free", "Unless it costs more, add a wishlist", "Agar budget ho toh blog bhi",
 * "If our grant clears, a tracker too": an item that depends on money, approval or someone asking is not yet
 * asked for. A condition about the visitor ("pay online if they want") is a feature rule and is left alone.
 */
const CONDITION_DOUBT_RE = /\b(?:only\s+if|unless|provided\s+(?:that\s+)?(?=it|the|we|our|there)|as\s+long\s+as|depending\s+on\s+(?:the\s+)?(?:budget|cost|price|funds?|funding)|agar\b[^.?!;]{0,50}?\b(?:toh|to|tho)\b|if\s+(?!(?:a\s+|the\s+|our\s+|any\s+)?(?:customers?|users?|visitors?|buyers?|guests?|patients?|students?|parents?|members?|people|they|you)\b)[^.?!;,]{0,50}?\b(?:allows?|permits?|clears?|crosses|approves?|approved|grows?|increases?|picks\s+up|works?\s+out|asks?\s+for\s+(?:it|them|this|that)|is\s+(?:free|cheap|affordable|possible|feasible|easy)|costs?|budget|grant|funding|money|afford))/i;
const conditionMemo = new WeakMap<Structure, Map<string, Range | null>>();
function conditionDoubt(st: Structure, clause: Range, sentence: Range): Range | null {
  let memo = conditionMemo.get(st);
  if (!memo) { memo = new Map(); conditionMemo.set(st, memo); }
  const key = `${clause.start}:${sentence.start}`;
  if (memo.has(key)) return memo.get(key)!;
  const r = conditionDoubtUncached(st, clause, sentence);
  memo.set(key, r);
  return r;
}
function conditionDoubtUncached(st: Structure, clause: Range, sentence: Range): Range | null {
  const text = st.text;
  const own = CONDITION_DOUBT_RE.exec(text.slice(clause.start, clause.end));
  if (own) return { start: clause.start + own.index, end: clause.start + own.index + own[0].length };
  let lo = 0;
  let hi = st.clauses.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (st.clauses[mid]!.end <= clause.start) lo = mid + 1; else hi = mid; }
  const prev = lo > 0 ? st.clauses[lo - 1] : undefined;
  if (!prev || prev.start < sentence.start) return null;
  const pt = text.slice(prev.start, prev.end);
  const lead = /^\s*(?:and\s+|but\s+|also\s+)?(?:only\s+if|if|unless|agar|provided|as\s+long\s+as)\b/i.test(pt) ? CONDITION_DOUBT_RE.exec(pt) : null;
  return lead ? { start: prev.start + lead.index, end: prev.start + lead.index + lead[0].length } : null;
}

/** A clause that is nothing but a condition ("If budget allows", "Budget permitting", "If time permits"). */
const CONDITION_ONLY_RE = /^\s*(?:and\s+|but\s+)?(?:if (?:the )?(?:budget|time|money) (?:allows|permits)|(?:budget|time) permitting|if (?:there(?:'s| is) )?(?:budget|money|time) (?:left|remaining|to spare)|if possible|if (?:needed|required))\s*[,;:-]?\s*$/i;

/**
 * "If budget allows, add a language switch": the condition is its own clause, so the hedge inside it would
 * miss the request after the comma. A condition-only clause right before, in the same sentence, governs it.
 */
function conditionLead(st: Structure, clause: Range, hedges: Range[]): Range | null {
  const sentence = st.sentences.find((s) => s.start <= clause.start && s.end >= clause.end);
  if (!sentence) return null;
  const prev = st.clauses.filter((c) => c.end <= clause.start && c.start >= sentence.start).pop();
  if (!prev || !CONDITION_ONLY_RE.test(st.text.slice(prev.start, prev.end))) return null;
  return hedges.find((h) => h.start >= prev.start && h.end <= prev.end) ?? null;
}

const NEW_POSITIVE_CLAUSE_RE = /^\s*(?:and\s+|but\s+|so\s+)?(?:we|they|people|customers|buyers|users|clients|students|parents|guests|patients|visitors|members|devotees|i|you|our\s+\w+|the\s+\w+)\s+(?:will|can|could|would|should|just|already|usually|always|currently|use|call|message|pay|order|contact|book|prefer|reach|text|email|send|come|go)\b/i;

/** "build it on", "host the site on": the thing after the preposition is what it is built with, not a place. */
const BUILD_ON_RE = /\b(?:build|built|make|made|create|host|hosted|run|design|develop|deploy|put|base|code|launch|move|migrate|keep)\s+(?:it|this|that|them|(?:the|our|my|a|an)\s+[\w-]+(?:\s+[\w-]+)?)?\s*$/i;
const LOCATIVE_LEAD_RE = /\b(?:on|onto|at|across|throughout|inside|within)\s+(?:the\s+|our\s+|my\s+|your\s+|their\s+|this\s+|that\s+|a\s+|an\s+)?(?:new\s+|own\s+|main\s+|whole\s+)?$/i;
/** "No login for the app": the app is what the login would be for. "Not looking for a website" still excludes it. */
const FOR_DELIVERABLE_LEAD_RE = /(?<!\b(?:looking|searching|asking|paying|budget|need|needs|want|wants|requirement|request))\s+for\s+(?:the\s+|our\s+|my\s+|this\s+)(?:new\s+|own\s+)?$/i;

function isNegated(
  text: string,
  clause: Range,
  phrase: Range,
  c: Candidate,
  pre: Range[],
  post: Range[],
): boolean {
  const isLabelPostNegation = (n: Range) => /:\s*$/.test(text.slice(n.start, n.end));
  for (const n of pre) {
    if (n.end <= c.start && n.start >= clause.start) {
      // "I do not want patients writing anything directly on our website", "no pop-ups on the site": a thing named
      // after a place preposition is where the ruled-out thing would happen, not what is ruled out (blind set A2-17).
      // "Hold off on booking" keeps its negation: nothing stands between the cue and the preposition.
      // Only a place (the site, a page) can be "where": "Do not build it on WordPress" still rules WordPress out.
      const gap = text.slice(n.end, c.start);
      if (c.decision === 'deliverable' || c.decision === 'pages') {
        const place = LOCATIVE_LEAD_RE.exec(gap) ?? (c.decision === 'deliverable' ? FOR_DELIVERABLE_LEAD_RE.exec(gap) : null);
        const before = place ? gap.slice(0, place.index) : '';
        if (place && /\w/.test(before) && !BUILD_ON_RE.test(before)) continue;
      }
      // Colon labels like "**Not needed:** shop" or "Out of scope: payments" apply to items after ':' in this clause.
      if (isLabelPostNegation(n) && n.start < clause.start) continue;
      // Double negation ("cannot launch without payments", "do not skip SEO") is mandatory, never an exclusion.
      const negWord = text.slice(n.start, n.end).trim();
      // "Everything else stays the same except I now want X": "except" introduces an addition here.
      if (/^except/i.test(negWord) && /^\s*(?:for\s+)?(?:that\s+)?(?:i|we)\s+(?:now\s+|also\s+|really\s+)?(?:want|need|would like|'d like|’d like|require)\b/i.test(text.slice(n.end, c.start))) continue;
      if (DOUBLE_NEG_TRIGGER_RE.test(negWord) && DOUBLE_NEG_BEFORE_RE.test(text.slice(clause.start, n.start))) {
        continue;
      }
      if (DOUBLE_NEG_BEFORE_RE.test(negWord) && /\b(?:without|skip(?:ping)?|omit(?:ting)?|exclud(?:e|ing)|avoid(?:ing)?|leave\s+out)\b/i.test(text.slice(n.end, c.start))) {
        continue;
      }
      if (!isLabelPostNegation(n)) {
        const between = text.slice(n.end, c.start);
        const commaIdx = between.indexOf(',');
        if (commaIdx >= 0) {
          // 'without signing in, and our team wants ...' starts a separate request. Keep bare lists negated.
          if (/^without$/i.test(negWord) && /,\s*(?:and\s+)?(?:we|i|(?:our|the|my)\s+[\w-]+)\s+(?:wants?|needs?|requires?|would like)\b/i.test(between)) continue;
          const beforeComma = between.slice(0, commaIdx);
          const afterComma = text.slice(n.end + commaIdx + 1, clause.end);
          if (/\b(?:for now|right now|at launch|yet|in v1|initially)\b/i.test(beforeComma)
            || /\b(?:only|instead)\b/i.test(afterComma)) {
            continue;
          }
          // "No checkout or cart, buyers will message us on WhatsApp": a new subject and verb after the comma
          // starts a positive clause, and the negation does not reach into it.
          const lastComma = between.lastIndexOf(',');
          if (NEW_POSITIVE_CLAUSE_RE.test(between.slice(lastComma + 1))) continue;
          // "with a blog, no payments, and a contact form": a positive item introduced after ", and" exits the exclusion.
          if (
            (/^(?:no|not|never)\b/i.test(negWord) && /,\s*and\s+/i.test(between) && !/\b(?:no|not|never|nor|without)\b/i.test(between.slice(lastComma + 1))) ||
            (/^without$/i.test(negWord) && !/,[^,]*,/.test(between) && /,\s*and\s+(?:a|an)\s+$/i.test(between))
          ) continue;
        }
      }
      return true;
    }
  }
  for (const n of post) {
    if (n.start >= c.end && n.end <= clause.end) {
      // Avoid negating an earlier phrase when post-negation is attached after a comma/and to a later phrase,
      // unless they belong to the same phrase or only join via "or" / "and".
      if (n.start <= phrase.end || !/[,;]/.test(text.slice(c.end, n.start))) return true;
    }
  }
  // Form-label negated answer ("Payments: we don't need payments", "Blog section: we don't need a blog"):
  // when the candidate sits in the label before ':', check if the answer immediately after ':' negates the label itself
  // (not a positive answer followed by "without/instead of <other thing>" such as "Payments: Stripe without PayPal").
  const afterCand = text.slice(c.end, clause.end);
  const labelColon = /^[\s*_)]*(?:section|page|feature|module|area|option|system|support|tab)?[\s*_)]*:\s*/i.exec(afterCand);
  if (labelColon) {
    const beforeLabel = text.slice(clause.start, c.start).replace(/^[\s\-*•*_]+/, '');
    if (beforeLabel.length === 0) {
      const valStart = c.end + labelColon[0].length;
      const valTail = text.slice(valStart, clause.end);
      const firstBreak = valTail.search(/[,;]/);
      const valHeadEnd = firstBreak >= 0 ? valStart + firstBreak : clause.end;
      const valHead = text.slice(valStart, valHeadEnd);
      if (!/^\s*(?:yes|yep|yeah|sure|required|needed)\b/i.test(valHead)) {
        const directLabelNegRe =
          /^\s*(?:(?:we|i|they|clients?|users?|customers?|visitors?|our\s+\w+|the\s+\w+)\s+)?(?:really\s+|definitely\s+|probably\s+|simply\s+|just\s+|can\s+)?(?:don'?t|do\s+not|doesn'?t|does\s+not|won'?t|will\s+not|must\s+not|mustn'?t|shouldn'?t|should\s+not|never|no\s+need|not\s+(?:needed|required|wanted|included|necessary|in\s+scope|interested|looking|building|adding|including)|none|no\b(?!\s+(?:later|more|less|matter|one|rush|hurry|worries|problem|doubt))|nope|n\/a|skip|omit|exclude|excluded|leave\s+out|drop|avoid|forget|out\s+of\s+scope)/i;
        if (directLabelNegRe.test(valHead)) {
          // Still honor double negation ("Payments: we cannot launch without payments").
          const firstPre = pre.find((n) => n.start >= valStart && n.end <= valHeadEnd);
          const isDoubleNeg = Boolean(
            firstPre &&
              DOUBLE_NEG_TRIGGER_RE.test(text.slice(firstPre.start, firstPre.end).trim()) &&
              DOUBLE_NEG_BEFORE_RE.test(text.slice(valStart, firstPre.start)),
          );
          if (!isDoubleNeg) return true;
        }
        for (const n of post) {
          if (n.start >= valStart && n.end <= valHeadEnd && !/\b(?:without|instead\s+of|rather\s+than|except)\b/i.test(text.slice(valStart, n.start))) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/** Same-decision items in one clause joined by "or" become one alternative finding. */
function groupAlternatives(request: string, st: Structure, items: { f: Finding; c: Candidate; clause: Range }[]): Finding[] {
  const out: Finding[] = [];
  const used = new Set<Finding>();
  const byClause = new Map<string, { f: Finding; c: Candidate; clause: Range }[]>();
  for (const it of items) {
    const k = `${it.clause.start}:${it.f.decision}`;
    byClause.set(k, [...(byClause.get(k) ?? []), it]);
  }
  const groupable = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'platform', 'budget']);
  for (const group of byClause.values()) {
    const decision = group[0]!.f.decision;
    if (!groupable.has(decision)) continue;
    group.sort((a, b) => a.c.start - b.c.start);
    const chains: (typeof group)[] = [];
    let chain: typeof group = [group[0]!];
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1]!;
      const cur = group[i]!;
      const between = request.slice(prev.c.end, cur.c.start);
      const isAlt = (/\b(?:or|either)\b/i.test(between) || /^\s*\/\s*$/.test(between)) && !/\b(?:and|plus|aur|as well as)\b|&|,/i.test(between);
      if (isAlt) chain.push(cur);
      else {
        chains.push(chain);
        chain = [cur];
      }
    }
    chains.push(chain);
    for (const ch of chains) {
      const clauseText = request.slice(ch[0]!.clause.start, ch[0]!.clause.end);
      const options = decision === 'platform' && OPTIONS_CUE_RE.test(clauseText);
      const uniqueVals = [...new Set(ch.map((x) => x.f.value))];
      if (ch.length >= 2 && uniqueVals.length === 1 && !options) {
        ch.forEach((x) => used.add(x.f));
        const first = ch[0]!.c.start;
        const last = ch[ch.length - 1]!.c.end;
        const merged = make(request, decision, 'item', ch[0]!.f.label, uniqueVals[0]!, [{ start: first, end: last }], ch[0]!.f.reason);
        if (ch[0]!.f.relation) merged.relation = ch[0]!.f.relation;
        out.push(merged);
      } else if (ch.length >= 2 || options) {
        ch.forEach((x) => used.add(x.f));
        const spans = ch.map((x) => ({ start: x.c.start, end: x.c.end }));
        const value = uniqueVals.join(' or ');
        out.push(make(request, decision, 'alternative', 'unclear', options && uniqueVals.length === 1 ? `${value} (or another option)` : value, spans,
          options ? 'Options are offered rather than one choice.' : 'Two or more options are given, not one choice.'));
      }
    }
  }
  for (const it of items) if (!used.has(it.f)) out.push(it.f);
  void st;
  return out;
}

/** An item both excluded and asked for ("No login ... we need login") is a conflict: neither side is confirmed. */
/** A word that limits an exclusion to one way of building it ("custom", "our own", "home-made", "from scratch"). */
const BUILD_QUALIFIER_RE = /\b(?:custom|bespoke|home-?made|in-house|hand-?coded|(?:my|our)\s+own)(?:[\s-]+(?!(?:and|or|but|no|not|with|nor)\b)[\w-]+)?[\s-]+$/i;

const BUILT_HEAD_RE = /^\s+(?:engine|system|module|platform|software|plugin|solution|portal|tool|widget|backend|app)\b/i;

/**
 * Parts of one known item that can be ruled out on their own: "no in-app registration" leaves signing in with an
 * existing card (blind set A3), and "no push notifications" leaves order confirmations by SMS. Words that name no
 * part, or several, name the whole item.
 */
const ITEM_PARTS: Record<string, { part: string; re: RegExp }[]> = {
  'User login and accounts': [
    { part: 'sign-up', re: /\b(?:registration|register(?:s|ing)?|sign[- ]?up|enrol(?:l?ment|s|ling)?|creat(?:e|es|ing)|set(?:s|ting)?\s+up)\b/i },
    { part: 'sign-in', re: /\b(?:log ?-?in|sign[- ]?in|authentication)\b/i },
  ],
  Notifications: [
    { part: 'push', re: /\bpush\b/i },
    { part: 'sms', re: /\b(?:sms|texts?)\b/i },
    { part: 'email', re: /\be-?mail(?:s|ed)?\b/i },
    { part: 'whatsapp', re: /\bwhats ?app\b/i },
  ],
};

function itemPart(f: Finding): string | null {
  const parts = ITEM_PARTS[f.value];
  if (!parts) return null;
  const words = f.spans.map((s) => s.text).join(' ');
  const hits = parts.filter((p) => p.re.test(words));
  return hits.length === 1 ? hits[0]!.part : null;
}

/** "No customer logins" against "Customers must log in to see their past orders": one plain login, two names. */
const PLAIN_LOGIN_EXCLUSION_RE = /^(?:(?:user|customer|client|member|visitor|guest|student|patient)s?\s+)?(?:log\s*-?\s*ins?|logins?|sign\s*-?\s*ins?|accounts?|user\s+login\s+and\s+accounts|login\s+and\s+accounts)$/i;
/** An explicit ask to log in ("customers must log in to ...", "users should be able to sign in"), not "without a login". */
const LOGIN_ASK_RE = /\b(?:must|should|need\s+to|needs\s+to|have\s+to|has\s+to|can|will)\s+(?:(?:be\s+)?able\s+to\s+)?(?:log\s*-?\s*in|sign\s*-?\s*in|create\s+(?:an?\s+)?accounts?|register)\b/i;
const LOGIN_WORD_RE = /\b(?:log\s*-?\s*ins?|logins?|sign\s*-?\s*ins?|accounts?|register)\b/i;
/** The clause around a login item asks for it explicitly, and the exclusion is said somewhere else. */
function sameLoginConcept(request: string, st: Structure, x: Finding, f: Finding): boolean {
  if (!PLAIN_LOGIN_EXCLUSION_RE.test(x.value.trim()) || f.decision !== 'features') return false;
  if (!LOGIN_WORD_RE.test(`${f.value} ${f.spans.map((s) => s.text).join(' ')}`)) return false;
  const fc = f.spans[0] ? rangeAt(st.clauses, f.spans[0].start) : null;
  if (!fc || x.spans.some((xs) => xs.start < fc.end && xs.end > fc.start)) return false;
  return LOGIN_ASK_RE.test(request.slice(fc.start, fc.end));
}

/** An exclusion and a request name the same thing unless each names a different part of it. */
function samePart(x: Finding, f: Finding): boolean {
  const a = itemPart(x);
  const b = itemPart(f);
  return a === null || b === null || a === b;
}

function resolveIncludeExclude(request: string, st: Structure, findings: Finding[]): Finding[] {
  const removed = new Set<Finding>();
  const added: Finding[] = [];
  for (const x of findings) {
    if (x.kind !== 'exclusion' || (x.label !== 'confirmed' && x.label !== 'unclear')) continue;
    // "Our lawyer says the app must never send automated emails", "Maybe no login": a tentative or relayed exclusion
    // against a request for the same thing is a conflict to ask about too (KF-50), never a Confirmed request beside it.
    const tentative = x.label === 'unclear';
    const xClause = x.spans[0] ? rangeAt(st.clauses, x.spans[0].start) : null;
    // An earlier clause that names the excluded thing in the client's words ("Also a pet-shop section for food
    // and toys" ... "Actually skip the pet-shop section"): items quoted inside that mention were asked for too.
    const xWords = (x.spans[0]?.text ?? '').trim().toLowerCase();
    const mentions: Range[] = [];
    if (xWords.length >= 4 && x.spans[0]) {
      const lower = request.toLowerCase();
      for (let at = lower.indexOf(xWords); at >= 0; at = lower.indexOf(xWords, at + 1)) {
        if (at + xWords.length <= x.spans[0].start && !(xClause && at >= xClause.start)) mentions.push({ start: at, end: at + xWords.length });
      }
    }
    const asked = findings.filter((f) => {
      if (f.kind !== 'item' || f.label !== 'confirmed' || f.decision === 'exclusions') return false;
      const inMention = f.spans.length > 0 && f.spans.every((sp) => mentions.some((m) => sp.start >= m.start && sp.end <= m.end));
      if (f.value !== x.value && !inMention && !(sameLoginConcept(request, st, x, f) && !removed.has(f))) return false;
      if (!samePart(x, f)) return false;
      // "Build a booking app for Android. No iOS app": an exclusion naming one OS never conflicts with an app for the other OS.
      if (x.value === 'Mobile app' && f.value === 'Mobile app') {
        const osOf = (raw: string) => {
          const hit = /\b(ios|iphone|ipad|android)\b/i.exec(raw);
          return hit ? (/android/i.test(hit[1]!) ? 'android' : 'ios') : null;
        };
        const xOs = osOf(`${x.spans[0]?.text ?? ''} ${xClause ? request.slice(xClause.start, xClause.end) : ''}`);
        const fClause = f.spans[0] ? rangeAt(st.clauses, f.spans[0].start) : null;
        const fText = `${f.spans[0]?.text ?? ''} ${fClause ? request.slice(fClause.start, fClause.end) : ''}`;
        const fHasIos = /\b(?:ios|iphone|ipad)\b/i.test(fText);
        const fHasAndroid = /\bandroid\b/i.test(fText);
        if (xOs === 'ios' && fHasAndroid && !fHasIos) return false;
        if (xOs === 'android' && fHasIos && !fHasAndroid) return false;
      }
      // Same-clause label + negated answer ("Payments: we don't need payments", "Blog section: we don't need a blog") is an exclusion, not a self-conflict.
      const fClause = f.spans[0] ? rangeAt(st.clauses, f.spans[0].start) : null;
      if (xClause && fClause && xClause.start === fClause.start && xClause.end === fClause.end) {
        const between = request.slice(f.spans[0]!.end, x.spans[0]!.start);
        if (/^[\s*_)]*(?:section|page|feature|module|area|option|system|support|tab)?[\s*_)]*:/i.test(between)) {
          removed.add(f);
          return false;
        }
      }
      return true;
    });
    if (!asked.length) {
      if (x.value === 'Mobile app') {
        const hit = /\b(ios|iphone|ipad|android)\b/i.exec(x.spans[0]?.text ?? '');
        if (hit) x.value = /android/i.test(hit[1]!) ? 'Android app' : 'iOS app';
      }
      continue;
    }
    // "Do not build any custom booking engine ... embed Calendly on the Book Now page": a qualified exclusion rules
    // out one way of building the thing, not the thing. The exclusion keeps the client's words; nothing conflicts.
    const xs = x.spans[0];
    const lead = xs ? request.slice(Math.max(xClause?.start ?? 0, xs.start - 30), xs.start) : '';
    const qual = xs ? BUILD_QUALIFIER_RE.exec(lead) : null;
    if (xs && qual) {
      const from = xs.start - lead.length + qual.index;
      // "custom booking engine": keep the head noun that names what would be built.
      const head = BUILT_HEAD_RE.exec(request.slice(xs.end, xs.end + 24));
      const to = xs.end + (head ? head[0].length : 0);
      const phrase = request.slice(from, to).trim();
      x.value = phrase.charAt(0).toUpperCase() + phrase.slice(1);
      x.spans = [span(request, { start: from, end: to })];
      continue;
    }
    // "No login needed for visitors. Staff will log in to the admin panel": ruled out for the public, asked for the
    // team. Two groups, not a contradiction; both keep the client's words.
    const xText = xClause ? request.slice(xClause.start, xClause.end) : '';
    if (PUBLIC_AUDIENCE_RE.test(xText) && !TEAM_NOUN_RE.test(xText) && asked.every((f) => {
      const c = f.spans[0] ? rangeAt(st.clauses, f.spans[0].start) : null;
      const t = c ? request.slice(c.start, c.end) : '';
      return (TEAM_NOUN_RE.test(t) || /^\W*(?:we|i)\b/i.test(t)) && !PUBLIC_AUDIENCE_RE.test(t);
    })) continue;
    // "Actually skip the online store" after asking for one: the later, revised word stands. The exclusion stays
    // Confirmed and what it takes back goes; without a revision cue the client is asked which is right.
    const xSentence = x.spans[0] ? rangeAt(st.sentences, x.spans[0].start) : null;
    const revised = !tentative && Boolean(xSentence && REVISION_CUE_RE.test(request.slice(xSentence.start, xSentence.end)))
      && asked.every((f) => f.spans[0]!.start < x.spans[0]!.start);
    // "Clients need to book classes directly in the app": the stated action around the asked words asks for the same
    // thing, so it is not Confirmed either while the client is asked which is right (blind set A3).
    const covering = findings.filter((g) => g !== x && !asked.includes(g) && g.kind === 'item' && g.label === 'confirmed'
      && g.decision === 'features'
      && asked.some((a) => a.spans.some((as) => g.spans.some((gs) => gs.start <= as.start && gs.end >= as.end))));
    if (revised) {
      for (const f of [...asked, ...covering]) removed.add(f);
      continue;
    }
    removed.add(x);
    for (const f of [...asked, ...covering]) removed.add(f);
    const seenRanges = new Set<string>();
    const ranges: Range[] = [];
    for (const f of [x, ...asked, ...covering]) {
      const at = f.spans[0]!.start;
      const r = trimRange(request, rangeAt(st.clauses, at) ?? { start: at, end: f.spans[0]!.end });
      const key = `${r.start}:${r.end}`;
      if (!seenRanges.has(key)) {
        seenRanges.add(key);
        ranges.push(r);
      }
    }
    const cf = make(request, asked[0]!.decision, 'conflict', 'unclear', x.value, ranges, tentative
      ? 'The request asks for this, and a tentative or relayed line rules it out. Check which holds.'
      : 'The request both rules this out and asks for it.');
    cf.relation = { subject: x.value, polarity: 'unclear', phase: 'current', ambiguous: true };
    added.push(cf);
  }
  return [...findings.filter((f) => !removed.has(f)), ...added];
}

/** Words that hand the finished work over: "send the finished page by", "must reach us by", "is due on". */
const DELIVERY_LEAD_RE =
  /\b(?:send|sent|deliver(?:ed|s)?|submit(?:ted|s)?|hand(?:ed)?\s+(?:[\w-]+\s+){0,3}?over|handover|reach(?:es)?\s+(?:us|me)|get\s+(?:it|them|the\s+[\w-]+)\s+to\s+(?:us|me)|turn(?:ed)?\s+(?:it\s+|them\s+)?in|due|deadline)\b/i;
/** Words for the day the client puts something out: "the app launches on", "our conference on". */
const LAUNCH_LEAD_RE = /\b(?:launch(?:es|ed|ing)?|go(?:es)?\s+live|live|opens?|opening|premieres?|is\s+released|releases?|conference|wedding|summit|expo|marathon|festival|concert|event|fair|tournament|seminar|ceremony|demo)\b/i;

/** A date's own words: its clause up to the date, after the last comma, semicolon or joining word. */
function dateLead(request: string, st: Structure, f: Finding): string {
  const at = f.spans[0]!.start;
  const clause = rangeAt(st.clauses, at) ?? { start: 0, end: request.length };
  const lead = request.slice(clause.start, at);
  const cut = [...lead.matchAll(/[,;]|\b(?:but|while|then|so|and)\b/gi)].pop();
  return cut ? lead.slice((cut.index ?? 0) + cut[0].length) : lead;
}

/** Two dates where the work is handed over before something launches: the delivery date and the launch date. */
function deliveryBeforeLaunch(request: string, st: Structure, parts: Finding[]): { delivery: Finding; launch: Finding } | null {
  const iso = (f: Finding) => /\((\d{4}-\d{2}-\d{2})\)$/.exec(f.value)?.[1] ?? null;
  const roles = parts.map((f) => {
    const lead = dateLead(request, st, f);
    return { f, delivery: DELIVERY_LEAD_RE.test(lead), launch: LAUNCH_LEAD_RE.test(lead) };
  });
  const delivery = roles.filter((r) => r.delivery);
  const launch = roles.filter((r) => !r.delivery && r.launch);
  if (delivery.length !== 1 || launch.length !== 1) return null;
  const d = iso(delivery[0]!.f);
  const l = iso(launch[0]!.f);
  return d && l && d < l ? { delivery: delivery[0]!.f, launch: launch[0]!.f } : null;
}

/** Different confirmed or revised values for one decision become a single Unclear conflict. */
function resolveConflicts(request: string, st: Structure, findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  const keyed = new Map<DecisionKey, Finding[]>();
  const conflictable = new Set<DecisionKey>(['deadline', 'pages', 'budget']);
  const revConflictable = new Set<DecisionKey>(['deliverable', 'platform']);
  // "Launch on 20 January ... In March we'd like to add a merch store": March dates a later addition, not the launch.
  const phaseDate = (f: Finding) => {
    const sp = f.spans[0];
    if (f.decision !== 'deadline' || !sp) return false;
    const s = rangeAt(st.sentences, sp.start);
    return Boolean(s && findCues(request, s.start, s.end).cues.some((c) => c.side === 'later' && c.timing && c.start <= sp.start && c.end >= sp.end));
  };
  const hasOtherDeadline = findings.some((f) => f.decision === 'deadline' && f.kind === 'item' && f.label === 'confirmed' && !phaseDate(f));
  for (const f of findings) {
    if (hasOtherDeadline && phaseDate(f)) {
      out.push({ ...f, label: 'unclear', reason: 'A date for something added after launch, not the launch deadline.' });
      continue;
    }
    const hedgedComparable = f.kind === 'hedge' && conflictable.has(f.decision) && isComparable(f);
    const unclearCalendarDeadline =
      f.decision === 'deadline' && f.kind === 'item' && f.label === 'unclear' && /\(\d{4}-\d{2}(?:-\d{2})?\)$/.test(f.value);
    const revisedUnclearBudget =
      f.decision === 'budget' && f.kind === 'item' && f.label === 'unclear' && f.spans[0] &&
      findings.some((prev) => prev.decision === 'budget' && prev.kind === 'item' && prev.label === 'confirmed' && prev.spans[0] &&
        prev.spans[0].end <= f.spans[0]!.start && f.spans[0]!.start - prev.spans[0].end <= 90 &&
        /\b(?:actually|correction|instead|wait|sorry|change)\b/i.test(request.slice(prev.spans[0].end, f.spans[0]!.start)));
    if ((conflictable.has(f.decision) && ((f.kind === 'item' && f.label === 'confirmed') || hedgedComparable || unclearCalendarDeadline || revisedUnclearBudget) && isComparable(f))
      || (revConflictable.has(f.decision) && f.kind === 'item' && f.label === 'confirmed')) {
      keyed.set(f.decision, [...(keyed.get(f.decision) ?? []), f]);
    } else out.push(f);
  }
  for (const [decision, list] of keyed) {
    const distinct = new Map<string, Finding>();
    for (const f of list) {
      const k = compareKey(f);
      if (!distinct.has(k)) distinct.set(k, f);
    }
    let parts = [...distinct.values()].sort((a, b) => a.spans[0]!.start - b.spans[0]!.start);
    if (parts.length >= 2 && conflictable.has(decision)) {
      // A spoken or written correction replaces the earlier value: "six pages, actually no, make that five",
      // "by the 10th of March, no wait, 10th April", "ignore the earlier deadline of 3 March, the new date is 17 March".
      const gone = superseded(request, parts);
      if (gone.size) {
        parts = parts.filter((p) => !gone.has(p));
        const keep = new Set(parts.map(compareKey));
        const kept = list.filter((f) => keep.has(compareKey(f)));
        if (parts.length === 1) {
          out.push(...kept);
          continue;
        }
        list.length = 0;
        list.push(...kept);
      }
    }
    if (parts.length >= 2) {
      if (decision === 'budget' && parts.length === 2) {
        const reconciled = reconcileTaxPair(request, st, parts[0]!, parts[1]!);
        if (reconciled) {
          out.push(reconciled);
          continue;
        }
      }
      if (revConflictable.has(decision)) {
        const laterHasRev = parts.slice(1).some((p) => {
          const s = rangeAt(st.sentences, p.spans[0]!.start) ?? rangeAt(st.clauses, p.spans[0]!.start);
          return s ? REVISION_CUE_RE.test(request.slice(s.start, s.end)) : false;
        });
        if (!laterHasRev) {
          out.push(...list);
          continue;
        }
      }
      // "The app launches on 15 May. Send the finished page by 10 May": the work is due before the launch, so the
      // delivery date is the deadline and the launch is when the client uses the work, not a second deadline (KF-51).
      if (decision === 'deadline' && parts.length === 2) {
        const due = deliveryBeforeLaunch(request, st, parts);
        if (due) {
          const key = compareKey(due.delivery);
          const when = due.launch.spans[0]!.text.replace(/^on\s+/i, '');
          out.push(...list.filter((f) => compareKey(f) === key).map((f) => ({ ...f, reason: `Due before the launch on ${when}.` })));
          continue;
        }
      }
      // If two vague month mentions are joined as "between X and Y" in one clause, make it a range.
      if (decision === 'deadline' && parts.length === 2 && parts.every((p) => /\(\d{4}-\d{2}\)$/.test(p.value))) {
        const c0 = rangeAt(st.clauses, parts[0]!.spans[0]!.start);
        const c1 = rangeAt(st.clauses, parts[1]!.spans[0]!.start);
        const between = request.slice(parts[0]!.spans[0]!.end, parts[1]!.spans[0]!.start);
        if (c0 && c1 && c0.start === c1.start && /^\s*(?:and|to|-|–)\s*$/i.test(between)) {
          const start = parts[0]!.spans[0]!.start;
          const end = parts[1]!.spans[0]!.end;
          out.push(make(request, 'deadline', 'alternative', 'unclear', request.slice(start, end), [{ start, end }],
            'A date range is given, not one fixed date.'));
          continue;
        }
      }
      // A date inside a long hedged quote ("my brother says the launch event is on 15 November so I am not sure") is quoted by the date alone.
      const quoted = (f: Finding) => {
        const date = decision === 'deadline' && f.kind === 'hedge' ? f.value.replace(/\s*\(\d{4}-\d{2}(?:-\d{2})?\)$/, '') : '';
        return f.spans.map((sp) => {
          const at = date && date !== f.value ? sp.text.indexOf(date) : -1;
          return at >= 0 ? { start: sp.start + at, end: sp.start + at + date.length, text: date } : sp;
        });
      };
      const spans = parts.flatMap(quoted);
      const value = parts.map((f) => quoted(f)[0]!.text).join(' or ');
      const reason = decision === 'deadline'
        ? 'The request gives two different dates.'
        : decision === 'pages'
          ? 'The request gives two different page counts.'
          : decision === 'budget'
            ? 'The request gives two different amounts.'
            : decision === 'platform'
              ? 'The request switches or contradicts the platform choice.'
              : 'The request contradicts or changes the deliverable.';
      const cf = make(request, decision, 'conflict', 'unclear', value, spans.map((s) => ({ start: s.start, end: s.end })), reason);
      cf.relation = { polarity: 'unclear', phase: 'current', ambiguous: true };
      out.push(cf);
    } else out.push(...list);
  }
  return out;
}

/** Not knowing about hosting: "no idea about hosting", "hosting idk", "use whatever is cheap", "pata nahi". */
const HOSTING_UNKNOWN_RE = /\b(?:no\s+(?:idea|clue)|idk|(?:i|we)\s+(?:don'?t|do\s+not)\s+know|not\s+sure|unsure|(?:haven'?t|have\s+not|not)\s+(?:yet\s+)?(?:thought|decided|figured|sure)|what\s+is\s+(?:that|this|it)|whatever\s+is\s+(?:cheap|cheapest|best|easy|easiest|fine)|kya\s+hai|pata\s+nahi|confused)\b/i;
const OTHER_PERSON_HOSTING_RE = /^\s*(?:(?:my|our)\s+(?:friend|sister|brother|cousin|uncle|aunt|neighbou?r|colleague|mother|father|mom|mum|dad|wife|husband|relative|competitor|nephew|niece|son|daughter)s?|(?:a|one)\s+(?:friend|competitor)|(?:he|she|they))\s+(?:pays?|paid|uses?|used|has|had|have|spends?|got)\b/i;

/** "forget that", "we are dropping it", "scrap that": takes back what was just asked for. */
const RETRACT_RE = /\b(?:forget (?:that|it|about it)|scratch that|scrap (?:that|it)|drop (?:that|it)|we(?:'re|’re| are) dropping (?:it|that)|never ?mind (?:that|it)|ignore that|leave (?:that|it) out|not any ?more)\b/i;

/**
 * "I said I might want a forum, forget that, we are dropping it": what the sentence asked for before the
 * retraction is now ruled out. It becomes a Confirmed exclusion quoting the item through the retraction.
 */
function applyRetractions(request: string, st: Structure, findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) {
    const s = f.spans[0];
    const takeBack = s && (f.kind === 'item' || f.kind === 'hedge') && ['features', 'integrations', 'pages', 'content', 'assets'].includes(f.decision)
      ? (() => {
          const sentence = rangeAt(st.sentences, s.start);
          if (!sentence) return null;
          const tail = request.slice(s.end, sentence.end);
          const m = RETRACT_RE.exec(tail);
          if (!m || m.index > 80) return null;
          // "forget that, we are dropping it": the quote runs through every retraction in a row.
          let end = m.index + m[0].length;
          for (let more = RETRACT_RE.exec(tail.slice(end)); more && more.index <= 4; more = RETRACT_RE.exec(tail.slice(end))) end += more.index + more[0].length;
          return { end: s.end + end, gap: tail.slice(0, m.index) };
        })()
      : null;
    // Another requested item between them means the retraction is about that one, not this.
    if (!takeBack || findings.some((o) => o !== f && o.spans[0] && o.spans[0].start > s!.end && o.spans[0].start < takeBack.end && o.kind === 'item')) {
      out.push(f);
      continue;
    }
    const start = s!.start;
    const x = make(request, 'exclusions', 'exclusion', 'confirmed', f.value, [{ start, end: takeBack.end }], 'Asked for, then taken back in the same breath.');
    x.isExclusion = true;
    x.relation = { subject: f.value, polarity: 'exclude', phase: 'current' };
    out.push(x);
  }
  return out;
}

/** Words between two values that mean the second one corrects the first. */
// A bare "actually" stays a conflict to ask about (Gate 2: "Launch by 10 Dec ... actually by end of month");
// only an explicit self-correction replaces the earlier value.
const CORRECTION_GAP_RE = /\b(?:actually,?\s+no|no,?\s+wait|wait,?\s+no|i mean|make\s+(?:that|it|the\s+(?:budget|price|fee|cost|total|deadline|date|pages?))|scratch that|correction:?|change\s+(?:that|it|the\s+(?:budget|price|fee|cost|total|deadline|date|pages?))\s+to)\b/i;
/** "fifty thousand, actually forty-five thousand, yeah forty-five": the speaker settles on the second value. */
const SETTLED_AFTER_RE = /^\s*,?\s*(?:yeah|yes|yep|ok(?:ay)?|right)\b/i;
const IGNORE_EARLIER_RE = /\b(?:ignore|forget|scrap|drop|cancel|disregard)\s+(?:the\s+|my\s+)?(?:earlier|old|previous|original|first)\s+(?:deadline|date|due date|launch date|budget|amount|figure|page count|number)(?:\s+(?:of|was|i gave))?\s*$/i;
const NEW_VALUE_RE = /\b(?:the\s+)?(?:new|revised|updated|correct)\s+(?:deadline|date|due date|launch date|budget|amount|figure|page count|number)\s+(?:is|will be|now is|:)\s*$/i;
/** "Initially I said January …": a value the speaker marks as what they used to say. */
const EARLIER_SAID_RE = /\b(?:initially|earlier|previously|originally|at\s+first|first|before)\s*,?\s+(?:i|we)\s+(?:had\s+)?(?:said|told\s+you|thought|mentioned|wanted|planned)\b[^.;]{0,40}$/i;
/** "… but now actually the deadline is …", "… now the budget is …": the value after it replaces the one before. */
const NOW_VALUE_RE = /\b(?:but\s+)?now\s+(?:actually\s+)?(?:the\s+)?(?:new\s+|real\s+|final\s+)?(?:deadline|date|due date|launch date|budget|amount)\s+(?:is|will be)\s*$/i;

/** The values a later correction replaces. Only within a short reach, so two real alternatives still conflict. */
function superseded(request: string, parts: Finding[]): Set<Finding> {
  const gone = new Set<Finding>();
  parts.forEach((p, i) => {
    const s = p.spans[0]!;
    const before = request.slice(Math.max(0, s.start - 60), s.start);
    const sentBoundary = Math.max(request.lastIndexOf('\n', s.start - 1) + 1, (() => {
      const seg = request.slice(Math.max(0, s.start - 120), s.start);
      const m = /[.!?]\s+(?=[A-Z])/g;
      let last = 0;
      for (const hit of seg.matchAll(m)) last = hit.index + hit[0].length;
      return last ? Math.max(0, s.start - 120) + last : 0;
    })());
    const sentHead = request.slice(sentBoundary, s.start);
    if (p.kind !== 'hedge' && /^\s*final(?:\s+final)?\s*[:\-–—]/i.test(sentHead)) {
      for (const q of parts.slice(0, i)) gone.add(q);
    }
    if (IGNORE_EARLIER_RE.test(before)) gone.add(p);
    if (NEW_VALUE_RE.test(before) || NOW_VALUE_RE.test(before)) for (const q of parts.slice(0, i)) gone.add(q);
    if (i < parts.length - 1 && EARLIER_SAID_RE.test(before)) gone.add(p);
    const next = parts[i + 1];
    if (!next) return;
    const gap = request.slice(s.end, next.spans[0]!.start);
    if (gap.length > 90 || /\b(?:or|either|between)\b/i.test(gap)) return;
    const settled = /\bactually\b/i.test(gap) && SETTLED_AFTER_RE.test(request.slice(next.spans[0]!.end, next.spans[0]!.end + 25));
    if (CORRECTION_GAP_RE.test(gap) || settled) gone.add(p);
  });
  return gone;
}

function isComparable(f: Finding): boolean {
  if (f.decision === 'pages') return /^\d+ pages?(?:\s*\(|$)/.test(f.value);
  if (f.decision === 'budget' && f.facet === 'constraint') return false;
  if (f.decision === 'deadline') return f.kind === 'item' || f.kind === 'hedge';
  return true;
}

function normalizeNumericToken(num: string): string {
  const s = num.trim();
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) return s.replace(/\./g, '').replace(',', '.');
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(s)) return s.replace(/,/g, '');
  if (/^\d+,\d{1,2}$/.test(s)) return s.replace(',', '.');
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) return s.replace(/\./g, '');
  return s.replace(/,/g, '');
}

function compareKey(f: Finding): string {
  if (f.decision === 'deadline') return /\((\d{4}-\d{2}(?:-\d{2})?)\)$/.exec(f.value)?.[1] ?? f.value;
  if (f.decision === 'budget') {
    let clean = f.value.toLowerCase().trim().replace(/^up\s+to\s+/i, '').replace(/\s*\([^)]+\)\s*$/, '').trim();
    const gstTail = /(?:\s*\+\s*(?:\d+(?:\.\d+)?%\s*)?gst|\s+(?:plus|excl(?:uding|\.)?|incl(?:usive|\.)?(?:\s+of)?)\s+(?:\d+(?:\.\d+)?%\s*)?gst)$/i.exec(clean);
    const gstTag = !gstTail ? '' : /\bincl/i.test(gstTail[0]) ? ':incl-gst' : ':plus-gst';
    const amountPart = gstTail ? clean.slice(0, gstTail.index).trim() : clean;
    const m = /^([₹$€£]|rs\.?|inr|usd|eur|gbp)?\s*([\d.,]+)\s*(k|thousand|lakhs?|lacs?|l|crores?|cr|million|mn)?\s*(rupees?|rs\.?|inr|usd|dollars?|eur|euros?|gbp|pounds?|روبية|روبيات|روبيه)?$/i.exec(amountPart);
    if (m) {
      const mult = !m[3] ? 1 : m[3] === 'k' || m[3] === 'thousand' ? 1_000 : /^l/.test(m[3]) ? 100_000 : /^c/.test(m[3]) ? 10_000_000 : 1_000_000;
      const rawCur = m[1] || m[4] || currencyOf(f.value);
      const cur = rawCur.toLowerCase().replace(/^(?:rs\.?|inr|rupees?|روبية|روبيات|روبيه)$/, '₹').replace(/^(?:usd|dollars?)$/, '$').replace(/^(?:eur|euros?)$/, '€').replace(/^(?:gbp|pounds?)$/, '£');
      return `${cur}${Math.round(Number(normalizeNumericToken(m[2]!)) * mult)}${gstTag}`;
    }
  }
  return f.value.toLowerCase().replace(/\s+/g, '');
}

/** Scope tension ("simple" + a large feature list) and schedule tension ("ASAP" + content not ready). */
function addTensions(request: string, st: Structure, findings: Finding[], cands: Candidate[]): Finding[] {
  const out = [...findings];
  const scopeVague = findings.find((f) => f.kind === 'vague' && f.decision === 'features' && /^(?:simple|basic|small|straightforward|just a|keep it (?:simple|basic|small)|nothing fancy|no frills)$/i.test(f.value));
  const complex = cands.filter((c) => c.complex && findings.some((f) => f.kind === 'item' && f.label === 'confirmed' && f.spans[0]?.start === c.start));
  if (scopeVague && complex.length >= 3) {
    const bySentence = new Map<number, Candidate[]>();
    for (const c of complex) {
      const s = rangeAt(st.sentences, c.start)?.start ?? 0;
      bySentence.set(s, [...(bySentence.get(s) ?? []), c]);
    }
    const best = [...bySentence.values()].sort((a, b) => b.length - a.length)[0]!;
    const first = Math.min(...best.map((c) => c.start));
    const last = Math.max(...best.map((c) => c.end));
    out.push(make(request, 'features', 'tension', 'unclear', `${scopeVague.value} vs ${complex.length} complex features`,
      [{ start: scopeVague.spans[0]!.start, end: scopeVague.spans[0]!.end }, { start: first, end: last }],
      'The request calls the project simple but lists several large features.'));
  }
  const speed = findings.find((f) => f.kind === 'vague' && f.decision === 'deadline' && !/^(?:no rush|no hurry|not urgent|whenever|flexible)/i.test(f.value));
  const notReady = findings.find((f) => f.decision === 'content' && f.label === 'unclear' && f.kind === 'item');
  if (speed && notReady) {
    out.push(make(request, 'deadline', 'tension', 'unclear', `${speed.value} while content is not ready`,
      [{ start: speed.spans[0]!.start, end: speed.spans[0]!.end }, { start: notReady.spans[0]!.start, end: notReady.spans[0]!.end }],
      'The request is urgent, but the content it depends on is not ready.'));
  }
  // Stated numeric page count vs longer list of distinct named pages ("5-page site: Home, ..., Contact" with 9 pages; KF-57).
  const confirmedPages = findings.filter(
    (f) => f.decision === 'pages' && f.kind === 'item' && f.label === 'confirmed' && f.relation?.phase !== 'later',
  );
  const pageCounts = confirmedPages
    .map((f) => ({ f, m: /^(\d+)\s+pages?$/i.exec(f.value) }))
    .filter((x): x is { f: Finding; m: RegExpExecArray } => x.m !== null && Number(x.m[1]) >= 2);
  const distinctNamedPages = new Map<string, Finding>();
  for (const f of confirmedPages) {
    if (/^\d+(?:\s*[-–to]+\s*\d+)?\s*(?:pages?|sections?|screens?|tabs?)$/i.test(f.value)) continue;
    const k = f.value.trim().toLowerCase();
    if (!distinctNamedPages.has(k)) distinctNamedPages.set(k, f);
  }
  const namedList = [...distinctNamedPages.values()];
  const existingPagesIssue = findings.some((f) => f.decision === 'pages' && (f.kind === 'conflict' || f.kind === 'tension'));
  if (!existingPagesIssue && pageCounts.length === 1 && namedList.length > Number(pageCounts[0]!.m[1])) {
    const countFinding = pageCounts[0]!.f;
    const pageSpans = namedList.map((f) => f.spans[0]).filter((sp): sp is SourceSpan => Boolean(sp)).map((sp) => ({ start: sp.start, end: sp.end }));
    if (countFinding.spans[0] && pageSpans.length > 0) {
      out.push(
        make(
          request,
          'pages',
          'tension',
          'unclear',
          `${countFinding.value} vs ${namedList.length} listed pages`,
          [
            { start: countFinding.spans[0].start, end: countFinding.spans[0].end },
            ...pageSpans,
          ],
          `The request says ${countFinding.value} but lists ${namedList.length} distinct pages.`,
        ),
      );
    }
  } else if (!existingPagesIssue && pageCounts.length === 1 && namedList.length >= 2 && namedList.length < Number(pageCounts[0]!.m[1])) {
    const countFinding = pageCounts[0]!.f;
    const countSent = countFinding.spans[0] ? rangeAt(st.sentences, countFinding.spans[0].start) : null;
    const sentText = countSent ? request.slice(countSent.start, countSent.end) : '';
    const firstPageStart = namedList[0]!.spans[0]?.start ?? 0;
    const exactList =
      /\b(?:exactly|precisely)\s+/i.test(request.slice(Math.max(0, (countFinding.spans[0]?.start ?? 0) - 24), countFinding.spans[0]?.start ?? 0))
      || (countFinding.spans[0] && firstPageStart > countFinding.spans[0].end && /\bpages?\s*[:—–-]/i.test(request.slice(countFinding.spans[0].start, firstPageStart)));
    const illustrative = /\b(?:such\s+as|for\s+example|e\.g\.|like|including|etc\.?|among\s+others)\b/i.test(sentText);
    const pageSpans = namedList.map((f) => f.spans[0]).filter((sp): sp is SourceSpan => Boolean(sp)).map((sp) => ({ start: sp.start, end: sp.end }));
    if (exactList && !illustrative && countFinding.spans[0] && pageSpans.length > 0) {
      out.push(
        make(
          request,
          'pages',
          'tension',
          'unclear',
          `${countFinding.value} vs ${namedList.length} listed pages`,
          [
            { start: countFinding.spans[0].start, end: countFinding.spans[0].end },
            ...pageSpans,
          ],
          `The request says ${countFinding.value} but names only ${namedList.length} pages; ask which page is missing or whether to change the count.`,
        ),
      );
    }
  }
  // The Round 2 "personal dashboard + no login" rule now lives in the dependency table (dependencies.ts, rule 'accounts').
  return out;
}

/* ------------------------------------------------------------------ helpers */

function resolveOverlaps(cands: Candidate[]): Candidate[] {
  const groupOf = (c: Candidate) => (c.kind === 'vague' ? `v:${c.decision}` : c.kind === 'statement' ? `s:${c.decision}` : c.kind === 'review' ? `r:${c.decision}` : `i:${c.decision}`);
  const sorted = [...cands].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept: Candidate[] = [];
  for (const c of sorted) {
    const g = groupOf(c);
    const clash = kept.some((k) => groupOf(k) === g && c.start < k.end && c.end > k.start);
    if (!clash) kept.push(c);
  }
  // A vague word inside a longer item of another decision ("easy-to-manage backend") is still kept;
  // a vague word that is the whole of an item match is dropped.
  return kept
    .filter((c) => c.kind !== 'vague' || !kept.some((k) => k.kind !== 'vague' && k.start <= c.start && k.end >= c.end && k.end - k.start > c.end - c.start && k.kind !== 'statement'))
    .sort((a, b) => a.start - b.start);
}

/** The last subject noun before a date in its clause, if any. */
function lastSubject(lead: string): { group: 'content' | 'assets' | 'other' | 'launch'; index: number } | null {
  let found: { group: 'content' | 'assets' | 'other' | 'launch'; index: number } | null = null;
  for (const m of lead.matchAll(DATE_SUBJECT_RE)) {
    const g = m.groups ?? {};
    const group = g.content ? 'content' : g.assets ? 'assets' : g.other ? 'other' : 'launch';
    found = { group, index: m.index };
  }
  return found;
}

function matches(text: string, re: RegExp): Range[] {
  re.lastIndex = 0;
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

function union(a: Range, b: Range): Range {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

export function span(request: string, r: Range): SourceSpan {
  return { doc: 'request', start: r.start, end: r.end, text: request.slice(r.start, r.end) };
}

let counter = 0;
function make(request: string, decision: DecisionKey, kind: FindingKind, label: Label, value: string, ranges: Range[], reason: string): Finding {
  const spans = ranges.map((r) => span(request, r));
  const first = spans[0]?.start ?? 0;
  counter = (counter + 1) % 1_000_000;
  return { id: `${decision}-${kind}-${first}-${counter}`, decision, kind, label, value, spans, reason, source: 'rules' };
}

/** Keeps the first finding for each decision, kind, label and value; drops "Website" when a redesign is named. */
function dedupe(findings: Finding[]): Finding[] {
  const seen = new Map<string, number>();
  const hasRedesign = findings.some((f) => f.decision === 'deliverable' && f.value === 'Website redesign' && f.label === 'confirmed');
  const loginExclusions = new Set(
    findings
      .filter((f) => f.kind === 'exclusion' && f.value === 'User login and accounts')
      .map((f) => `${f.label}|${f.relation?.phase === 'later' ? 'later' : 'now'}`),
  );
  const out: Finding[] = [];
  const deliverables = findings.filter((f) => f.decision === 'deliverable' && f.kind === 'item');
  for (const f of findings.sort((a, b) => (a.spans[0]?.start ?? 0) - (b.spans[0]?.start ?? 0))) {
    const s0 = f.spans[0];
    // "online store" is the deliverable; its word "store" is not a second feature.
    if (s0 && f.decision === 'features' && deliverables.some((d) => d.spans.some((x) => x.start <= s0.start && s0.end <= x.end))) continue;
    if (hasRedesign && f.decision === 'deliverable' && f.value === 'Website' && f.kind === 'item') continue;
    // "No login or account needed" emits "User login and accounts" plus a bare split "Accounts" (KF-36).
    const phaseKey = `${f.label}|${f.relation?.phase === 'later' ? 'later' : 'now'}`;
    if (f.kind === 'exclusion' && /^accounts?$/i.test(f.value) && loginExclusions.has(phaseKey)) continue;
    const k = `${f.decision}|${f.kind}|${f.label}|${f.relation?.phase === 'later' ? 'later' : 'now'}|${f.value.toLowerCase()}`;
    const existingIdx = seen.get(k);
    if (existingIdx !== undefined) continue;
    seen.set(k, out.length);
    out.push(f);
  }
  return out;
}

/** Synthesizes confirmed exclusions for unparsed bullet lines under "Not needed:" / "Out of scope:" headings. */
function synthesizeExcluded(request: string, idx: ScopeIndex, findings: Finding[]): Finding[] {
  const taken = findings.filter((f) => f.kind !== 'missing').flatMap((f) => f.spans);
  const out: Finding[] = [];
  for (const r of excludedSectionLines(idx)) {
    if (taken.some((t) => t.start < r.end && t.end > r.start)) continue;
    const raw = request.slice(r.start, r.end).trim();
    if (!raw || raw.length > 80) continue;
    const value = raw.charAt(0).toUpperCase() + raw.slice(1);
    const f = make(request, 'exclusions', 'exclusion', 'confirmed', value, [r], 'Listed under an exclusion heading.');
    f.isExclusion = true;
    f.relation = { subject: value, polarity: 'exclude', phase: 'current' };
    out.push(f);
    taken.push(...f.spans);
  }
  return out;
}


/** Decisions whose items can sit in a Later list. */
const SCOPED_KEYS = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations']);

function pieceDecision(t: string): DecisionKey {
  if (/\b(?:sync|integration|integrate|api)\s*$/i.test(t) || /\b(?:sync|integration|api)\b/i.test(t)) return 'integrations';
  if (/\b(?:pages?|section)\s*$/i.test(t)) return 'pages';
  if (/\b(?:app|application|website|portal)\s*$/i.test(t)) return 'deliverable';
  return 'features';
}

/**
 * Items the lexicon has no word for, taken from lists a heading or a cue governs ("Phase 2:\n* Loyalty points",
 * "Forecasting module can come once we grow"). Each is quoted exactly; pieces another finding already covers are skipped.
 */
function synthesizeScoped(request: string, st: Structure, idx: ScopeIndex, findings: Finding[]): Finding[] {
  const taken = findings.filter((f) => f.kind !== 'missing').flatMap((f) => f.spans);
  const out: Finding[] = [];
  const pieces = scopedPieces(idx, st);
  for (const p of pieces) {
    if (taken.some((t) => t.start < p.end && t.end > p.start)) continue;
    // "Maybe in future we can add a referral club": a doubted item is a question, not dropped (spent Gemini sets).
    if (p.side === 'tentative' || p.hedged) {
      const text = request.slice(p.start, p.end);
      if (p.side !== 'later' && p.side !== 'tentative') continue;
      const bare = text.replace(/^(?:an?|the|some|our|my)\s+(?=\S)/i, '');
      const value = bare.charAt(0).toUpperCase() + bare.slice(1);
      const f = make(request, pieceDecision(text), 'hedge', 'unclear', value, [{ start: p.start, end: p.end }],
        'Mentioned as a maybe for later, so it is a question, not part of the launch scope.');
      f.relation = { subject: value, polarity: 'include', phase: 'later', ambiguous: true };
      out.push(f);
      taken.push(...f.spans);
      continue;
    }
    const r = { start: p.start, end: p.end };
    const text = request.slice(r.start, r.end);
    const decision = pieceDecision(text);
    const bare = text.replace(/^(?:an?|the|some|our|my)\s+(?=\S)/i, '');
    const value = bare.charAt(0).toUpperCase() + bare.slice(1);
    let sp = p.cue && p.via !== 'section' && p.via !== 'label' && Math.abs(p.cue.start - r.end) < 40 && p.cue.start >= r.end ? union(p.cue, r) : r;
    // The quote reaches the cue only over words no other finding or piece already quotes.
    if (sp !== r && (taken.some((t) => t.start < sp.end && t.end > sp.start) || pieces.some((o) => o !== p && o.start >= r.end && o.end <= sp.end))) sp = r;
    const later = p.side === 'later';
    const f = make(request, decision, 'item', 'confirmed', value, [sp], later ? 'The client asked for this, but for a later phase, so it is kept out of the launch scope.' : 'Listed for the launch.');
    f.relation = { subject: value, polarity: 'include', phase: later ? 'later' : 'current' };
    out.push(f);
    taken.push(...f.spans);
  }
  return out;
}

/** Stable ids after extraction, so the UI can key on them. */
export function renumber(findings: Finding[]): Finding[] {
  const n = new Map<string, number>();
  return findings.map((f) => {
    const base = `${f.decision}-${f.kind}-${f.spans[0]?.start ?? 'x'}`;
    const i = n.get(base) ?? 0;
    n.set(base, i + 1);
    return { ...f, id: i ? `${base}-${i}` : base };
  });
}

const TAX_SUFFIX_STRIP_RE = /(?:\s*\+\s*(?:\d+(?:\.\d+)?%\s*)?gst|\s+(?:plus|excl(?:uding|\.)?|incl(?:usive|\.)?(?:\s+of)?)\s+(?:\d+(?:\.\d+)?%\s*)?gst|\s*\([^)]+\))$/i;
const PLUS_TAX_RATE_RE = /\b(?:plus|\+|excl(?:uding|\.)?)\s*(\d+(?:\.\d+)?)\s*%\s*(?:gst|vat|tax)\b|\+\s*(\d+(?:\.\d+)?)\s*%\s*(?:gst|vat|tax)\b/i;
const INCL_TAX_CUE_RE = /\b(?:total\s+)?(?:including|incl\.?|inclusive\s+of|with|after)\s+(?:the\s+)?(?:\d+(?:\.\d+)?%\s*)?(?:gst|vat|tax)\b/i;

/** Parses a formatted money figure into normalised currency symbol and exact minor integer units (paise/cents). */
function parseMinorMoney(raw: string): { cur: string; minor: number } | null {
  let clean = raw.toLowerCase().trim().replace(/^up\s+to\s+/i, '');
  for (let i = 0; i < 2; i++) clean = clean.replace(TAX_SUFFIX_STRIP_RE, '').trim();
  const m = /^([₹$€£]|rs\.?|inr|usd|eur|gbp)?\s*([\d.,]+)\s*(k|thousand|lakhs?|lacs?|crores?|cr|million|mn)?\s*(rupees?|rs\.?|inr|usd|dollars?|eur|euros?|gbp|pounds?|روبية|روبيات|روبيه)?$/i.exec(clean);
  if (!m) return null;
  const unit = m[3];
  const mult = !unit ? 1 : (unit === 'k' || unit === 'thousand') ? 1_000 : /^la/.test(unit) ? 100_000 : /^c/.test(unit) ? 10_000_000 : 1_000_000;
  const rawCur = m[1] || m[4] || currencyOf(raw);
  const cur = rawCur.toLowerCase().replace(/^(?:rs\.?|inr|rupees?|روبية|روبيات|روبيه)$/, '₹').replace(/^(?:usd|dollars?)$/, '$').replace(/^(?:eur|euros?)$/, '€').replace(/^(?:gbp|pounds?)$/, '£');
  const minor = Math.round(Number(normalizeNumericToken(m[2]!)) * mult * 100);
  return cur && Number.isFinite(minor) ? { cur, minor } : null;
}

/** Suppresses an unclear availability gap ("We have no logo", "no hosting") when an explicit follow-up assignment handles it. */
function linkAvailabilityToAssignment(findings: Finding[]): Finding[] {
  const logoAssigned = findings.find(
    (f) =>
      !f.supersededBy &&
      !f.dismissed &&
      f.label === 'confirmed' &&
      ((f.decision === 'deliverable' && f.value === 'Logo design') ||
        (f.decision === 'assets' && /\blogo\b/i.test(f.value) && /\b(?:builder|design|create|source)\b/i.test(f.value))),
  );
  const hostingAssigned = findings.find(
    (f) =>
      !f.supersededBy &&
      !f.dismissed &&
      f.decision === 'hosting' &&
      f.label === 'confirmed' &&
      /\b(?:you(?:'ll|\s+will|\s+handle)|set\s*up|setup|configure|deploy|arrange|manage|handle)\b/i.test(f.value),
  );
  return findings.map((f) => {
    if (f.supersededBy || f.label !== 'unclear') return f;
    if (
      logoAssigned &&
      f.decision === 'assets' &&
      /\bno\s+logo\b|\bdon'?t\s+have\s+(?:a\s+)?logo\b|has no logo/i.test(`${f.value} ${f.spans.map((s) => s.text).join(' ')}`)
    ) {
      return { ...f, supersededBy: logoAssigned.id };
    }
    if (
      hostingAssigned &&
      f.decision === 'hosting' &&
      /\bno\s+hosting\b|\bno\s+domain\b|does not have hosting/i.test(`${f.value} ${f.reason} ${f.spans.map((s) => s.text).join(' ')}`)
    ) {
      return { ...f, supersededBy: hostingAssigned.id };
    }
    return f;
  });
}

/** Reconciles an explicit base + tax rate quote against a stated tax-inclusive total using exact minor-unit math. */
function reconcileTaxPair(request: string, st: Structure, a: Finding, b: Finding): Finding | null {
  const clauseTextFor = (f: Finding) => {
    const sp = f.spans[0];
    const cl = sp ? rangeAt(st.clauses, sp.start) : null;
    return cl ? request.slice(cl.start, cl.end) : f.value;
  };
  const taxRateOf = (f: Finding, cl: string): string | null => {
    const m = PLUS_TAX_RATE_RE.exec(f.value) ?? PLUS_TAX_RATE_RE.exec(cl);
    return m ? (m[1] ?? m[2] ?? null) : null;
  };
  const isIncl = (f: Finding, cl: string) => INCL_TAX_CUE_RE.test(f.value) || INCL_TAX_CUE_RE.test(cl);
  const clA = clauseTextFor(a);
  const clB = clauseTextFor(b);
  const rateA = taxRateOf(a, clA);
  const rateB = taxRateOf(b, clB);
  const inclA = isIncl(a, clA);
  const inclB = isIncl(b, clB);

  let basePart: Finding | null = null;
  let inclPart: Finding | null = null;
  let rateStr: string | null = null;
  if (rateA && !inclA && inclB) {
    basePart = a;
    inclPart = b;
    rateStr = rateA;
  } else if (rateB && !inclB && inclA) {
    basePart = b;
    inclPart = a;
    rateStr = rateB;
  }
  if (!basePart || !inclPart || !rateStr) return null;
  const baseParsed = parseMinorMoney(basePart.value);
  const inclParsed = parseMinorMoney(inclPart.value);
  const rate = Number(rateStr);
  if (!baseParsed || !inclParsed || baseParsed.cur !== inclParsed.cur || !Number.isFinite(rate)) return null;

  const expectedMinor = Math.round((baseParsed.minor * (10000 + Math.round(rate * 100))) / 10000);
  const spans = [inclPart.spans[0]!, basePart.spans[0]!];
  if (expectedMinor === inclParsed.minor) {
    const labelSuffix = INCL_TAX_CUE_RE.test(inclPart.value) ? '' : ` incl. ${rateStr}% GST`;
    const combined = make(
      request,
      'budget',
      'item',
      'confirmed',
      `${inclPart.value}${labelSuffix} (${basePart.value})`,
      spans,
      'Confirmed tax-inclusive total matching the stated base price and tax rate.',
    );
    combined.relation = { polarity: 'include', phase: 'current', monetaryRole: 'project_price' };
    return combined;
  }
  const cf = make(
    request,
    'budget',
    'conflict',
    'unclear',
    `${basePart.value} or ${inclPart.value}`,
    spans,
    `The stated tax-inclusive total does not match ${basePart.value} plus ${rateStr}% tax.`,
  );
  cf.relation = { polarity: 'unclear', phase: 'current', ambiguous: true };
  return cf;
}
