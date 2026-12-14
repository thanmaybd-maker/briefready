/**
 * Clause interpretation (engine repair, 5 Dec 2026, inside the Round 2 window).
 *
 * The noun lexicon answers "which familiar thing is named here?". This module answers the
 * question that has to come first: "what is this clause doing?" A clause can request
 * something, exclude it, float it for later, describe context, ask a question, or be
 * something the rules cannot map. Then it reads whole-clause shapes the lexicon cannot see:
 *
 *   actor ability     "Visitors must be able to reserve a wheel for two hours"
 *   task instruction  "Please dedupe on email and standardise phone numbers to +91 format"
 *   the work's parts  "It should have one tab per flat and a summary tab"
 *   commissioned work "Deliver a 75-second film with captions in 1080p"
 *   responsibility    "Mira supplies the product photos by 12 March"  (its date is a handoff, not the launch)
 *   limit             "Each uploaded photo must be under 2 MB", "max 5 sections"
 *   sign-off          "Dr. Rao will approve the design, but only after ... 5 real phones"
 *   exclusion         "Please don't add any macros or GST calculations"
 *   later idea        "Maybe add a glaze gallery later"
 *   unmapped request  "Our usual handover process must be followed"  (quoted for review, never dropped)
 *
 * Every candidate keeps exact offsets. A value may be normalised ("Visitors can ..."), but
 * its span is always a slice of the original request. Role cues follow the order used in
 * requirements work: question, exclusion, tentative, context, then request (see
 * reports/Requirement ambiguity and obligation extraction.md). The cue lists are
 * BriefReady's own and are checked by tests, not borrowed from a validated source.
 */
import type {
  ClauseContext, ClauseReading, ClauseRole, Constraint, DecisionKey, FindingFacet, FindingRelation, Label, ScopePhase, SourceSpan,
} from './types';
import {
  ATTRIBUTED_RE, TRAILING_DOUBT_RE, CURRENT_STATE_RE, HEDGE_RE, NEGATION_POST_RE, NEGATION_PRE_RE, PAST_OR_COMPETITOR_RE, POLITE_REQUEST_Q_RE, REMOVAL_RE,
  REQUEST_VERB_RE,
} from './lexicon';
import { detectFieldLabel, formLabelRange, trimRange, type Range, type Structure } from './segment';
import { buildScopeIndex, hasLaterCue, hasRealHedge, scopeFor } from './scope';

export type CandKind = 'item' | 'pagecount' | 'pagerange' | 'pagename' | 'date' | 'money' | 'statement' | 'vague' | 'review';

export interface Candidate {
  decision: DecisionKey;
  value: string;
  start: number;
  end: number;
  kind: CandKind;
  complex?: boolean;
  label?: Label;
  reason?: string;
  category?: string;
  /** Normalised comparison key for conflicts (ISO date, page count, amount). */
  key?: string;
  facet?: FindingFacet;
  constraint?: Constraint;
  /** Additional exact spans backing a multi-clause finding (e.g. antecedent + follow-up). */
  extraSpans?: Range[];
  /** Typed semantic relation carried onto the resulting Finding. */
  relation?: FindingRelation;
}

/* ------------------------------------------------------------------ cues */

const once = (re: RegExp) => new RegExp(re.source, re.flags.replace('g', ''));
const NEG_PRE_ALL = new RegExp(NEGATION_PRE_RE.source, 'gi');
const NEG_POST_ONE = once(NEGATION_POST_RE);

/** Reference and example mentions: the thing named is context, not commissioned work. */
const CONTEXT_CUE_RE = /\b(?:for reference(?: only)?|as (?:a )?reference|reference only|just (?:a |an )?(?:reference|example)|for inspiration|as (?:an? )?(?:inspiration|example)|for comparison|is (?:only |just )?an example|(?:our|my|the) (?:current|existing|old|previous|present) (?:one|version|file|copy|site|website|app|brochure|logo|design|deck|handbook|document|menu|flyer|poster|video|sheet|spreadsheet|layout)|(?:our|my|the) (?:sister|parent|partner|sibling|other|separate) (?:company|firm|brand|branch|team|business|clinic|office|studio|outlet|store|shop|centre|center|school|division|unit) (?:runs?|has|uses?|operates?)|as examples?|(?:our|my|the) [\w-]+(?: [\w-]+)? (?:export|file|data|database|sheet|spreadsheet|list|catalogue|account) (?:has|have|is|are|contains|holds|lists)|check out|have a look at|take a look at)\b/i;
/** Explicit reference wording: every familiar noun in the clause is context. */
const REFERENCE_CUE_RE = /\b(?:for reference|as (?:a )?reference|reference only|for inspiration|as (?:an? )?(?:inspiration|examples?)|for comparison|mentioned only|just (?:so you know|fyi)|fyi|check out|have a look at|take a look at|(?:our|my|the) (?:sister|parent|partner|sibling|other|separate) (?:company|firm|brand|branch|team|business|clinic|office|studio|outlet|store|shop|centre|center|school|division|unit) (?:runs?|has|uses?|operates?)|(?:our|my|the) [\w-]+(?: [\w-]+)? (?:export|file|data|database|sheet|spreadsheet|list|catalogue|account) (?:has|have|is|are|contains|holds|lists))\b/i;

const GREETING_LEAD = '(?:(?:(?:hi|hello|hey|namaste|dear\\s+\\w+|good\\s+(?:morning|afternoon|evening)|bro|sir|team)(?:\\s+(?:team|there|all))?\\s*[,!:-]\\s*)|(?:(?:hi|hello|hey|hii+|heyy+|namaste|bro|bhai|sir|madam|maam|ma’am|team|bhaiya|didi|dear\\s+sir)\\s+))?';

/** Verbs that commission a piece of work. */
const COMMISSION_VERBS = 'build|create|make|design|develop|deliver|produce|shoot|film|edit|write|draft|prepare|set up|put together|record|animate|illustrate|code|program|compile|translate';
const COMMISSION_START_RE = new RegExp(
  `^${GREETING_LEAD}(?:(?:please|kindly|also|and|so|then|just)\\s+)*(?:(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?)?(?:(?:we|i)(?:'d|’d|\\s+would)?\\s+(?:need|want|like|require)\\s+(?:you\\s+)?to\\s+)?(?:you\\s+(?:need|have)\\s+to\\s+)?(?<verb>${COMMISSION_VERBS})\\s+(?<obj>.+?)\\s*$`,
  'i',
);
/** "We need a new logo", "Hi, need a logo", "Looking for a 30-second reel". The object must start with a determiner or number. */
const NEED_START_RE = new RegExp(
  `^${GREETING_LEAD}(?:(?:we|i)\\s+(?:are|am|run|own|have)\\s+[^,.;:]{2,60}?\\s+and\\s+)?(?:(?:also|and|so)\\s+)?(?:(?:we|i)(?:'d|’d|\\s+would)?\\s+(?:need|want|like|require|are looking for|am looking for)|(?:looking for|need|want|would like))\\s+(?<obj>(?:a|an|the|one|two|three|four|five|six|some|\\d+|new)\\b.+?)\\s*$`,
  'i',
);
/** A request cue strong enough that an unmapped clause must be shown for review. */
const MODAL_CUE_RE = /\b(?:must|mustn'?t|should|shouldn'?t|shall|has to|have to|needs? to|is required|are required|required to|requires?|please)\b/i;

/** Action verbs used to split coordinated abilities and to gate "X can <verb>". */
const ACTION_VERBS = [
  'reserve', 'book', 'pay', 'buy', 'order', 'reorder', 'view', 'see', 'browse', 'search', 'filter', 'flag', 'upload', 'download',
  'track', 'cancel', 'reschedule', 'edit', 'update', 'delete', 'remove', 'add', 'create', 'export', 'import', 'print', 'share',
  'comment', 'rate', 'review', 'sign', 'log', 'register', 'subscribe', 'unsubscribe', 'contact', 'message', 'chat', 'call',
  'email', 'receive', 'get', 'choose', 'select', 'compare', 'save', 'submit', 'apply', 'enrol', 'enroll', 'join', 'check',
  'manage', 'approve', 'reject', 'assign', 'schedule', 'request', 'report', 'mark', 'leave', 'write', 'read', 'watch',
  'listen', 'play', 'claim', 'redeem', 'donate', 'rent', 'return', 'sort', 'tag', 'invite', 'notify', 'send', 'generate',
  'calculate', 'record', 'scan', 'sell', 'list', 'post', 'publish', 'access', 'set', 'change', 'reset', 'confirm', 'customise',
  'customize', 'switch', 'translate', 'attach', 'archive', 'restore', 'bookmark', 'favourite', 'follow', 'like', 'vote',
  'answer', 'ask', 'find', 'open', 'close', 'start', 'stop', 'pause', 'resume', 'link', 'connect', 'sync', 'tap', 'click',
  'place', 'pre-order', 'preorder', 'make', 'pick', 'collect', 'fill', 'enter', 'type', 'draw', 'plan', 'preview', 'try', 'chat',
  'recharge', 'transfer', 'withdraw', 'deposit', 'hire', 'swap', 'exchange', 'gift', 'wishlist', 'block', 'pin', 'adjust',
  'buy', 'checkout', 'refer', 'earn', 'spend', 'redeem', 'download', 'stream', 'learn', 'practise', 'practice', 'test', 'grade',
  'mark', 'issue', 'print', 'scan', 'verify', 'log in', 'login', 'sign up', 'signup', 'sign in', 'opt', 'unlock', 'lock',
  'arrange', 'filter', 'group', 'merge', 'split', 'duplicate', 'move', 'drag', 'reply', 'respond', 'remind', 'alert', 'show',
  'display', 'highlight', 'compute', 'total', 'sum', 'count', 'convert', 'estimate', 'quote', 'invoice', 'bill', 'charge', 'refund',
];
const SYSTEM_VERBS = ['send', 'notify', 'remind', 'email', 'text', 'alert', 'calculate', 'compute', 'total', 'sum', 'count',
  'generate', 'show', 'display', 'list', 'highlight', 'flag', 'track', 'record', 'log', 'store', 'save', 'export', 'import', 'sync',
  'update', 'refresh', 'convert', 'translate', 'redirect', 'block', 'hide', 'lock', 'archive', 'delete', 'print', 'scan', 'play',
  'auto-fill', 'autofill', 'validate', 'check', 'warn', 'accept', 'reject', 'support', 'integrate', 'connect', 'pull', 'push'];
const VERB_ALT = ACTION_VERBS.join('|');
const COORD_SPLIT_RE = new RegExp(`\\s*(?:,\\s*and\\s+|,\\s+|\\s+and\\s+|\\s*&\\s*|\\s+as well as\\s+)(?=(?:${VERB_ALT})\\b)`, 'gi');
const COORD_SPLIT_ONE = once(COORD_SPLIT_RE);

const ACTOR = `(?:(?:each|every|all|any|our|the|their|registered|logged-in|signed-in|new|returning|paying|other)\\s+)*[a-z][\\w'’-]*(?:\\s+[a-z][\\w'’-]*){0,3}?`;
const ABILITY_RE = new RegExp(
  `^(?<lead>(?:(?:and|also|then|so|plus)\\s+)?)(?<actor>${ACTOR})\\s+(?<modal>(?:must|should|shall|will|would|might|may|could|need to|needs to|have to|has to|ought to)(?:\\s+(?:not|never))?|mustn'?t|shouldn'?t|won'?t|can'?t|cannot)\\s+(?:(?:also|still|easily)\\s+)?be\\s+able\\s+to\\s+(?<vp>.+?)\\s*$`,
  'i',
);
/** Offline actions with no product object (subset of ACTION_VERBS reachable via CAN_RE): calling or paying in person. */
const OFFLINE_ACTION_RE = /^(?:call(?:\s+(?:us|me|him|her|them|directly|the\s+(?:shop|store|studio|office|clinic|owner|walker|team)))?|pay\s+(?:(?:at|in)\s+(?:the\s+)?(?:shop|store|studio|office|clinic|counter|desk)|(?:in\s+)?cash(?:\s+on\s+delivery)?))[.!]?$/i;
const CAN_RE = new RegExp(`^(?<lead>(?:(?:and|also|then|so|plus)\\s+)?)(?<actor>${ACTOR})\\s+(?<modal>can(?:not)?|can'?t|could)\\s+(?:(?:also|easily)\\s+)?(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
const LET_RE = new RegExp(`\\b(?<verb>let|lets|allow|allows|enable|enables)\\s+(?<actor>${ACTOR})\\s+(?:to\\s+)?(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
const WHERE_CAN_RE = new RegExp(`\\b(?:where|so that|so|that|which lets|to let)\\s+(?<actor>${ACTOR})\\s+(?<modal>can(?:not)?|can'?t|could|will be able to|are able to|is able to)\\s+(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
/** "Students should be able to X and teachers should be able to Y": two actors, two clauses. */
const ACTOR_COORD_RE = new RegExp(`,?\\s+(?:and|but|while|whereas)\\s+(?=(?:(?:the|our|each|all|every)\\s+)?[a-z][\\w'’-]*(?:\\s+[a-z][\\w'’-]*)?\\s+(?:must|should|shall|will|can|could|might|may|need to|needs to|have to|has to)\\b)`, 'gi');
const CONTRAST_ABILITY_RE = new RegExp(
  `^(?<modal>cannot|can['’]?t|can\\s+not|must\\s+not|mustn['’]?t|should\\s+not|shouldn['’]?t|may\\s+not|will\\s+not|won['’]?t|can|could|may(?:\\s+only)?)\\s+(?:(?:also|still|easily)\\s+)?(?:be\\s+able\\s+to\\s+)?(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`,
  'i',
);
const ROLE_PERM_ACTOR = '(?:(?:the|our|my|each|every|all|any|registered|logged-in|signed-in|paid|unpaid|guest|normal|regular|standard|basic|only|other)\\s+)*(?:admins?|administrators?|managers?|moderators?|editors?|staff|owners?|supervisors?|teachers?|instructors?|doctors?|nurses?|customers?|users?|members?|visitors?|clients?|students?|parents?|patients?|buyers?|sellers?|vendors?|viewers?|guests?|employees?|tenants?|partners?|agents?)';
const MAY_PERM_RE = new RegExp(
  `^(?<lead>(?:(?:and|also|then|so|plus|but)\\s+)?)(?<actor>${ROLE_PERM_ACTOR})\\s+(?<modal>may(?:\\s+not|\\s+only)?|(?:is|are)\\s+not\\s+allowed\\s+to|(?:is|are)\\s+allowed\\s+to)\\s+(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`,
  'i',
);
const FOR_TO_RE = new RegExp(`\\bfor\\s+(?<actor>${ACTOR})\\s+to\\s+(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
/** Present-tense end-user interaction clauses ("Owners book a walk, see the walker's GPS route live, and get a photo at the end"). */
const END_USER_ROLE = '(?:visitors?|users?|customers?|clients?|members?|guests?|owners?|parents?|students?|patients?|buyers?|shoppers?|diners?|teachers?|walkers?|drivers?|referring\\s+vets?|vets?|devotees?|donors?|players?|readers?|subscribers?|tenants?|residents?|employees?|staff|coaches?|trainees?|learners?|kids|children|fans?|attendees?)';
/** "parents should see progress reports and pending fees": an end user's view or action stated with should/must/will. */
// Contact verbs (message, call, chat) are left out: "buyers will message us on WhatsApp" is how they reach the client.
const SEE_VERBS = 'see|view|check|track|get|receive|download|access|book|pay|order|upload|log\\s+in|sign\\s+up|register|rate|review|cancel|reschedule';
const PRESENT_USER_VERBS = 'book|reserve|browse|view|see|search|filter|upload|download|order|buy|purchase|pay|track|select|choose|submit|schedule|cancel|reschedule|receive|get|accept|claim|sign|register|log\\s+in|check|compare|share|rate|review|save|export|print|scan';
const PRESENT_ABILITY_RE = new RegExp(
  `^(?:(?:(?:our|the|registered|referring|local)\\s+)?)(?<actor>${END_USER_ROLE})\\s+(?<vp>(?:${PRESENT_USER_VERBS})\\b.+?)\\s*$`,
  'i',
);
const MODAL_USER_RE = new RegExp(
  `(?:^|\\b)(?<lead>)(?<actor>(?:(?:the|our|all|every|each|registered)\\s+)?${END_USER_ROLE})\\s+(?<modal>should|must|will|shall|need to|needs to|have to|has to)\\s+(?:(?:also|easily)\\s+)?(?<vp>(?:${SEE_VERBS})\\b.+?)\\s*$`,
  'i',
);
const NEW_TOPIC_AFTER_COMMA_RE = /,\s*(?=(?:android|ios|iphone|budget|deadline|hosting|domain|launch|need|maybe|later|no|not|by|before|until|please|also|plus|pricing|price|cost|(?:linked|integrated|connected|synced|syncing|connecting)\s+(?:with|to)|(?:ready|live|done|delivered|completed?|finished|up)\s+(?:by|before|on|in|within|for)|(?:in|within)\s+\d+\s+(?:days?|weeks?|months?))\b)/i;
const BAD_ACTOR_RE = /^(?:you|it|this|that|there|i|we|me|us|him|her|them)\b|\b(?:please|maybe|probably)\b/i;
/** The work itself as subject: "The app should send a reminder", "It should have one tab per flat and a summary tab". */
const WORK_SUBJECT = '(?:it|(?:the|our|this|each|every)\\s+(?:[a-z][\\w-]*\\s+){0,2}?(?:app|website|site|storefront|system|platform|portal|tool|bot|chatbot|dashboard|sheet|spreadsheet|workbook|timetable|file|deck|presentation|brochure|video|film|explainer|report|form|page|tracker|template|game|kiosk|guide|handbook|logo|packaging))';
const WORK_MODAL = '(?:must|should|shall|will|needs? to|has to|have to)';
const WORK_HAS_RE = new RegExp(`^(?<subject>${WORK_SUBJECT})\\s+${WORK_MODAL}\\s+(?:also\\s+)?(?<verb>have|include|contain|show|display|list|feature|offer|cover|provide|use|support)\\s+(?<obj>.+?)\\s*$`, 'i');
const WORK_ACT_RE = new RegExp(`^(?<subject>${WORK_SUBJECT})\\s+(?<modal>${WORK_MODAL}(?:\\s+(?:not|never))?|mustn'?t|shouldn'?t|won'?t|cannot|can'?t)\\s+(?:also\\s+|automatically\\s+)?(?<verb>${SYSTEM_VERBS.join('|')})\\b.+$`, 'i');
/** Subjectless modal requirement in terse bullets ("Must work in Adobe Reader and on phones"). */
const BARE_MODAL_REQ_RE = /^(?:must|should|shall|needs?\s+to|has\s+to)\s+(?:work|run|open|load|display|render|support|include|allow|send|export|import|sync|highlight|show|fit|pass)\s+.+$/i;
/** Passive modal requirement with concrete UI/output verb ("Teachers' free periods should be highlighted"). */
const PASSIVE_UI_REQ_RE = /^.+?\b(?:must|should|shall|needs?\s+to|has\s+to)\s+be\s+(?:highlighted|shown|displayed|listed|grouped|sorted|filtered|flagged|marked|exported|imported|printed|emailed|sent|synced|saved|logged|tracked|calculated|computed|verified|validated|included|embedded|linked|downloadable|searchable|filterable|editable|clickable|fillable|printable)\b.*$/i;
const PART_SPLIT_RE = /\s*(?:,\s*(?:and\s+)?|\s+and\s+|\s+plus\s+)(?=(?:a|an|the|one|two|three|four|five|separate|another|\d+)\b)/gi;

/** Owners: a capitalised name, a role on the client's side, the client, or "we/I". */
const NAME = "(?!(?:Each|Every|All|Any|The|This|That|These|Those|It|Please|Also|Then|And|But|Maybe|Probably|Our|My|We|You|They|He|She|Visitors|Customers|Users|Members|Guests|Students|Clients|Staff|Teachers|Managers|Admins|Doctors|Patients|Drivers|Sellers|Buyers|Vendors|Authors|Editors|Coaches|Trainers|Employees|Owners|Parents|Couples|Regulars|Teams|Operators|Instructors|Agents|Brokers|Volunteers|Donors|Attendees|Participants|Readers|Listeners|Viewers|Subscribers|Shoppers|Diners|Runners|Organisers|Organizers|Someone|Somebody|Anyone|Nobody|Photos|Images|Logo|Copy|Content|Text)\\b)[A-Z][a-z][\\w'’-]*(?:\\s+[A-Z][a-z][\\w'’-]*)?";
const ROLE = "(?:our|my|the|their)\\s+(?:[a-z][\\w-]*\\s+){0,2}?(?:team|manager|designer|developer|photographer|writer|copywriter|nephew|niece|son|daughter|partner|cousin|brother|sister|friend|agency|staff|owner|department|marketing|admin|founder|ceo|cto|accountant|it|person|guy|lead|coordinator|editor|client|committee|trust|board|school|management|office|hr|society|association|club|temple|church|principal|teachers?|volunteers|secretary|organi[sz]ers|faculty|doctors?|chef|members)|(?:a|an|the)?\\s*(?:photographer|videographer|illustrator|copywriter|printer|typesetter)|your\\s+(?:team|side|studio|agency)|(?:the\\s+)?(?:freelancer|developer|builder|agency)|designer|writer|vendor|the client|client|you(?:'ll|’ll)?|we(?:'ll|’ll)?|i(?:'ll|’ll)?";
const OWNER_VERBS = 'supplies|supply|provides|provide|gives|give|emails|email|mails|mail|forwards|forward|sends|send|delivers|deliver|shares|share|hands over|hand over|uploads|upload|writes|write|prepares|prepare|takes|take|shoots|shoot|creates|create|designs|design|gives|give|handles|handle|owns|own|sets up|set up|buys|buy|registers|register|arranges|arrange|organises|organizes|organise|organize|collects|collect|translates|translate|records|record|films|film';
const AUX = "(?:(?:will|shall|can|must|should|need\\s+to|needs\\s+to|have\\s+to|has\\s+to|is going to|are going to|plans? to|promised to|agreed to|has agreed to)\\s+)?";
const HONORIFIC = '(?:(?:Dr|Mr|Mrs|Ms|Prof)\\.?\\s+)?';
/** "Rajesh from our sales team", "HR manager Meena", "our director Mrs. Menon", "Karan, our designer,". */
const NAME_SUFFIX = '(?:\\s+(?:ji|bhai|bhaiya|didi|sir|madam|garu|anna|akka))?';
const NAMED_ACTOR = `(?:(?:(?:our|my|the)\\s+)?(?:[A-Z]{2,}|[a-z]+)(?:\\s+[a-z]+){0,2}\\s+)?${HONORIFIC}${NAME}${NAME_SUFFIX}(?:\\s*\\([^)]{1,30}\\))?(?:\\s+(?:from|of|at|in)\\s+(?:our|the|my)\\s+(?:[A-Za-z][\\w-]*\\s+){0,3}?[A-Za-z][\\w-]*)?(?:,\\s+(?:our|my|the)\\s+[^,]{1,30},)?`;
const NAME_OWNER_RE = new RegExp(`^(?<actor>${NAMED_ACTOR})\\s+${AUX}(?<verb>${OWNER_VERBS})\\s+(?<obj>.+?)\\s*$`);
/** Object first: "Logo Sunil bhaiya will share by Friday". */
/** "Logo we have, will share it", "Photos I will arrange from my phone", "Photos of the couple I'll WhatsApp tomorrow". */
const OBJ_FIRST_SELF_OWNER_RE = /^(?<obj>(?:(?:the|our|my)\s+)?(?:logos?|photos?|photographs?|images?|pictures?|copy|content|text|scripts?|files?|footage|clips?|videos?|artwork|brand\s+(?:colou?rs|guidelines|kit|files)|menu|price\s+list)(?:\s+(?:of|for)\s+(?:the\s+|our\s+|my\s+)?[a-z][\w-]*(?:\s+[a-z][\w-]*){0,2})?)\s*,?\s+(?<actor>i|we)(?:'ll|’ll|\s+will|\s+can|\s+shall|\s+already)?\s+(?<verb>have|own|share|send|give|provide|supply|arrange|organi[sz]e|email|mail|forward|upload|whats ?app|bring|shoot|click|take)\b/i;
const OBJ_FIRST_OWNER_RE = new RegExp(`^(?<obj>(?:(?:[Tt]he|[Oo]ur|[Mm]y)\\s+)?(?:[Ll]ogos?|[Pp]hotos?|[Ii]mages?|[Cc]opy|[Cc]ontent|[Tt]ext|[Ss]cripts?|[Ff]iles?|[Dd]ata|[Ee]xports?|[Aa]ssets|[Aa]rtwork|[Vv]ideos?)(?:\\s+[a-z]+){0,2}?)\\s+(?<actor>${NAMED_ACTOR})\\s+${AUX}(?<verb>share|send|give|provide|supply|deliver|upload|email|forward)\\b`);
const ROLE_OWNER_RE = new RegExp(`^(?<actor>${ROLE})\\s+${AUX}(?<verb>${OWNER_VERBS})\\s+(?<obj>.+?)\\s*$`, 'i');
const BY_OWNER_RE = new RegExp(`\\bby\\s+(?:${NAME}|(?:our|my|the)\\s+[a-z][\\w -]{0,25}?(?:team|manager|designer|photographer|writer|client|agency)|us|me|the client)\\b`);
const PASSIVE_SUPPLY_RE = /\b(?:will be|are|is|shall be|to be|gets?|will get|being)\s+(?:supplied|provided|sent|delivered|shared|handed over|uploaded|written|prepared|taken|shot|created|designed|translated|(?:on|in|uploaded to|shared on|available on)\s+(?:google drive|dropbox|onedrive|drive|email|slack|whatsapp|github))\b/i;
const PRONOUN_HANDOFF_RE = /^(?:she|he|they)(?:'ll|’ll|\s+(?:will|shall|can|should|is\s+going\s+to|are\s+going\s+to|promised\s+to|agreed\s+to|plans?\s+to|expects?\s+to))\s+(?:have\s+(?:it|them|those|these)\s+ready|send|share|give|supply|provide|finish|deliver|upload|drop|put|place|email|mail|forward|hand\s+(?:(?:it|them|those|these)\s+)?over|pass\s+(?:(?:it|them|those|these)\s+)?over)\b/i;
const INDEFINITE_APPROVER_RE = /^(?:someone|somebody|anyone|anybody|a person|whoever|people|they)\b/i;

const CONTENT_NOUN_RE = /\b(?:copy ?writing|content writing|copy|content|text|texts|wording|scripts?|questions|exercises|worksheets|quizzes|voice-?overs?|narration|voice\s+recordings?|articles?|blog posts?|product descriptions?|descriptions?|bios?|translations?|tables?|data|exports?|spreadsheets?|records|price lists?|menu items|inventory|csv|care\s+notes|case\s+studies|recipe\s+pdfs?)\b/i;
const ASSET_NOUN_RE = /\b(?:photos?|photographs?|photography|images?|pictures?|pics?|stills?|logos?|graphics|videos?|footage|clips?|raw\s+(?:clips?|footage|files?|pics?)|assets|brand(?:ing| files| guidelines| kit| colou?rs| style guide)|style\s+guide|dielines?|barcodes?|cad|icons|illustrations|product shots|imagery|fonts|jingles?|music|audio|soundtracks?|recordings?|art(?:work)?|sprites|textures|files?)\b/i;
const HOSTING_NOUN_RE = /\b(?:hosting|domain(?: name)?|server|ssl|dns)\b/i;

/** Heads that name a piece of work someone can deliver. */
const ARTIFACTS = new Set([
  'film', 'video', 'reel', 'short', 'animation', 'explainer', 'commercial', 'ad', 'advert', 'advertisement', 'documentary', 'trailer',
  'teaser', 'podcast', 'jingle', 'voiceover', 'montage', 'workbook', 'spreadsheet', 'sheet', 'timetable', 'schedule', 'tracker', 'template', 'report',
  'presentation', 'deck', 'slide', 'slides', 'slideshow', 'poster', 'flyer', 'leaflet', 'banner', 'billboard', 'catalogue', 'catalog',
  'card', 'invitation', 'sticker', 'label', 'packaging', 'dieline', 'logo', 'mascot', 'icon', 'illustration', 'infographic', 'ebook',
  'book', 'magazine', 'newsletter', 'manual', 'guide', 'handbook', 'documentation', 'script', 'article', 'essay', 'whitepaper',
  'proposal', 'pitch', 'mockup', 'mock-up', 'wireframe', 'prototype', 'extension', 'plugin', 'add-on', 'bot', 'chatbot', 'game',
  'tool', 'calculator', 'database', 'api', 'form', 'survey', 'quiz', 'course', 'curriculum', 'photoshoot', 'shoot', 'portrait',
  'mural', 'map', 'chart', 'diagram', 'campaign', 'audit', 'font', 'typeface', 'theme', 'software', 'program', 'application',
  'automation', 'workflow', 'pipeline', 'model', 'menu', 'dashboard', 'kiosk', 'system', 'identity', 'emailer', 'mailer',
  'carousel', 'gif', 'sticker', 'wallpaper', 'thumbnail', 'storyboard', 'transcript', 'subtitles', 'brochure', 'letterhead',
  'level', 'episode', 'chapter', 'module', 'lesson', 'pdf', 'apk', 'build', 'release', 'mod', 'skin', 'asset', 'layout', 'package', 'pack', 'summary',
]);
const ABSTRACT = new Set([
  'sense', 'feeling', 'impression', 'experience', 'vibe', 'buzz', 'awareness', 'trust', 'presence', 'impact', 'difference', 'way',
  'effort', 'decision', 'progress', 'money', 'profit', 'sales', 'customer', 'traffic', 'growth', 'help', 'look', 'feel', 'sure',
  'change', 'improvement', 'name', 'point', 'case', 'call', 'mistake', 'mess', 'start', 'plan', 'lot', 'bit', 'time', 'use', 'budget',
]);
const PRONOUN_OBJ_RE = /^(?:it|this|that|them|these|those|something|anything|everything|sure|changes?|the same|us|me|one(?=\s*$)|more|things?|waisa|vaisa|aisa|woh|wo|ye|yeh|usko|isko|unhe|inhe|to\s+(?:look|be|feel|sound|work|copy|reuse)\s+(?:like\s+)?(?:that|this|it|them|theirs)|(?:like|copy)\s+(?:that|this|it|them|theirs)|not\s+(?:reuse|copy|use)\b|kar\s+sakte|sakte\s+ho|ho\s+kya)\b/i;
const OBJ_STOP_RE = /\s+(?:by|before|until|within|asap|as soon as|so that|so we|so i|because|since|which will|that will|to be ready|in time for|quickly|soon|urgently|next (?:week|month)|this (?:week|month)|and (?:we|i|you)|but)\b|,(?!\s*(?:in|with|including|featuring|showing|covering|explaining|plus)\b)|[;:(]/i;
const HEAD_CUT_RE = /\s(?:with|in|for|of|on|about|from|to|that|which|showing|featuring|explaining|covering|including|like|edited|produced|filmed|shot|designed|built|written|translated|formatted|created|made|prepared)\b/i;
const QUANTITY_RE = /\b(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|half an?)[- ]?(?:minutes?|mins?|hours?|hrs?|days?|nights?|weeks?|people|persons?|guests?|seats?|items?|copies|pages?|seconds?|mb|gb|kg)\b/i;
const VP_STOP = new Set(['a', 'an', 'the', 'some', 'their', 'his', 'her', 'our', 'my', 'your', 'its', 'online', 'on', 'via', 'using', 'with', 'for', 'to', 'of', 'in', 'at', 'and', 'or', 'from', 'by', 'up', 'a', 'new', 'own']);

/** Comparator words. "under" is strict: under 2 MB excludes exactly 2 MB. */
const CMP_WORDS: [RegExp, Constraint['comparator']][] = [
  [/^(?:under|below|less than|fewer than|smaller than|shorter than|lower than|lighter than)$/i, '<'],
  [/^(?:at most|no more than|not more than|no longer than|no bigger than|no larger than|up to|a maximum of|max(?:imum)?(?: of)?)$/i, '<='],
  [/^(?:over|above|more than|greater than|larger than|bigger than|longer than)$/i, '>'],
  [/^(?:at least|no less than|no fewer than|a minimum of|min(?:imum)?(?: of)?)$/i, '>='],
  [/^exactly$/i, '='],
  [/^between$/i, 'between'],
];
const CMP = '(?:under|below|less than|fewer than|smaller than|shorter than|lower than|lighter than|at most|no more than|not more than|no longer than|no bigger than|no larger than|up to|a maximum of|max(?:imum)?(?: of)?|over|above|more than|greater than|larger than|bigger than|longer than|at least|no less than|no fewer than|a minimum of|min(?:imum)?(?: of)?|exactly|between)';
const UNIT = '(?:kb|mb|gb|tb|px|pixels?|ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|characters?|chars?|words?|items?|products?|users?|images?|photos?|files?|clicks?|steps?|taps?|score|points?|%|percent|mbps|fps|dpi|p|s)';
const EXCEED_CONSTRAINT_RE = new RegExp(
  `^(?<subject>.*?)\\b(?:must|should|shall|cannot|can'?t|will)\\s+(?:not\\s+)?(?:exceed|be\\s+more\\s+than|be\\s+over|be\\s+above|be\\s+larger\\s+than|be\\s+bigger\\s+than|be\\s+longer\\s+than)\\s+(?<num>\\d+(?:\\.\\d+)?)\\s*(?<unit>${UNIT})(?![\\w])`,
  'i',
);
const CONSTRAINT_RE = new RegExp(
  `^(?<subject>.*?)\\b(?<modal>must|should|shall|has to|have to|needs?(?: to)?|cannot|can'?t|can|will)\\b(?<mid>(?:\\s+(?:not|be|stay|remain|load|loads|take|takes|weigh|run|last|contain|have|in|support|handle|allow|accept|hold|fit))*)\\s+(?<cmp>${CMP})\\s+(?<num>\\d+(?:\\.\\d+)?)(?:\\s*(?:and|-|–|to)\\s*(?<num2>\\d+(?:\\.\\d+)?))?\\s*(?<unit>${UNIT})(?![\\w])`,
  'i',
);
const TIME_UNIT_RE = /^(?:seconds?|secs?|s|minutes?|mins?|hours?|hrs?|ms|milliseconds?)$/i;
const DEADLINE_WORD_RE = /\b(?:ready|deliver(?:ed|y)?|launch(?:ed)?|done|finish(?:ed)?|complete(?:d)?|live)\b/i;

const PERF_CONSTRAINT_RE = new RegExp(
  `(?:^|\\bso(?:\\s+that)?\\s+)(?<subject>[a-z][\\w\\s-]{0,30}?)\\s+(?:loads?|runs?|responds?|opens?|renders?|starts?)\\s+(?:in\\s+)?(?<cmp>${CMP})\\s+(?<num>\\d+(?:\\.\\d+)?)(?:\\s*(?:and|-|–|to)\\s*(?<num2>\\d+(?:\\.\\d+)?))?\\s*(?<unit>ms|milliseconds?|seconds?|secs?|s)(?![\\w])`,
  'i',
);

/** True when a clause hands material over ("Meera will send the jingle file by 9 Nov"); its date is a handoff, not the launch. */
export function isHandoff(clause: string): boolean {
  const t = clause.trim().replace(/^[\s,;:—–\-•*(]+/, '');
  if (PRONOUN_HANDOFF_RE.test(t)) return true;
  const m = NAME_OWNER_RE.exec(t) ?? ROLE_OWNER_RE.exec(t) ?? OBJ_FIRST_OWNER_RE.exec(t) ?? OBJ_FIRST_SELF_OWNER_RE.exec(t);
  if (m?.groups && !/^you\b/i.test(m.groups.actor ?? '')) return true;
  // A list line without a verb: "Floor plan PDFs from us by Monday", "photos from our side by 5 Jan" (A6 a6-006).
  if (/\bfrom\s+(?:us|me|our\s+(?:side|end|team|office)|my\s+(?:side|end))\s*,?\s+(?:by|before|till|until|latest|within|next|this|tomorrow|today|on\s+(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|on\s+\d|in\s+\d)\b/i.test(t)) return true;
  return PASSIVE_SUPPLY_RE.test(t) && (CONTENT_NOUN_RE.test(t) || ASSET_NOUN_RE.test(t));
}

/** Instructions that start with a task verb: "Please dedupe on email and standardise phone numbers to +91 format". */
const TASK_VERBS = 'dedupe|de-dupe|deduplicate|standardi[sz]e|clean up|clean|remove|merge|format|convert|change|cut|trim|mix|master|transcribe|caption|subtitle|resize|compress|optimi[sz]e|proofread|typeset|retouch|colou?r[- ]correct|sort|tag|label|rename|migrate|import|export|fix|replace|add|include|use|keep|preserve|retain|maintain|match|reuse|ensure|make sure|flag|highlight|check|verify|update|insert|attach|embed|link|connect|integrate|configure|enable|disable|show|display|list|translate|sync|send|email|schedule|split|combine|blur|mute|normali[sz]e|enhance|crop|reorder|group|filter|validate|map|fill|correct';
const PHASE_PREFIX = '(?:(?:for\\s+(?:this|the|our)\\s+(?:release|version|phase|stage|round|sprint|launch|mvp|v1|first\\s+(?:version|release|phase))|in\\s+(?:this\\s+(?:release|version|phase|stage)|v1|version\\s*1|phase\\s*(?:1|one|i)|the\\s+first\\s+(?:version|release|phase))|at\\s+launch|for\\s+(?:now|v1|phase\\s*1|launch)|on\\s+launch|this\\s+(?:release|version|time|phase))\\s*,?\\s*)?';
const TASK_START_RE = new RegExp(`^${GREETING_LEAD}${PHASE_PREFIX}(?:(?:please|pls|plz|kindly|also|and|then|just|only)\\s+)*(?:(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?)?(?:(?:we|i)(?:'d|’d|\\s+would)?\\s+(?:need|want|like|require)\\s+(?:you\\s+)?to\\s+)?(?<verb>${TASK_VERBS})\\b`, 'i');
const TASK_SPLIT_RE = new RegExp(`\\s*(?:,\\s*and\\s+|,\\s+|\\s+and\\s+|\\s+then\\s+)(?=(?:${TASK_VERBS})\\b)`, 'gi');
const PART_VERBS_RE = /^(?:add|include|use|keep|insert|attach|embed|show|display|list)$/i;
const KEEP_POSSESSIVE_RE = /^(?:keep|preserve|retain|maintain|match|reuse)\s+(?<pron>its|their)\s+(?<rest>.+?)\s*$/i;
const CHANGE_POSSESSIVE_RE = /\b(?:its|their)\b/i;
/** "Deliver as MP3 at 320 kbps", "Export it in 4K", "Deliver MP4 for web", "Deliver MP4", "final files in svg and png", "Delivery 1080p mp4 Google Drive link pe". */
const FILE_FMT_TOKEN = '(?:svg|png|jpg|jpeg|webp|gif|pdf(?:\\/x-?\\d)?|mp4|mov|mkv|webm|mp3|wav|flac|csv|xlsx?|xls|docx?|pptx?|ai|eps|psd|indd|figma(?:\\s+slides)?|1080p|4k|720p|hd|cmyk|pantone|spreadsheet|html|json|xml|sql|markdown|zip)';
const FORMAT_VALUE_CUE_RE = new RegExp(
  `\\b(?:${FILE_FMT_TOKEN}|kbps|mbps|dpi|fps|px|print[- ]ready|web[- ]ready|high[- ]res(?:olution)?|vector|raw|editable|archive|sheet|workbook|slides|deck|document|video|audio|image|font|landscape|portrait|square|vertical|horizontal|a[0-6]|letter|tabloid|plain\\s+text|package|template|summary)\\b|\\b\\d+:\\d+\\b`,
  'i',
);
const FORMAT_RE = new RegExp(
  `^(?:(?:please|pls|kindly)\\s+)?(?:deliver(?:ed)?|export(?:ed)?|output|render|send|provide|hand over|share)\\s+(?:(?:it|them|everything|all|(?:the\\s+)?(?:final\\s+)?(?:files?|output|package|work|episodes?|videos?|films?|assets?|versions?))\\s+)?(?:(?:as|in)\\s+(?<fmt>.+?)|(?<directFmt>(?:(?:final|raw|web|print|high[- ]res|editable|vector|1080p|4k|720p|hd)\\s+){0,2}${FILE_FMT_TOKEN}\\b.*))\\s*$`,
  'i',
);
const NOUN_FORMAT_RE = new RegExp(
  `^(?:the\\s+)?(?:final\\s+)?(?:files?|formats?|delivery|output|exports?)\\s*(?::|\\s+(?:in|as|will be|should be|must be))?\\s+(?<fmt>.*\\b${FILE_FMT_TOKEN}\\b.*?)\\s*$`,
  'i',
);
/** Explicit visual style, colour palette, audio/voiceover, and structural per-unit specs (non-website briefs). */
const VISUAL_STYLE_SPEC_RE =
  /\b(?:2D|3D|2\.5D|stop[- ]motion|hand[- ]drawn|isometric|whiteboard|motion[- ]graphics|pixel[- ]art|line[- ]art|cel[- ]shaded|cut[- ]out|claymation)\s+(?:style|animation|animated|look|graphics|illustration)\b/i;
const COLOR_WORD = '(?:(?:dark|light|deep|bright|pastel|warm|cool|muted|soft|matte|off|forest|royal|sky|olive|sage|mint|burnt|jet|pure)\\s+)?(?:red|blue|green|yellow|orange|purple|violet|pink|brown|black|white|grey|gray|cream|ivory|beige|gold|silver|amber|teal|cyan|magenta|maroon|burgundy|coral|turquoise|indigo|lavender|ochre|terracotta|mustard|emerald|crimson|peach|tan|khaki|rust|plum|navy|slate|charcoal|#[0-9a-f]{3,6})';
const COLOR_PALETTE_RE = new RegExp(
  `\\b(?:colou?rs?|colou?r\\s+(?:palette|scheme)|palette)\\s*(?::|\\b(?:is|are|should be|must be|will be))?\\s+(?<cols>${COLOR_WORD}\\b(?:[\\s,&/]+(?:and\\s+)?${COLOR_WORD}\\b)*)`,
  'i',
);
const LANG_WORD = '(?:english|hindi|welsh|french|spanish|german|tamil|telugu|kannada|marathi|bengali|gujarati|malayalam|punjabi|urdu|arabic|mandarin|japanese|korean|portuguese|italian|dutch)';
const VOICE_SPEC_RE = new RegExp(
  `\\b(?:voice[- ]?over\\s+in\\s+${LANG_WORD}(?:\\s+by\\s+(?:a\\s+)?(?:male|female|warm|neutral|calm|professional)\\s+voice)?|(?:male|female)\\s+voice[- ]?over(?:\\s+in\\s+${LANG_WORD})?|${LANG_WORD}(?:\\s*(?:,|and|&)\\s*${LANG_WORD})*\\s+(?:audio\\s+)?(?:recordings?|narration|voice[- ]?overs?))\\b`,
  'i',
);
const ONE_PER_UNIT_RE =
  /\b(?:one|a|each)\s+(?:separate\s+)?(?:tab|sheet|page|screen|section|card|slide|stop)\s+per\s+[a-z][\w\s-]{1,22}\b/i;
/** Counted artifact bullets / terse specs ("3 fillable PDF forms: new patient, consent, medical history", "3 concepts then i pick one"). */
const COUNTED_ARTIFACT_RE =
  /^(?<count>\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:(?:fillable|interactive|custom|printable|print-ready|editable|short|animated|branded|gallery|audio|tour|exhibit)\s+){0,2}(?:pdf\s+)?(?<head>forms?|concepts?|mockups?|templates?|posters?|videos?|films?|episodes?|brochures?|flyers?|banners?|labels?|(?:gallery|audio|tour|exhibit)\s+stops?)\b.*$/i;
const COUNTED_CONTEXT_REJECT_RE = /\b(?:in\s+(?:our|my|the)\s+(?:catalog(?:ue)?|shop|store|stock|inventory)|from\s+the\s+(?:station|bus|metro|airport|city|office)|per\s+order|in\s+stock|away\b|currently\s+have)\b/i;
const GALLERY_STOPS_SPEC_RE =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:gallery|audio|tour|exhibit|museum)\s+stops?\b/i;
const HINGLISH_BARE_QUESTION_RE =
  /\b(?:add|include|daal|dal|laga|bana)\s+(?:kar\s+)?(?:sakte|sakti|skte|paoge|doge)\s*(?:ho|hain|hai)?\s+kya\s*$/i;
/** Hinglish positive request ("shaadi ka highlight film chahiye, around 5 minutes", "Sangeet aur pheras ka coverage must hai", "Booking form zaroori hai", "Logo bana do"). */
const HINGLISH_LEAD_RE =
  /^(?:(?:bhai|yaar|bro|boss|sir|madam|namaste|hi|hello|hey|dekho|suno|abhi|filhaal|hum|hume|humein|hame|hamein|mujhe|mjhe|merko|mereko|ek|sirf|bas|pehle|toh)\b\s*[,!:-]?\s*)+/i;
const HINGLISH_REQ_RE =
  /^(?<obj>.+?)\s+(?<cue>(?:chahiye|chaiye|chahie)|(?:must|zaroori|zaruri|jaruri)\s+(?:hai|hain|h)|(?:bana\s+do|bana\s+dena|banao|banana\s+hai|banwana\s+hai))(?:\s*,\s*(?<extra>.+))?\s*$/i;
const HINGLISH_QUESTION_RE =
  /^(?<obj>.+?)\s+(?:add|include|daal|dal|laga|bana)\s+(?:kar\s+)?(?:sakte|sakti|skte|paoge|doge)\s*(?:ho|hain|hai)?\s*(?:kya)?\s*$/i;
const ANAPHORIC_EXCL_RE =
  /^(?:(?:please|pls|kindly|also|and|so|then|just)\s+)*(?:leave\s+(?:that|this|it|them|those|these)\s+out|(?:skip|drop|exclude|omit|remove|forget|scratch|cancel)\s+(?:that|this|it|them|those|these)(?:\s+(?:out|too|as well|for now|completely))?|(?:we|i)\s+(?:don'?t|do not)\s+(?:need|want)\s+(?:that|this|it|them|those|these)|no\s+need\s+for\s+(?:that|this|it|them|those|these))(?:\s+(?:for now|either|please))?$/i;
/** "The deliverables shall be a print-ready PDF and the editable InDesign files". */
const DELIVERABLES_LIST_RE = /^(?:the\s+)?(?:final\s+)?(?:deliverables?|outputs?|final files?)\s+(?:shall|will|must|should|would)?\s*(?:be|are|is|include|includes|comprise)\s*:?\s+(?<obj>.+?)\s*$/i;
/** "the Foundation requires typesetting of its Annual Report" (any named requester). */
const REQUIRES_RE = /\b(?:the|our|my)\s+(?:[A-Za-z][\w&.'-]*\s+){0,3}?(?:requires|needs|wants|is looking for)\s+(?<obj>.+?)\s*$/i;
/** "Android only", "English only", "PDF only": a stated limit on channel, platform, language or format. */
const ONLY_RE = /\b(?:(?<x>android|ios|iphone|web|desktop|mobile|english|hindi|kannada|tamil|telugu|marathi|bengali|gujarati|malayalam|punjabi|urdu|arabic|french|spanish|german|print|digital|(?:pay\s+)?cash on delivery|pay(?:ment)? on delivery|cod|upi|pickup|pick-up|takeaway|delivery|veg|vegetarian|weekends?|weekdays?|india|b2b|b2c|pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?)\s+only|only\s+(?<y>pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?))\b/i;
const AMBIGUOUS_FORMAT_ONLY_RE = /^(?:(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?)\s+only|only\s+(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?))$/i;
/** Limits without a modal: "max 5 sections", "40 dishes max", "within 5 km", "At least 95 Lighthouse score", "Max 3 clicks". */
const COUNT_UNITS = '(?:sections?|slides?|dishes|items?|products?|rows?|words?|characters?|chars?|photos?|images?|episodes?|screens?|questions?|levels?|minutes?|mins?|seconds?|secs?|hours?|hrs?|mb|gb|kb|px|kbps|mbps|fps|dpi|colou?rs|fonts?|users?|seats?|people|guests?|tables?|lines?|bullets?|clicks?|steps?|taps?|lighthouse\\s+score|score|points?)';
const LIMIT_PRE_RE = new RegExp(`(?:^|\\s)(?<cmp>max(?:imum)?(?: of)?|min(?:imum)?(?: of)?|at most|at least|up to|no more than|not more than)\\s+(?<num>\\d[\\d,]*(?:\\.\\d+)?)\\s*(?<unit>${COUNT_UNITS})\\b`, 'i');
const LIMIT_POST_RE = new RegExp(`\\b(?<num>\\d[\\d,]*(?:\\.\\d+)?)\\s*(?<unit>${COUNT_UNITS})\\s+(?<cmp>max(?:imum)?|min(?:imum)?|tops|at most|at least|or (?:less|fewer|under|below|more|above))\\b`, 'i');
const LIMIT_WITHIN_RE = /\bwithin\s+(?<num>\d+(?:\.\d+)?)\s*(?<unit>km|kms|kilomet(?:re|er)s?|miles?|met(?:re|er)s?)\b/i;
const SERVICE_NOUNS = new Set(['typesetting', 'editing', 'edit', 'design', 'layout', 'redesign', 'cleanup', 'clean-up', 'translation', 'development', 'writing', 'printing', 'setup', 'production', 'conversion', 'migration', 'digitisation', 'digitization', 'transcription', 'proofreading', 'formatting', 'localisation', 'localization', 'build', 'creation', 'version']);

/* ------------------------------------------------------------------ roles */

export interface Preliminary extends Range {
  text: string;
  role: ClauseRole | null;
  isQuestion: boolean;
}

/** Roles that can be read from cue words alone, before any extraction. */
/** Same aside as extract's ASIDE_RE: its hedge words belong to the aside, not to the clause. */
const ASIDE_IN_CLAUSE_RE = /\((?:our|my|the|we|i|they|he|she)\b[^()\n]{2,60}\)?/gi;

export function preliminaryRoles(st: Structure): Preliminary[] {
  const text = st.text;
  return st.clauses.map((raw) => {
    const r = trimRange(text, raw);
    const t = text.slice(r.start, r.end);
    const sentence = st.sentences.find((s) => s.start <= raw.start && raw.start < s.end) ?? raw;
    const sentenceText = text.slice(sentence.start, sentence.end);
    const after = text.slice(sentence.end, Math.min(text.length, sentence.end + 2));
    const isQuestion =
      (after.includes('?') && !POLITE_REQUEST_Q_RE.test(sentenceText)) ||
      HINGLISH_BARE_QUESTION_RE.test(t);
    let role: ClauseRole | null = null;
    if (isQuestion) role = 'question';
    else if (isExclusion(t, sentenceText)) role = 'exclusion';
    else if (hasRealHedge(t.replace(ASIDE_IN_CLAUSE_RE, ''), HEDGE_RE) || ATTRIBUTED_RE.test(t)) role = 'tentative';
    else if (isContext(t)) role = 'context';
    return { ...r, text: t, role, isQuestion };
  }).map((p, i, all) => {
    // "Someone suggested X, I am not sure about it": the doubt in the next clause of the sentence covers X.
    const next = all[i + 1];
    if (p.role !== null || !next) return p;
    const sameSentence = st.sentences.some((s) => s.start <= p.start && next.end <= s.end);
    return sameSentence && TRAILING_DOUBT_RE.test(next.text) ? { ...p, role: 'tentative' as ClauseRole } : p;
  });
}

const DOUBLE_NEG_BEFORE_RE = /\b(?:cannot|can'?t|won'?t|will not|must not|mustn'?t|don'?t|do not|never|shouldn'?t|should not)\b(?:\s+[\w'-]+){0,3}\s*$/i;
const DOUBLE_NEG_TRIGGER_RE = /^(?:without|skip(?:ping)?|omit(?:ting)?|exclud(?:e|ing)|avoid(?:ing)?|leave out)$/i;

/** "you shoot nothing", "you write nothing": the client rules out that part of the work. */
const SELF_NOTHING_RE = /^(?:(?:but|and|so)\s+)?you\s+(?:will\s+|need\s+to\s+|have\s+to\s+)?(?<verb>shoot|film|write|design|record|photograph|create|make|edit|build|draw|translate)\s+nothing\b/i;
const SELF_NOTHING_VALUE: Record<string, string> = {
  shoot: 'Shooting new footage', film: 'Filming', write: 'Writing', design: 'Design work', record: 'Recording', photograph: 'Photography',
  create: 'Creating new material', make: 'Making new material', edit: 'Editing', build: 'Building', draw: 'Drawing', translate: 'Translation',
};

const OWNERSHIP_LACK_RE =
  /^\s*(?:(?:i|we|the\s+client|our\s+(?:team|company|studio|shop|store|business))\s+(?:currently\s+|still\s+|right\s+now\s+)?(?:have|has|got)\s+no\s+|(?:i|we)\s+(?:currently\s+|still\s+)?(?:don['’]?t|do\s+not)\s+have\s+(?:a|an|any|our|my)?\s*)(?:[\w-]+\s+){0,2}?(?:logos?|images?|photos?|pictures?|brand(?:ing)?|copy|content|text|hosting|domains?|servers?|ssl|website|site|assets?)\b/i;
const SPLIT_LACK_IN_SENTENCE_RE =
  /\b(?:i|we)\s+(?:already\s+|currently\s+)?(?:have|own)\b[^.;\n]{0,60}?\bbut\s+no\s+(?:hosting|domains?|servers?|ssl|logos?|photos?|images?|pictures?|copy|content|brand(?:ing)?)\b/i;

function isExclusion(t: string, sentenceText = t): boolean {
  if (OWNERSHIP_LACK_RE.test(t)) return false;
  if (/^\s*no\s+(?:hosting|domains?|servers?|ssl|logos?|photos?|images?|pictures?|copy|content|brand(?:ing)?)\s*$/i.test(t) && SPLIT_LACK_IN_SENTENCE_RE.test(sentenceText)) {
    return false;
  }
  if (ANAPHORIC_EXCL_RE.test(t.trim())) return true;
  if (SELF_NOTHING_RE.test(t.trim())) return true;
  if (/^(?:(?:please|pls|kindly)\s+)?keep\b.+\b(?:out of\s+|outside\s+(?:of\s+)?(?:the\s+)?)(?:scope|v1|version\s*1|phase\s*1|launch|this\s+(?:version|release|phase|contract|scope)|the\s+(?:scope|contract|project|mvp|first\s+version))\b/i.test(t)) {
    return true;
  }
  if (/^\s*not\s+(?:a|an)\s+[a-z]/i.test(t)) return true;
  for (const m of t.matchAll(NEG_PRE_ALL)) {
    const negWord = m[0].trim();
    if (DOUBLE_NEG_TRIGGER_RE.test(negWord) && DOUBLE_NEG_BEFORE_RE.test(t.slice(0, m.index))) {
      continue;
    }
    if (t.slice(0, m.index).trim().split(/\s+/).filter(Boolean).length <= 3) return true;
  }
  if (NEG_POST_ONE.test(t)) return true;
  return /^(?:please\s+)?(?:remove|delete|drop|get rid of|take down|scratch|retire)\b/i.test(t) && REMOVAL_RE.test(t);
}

/** Verbs that change something the client already has; a clause using one is a request, not context. */
const CHANGE_VERB_RE = /\b(?:re-?design|revamp|re-?build|redo|update|refresh|migrate|move|improve|fix|replace|convert|upgrade|moderni[sz]e|overhaul|keep|reuse|extend|translate)\b/i;
const PAST_PASSIVE_CHANGE_RE = /\b(?:was|were)\s+(?:last\s+)?(?:re-?designed|re-?built|revamped|updated|created|built)\b/i;
const NEGATED_CHANGE_RE = /\b(?:don'?t|do\s+not|not|never|shouldn'?t|should\s+not|must\s+not|mustn'?t)\s+(?:re-?design|revamp|re-?build|redo|update|refresh|migrate|move|improve|fix|replace|convert|upgrade|moderni[sz]e|overhaul|keep|reuse|extend|translate)\b/i;

function isContext(t: string): boolean {
  const commissions =
    REQUEST_VERB_RE.test(t) ||
    COMMISSION_START_RE.test(t) ||
    (CHANGE_VERB_RE.test(t) && !PAST_PASSIVE_CHANGE_RE.test(t) && !NEGATED_CHANGE_RE.test(t));
  if (commissions) return false;
  return CONTEXT_CUE_RE.test(t) || CURRENT_STATE_RE.test(t) || PAST_OR_COMPETITOR_RE.test(t);
}

/** Final roles: a clause with no cue is a request when something was read from it, otherwise unresolved. */
export function finalRoles(pre: Preliminary[], cands: Candidate[]): ClauseReading[] {
  return pre.map((p) => {
    const covered = cands.some((c) => c.kind !== 'review' && c.start < p.end && c.end > p.start);
    const role: ClauseRole = p.role ?? (covered ? 'request' : 'unresolved');
    return { start: p.start, end: p.end, text: p.text, role };
  });
}

/* ----------------------------------------------------------- ClauseContext */

const CURRENT_PHASE_RE =
  /\b(?:for\s+(?:this|the|our)\s+(?:release|version|phase(?!\s*(?:2|two|ii|3|three|iii)\b)|stage|round|sprint|launch|mvp|v1|first\s+(?:version|release|phase))|in\s+(?:this\s+(?:release|version|phase|stage)|v1|version\s*1|phase\s*(?:1|one|i)\b|the\s+first\s+(?:version|release|phase))|at\s+launch|for\s+(?:launch|v1|phase\s*1\b)|this\s+release|first\s+version)\b/i;
const HISTORICAL_PHASE_RE =
  /\b(?:(?:the|our|my|an?)\s+(?:old|previous|former|legacy|existing|current)\s+(?:[\w-]+\s+)?(?:portal|export|site|website|app|store|system|version|file|report|deck|brochure|tool|platform|database|sheet|spreadsheet|catalogue|layout|pages?|one)|was\s+for\s+the\s+old\b|for\s+the\s+old\b|that(?:'s|’s|\s+is)\s+the\s+old\b|parked\s+for\s+(?:our\s+)?phase\s*2\b|used\s+to\s+(?:have|be|use|run)|previously|formerly|in\s+the\s+past)\b/i;
const FORWARD_CHANGE_RE = /\b(?:re-?design|revamp|re-?build|redo|migrat(?:e|ing|ion)|switch(?:ing)?|replac(?:e|ing)|upgrade|moderni[sz]e|overhaul)\b/i;

const PRONOUN_LEAD_RE =
  /^(?:(?:actually|no|nope|wait|sorry|fair|okay|ok|yes|yeah|also|and|so|then)[,\s]+)*(?:(?:they|it|she|he)(?:'ll|’ll|'s|’s|'re|’re|'d|’d|\s+(?:is|are|was|were|will|would|should|must|can|could|may|might|has|have|had|needs?|does|do|did|promised|agreed|plans?|belongs?|applies?|goes?|went|works?|runs?|loads?|stays?|keeps?|becomes?))|(?:that|this|these|those)(?:'s|’s|\s+(?:is|are|was|were|will|would|should|must|can|could|may|might|has|have|had|needs?|does|do|did|belongs?|belonged|applies?|applied|goes?|went|means?|meant)))\b/i;
const POSSESSIVE_ANAPHOR_RE =
  /^(?:(?:please|pls|kindly|also|and|then|just|only|fair|okay|ok)[,\s]+)*[a-z]+\s+(?:its|their)\b/i;
const IMPERATIVE_DEMONSTRATIVE_RE =
  /^(?:(?:please|pls|kindly|also|and|then|just|only|fair|okay|ok)[,\s]+)*(?:leave|drop|forget|skip|remove|keep|change|update|cancel|ignore|scratch|cut|move|defer|postpone|exclude|deliver|export|send|share|finish|complete)\s+(?:that|this|it|them|those|these)\b/i;
const KEEP_IT_VAGUE_RE = /^keep\s+it\s+(?:simple|basic|small|clean|minimal|short|light)\b/i;

const SCOPE_CUE_PATTERNS: RegExp[] = [
  /\b(?:for\s+(?:this|the|our)\s+(?:release|version|phase|launch|mvp|v1)|in\s+(?:v1|version\s*1|phase\s*(?:1|2|one|two|i|ii))|at\s+launch|for\s+now|phase\s*(?:2|two|ii)|later|eventually|post[- ]launch|after\s+(?:the\s+)?launch)\b/gi,
  /\b(?:old\s+(?:portal|export|site|website|app|system|version|file)|previous|legacy|existing)\b/gi,
  /\b(?:only|just|not\s+needed|not\s+required|out\s+of\s+scope|outside\s+(?:the\s+)?scope|excluded|without|no\s+[a-z][\w-]*|don'?t\s+(?:need|want|include|add)|must\s+not|mat\s+\w+|nahi\s+\w+)\b/gi,
  /\b(?:actually|instead|rather\s+than|scratch\s+that|forget|drop\s+that|never ?mind|maybe|perhaps|probably|if\s+possible|nice\s+to\s+have)\b/gi,
  /\b(?:under|below|at\s+most|at\s+least|max(?:imum)?|min(?:imum)?|up\s+to|not\s+exceed|per\s+[a-z]+)\b/gi,
];

function makeSpan(text: string, r: Range): SourceSpan {
  return { doc: 'request', start: r.start, end: r.end, text: text.slice(r.start, r.end) };
}

function safeTrimRange(text: string, raw: Range): Range {
  const tr = trimRange(text, raw);
  if (tr.end > tr.start) return tr;
  let { start, end } = raw;
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  return end > start ? { start, end } : raw;
}

function detectPhaseCue(t: string): ScopePhase {
  if (CURRENT_PHASE_RE.test(t)) return 'current';
  if (hasLaterCue(t)) return 'later';
  const activeTask =
    TASK_START_RE.test(t) ||
    /\b(?:clean|dedupe|de-dupe|deduplicate|merge|standardi[sz]e|format|convert|fix|sort|normali[sz]e)\b/i.test(t);
  if (HISTORICAL_PHASE_RE.test(t) && !FORWARD_CHANGE_RE.test(t) && !REMOVAL_RE.test(t) && !REQUEST_VERB_RE.test(t) && !activeTask) return 'historical';
  return 'unknown';
}

function collectScopeCues(t: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const re of SCOPE_CUE_PATTERNS) {
    re.lastIndex = 0;
    for (const m of t.matchAll(re)) {
      const cue = m[0].trim();
      const key = cue.toLowerCase();
      if (cue && !seen.has(key)) {
        seen.add(key);
        out.push(cue);
      }
    }
  }
  return out;
}

function clauseNeedsContext(t: string): boolean {
  const trimmed = t.trim();
  if (!trimmed || KEEP_IT_VAGUE_RE.test(trimmed)) return false;
  return (
    PRONOUN_LEAD_RE.test(trimmed) ||
    POSSESSIVE_ANAPHOR_RE.test(trimmed) ||
    IMPERATIVE_DEMONSTRATIVE_RE.test(trimmed)
  );
}

interface ClauseTopic {
  subject: string;
  plural: boolean;
  decision?: DecisionKey;
}

const PLURAL_NOUN_RE = /\b(?:images|photos|photographs|pictures|files|assets|graphics|videos|clips|icons|illustrations|fonts|recordings|descriptions|articles|posts|bios|scripts|tables|records|exports|spreadsheets|pages|screens|items|products|invoices|entries|rows|entries)\b/i;
const DELIVERABLE_NOUN_RE = /\b(?:web ?site|site|landing[- ]page|online (?:store|shop)|web[- ]?app|mobile app|app|portal|platform|brochure|logo|film|video|reel|workbook|spreadsheet|deck|report|manual|guide|handbook|dashboard|deliverable)\b/i;

function extractClauseTopic(text: string, candsInClause?: Candidate[]): ClauseTopic | null {
  const t = text.trim();
  if (!t) return null;

  // 1. Responsibility object: "The photographer will supply the images" -> "the images" (assets)
  const own = NAME_OWNER_RE.exec(t) ?? ROLE_OWNER_RE.exec(t) ?? OBJ_FIRST_OWNER_RE.exec(t);
  if (own?.groups?.obj) {
    const obj = own.groups.obj.replace(/\s+(?:by|before|on|until)\s+.+$/i, '').trim();
    if (obj) {
      const decs = objectDecisions(obj);
      return {
        subject: obj,
        plural: PLURAL_NOUN_RE.test(obj) || /\band\b/i.test(obj),
        decision: decs[0],
      };
    }
  }

  // 2. Passive supply subject: "The product photos will be supplied"
  if (PASSIVE_SUPPLY_RE.test(t)) {
    const subj = t.split(/\b(?:will be|are|is|shall be|to be|gets?|will get|being)\b/i)[0]?.trim() ?? '';
    if (subj) {
      const decs = objectDecisions(subj);
      return { subject: subj, plural: PLURAL_NOUN_RE.test(subj), decision: decs[0] };
    }
  }

  // 3. Copula subject: "The website is the final deliverable", "The old export is a PDF"
  const cop = /^(?<subj>(?:the|our|my|this|an?)\s+[^,.;:!?]{1,50}?)\s+(?:is|are|was|were)\b/i.exec(t);
  if (cop?.groups?.subj) {
    const subj = cop.groups.subj.trim();
    if (!/^(?:it|this|that|they|these|those)$/i.test(subj)) {
      const isDeliv = DELIVERABLE_NOUN_RE.test(subj) || /\bfinal deliverable\b/i.test(t);
      const decs = objectDecisions(subj);
      const candDec = candsInClause?.find((c) => c.kind !== 'vague')?.decision;
      return {
        subject: subj,
        plural: /\bare|were\b/i.test(cop[0]) || PLURAL_NOUN_RE.test(subj),
        decision: isDeliv ? 'deliverable' : decs[0] ?? candDec,
      };
    }
  }

  // 4. Requested / commissioned object: "Please include a supplier directory", "Build a website"
  const reqObj = /^(?:(?:please|pls|kindly|also|and|then|just|only)\s+)*(?:(?:we|i)\s+(?:need|want|would like|'d like)\s+)?(?:include|add|build|create|make|design|develop|deliver|need|want|have|support|export)\s+(?:(?:a|an|the|some)\s+)?(?<obj>[^,.;:!?]{2,60}?)\s*$/i.exec(t);
  if (reqObj?.groups?.obj) {
    const obj = reqObj.groups.obj.replace(/\s+(?:by|before|on|until|for\s+this\s+release)\b.*$/i, '').trim();
    if (obj && !PRONOUN_OBJ_RE.test(obj)) {
      const cand = candsInClause?.find((c) => c.kind !== 'vague' && c.decision !== 'deadline' && c.decision !== 'budget');
      const isDeliv = DELIVERABLE_NOUN_RE.test(obj);
      const decs = objectDecisions(obj);
      return {
        subject: obj,
        plural: PLURAL_NOUN_RE.test(obj),
        decision: cand?.decision ?? (isDeliv ? 'deliverable' : decs[0] ?? 'features'),
      };
    }
  }

  // 4b. Question topic: "What about the clash checker from last year's sheet?" -> "clash checker"
  const whatAbout = /^(?:what|how)\s+about\s+(?:(?:the|a|an|our|my)\s+)?(?<obj>[^,.;:!?]{2,55}?)(?:\s+(?:from|in|on|for)\b.*)?\s*$/i.exec(t);
  if (whatAbout?.groups?.obj) {
    const obj = whatAbout.groups.obj.trim();
    if (obj && !PRONOUN_OBJ_RE.test(obj)) {
      const decs = objectDecisions(obj);
      return { subject: obj, plural: PLURAL_NOUN_RE.test(obj), decision: decs[0] ?? 'features' };
    }
  }

  // 4c. Progressive production topic: "our product photographer is shooting ...", "Marcus, our copywriter, is rewriting ..."
  const prog = /\b(?:photographer|designer|videographer|illustrator|copywriter|writer|editor|translator)\b[^.;!?]*\bis\s+(?:shooting|taking|editing|retouching|rewriting|writing|drafting|preparing|recording|creating)\s+(?<obj>[^.;!?]{2,60}?)\s*$/i.exec(t);
  if (prog?.groups?.obj) {
    const obj = prog.groups.obj.replace(/\s+(?:right\s+now|currently|today)\s*$/i, '').trim();
    const isContentRole = /\b(?:copywriter|writer|editor|translator)\b/i.test(t);
    return {
      subject: obj,
      plural: PLURAL_NOUN_RE.test(obj) || /\band\b/i.test(obj),
      decision: isContentRole ? 'content' : 'assets',
    };
  }

  // 5. Fallback to strongest candidate in the clause
  const bestCand = candsInClause?.find((c) => c.kind !== 'vague');
  if (bestCand) {
    return {
      subject: bestCand.value,
      plural: PLURAL_NOUN_RE.test(bestCand.value),
      decision: bestCand.decision,
    };
  }
  return null;
}

/**
 * Single-parser ClauseContext builder shared by rules, Stage 1 router, and Stage 2 NLI.
 * Keeps field labels intact in `cleanSpan`, strips speaker prefixes, tracks speaker turns,
 * and binds bounded antecedents ONLY when `needsContext` is true.
 */
export function buildClauseContexts(st: Structure, pre: Preliminary[], cands?: Candidate[]): ClauseContext[] {
  const text = st.text;
  const contexts: ClauseContext[] = [];
  const topics: (ClauseTopic | null)[] = [];

  let turnIndex = 0;
  let activeSpeaker: { span: SourceSpan; name: string } | null = null;
  let sawAnyClause = false;
  const seenSpeakerSentences = new Set<number>();
  const scopeIdx = buildScopeIndex(st);

  for (let i = 0; i < st.clauses.length; i++) {
    const rawClause = st.clauses[i]!;
    const p = pre[i];
    const cleanRange = p && p.end > p.start ? { start: p.start, end: p.end } : safeTrimRange(text, rawClause);
    const cleanSpan = makeSpan(text, cleanRange);

    const sIdx = st.sentences.findIndex((s) => s.start <= rawClause.start && rawClause.start < s.end);
    const sentRange = sIdx >= 0 ? safeTrimRange(text, st.sentences[sIdx]!) : cleanRange;
    const sentenceSpan = makeSpan(text, sentRange);
    const leadSpeaker = sIdx >= 0 ? st.sentenceSpeakers[sIdx] ?? null : null;

    let isFirstClauseOfSpeakerSentence = false;
    if (leadSpeaker && !seenSpeakerSentences.has(sIdx)) {
      seenSpeakerSentences.add(sIdx);
      isFirstClauseOfSpeakerSentence = true;
      if (sawAnyClause) turnIndex++;
      activeSpeaker = {
        span: makeSpan(text, { start: leadSpeaker.start, end: leadSpeaker.end }),
        name: leadSpeaker.name,
      };
    }
    sawAnyClause = true;

    const rawSpan =
      isFirstClauseOfSpeakerSentence && leadSpeaker && leadSpeaker.start < cleanRange.end
        ? makeSpan(text, { start: leadSpeaker.start, end: cleanRange.end })
        : cleanSpan;

    const fieldLabel = detectFieldLabel(cleanSpan.text);
    let phaseCue = detectPhaseCue(cleanSpan.text);
    if (phaseCue === 'unknown') {
      const sv = scopeFor(scopeIdx, st, cleanRange.start, cleanRange.end);
      if (sv && sv.side === 'later' && !sv.past && !sv.hedged) phaseCue = 'later';
      else if (sv && sv.side === 'launch') phaseCue = 'current';
    }
    const scopeCues = collectScopeCues(cleanSpan.text);
    const needsContext = clauseNeedsContext(cleanSpan.text);

    const candsHere = cands?.filter((c) => c.start < cleanRange.end && c.end > cleanRange.start);
    const topic = extractClauseTopic(cleanSpan.text, candsHere);
    topics.push(topic);

    const ctx: ClauseContext = {
      clauseIndex: i,
      rawSpan,
      cleanSpan,
      sentenceSpan,
      ...(activeSpeaker ? { speakerSpan: activeSpeaker.span, speakerName: activeSpeaker.name } : {}),
      turnIndex,
      ...(fieldLabel ? { fieldLabel } : {}),
      phaseCue,
      scopeCues,
      needsContext,
    };

    if (needsContext && i > 0) {
      const wantsPlural = /^(?:(?:actually|no|nope|wait|sorry|fair|okay|ok|yes|yeah|also|and|so|then)[,\s]+)*(?:they|these|those)\b/i.test(cleanSpan.text)
        || /\btheir\b/i.test(cleanSpan.text);
      const wantsSingular = /^(?:(?:actually|no|nope|wait|sorry|fair|okay|ok|yes|yeah|also|and|so|then)[,\s]+)*(?:it|this)\b/i.test(cleanSpan.text)
        || /\bits\b/i.test(cleanSpan.text);

      // Search bounded window of at most 2 preceding clauses, chaining through pronoun continuations ("Keep its layout" -> "The old export is a PDF").
      let bestIdx = -1;
      for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
        const prevCtx = contexts[j]!;
        const prevTopic = topics[j];
        // If the immediately preceding clause itself resolved a pronoun and did not introduce a fresh non-pronoun topic, follow its antecedent.
        if (prevCtx.needsContext && prevCtx.antecedentSpan && prevCtx.antecedentSubject) {
          ctx.antecedentSpan = prevCtx.antecedentSpan;
          ctx.antecedentSubject = prevCtx.antecedentSubject;
          if (prevCtx.antecedentDecision) ctx.antecedentDecision = prevCtx.antecedentDecision;
          bestIdx = -2;
          break;
        }
        if (!prevTopic) continue;
        if (wantsPlural && prevTopic.plural) { bestIdx = j; break; }
        if (wantsSingular && !prevTopic.plural) { bestIdx = j; break; }
        if (bestIdx < 0) bestIdx = j;
      }

      if (bestIdx >= 0) {
        const antCtx = contexts[bestIdx]!;
        const antTopic = topics[bestIdx]!;
        ctx.antecedentSpan = antCtx.cleanSpan;
        ctx.antecedentSubject = antTopic.subject;
        if (antTopic.decision) ctx.antecedentDecision = antTopic.decision;
      }
    }

    contexts.push(ctx);
  }

  return contexts;
}

/** Finds an exact sub-range of `subject` inside `antSpan`, falling back to `antSpan`. */
function locateSubjectRange(text: string, antSpan: SourceSpan, subject: string): Range {
  const idx = antSpan.text.toLowerCase().indexOf(subject.toLowerCase());
  if (idx >= 0) {
    const start = antSpan.start + idx;
    const end = start + subject.length;
    if (start >= 0 && end <= text.length && start < end) return { start, end };
  }
  return { start: antSpan.start, end: antSpan.end };
}

function possessiveOf(subject: string): string {
  const clean = subject.trim().replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
  return /s$/i.test(clean) ? `${clean}'` : `${clean}'s`;
}

/* --------------------------------------------------------------- interpret */

export interface Interpretation {
  add: Candidate[];
  drop: Set<Candidate>;
}

const LEXICAL = new Set<CandKind>(['item', 'pagename', 'pagecount', 'pagerange']);

export function interpret(st: Structure, pre: Preliminary[], cands: Candidate[], clauseContexts?: ClauseContext[]): Interpretation {
  const text = st.text;
  const add: Candidate[] = [];
  const drop = new Set<Candidate>();
  const inRange = (c: Candidate, r: Range) => c.start < r.end && c.end > r.start;

  let carry: { who: string; negated: boolean; sentence: number } | null = null;
  let lastActor: { who: string; sentence: number } | null = null;
  for (let pi = 0; pi < pre.length; pi++) {
    const p = pre[pi]!;
    const ctx = clauseContexts?.[pi];
    if (!p.text) continue;
    const here = cands.filter((c) => inRange(c, p));
    const sentenceStart = st.sentences.find((s) => s.start <= p.start && p.start < s.end)?.start ?? -1;
    if (lastActor && lastActor.sentence !== sentenceStart) lastActor = null;

    // 1. Context: a familiar deliverable noun in a reference or current-state clause is not commissioned work.
    if (p.role === 'context') {
      const reference = REFERENCE_CUE_RE.test(p.text) || ctx?.phaseCue === 'historical';
      for (const c of here) {
        if ((c.kind === 'item' && (c.decision === 'deliverable' || (reference && (c.decision === 'features' || c.decision === 'integrations' || c.decision === 'platform'))))
          || (reference && c.kind === 'money')
          || c.kind === 'pagecount' || c.kind === 'pagerange') drop.add(c);
      }
      continue;
    }

    // 2. Sign-off with no named approver keeps its condition but stays open.
    for (const c of here) {
      if (c.kind === 'statement' && c.decision === 'acceptance' && INDEFINITE_APPROVER_RE.test(p.text)) {
        c.label = 'unclear';
        c.reason = 'The sign-off condition is stated, but not who signs off.';
      }
    }

    const found: Candidate[] = [];

    // 3. A measurable limit.
    const limit = readConstraint(p);
    if (limit) {
      found.push(limit);
      for (const c of here) if (c.kind === 'statement' && c.decision === 'acceptance' && c.start === limit.start && c.end === limit.end) drop.add(c);
    }

    // 4. Who supplies what, by when. A named owner replaces the vaguer milestone or hosting reading of the same clause.
    const owners = readResponsibility(p, ctx);
    const owner = owners[0] ?? null;
    for (const o of owners) {
      found.push(o);
      if (o.label !== 'confirmed') continue;
      for (const c of here) {
        if (c.kind === 'statement' && c.decision === o.decision && (c.label === 'unclear' || (c.start === o.start && c.end === o.end))) drop.add(c);
      }
    }

    // 5. Actor abilities, split into independent rows. A clause that only continues the list
    // ("..., add to cart and order for home delivery") keeps the actor of the clause before it,
    // except after contrastive conjunctions ("Customers can browse products but cannot pay online").
    const prevClause = pi > 0 ? pre[pi - 1] : undefined;
    const hadContrast = Boolean(prevClause && /\b(?:but|however|though|although|whereas|yet)\b/i.test(text.slice(prevClause.end, p.start)));
    if (hadContrast) {
      carry = null;
    }
    let handledActorRestriction = false;
    if (!limit && !owner) {
      let abilities = readAbilities(text, p);
      let fromContrast = false;
      if (!abilities.length && hadContrast && lastActor && lastActor.sentence === sentenceStart) {
        const cm = CONTRAST_ABILITY_RE.exec(p.text);
        if (cm?.groups?.vp) {
          const vpStart = p.start + p.text.lastIndexOf(cm.groups.vp);
          const vpEnd = p.end;
          const rawModal = cm.groups.modal!.replace(/\s+/g, ' ').trim();
          const negated = /\bnot\b|n't|cannot/i.test(rawModal);
          const modalOut = negated ? (rawModal.toLowerCase().startsWith('may') ? 'may not' : 'cannot') : (rawModal.toLowerCase().startsWith('may') ? rawModal.toLowerCase() : 'can');
          abilities = [{
            vpStart,
            vpEnd,
            negated,
            cand: {
              decision: 'features',
              kind: 'statement',
              label: 'confirmed',
              facet: 'requirement',
              start: p.start,
              end: p.end,
              value: `${lastActor.who} ${modalOut} ${cm.groups.vp.trim()}`,
              reason: negated ? 'A stated restriction on what this actor may do.' : 'A stated action this actor must be able to take.',
              relation: { actor: lastActor.who, polarity: negated ? 'exclude' : 'include', phase: 'current' },
            },
          }];
          fromContrast = true;
        }
      }
      if (!abilities.length && carry && carry.sentence === sentenceStart && new RegExp(`^(?:${VERB_ALT})\\b`, 'i').test(p.text)) {
        abilities = continueAbility(text, p, carry.who, carry.negated);
      }
      if (abilities.length) {
        const first = abilities[0]!.cand.value;
        const actorPrefix = /^(.*?)\s+(?:cannot|can|may(?:\s+only|\s+not)?)\s+/i.exec(first)?.[1];
        if (actorPrefix) {
          lastActor = { who: actorPrefix, sentence: sentenceStart };
          carry = { who: actorPrefix, negated: abilities[0]!.negated, sentence: sentenceStart };
        }
      }
      for (const a of abilities) {
        const lex = here.filter((c) => LEXICAL.has(c.kind) && c.start < a.vpEnd && c.end > a.vpStart && c.decision !== 'deadline');
        // "pay a ₹500 deposit", "cancel up to 2 hours before": product data, not the project budget or deadline.
        here.filter((c) => (c.kind === 'money' || c.kind === 'date') && c.start >= a.vpStart && c.end <= a.vpEnd).forEach((c) => drop.add(c));
        if (a.negated) {
          // Contrastive clause containing a known lexical feature (e.g. "... but cannot pay online" -> Out of scope: Online payments)
          // preserves the lexical exclusion path so R01 exclusions stay populated.
          if (fromContrast && lex.some((c) => c.decision !== 'integrations')) continue;
          lex.filter((c) => c.decision !== 'integrations').forEach((c) => drop.add(c));
          handledActorRestriction = true;
          found.push(a.cand);
          continue;
        }
        if (!lex.length) { found.push(a.cand); continue; }
        const remainder = leftover(text, a.vpStart, a.vpEnd, lex);
        if (!remainder.length) continue; // "book a trial class online": the lexicon item already says it
        if (QUANTITY_RE.test(remainder.join(' '))) lex.filter((c) => c.decision === 'features').forEach((c) => drop.add(c));
        found.push(a.cand);
      }
    }

    const lexItems = here.filter((c) => LEXICAL.has(c.kind) && !drop.has(c));

    // 5a. Task instructions: "Please dedupe on email and standardise phone numbers to +91 format",
    // "For this release, only export invoices", "Keep its layout", "Change its output to CSV".
    if (!limit && !owner && !found.length && p.role !== 'exclusion') {
      const tasks = readTasks(text, p, lexItems, ctx);
      found.push(...tasks.add);
      tasks.replaced.forEach((c) => drop.add(c));
    }

    // 5b. The work itself as subject: "It should have one tab per flat and a summary tab", "The app should send a reminder".
    if (!limit && !owner && !found.length) {
      const work = readWork(text, p, lexItems);
      found.push(...work.add);
      work.replaced.forEach((c) => drop.add(c));
    }

    // 5c. Delivery format and stated deliverables lists.
    if (!limit && !owner && !found.length && p.role === null) {
      const fmt = FORMAT_RE.exec(p.text);
      const fmtBody = fmt?.groups?.fmt ?? fmt?.groups?.directFmt;
      const isValidFmt = Boolean(
        fmtBody &&
          !/^(?:soon|time|a week|\d+\s+(?:days?|weeks?|months?))\b/i.test(fmtBody) &&
          (fmt?.groups?.directFmt !== undefined || FORMAT_VALUE_CUE_RE.test(fmtBody)),
      );
      if (isValidFmt && fmtBody) {
        const cleanVal = p.text.replace(/^(?:please|pls|kindly)\s+/i, '').replace(/^./, (c) => c.toUpperCase());
        const fmtAsDeliv = /\b(?:package|template|executive\s+summary|deck|slides|pdf)\b/i.test(fmtBody) && /\b(?:deliver|final\s+package)\b/i.test(p.text);
        found.push({
          decision: fmtAsDeliv ? 'deliverable' : 'features',
          kind: fmtAsDeliv ? 'item' : 'statement',
          label: 'confirmed',
          ...(fmtAsDeliv ? {} : { facet: 'requirement' as FindingFacet }),
          start: p.start,
          end: p.end,
          value: cleanVal,
          reason: fmtAsDeliv ? 'The stated deliverable package and format.' : 'The stated delivery format.',
        });
      } else {
        const nounFmt = NOUN_FORMAT_RE.exec(p.text);
        if (nounFmt?.groups?.fmt) {
          found.push({
            decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: p.start, end: p.end,
            value: p.text.charAt(0).toUpperCase() + p.text.slice(1), reason: 'The stated file or delivery format.',
          });
        }
      }
      const list = DELIVERABLES_LIST_RE.exec(p.text);
      if (list?.groups) {
        const objStart = p.start + p.text.lastIndexOf(list.groups.obj!);
        const parts = readParts(text, { start: objStart, end: p.end }, lexItems);
        found.push(...parts.add.map((c) => ({ ...c, decision: 'deliverable' as DecisionKey, kind: 'item' as CandKind, facet: undefined, reason: 'A listed deliverable.' })));
      }
    }

    // 5d. "Android only", "English only", "PDF only" (bare format-only fragment stays Unclear to ask what it applies to).
    if (p.role === null) {
      const only = ONLY_RE.exec(p.text);
      if (only && only.index !== undefined) {
        const start = p.start + only.index;
        const end = start + only[0].length;
        if (!here.some((c) => LEXICAL.has(c.kind) && c.start < end && c.end > start)) {
          const bareFormatOnly = AMBIGUOUS_FORMAT_ONLY_RE.test(p.text.trim());
          found.push({
            decision: 'features',
            kind: bareFormatOnly ? 'review' : 'statement',
            label: bareFormatOnly ? 'unclear' : 'confirmed',
            facet: bareFormatOnly ? undefined : 'requirement',
            start,
            end,
            value: only[0].charAt(0).toUpperCase() + only[0].slice(1),
            reason: bareFormatOnly
              ? 'A format restriction is stated without saying which artifact or output it applies to.'
              : 'A stated limit on platform, language or channel.',
            ...(bareFormatOnly ? { relation: { polarity: 'unclear', phase: 'current', ambiguous: true } } : {}),
          });
        }
      }
    }

    // 5e. Explicit visual/colour/voice/structural specs & Hinglish positive requests (strictly non-context/non-exclusion).
    if (!limit && !owner && p.role === null) {
      const specs = readSpecs(text, p, lexItems);
      for (const sp of specs) {
        if (!found.some((f) => f.start < sp.end && f.end > sp.start)) found.push(sp);
      }
      if (!found.length) {
        const list = readHinglishList(text, p, here);
        if (list.length) found.push(...list);
        else {
          const hinglish = readHinglishRequest(text, p, here);
          if (hinglish) found.push(hinglish);
        }
      }
    }

    // 6. Commissioned work with an unfamiliar object ("Deliver a 75-second film ...").
    const lexHere = here.filter((c) => LEXICAL.has(c.kind) || (c.kind === 'statement'));
    if (!limit && !owner && !found.length) {
      const work = readCommission(text, p, lexHere);
      if (work) found.push(work);
    }

    // 6b. A title line that only names the work ("Workbook for Class 8 maths", "Subject: Cold-storage dashboard"):
    // the first thing the client wrote, no verb, headed by a piece of work.
    if (!found.length && !limit && !owner && isOpeningClause(pre, pi)) {
      const title = readTitle(text, p, here);
      if (title) found.push(title);
    }

    // 7. A tentative or questioned idea the lexicon did not recognise ("Maybe add a glaze gallery later").
    if (!found.length && (p.role === 'tentative' || p.role === 'question') && !here.some((c) => LEXICAL.has(c.kind) || c.kind === 'statement')) {
      const idea = readIdea(text, p);
      if (idea) found.push(idea);
    }

    // 7b. Exclusions of things the lexicon does not know ("No video consultation", "don't add any macros or GST calculations", "Leave that out").
    if (p.role === 'exclusion' && !handledActorRestriction) {
      const ex = readExclusions(text, p, here.filter((c) => c.kind === 'item'));
      if (ex.add.length) {
        found.push(...ex.add);
        ex.replaced.forEach((c) => drop.add(c));
      } else if (ANAPHORIC_EXCL_RE.test(p.text.trim()) && ctx?.needsContext && ctx.antecedentSubject && ctx.antecedentSpan) {
        const subjRange = locateSubjectRange(text, ctx.antecedentSpan, ctx.antecedentSubject);
        const val = ctx.antecedentSubject.charAt(0).toUpperCase() + ctx.antecedentSubject.slice(1);
        found.push({
          decision: 'exclusions',
          kind: 'statement',
          label: 'confirmed',
          start: subjRange.start,
          end: subjRange.end,
          extraSpans: [{ start: p.start, end: p.end }],
          value: val,
          reason: 'The client explicitly ruled this out.',
          relation: {
            ...(ctx.speakerName ? { actor: ctx.speakerName } : {}),
            subject: val,
            polarity: 'exclude',
            phase: ctx.phaseCue && ctx.phaseCue !== 'unknown' ? ctx.phaseCue : 'current',
          },
        });
      }
    }

    // 8. A definite request that nothing could map is quoted for review instead of disappearing.
    const coveredAfter = here.some((c) => c.kind !== 'vague' && !drop.has(c)) || found.length > 0;
    if (!coveredAfter && p.role !== 'exclusion' && p.role !== 'question' && MODAL_CUE_RE.test(p.text) && p.text.split(/\s+/).length >= 3) {
      found.push({
        decision: 'features', kind: 'review', label: 'unclear', value: p.text, start: p.start, end: p.end,
        reason: p.role === 'tentative'
          ? 'A tentative request the rules could not map to a known item. Check it before quoting.'
          : 'A definite request the rules could not map to a known item. Check it and add it to the brief.',
      });
    }

    add.push(...found);
  }

  // Pronoun-led handoff due dates ("The photographer will supply the images. They are due on 16 May.")
  // attach directly to the antecedent responsibility finding instead of remaining an unowned milestone.
  if (clauseContexts) {
    for (let i = 0; i < pre.length; i++) {
      const ctx = clauseContexts[i];
      if (!ctx?.needsContext || !ctx.antecedentSpan || (ctx.antecedentDecision !== 'assets' && ctx.antecedentDecision !== 'content')) continue;
      const p = pre[i]!;
      const m = cands.find(
        (c) =>
          !drop.has(c) &&
          c.category === 'milestone' &&
          c.decision === ctx.antecedentDecision &&
          c.start >= p.start &&
          c.end <= p.end,
      );
      if (!m) continue;
      const ant = ctx.antecedentSpan;
      const owner = add.find(
        (a) =>
          a.facet === 'responsibility' &&
          a.decision === m.decision &&
          a.start >= ant.start &&
          a.end <= ant.end,
      );
      if (!owner) continue;
      const timing = p.text.replace(/^(?:they|these|those|it|this)\s+(?:are|is|will be|should be|must be)\s+/i, '').trim();
      if (timing && !owner.value.toLowerCase().includes(timing.toLowerCase())) {
        owner.value = `${owner.value} (${timing})`;
      }
      owner.extraSpans = [...(owner.extraSpans ?? []), { start: m.start, end: m.end }];
      if (owner.label === 'confirmed') {
        owner.reason = 'The request names who supplies this and when.';
      }
      owner.relation = {
        ...(owner.relation ?? { polarity: 'include', phase: 'current' }),
        subject: ctx.antecedentSubject ?? owner.relation?.subject,
        milestoneRole: m.decision === 'content' ? 'content_handoff' : 'asset_handoff',
      };
      drop.add(m);
    }
  }

  // A sign-off whose condition was split off by "but" keeps its condition:
  // "Dr. Rao will approve the final design, but only after the booking flow is tested on 5 real phones."
  for (let i = 0; i + 1 < pre.length; i++) {
    const next = pre[i + 1]!;
    if (!/^(?:but\s+)?(?:only\s+)?(?:after|once|when|if|provided|as long as|until|before)\b/i.test(next.text)) continue;
    const sameSentence = st.sentences.some((s) => s.start <= pre[i]!.start && next.end <= s.end);
    if (!sameSentence) continue;
    for (const c of [...cands, ...add]) {
      if (c.kind === 'statement' && c.decision === 'acceptance' && !drop.has(c) && c.start >= pre[i]!.start && c.end === pre[i]!.end) {
        c.end = next.end;
        c.value = text.slice(c.start, c.end);
        c.reason = 'The request names who signs off and the condition that must be met first.';
      }
    }
  }
  return { add, drop };
}

/* ---------------------------------------------------------------- readers */

interface Ability {
  cand: Candidate;
  vpStart: number;
  vpEnd: number;
  negated: boolean;
}

function readAbilities(text: string, p: Preliminary): Ability[] {
  const pieces: Preliminary[] = [];
  let cursor = 0;
  for (const s of p.text.matchAll(ACTOR_COORD_RE)) {
    pieces.push(piece(text, p, cursor, s.index));
    cursor = s.index + s[0].length;
  }
  pieces.push(piece(text, p, cursor, p.text.length));
  return pieces.flatMap((x) => readAbility(text, x));
}

function piece(text: string, p: Preliminary, a: number, b: number): Preliminary {
  const r = trimRange(text, { start: p.start + a, end: p.start + b });
  return { ...p, ...r, text: text.slice(r.start, r.end) };
}

function readAbility(text: string, p: Preliminary): Ability[] {
  const t = p.text;
  let actor = '';
  let actorStart = -1;
  let vp = '';
  let negated = false;
  let modalOverride: string | null = null;
  const m = ABILITY_RE.exec(t) ?? CAN_RE.exec(t) ?? MAY_PERM_RE.exec(t) ?? MODAL_USER_RE.exec(t);
  if (m?.groups) {
    actor = m.groups.actor!;
    actorStart = p.start + m.index + (m.groups.lead?.length ?? 0);
    vp = m.groups.vp!;
    negated = /\b(?:not|never)\b|n't|cannot/i.test(m.groups.modal!);
    if (/^may\b/i.test(m.groups.modal!)) modalOverride = m.groups.modal!.replace(/\s+/g, ' ').toLowerCase();
  } else {
    const l = LET_RE.exec(t) ?? WHERE_CAN_RE.exec(t) ?? FOR_TO_RE.exec(t);
    if (l?.groups) {
      actor = l.groups.actor!;
      actorStart = p.start + l.index + l[0].indexOf(actor, l.groups.verb?.length ?? 0);
      vp = l.groups.vp!;
      negated = /\b(?:not|never)\b|n't/i.test(t.slice(0, l.index)) || /not|n't/i.test(l.groups.modal ?? '');
    } else if (p.role === null) {
      const pr = PRESENT_ABILITY_RE.exec(t);
      if (!pr?.groups) return [];
      // Require coordinated multi-verb product flow ("Owners book a walk, see ..., and get ...") or explicit digital context ("online", "in the app", "via Stripe") so background descriptions stay unconfirmed.
      const candVp = pr.groups.vp!;
      const isCoordinatedFlow = COORD_SPLIT_ONE.test(candVp);
      const hasDigitalCue = /\b(?:online|in\s+the\s+app|on\s+the\s+(?:site|website|portal)|via\s+[A-Z])\b/.test(candVp);
      if (!isCoordinatedFlow && !hasDigitalCue) return [];
      actor = pr.groups.actor!;
      actorStart = p.start + pr.index + pr[0].indexOf(actor);
      vp = candVp;
      negated = false;
    } else {
      return [];
    }
  }
  // A run-on keeps going after the action ("see homework and marks, android only for now, ios later maybe"):
  // the action ends where a new topic starts after a comma.
  const shift = NEW_TOPIC_AFTER_COMMA_RE.exec(vp);
  if (shift) vp = vp.slice(0, shift.index);
  if (!actor || BAD_ACTOR_RE.test(actor) || !vp.trim()) return [];
  // "No in-app chat, they can call": an offline fallback the client mentions, not something to build.
  if (m?.groups && /^(?:can|could)$/i.test(m.groups.modal!.trim()) && OFFLINE_ACTION_RE.test(vp.trim())) return [];
  // The action phrase is the tail of the trimmed clause, so its last occurrence is the match itself.
  const vpStart = p.start + t.lastIndexOf(vp);
  const who = actor.charAt(0).toUpperCase() + actor.slice(1);
  const modal = modalOverride ?? (negated ? 'cannot' : 'can');
  const parts: Range[] = [];
  let cursor = 0;
  for (const s of vp.matchAll(COORD_SPLIT_RE)) {
    parts.push({ start: vpStart + cursor, end: vpStart + s.index });
    cursor = s.index + s[0].length;
  }
  parts.push({ start: vpStart + cursor, end: vpStart + vp.length });
  return parts
    .map((r) => trimRange(text, r))
    .filter((r) => r.end > r.start)
    .map((r, i) => ({
      vpStart: r.start,
      vpEnd: r.end,
      negated,
      cand: {
        decision: 'features' as DecisionKey, kind: 'statement' as CandKind, label: 'confirmed' as Label, facet: 'requirement' as FindingFacet,
        // The first row quotes the actor with its action; later rows quote their own action.
        start: i === 0 ? Math.min(actorStart, r.start) : r.start,
        end: r.end,
        value: `${who} ${modal} ${text.slice(r.start, r.end)}`,
        reason: negated ? 'A stated restriction on what this actor may do.' : 'A stated action this actor must be able to take.',
      },
    }));
}

/** One candidate per decision the object touches: "the script and logo files" is text and images. */
function continueAbility(text: string, p: Preliminary, who: string, negated: boolean): Ability[] {
  const parts: Range[] = [];
  let cursor = 0;
  for (const s of p.text.matchAll(COORD_SPLIT_RE)) {
    parts.push({ start: p.start + cursor, end: p.start + s.index });
    cursor = s.index + s[0].length;
  }
  parts.push({ start: p.start + cursor, end: p.end });
  return parts.map((r) => trimRange(text, r)).filter((r) => r.end > r.start).map((r) => ({
    vpStart: r.start, vpEnd: r.end, negated,
    cand: {
      decision: 'features' as DecisionKey, kind: 'statement' as CandKind, label: 'confirmed' as Label, facet: 'requirement' as FindingFacet,
      start: r.start, end: r.end, value: `${who} ${negated ? 'cannot' : 'can'} ${text.slice(r.start, r.end)}`,
      reason: 'A stated action this actor must be able to take.',
    },
  }));
}

function readResponsibility(p: Preliminary, ctx?: ClauseContext): Candidate[] {
  const t = p.text;
  const m = NAME_OWNER_RE.exec(t) ?? ROLE_OWNER_RE.exec(t) ?? OBJ_FIRST_OWNER_RE.exec(t) ?? OBJ_FIRST_SELF_OWNER_RE.exec(t);
  if (m?.groups) {
    const when = /\b(?:by|before|on|until)\s+\S/.test(t);
    const actor = m.groups.actor?.trim();
    const subject = m.groups.obj!.replace(/\s+(?:by|before|on|until)\s+.+$/i, '').trim();
    return objectDecisions(m.groups.obj!).map((decision) => ({
      decision, kind: 'statement', label: 'confirmed', facet: 'responsibility', value: t, start: p.start, end: p.end,
      reason: `The request names who supplies this${when ? ' and when' : ''}.`,
      relation: {
        ...(actor ? { actor } : {}),
        ...(subject ? { subject } : {}),
        polarity: 'include',
        phase: 'current',
        ...(when ? { milestoneRole: decision === 'content' ? 'content_handoff' : decision === 'assets' ? 'asset_handoff' : 'unknown' } : {}),
      },
    }));
  }
  // Pronoun-led handoff ("She'll drop the edited high-res stills into Dropbox by January 14, 2027", "he promised to hand those over by January 21, 2027").
  if (PRONOUN_HANDOFF_RE.test(t)) {
    const when = /\b(?:by|before|on|until)\s+\S/.test(t);
    const directDecs = objectDecisions(t);
    const antDec = ctx?.antecedentDecision === 'content' || ctx?.antecedentDecision === 'assets' ? ctx.antecedentDecision : undefined;
    const decs = directDecs.length ? directDecs : antDec ? [antDec] : [];
    if (decs.length) {
      return decs.map((decision) => ({
        decision,
        kind: 'statement',
        label: 'confirmed',
        facet: 'responsibility',
        value: t,
        start: p.start,
        end: p.end,
        ...(ctx?.antecedentSpan ? { extraSpans: [{ start: ctx.antecedentSpan.start, end: ctx.antecedentSpan.end }] } : {}),
        reason: `The request names who supplies this${when ? ' and when' : ''}.`,
        relation: {
          ...(ctx?.antecedentSubject ? { subject: ctx.antecedentSubject } : {}),
          polarity: 'include',
          phase: 'current',
          ...(when ? { milestoneRole: decision === 'content' ? 'content_handoff' : decision === 'assets' ? 'asset_handoff' : 'unknown' } : {}),
        },
      }));
    }
  }
  if (PASSIVE_SUPPLY_RE.test(t)) {
    const named = BY_OWNER_RE.test(t.replace(/\bby\s+(?:\d|the end|end of|(?:mon|tues|wednes|thurs|fri|satur|sun)day|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|next|this|tomorrow|tonight)\w*/gi, ''));
    const when = /\b(?:by|before|on|until)\s+\S/.test(t);
    return objectDecisions(t).map((decision) => ({
      decision, kind: 'statement', label: named ? 'confirmed' : 'unclear', facet: 'responsibility', value: t, start: p.start, end: p.end,
      reason: named ? 'The request names who supplies this.' : 'The request says this will be supplied, but not by whom.',
      relation: {
        polarity: 'include',
        phase: 'current',
        ...(when ? { milestoneRole: decision === 'content' ? 'content_handoff' : decision === 'assets' ? 'asset_handoff' : 'unknown' } : {}),
        ...(!named ? { ambiguous: true } : {}),
      },
    }));
  }
  return [];
}

function objectDecisions(obj: string): DecisionKey[] {
  const out: DecisionKey[] = [];
  for (const [k, re] of [['content', CONTENT_NOUN_RE], ['assets', ASSET_NOUN_RE], ['hosting', HOSTING_NOUN_RE]] as [DecisionKey, RegExp][]) {
    if (re.test(obj)) out.push(k);
  }
  return out;
}

const BILLING_RATE_GUARD_RE = /(?:[₹$€£]|rs\.?|inr|usd|eur|gbp)\s*\d[\d,.]*\s*(?:\/|per|an?)\s*(?:hour|hr|day|week|month)\b/i;
const BILLING_VERB_GUARD_RE = /\b(?:pay|rate|hourly|daily|bill(?:ing|ed)?|charge|budget|cost)\b/i;

function readConstraint(p: Preliminary): Candidate | null {
  if (BILLING_RATE_GUARD_RE.test(p.text) && BILLING_VERB_GUARD_RE.test(p.text)) return null;
  const ex = EXCEED_CONSTRAINT_RE.exec(p.text);
  if (ex?.groups && /\b(?:not|cannot|can'?t)\b/i.test(ex[0])) {
    const object = ex.groups.subject!.trim().replace(/^(?:each|every|all|any|the|a|an|our|your|their)\s+/i, '').replace(/\s+/g, ' ');
    if (object && object.split(' ').length <= 6) {
      const value = Number(ex.groups.num);
      const unitRaw = ex.groups.unit!;
      return {
        decision: 'acceptance', kind: 'statement', label: 'confirmed', facet: 'constraint', value: p.text, start: p.start, end: p.end,
        constraint: { object, comparator: '<=', value, unit: unitRaw },
        reason: 'A measurable limit the delivered work must meet.',
      };
    }
  }
  const m = CONSTRAINT_RE.exec(p.text);
  if (!m?.groups) {
    const perf = PERF_CONSTRAINT_RE.exec(p.text);
    if (perf?.groups) {
      const cmpWord = perf.groups.cmp!.toLowerCase().replace(/\s+/g, ' ');
      const comparator = CMP_WORDS.find(([re]) => re.test(cmpWord))?.[1];
      const object = perf.groups.subject!.trim().replace(/^(?:each|every|all|any|the|a|an|our|your|their)\s+/i, '').replace(/\s+/g, ' ');
      if (comparator && object && object.split(' ').length <= 6) {
        const value = Number(perf.groups.num);
        const unitRaw = perf.groups.unit!;
        const constraint: Constraint = { object, comparator, value, unit: unitRaw };
        if (comparator === 'between' && perf.groups.num2) constraint.max = Number(perf.groups.num2);
        if (comparator !== 'between' || perf.groups.num2) {
          return {
            decision: 'acceptance', kind: 'statement', label: 'confirmed', facet: 'constraint', value: p.text, start: p.start, end: p.end, constraint,
            reason: comparator === '<' ? `A strict limit: exactly ${value} ${unitRaw} does not pass.` : 'A measurable limit the delivered work must meet.',
          };
        }
      }
    }
    return readLimit(p);
  }
  const unitRaw = m.groups.unit!;
  if (/^(?:hours?|hrs?)$/i.test(unitRaw) && DEADLINE_WORD_RE.test(p.text)) return null;
  if (TIME_UNIT_RE.test(unitRaw) && /\bwithin\b/i.test(m.groups.mid ?? '') && DEADLINE_WORD_RE.test(p.text)) return null;
  const cmpWord = m.groups.cmp!.toLowerCase().replace(/\s+/g, ' ');
  const comparator = CMP_WORDS.find(([re]) => re.test(cmpWord))?.[1];
  if (!comparator) return null;
  const negatedModal = /\bnot\b|n't|cannot/i.test(`${m.groups.modal} ${m.groups.mid ?? ''}`);
  if (negatedModal) return null; // "must not be under 2 MB" inverts the bound; leave it for review
  const object = m.groups.subject!.trim().replace(/^(?:each|every|all|any|the|a|an|our|your|their)\s+/i, '').replace(/\s+/g, ' ');
  if (!object || object.split(' ').length > 6) return null;
  const value = Number(m.groups.num);
  const constraint: Constraint = { object, comparator, value, unit: unitRaw };
  if (comparator === 'between' && m.groups.num2) constraint.max = Number(m.groups.num2);
  if (comparator === 'between' && !m.groups.num2) return null;
  return {
    decision: 'acceptance', kind: 'statement', label: 'confirmed', facet: 'constraint', value: p.text, start: p.start, end: p.end, constraint,
    reason: comparator === '<' ? `A strict limit: exactly ${value} ${unitRaw} does not pass.` : 'A measurable limit the delivered work must meet.',
  };
}

/** Limits stated without a modal verb: "max 5 sections", "40 dishes max", "Delivery within 5 km only". */
function readLimit(p: Preliminary): Candidate | null {
  if (BILLING_RATE_GUARD_RE.test(p.text) && BILLING_VERB_GUARD_RE.test(p.text)) return null;
  const m = LIMIT_PRE_RE.exec(p.text) ?? LIMIT_POST_RE.exec(p.text) ?? LIMIT_WITHIN_RE.exec(p.text);
  if (!m?.groups) return null;
  const unit = m.groups.unit!;
  const word = (m.groups.cmp ?? 'within').toLowerCase();
  const comparator: Constraint['comparator'] = /^(?:min|at least|or (?:more|above))/.test(word) ? '>=' : '<=';
  const value = Number(m.groups.num!.replace(/,/g, ''));
  const head = p.text.slice(0, m.index ?? 0).replace(/^(?:each|every|all|any|the|a|an|our|your|their)\s+/i, '').trim();
  const object = (head.split(/\s+/).length <= 4 && head) ? head : unit;
  return {
    decision: 'acceptance', kind: 'statement', label: 'confirmed', facet: 'constraint', value: p.text, start: p.start, end: p.end,
    constraint: { object, comparator, value, unit }, reason: 'A measurable limit the delivered work must meet.',
  };
}

/** Task instructions, one row per task verb; "add X and a Y" lists its parts. */
function readTasks(text: string, p: Preliminary, lex: Candidate[], ctx?: ClauseContext): { add: Candidate[]; replaced: Candidate[] } {
  // "Update on my earlier message: …" is a heading, not a task to update something.
  if (/^\s*(?:(?:a|an|quick|small|short|one|final)\s+)?update\s+(?:on|about|regarding|re\b|from|to my|:)/i.test(p.text)) return { add: [], replaced: [] };
  const add: Candidate[] = [];
  const replaced: Candidate[] = [];
  const lead = TASK_START_RE.exec(p.text);
  if (!lead?.groups) return { add, replaced };
  const bodyStart = p.start + lead.index + lead[0].length - lead.groups.verb!.length;
  const body = text.slice(bodyStart, p.end);
  const rows: Range[] = [];
  let cursor = 0;
  for (const m of body.matchAll(TASK_SPLIT_RE)) {
    rows.push({ start: bodyStart + cursor, end: bodyStart + m.index });
    cursor = m.index + m[0].length;
  }
  rows.push({ start: bodyStart + cursor, end: bodyStart + body.length });
  // "clean and merge the files": a verb with no object of its own shares the next row's object.
  for (let i = rows.length - 2; i >= 0; i--) {
    const own = text.slice(rows[i]!.start, rows[i]!.end).trim();
    if (new RegExp(`^(?:${TASK_VERBS})$`, 'i').test(own)) rows.splice(i, 2, { start: rows[i]!.start, end: rows[i + 1]!.end });
  }
  const phase: ScopePhase = ctx?.phaseCue && ctx.phaseCue !== 'unknown' ? ctx.phaseCue : 'current';
  for (const raw of rows) {
    const r = trimRange(text, raw);
    const row = text.slice(r.start, r.end);
    const verb = new RegExp(`^(?:${TASK_VERBS})\\b`, 'i').exec(row)?.[0] ?? '';
    if (!verb) continue;
    // "Keep the current domain": hosting/domain retention is handled by the hosting reader, not as a feature task.
    if (/^(?:keep|preserve|retain|use|stay\s+with)\s+(?:the\s+|our\s+|my\s+)?(?:current|existing|same|old)\s+(?:hosting|domain(?:\s+name)?|server|ssl|dns)\s*$/i.test(row)) {
      continue;
    }
    // "Send me a quote", "Email us if you have questions", "Email questions to admin@myshop.in": a message to the builder, not scope.
    if (/^\S+(?:\s+\S+)?\s+(?:me|us)\b/i.test(row)
      || /\bif you\b/i.test(row)
      || (/^(?:email|mail|send|contact|message|write)\b/i.test(verb) && (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(row) || /\bquestions?\s+to\b/i.test(row)))) {
      continue;
    }
    // Possessive continuation: "Keep its layout" -> resolve "its" against bounded antecedent instead of emitting dangling "Its layout".
    const keepPoss = KEEP_POSSESSIVE_RE.exec(row);
    if (keepPoss?.groups) {
      const capVerb = verb.charAt(0).toUpperCase() + verb.slice(1).toLowerCase();
      if (ctx?.antecedentSubject && ctx.antecedentSpan) {
        const poss = possessiveOf(ctx.antecedentSubject);
        const subjRange = locateSubjectRange(text, ctx.antecedentSpan, ctx.antecedentSubject);
        add.push({
          decision: 'features',
          kind: 'statement',
          label: 'confirmed',
          facet: 'requirement',
          start: r.start,
          end: r.end,
          extraSpans: [subjRange],
          value: `${capVerb} ${poss} ${keepPoss.groups.rest!.trim()}`,
          reason: 'A stated requirement referencing the preceding subject.',
          relation: {
            ...(ctx.speakerName ? { actor: ctx.speakerName } : {}),
            subject: ctx.antecedentSubject,
            polarity: 'include',
            phase,
          },
        });
      } else {
        add.push({
          decision: 'features',
          kind: 'statement',
          label: 'unclear',
          facet: 'requirement',
          start: r.start,
          end: r.end,
          value: row.charAt(0).toUpperCase() + row.slice(1),
          reason: 'A requirement refers to an unnamed subject ("its"/"their"); confirm what it applies to.',
          relation: { polarity: 'unclear', phase: 'unknown', ambiguous: true },
        });
      }
      continue;
    }
    if (PART_VERBS_RE.test(verb)) {
      const objStart = r.start + verb.length;
      const parts = readParts(text, { start: objStart, end: r.end }, lex);
      for (const item of parts.add) {
        item.relation = {
          ...(ctx?.speakerName ? { actor: ctx.speakerName } : {}),
          polarity: 'include',
          phase,
        };
      }
      add.push(...parts.add);
      replaced.push(...parts.replaced);
      continue;
    }
    const inside = lex.filter((c) => c.start < r.end && c.end > r.start);
    const isReplaceTask = /^(?:replace|migrate|switch|port|move)\b/i.test(verb) && inside.length >= 2;
    if (inside.length && !isReplaceTask && !leftover(text, r.start, r.end, inside).length) continue;
    const hasPoss = CHANGE_POSSESSIVE_RE.test(row) && Boolean(ctx?.antecedentSubject && ctx?.antecedentSpan);
    const extraSpans = hasPoss ? [locateSubjectRange(text, ctx!.antecedentSpan!, ctx!.antecedentSubject!)] : undefined;
    add.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: r.start, end: r.end,
      ...(extraSpans ? { extraSpans } : {}),
      value: row.charAt(0).toUpperCase() + row.slice(1), reason: 'A stated task the work must include.',
      relation: {
        ...(ctx?.speakerName ? { actor: ctx.speakerName } : {}),
        ...(hasPoss ? { subject: ctx!.antecedentSubject } : {}),
        polarity: 'include',
        phase,
      },
    });
  }
  return { add, replaced };
}

const PART_DESTINATION_RE = /\s+(?:to|on|onto|into)\s+(?:the|our|my|their|each|every|all(?:\s+the)?)\s+(?:[\w-]+\s+){0,2}(?:site|website|portfolio|page|homepage|home\s?page|landing\s+page|app|store|shop|menu|footer|header|hero|section|gallery)s?\s*$/i;

/**
 * Splits a listed object into rows. A row the lexicon fully names stays the lexicon value; a row
 * that starts with a lexicon item and says more ("a contact form that emails both of us",
 * "a whatsapp enquiry button") replaces it, so the detail survives.
 */
function readParts(text: string, fullRange: Range, lex: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const add: Candidate[] = [];
  const replaced: Candidate[] = [];
  // "Add hover effects to the portfolio": the trailing destination says where the items go, not what they are.
  const dest = PART_DESTINATION_RE.exec(text.slice(fullRange.start, fullRange.end));
  const range = dest ? { start: fullRange.start, end: fullRange.end - dest[0].length } : fullRange;
  const obj = text.slice(range.start, range.end);
  const parts: Range[] = [];
  let cursor = 0;
  for (const sp of obj.matchAll(PART_SPLIT_RE)) {
    const beforeSep = obj.slice(cursor, sp.index);
    // Keep measurement sequences together ("weight selector for 250 g, 500 g and 1 kg").
    if (/\d+(?:\.\d+)?\s*(?:g|gm|gms|grams?|kg|kgs|ml|l|litres?|liters?|cm|mm|m|in|inch|inches|ft|px|%|mb|gb|kb|oz|lb|lbs)\s*$/i.test(beforeSep)) {
      continue;
    }
    parts.push({ start: range.start + cursor, end: range.start + sp.index });
    cursor = sp.index + sp[0].length;
  }
  parts.push({ start: range.start + cursor, end: range.start + obj.length });
  for (const raw of parts) {
    const r = trimRange(text, formLabelRange(text, raw));
    if (r.end <= r.start) continue;
    const art = /^(?:a|an|the|some)\s+/i.exec(text.slice(r.start, r.end));
    const start = r.start + (art?.[0].length ?? 0);
    const part = text.slice(start, r.end);
    if (!part || PRONOUN_OBJ_RE.test(part)) continue;
    if (/\b(?:rounds?\s+of\s+)?(?:free\s+)?revisions?\b|\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+rounds?\s+of\s+(?:changes|edits)\b/i.test(part)) continue;
    const inside = lex.filter((c) => c.start < r.end && c.end > r.start);
    if (inside.length) {
      const words = leftover(text, start, r.end, inside, true);
      const startsWithLex = inside.some((c) => c.start <= start + 1);
      if (!words.length || !startsWithLex || words.length > 8) continue;
      replaced.push(...inside.filter((c) => c.decision === 'features'));
    }
    add.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end: r.end,
      value: part.charAt(0).toUpperCase() + part.slice(1), reason: 'A stated part the work must include.',
    });
  }
  return { add, replaced };
}

/** True for the first clause that is not only a greeting ("Hi!", "Dear Sir/Madam", "Hello team"). */
function isOpeningClause(pre: Preliminary[], pi: number): boolean {
  for (let i = 0; i < pi; i++) {
    if (!/^\s*(?:hi+|hello|hey+|dear\s+[\w/ ]+|namaste|greetings|good\s+(?:morning|afternoon|evening)|sir|madam|team)\W*\s*$/i.test(pre[i]!.text)) return false;
  }
  return true;
}

const TITLE_RE = /^(?:subject\s*:\s*|re\s*:\s*)?(?<obj>(?:(?:a|an|the|our|my|new)\s+)?(?:[A-Za-z][\w'’-]*\s+){0,3}?(?<head>[a-z][\w-]*?)s?)(?:\s+(?:for|on|about|of)\s+[^,;:.]{1,60})?\s*(?:[,:;.!-]|$)/i;
const FINITE_VERB_RE = /\b(?:is|are|was|were|will|would|shall|should|must|can|could|need|needs|want|wants|have|has|had|do|does|did|am|looking|build|make|create|design|send|share|give)\b/i;

function readTitle(text: string, p: Preliminary, here: Candidate[]): Candidate | null {
  const m = TITLE_RE.exec(p.text);
  if (!m?.groups?.obj || !m.groups.head) return null;
  const head = m.groups.head.toLowerCase();
  if (!ARTIFACTS.has(head) && !ARTIFACTS.has(head.replace(/s$/, ''))) return null;
  const lead = p.text.slice(0, m.index + m[0].length);
  if (FINITE_VERB_RE.test(lead)) return null;
  const label = /^(?:subject|re)\s*:\s*/i.exec(p.text);
  const startInClause = label ? label[0].length : 0;
  const objText = p.text.slice(startInClause, startInClause + (m[0].length - startInClause)).replace(/[\s,:;.!-]+$/, '');
  const r = trimRange(text, { start: p.start + startInClause, end: p.start + startInClause + objText.length });
  // A familiar item inside the title already says what it is ("Google Maps for the shop location").
  if (r.start >= r.end || here.some((c) => (c.kind === 'item' || c.kind === 'statement') && c.start < r.end && c.end > r.start)) return null;
  const value = text.slice(r.start, r.end);
  return { decision: 'deliverable', kind: 'item', label: 'confirmed', value: value.charAt(0).toUpperCase() + value.slice(1), start: r.start, end: r.end, reason: 'The request opens by naming this piece of work.' };
}

function readCommission(text: string, p: Preliminary, lexHere: Candidate[]): Candidate | null {
  const isCommStart = COMMISSION_START_RE.test(p.text);
  const isNeedStart = !isCommStart && NEED_START_RE.test(p.text);
  const m = COMMISSION_START_RE.exec(p.text) ?? NEED_START_RE.exec(p.text) ?? REQUIRES_RE.exec(p.text);
  if (!m?.groups?.obj) return null;
  const strictArtifact = !isCommStart && !isNeedStart;
  const rawObj = m.groups.obj;
  const definiteNeed = isNeedStart && /^the\s+/i.test(rawObj);
  const objOffset = p.start + p.text.lastIndexOf(rawObj);
  const stop = OBJ_STOP_RE.exec(rawObj);
  let obj = stop ? rawObj.slice(0, stop.index) : rawObj;
  let start = objOffset;
  const article = /^(?:a|an|the|some)\s+/i.exec(obj);
  if (article) { start += article[0].length; obj = obj.slice(article[0].length); }
  const r = trimRange(text, { start, end: start + obj.length });
  obj = text.slice(r.start, r.end);
  if (!obj || PRONOUN_OBJ_RE.test(obj)) return null;
  if (/^(?:actually[,\s]+)?(?:make|change|update|set)\s+(?:that|it|the\s+(?:budget|price|fee|cost|total|deadline|date|pages?))\b/i.test(p.text)) return null;
  // A print size inside the object ("an A3 poster") describes the work; it does not replace it.
  if (lexHere.some((c) => c.start < r.end && c.end > r.start && !/^A[0-6]\b/.test(c.value))) return null;
  const head = headOf(obj);
  const value = obj.charAt(0).toUpperCase() + obj.slice(1);
  // "Write the copy for all pages", "Shoot the product photos": the builder supplies text or images.
  if (!definiteNeed && !ARTIFACTS.has(head) && (CONTENT_NOUN_RE.test(head) || ASSET_NOUN_RE.test(head))) {
    const decision: DecisionKey = CONTENT_NOUN_RE.test(head) ? 'content' : 'assets';
    return {
      decision, kind: 'statement', label: 'confirmed', facet: 'responsibility', value: p.text, start: p.start, end: p.end,
      reason: decision === 'content' ? 'The client asks the builder to write the text.' : 'The client asks the builder to produce the images.',
    };
  }
  if (ARTIFACTS.has(head)) {
    return { decision: 'deliverable', kind: 'item', label: 'confirmed', value, start: r.start, end: r.end, reason: 'The request commissions this piece of work.' };
  }
  if (definiteNeed || ABSTRACT.has(head) || strictArtifact) return null;
  return {
    decision: 'features', kind: 'review', label: 'unclear', value: p.text, start: p.start, end: p.end,
    reason: 'A request for something the rules do not recognise. Check what should be delivered.',
  };
}

function readWork(text: string, p: Preliminary, lex: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const h = WORK_HAS_RE.exec(p.text);
  if (h?.groups) {
    const rawObj = h.groups.obj!;
    const trimmedObj = rawObj.replace(/\s+and\s+be\s+delivered\b.*$/i, '').trim();
    const objStart = p.start + p.text.lastIndexOf(rawObj);
    const parts = readParts(text, { start: objStart, end: objStart + trimmedObj.length }, lex);
    const delivTail = /\band\s+be\s+delivered\s+as\s+(?:a|an|the)\s+(?<deliv>.+)$/i.exec(rawObj);
    if (delivTail?.groups?.deliv) {
      const dStr = delivTail.groups.deliv.trim();
      const dStart = objStart + rawObj.lastIndexOf(dStr);
      parts.add.push({
        decision: 'features',
        kind: 'statement',
        label: 'confirmed',
        facet: 'requirement',
        start: dStart,
        end: dStart + dStr.length,
        value: dStr.charAt(0).toUpperCase() + dStr.slice(1),
        reason: 'The stated delivery form of the work.',
      });
    }
    return parts;
  }
  const a = WORK_ACT_RE.exec(p.text);
  if (a && !lex.length) {
    return {
      add: [{
        decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: p.start, end: p.end, value: p.text,
        reason: /not|never|n't|cannot/i.test(a.groups?.modal ?? '') ? 'A stated restriction on what the work may do.' : 'A stated behaviour the work must have.',
      }],
      replaced: [],
    };
  }
  if (p.role === null && !lex.length && (BARE_MODAL_REQ_RE.test(p.text) || PASSIVE_UI_REQ_RE.test(p.text))) {
    return {
      add: [{
        decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: p.start, end: p.end,
        value: p.text.charAt(0).toUpperCase() + p.text.slice(1),
        reason: 'A stated requirement the work must meet.',
      }],
      replaced: [],
    };
  }
  return { add: [], replaced: [] };
}

/** Explicit visual style, colour palette, voiceover/recording, per-unit structural, and counted-artifact specs. */
function readSpecs(text: string, p: Preliminary, lex: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  const t = p.text;
  const vis = VISUAL_STYLE_SPEC_RE.exec(t);
  if (vis && vis.index !== undefined) {
    const start = p.start + vis.index;
    const end = start + vis[0].length;
    out.push({
      decision: 'assets', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
      value: vis[0].charAt(0).toUpperCase() + vis[0].slice(1), reason: 'An explicit visual style specification.',
    });
  }
  const col = COLOR_PALETTE_RE.exec(t);
  if (col && col.index !== undefined && col.groups?.cols) {
    const start = p.start + col.index;
    const end = start + col[0].length;
    out.push({
      decision: 'assets', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
      value: col[0].charAt(0).toUpperCase() + col[0].slice(1), reason: 'An explicit colour palette specification.',
    });
  }
  const voice = VOICE_SPEC_RE.exec(t);
  if (voice && voice.index !== undefined) {
    const start = p.start + voice.index;
    const end = start + voice[0].length;
    out.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
      value: voice[0].charAt(0).toUpperCase() + voice[0].slice(1), reason: 'An explicit audio or voiceover specification.',
    });
  }
  const forExport = /\bfor\s+(?<v>export(?:ing)?|import(?:ing)?|generating|downloading|syncing|uploading|printing)\s+(?<obj>[a-z][\w\s-]{1,40}?\s+(?:to|as|in)\s+(?:csv|xlsx?|excel|pdf|json|xml))\b/i.exec(t);
  if (forExport?.groups?.v && forExport.groups.obj) {
    const baseVerb = forExport.groups.v.replace(/ing$/i, '').replace(/^generat$/i, 'generate');
    const actionVal = `${baseVerb.charAt(0).toUpperCase()}${baseVerb.slice(1).toLowerCase()} ${forExport.groups.obj.trim()}`;
    const start = p.start + forExport.index;
    const end = start + forExport[0].length;
    out.push({
      decision: 'features',
      kind: 'statement',
      label: 'confirmed',
      facet: 'requirement',
      start,
      end,
      value: actionVal,
      reason: 'A stated export or format requirement.',
    });
  }
  const per = ONE_PER_UNIT_RE.exec(t);
  if (per && per.index !== undefined) {
    const start = p.start + per.index;
    const end = start + per[0].length;
    out.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
      value: per[0].charAt(0).toUpperCase() + per[0].slice(1), reason: 'A stated structural layout requirement.',
    });
  }
  const stops = GALLERY_STOPS_SPEC_RE.exec(t);
  if (stops && stops.index !== undefined && /\b(?:need|want|require|cover|include|have|build|create|with)\b/i.test(t)) {
    const start = p.start + stops.index;
    const end = start + stops[0].length;
    out.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
      value: stops[0].charAt(0).toUpperCase() + stops[0].slice(1), reason: 'A stated deliverable scope count.',
    });
  }
  if (!out.length && !lex.length && !COUNTED_CONTEXT_REJECT_RE.test(t)) {
    const counted = COUNTED_ARTIFACT_RE.exec(t);
    if (counted?.groups?.head) {
      const headWord = counted.groups.head.toLowerCase().split(/\s+/).pop() ?? '';
      const head = singular(headWord);
      const isDeliv = ARTIFACTS.has(head) && head !== 'concept';
      out.push({
        decision: isDeliv ? 'deliverable' : 'features',
        kind: isDeliv ? 'item' : 'statement',
        label: 'confirmed',
        ...(isDeliv ? {} : { facet: 'requirement' as FindingFacet }),
        start: p.start,
        end: p.end,
        value: t.charAt(0).toUpperCase() + t.slice(1),
        reason: isDeliv ? 'A stated counted deliverable.' : 'A stated deliverable quantity or review stage.',
      });
    }
  }
  void text;
  return out;
}

/**
 * "abhi sirf cake photos, flavour list aur order form chahiye": a Hinglish list before its verb is one item per
 * element, not one item named after the whole list (blind set L3). Elements the lexicon already reads are left to it.
 */
function readHinglishList(text: string, p: Preliminary, here: Candidate[]): Candidate[] {
  const m = HINGLISH_REQ_RE.exec(p.text);
  if (!m?.groups?.obj || m.groups.extra) return [];
  const rawObj = m.groups.obj;
  if (/\b(?:nahi|nahin|nai|nhi|mat|hona|hone|karna|karne|tak)\s*$/i.test(rawObj.trim())) return [];
  if (/\b(?:tha|thi|the|bol\s+rah[aei]|bola|boli|keh\s+rah[aei]|kaha|suggest\s+kiya)\b/i.test(rawObj)) return [];
  if (!/,|\s(?:aur|and|&)\s/i.test(rawObj)) return [];
  const objOff = p.text.indexOf(rawObj);
  const lead = HINGLISH_LEAD_RE.exec(rawObj);
  const from = objOff + (lead ? lead[0].length : 0);
  const body = p.text.slice(from, objOff + rawObj.length);
  const parts: Range[] = [];
  let at = 0;
  for (const sep of body.matchAll(/\s*,\s*(?:(?:aur|and|&)\s+)?|\s+(?:aur|and|&)\s+/gi)) {
    parts.push({ start: at, end: sep.index });
    at = sep.index + sep[0].length;
  }
  parts.push({ start: at, end: body.length });
  if (parts.length < 2) return [];
  const out: Candidate[] = [];
  for (const r of parts) {
    const raw = body.slice(r.start, r.end);
    const lt = raw.length - raw.trimStart().length;
    const v = raw.trim().replace(/^(?:ek|koi|bhi|a|an|the)\s+/i, '');
    const a = p.start + from + r.start + lt + (raw.trim().length - v.length);
    const b = a + v.length;
    const words = v.split(/\s+/).filter(Boolean);
    // A clause inside the list means this is not a plain list: leave the whole sentence to the other readers.
    // "Sangeet aur pheras ka coverage": a possessive after the list makes it one thing (the coverage of both).
    if (!words.length || words.length > 6 || /\b(?:hai|hain|tha|karna|karenge|will|should|can|ka|ki|ke|kaa)\b/i.test(v)) return [];
    if (here.some((c) => (LEXICAL.has(c.kind) || c.kind === 'date' || c.kind === 'money') && c.start < b && c.end > a)) continue;
    if (/^(?:budget|delivery|deadline|launch|timeline)\b/i.test(v)) continue;
    out.push({
      decision: /\b(?:pages?|section)$/i.test(v) ? 'pages' : 'features', kind: 'statement', label: 'confirmed', facet: 'requirement',
      start: a, end: b, value: v.charAt(0).toUpperCase() + v.slice(1), reason: 'A stated requirement in the request.',
    });
  }
  void text;
  return out;
}

/** Hinglish positive request ("<thing> chahiye", "<thing> must hai", "<thing> zaroori hai", "<thing> bana do"). */
function readHinglishRequest(text: string, p: Preliminary, here: Candidate[]): Candidate | null {
  const m = HINGLISH_REQ_RE.exec(p.text);
  if (!m?.groups?.obj) return null;
  let rawObj = m.groups.obj.trim();
  // Guard against negation, deadline/aux verbs, past tense, or third-party speech ("nahi chahiye", "live hona chahiye", "15 May tak chahiye", "Rohan bol raha tha ...").
  if (/\b(?:nahi|nahin|nai|nhi|mat|hona|hone|karna|karne|tak)\s*$/i.test(rawObj)) return null;
  if (/\b(?:tha|thi|the|bol\s+rah[aei]|bola|boli|keh\s+rah[aei]|kaha|suggest\s+kiya)\b/i.test(rawObj)) return null;
  const lead = HINGLISH_LEAD_RE.exec(rawObj);
  let objStart = p.start + p.text.indexOf(rawObj);
  if (lead) {
    objStart += lead[0].length;
    rawObj = rawObj.slice(lead[0].length).trim();
  }
  if (!rawObj || PRONOUN_OBJ_RE.test(rawObj)) return null;
  if (/^(?:budget|delivery|deadline|launch|timeline)\b/i.test(rawObj)) return null;
  // If lexicon/date/money already extracted a concrete finding inside this Hinglish clause, do not duplicate it as a feature.
  if (here.some((c) => (LEXICAL.has(c.kind) || c.kind === 'date' || c.kind === 'money') && c.start >= objStart && c.end <= p.end)) return null;
  const extra = m.groups.extra?.trim();
  const head = headOf(rawObj);
  const valBase = rawObj.charAt(0).toUpperCase() + rawObj.slice(1);
  const value = extra ? `${valBase} (${extra})` : valBase;
  if (ARTIFACTS.has(head)) {
    return {
      decision: 'deliverable', kind: 'item', label: 'confirmed', start: objStart, end: p.end,
      value, reason: 'The request commissions this piece of work.',
    };
  }
  void text;
  return {
    decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: objStart, end: p.end,
    value, reason: 'A stated requirement in the request.',
  };
}

const EXCL_STOP_RE = /\s+(?:in this version|for now|at (?:this|the) (?:stage|moment)|this time|right now|now|please|pls|plz|thx|bro|ok|okay|because|since|as|they|it|we|i|needed|required|necessary|wanted|at all|either|in it|on it|thanks?|from (?:the )?scope|nahi|nahin)\b|[,;.(]/i;
const HINGLISH_WANT_RE = /\b(?:chahiye|chaiye|chahie|zaroori|zaruri|jaruri|bana\s+do|banao|banana\s+hai|banwana\s+hai)\b/i;
const EXCL_FILLER = new Set(['any', 'the', 'a', 'an', 'our', 'my', 'online', 'of', 'kind', 'sort', 'type', 'extra', 'other', 'koi', 'kisi', 'bhi', 'ya', 'aur']);

/**
 * Splits the object of an exclusion into its items. A part the lexicon only half-names
 * ("membership prices" against "membership") replaces the lexicon item, so the exclusion
 * says what the client actually ruled out.
 */
function readExclusions(text: string, p: Preliminary, items: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const add: Candidate[] = [];
  const replaced: Candidate[] = [];
  const nothing = SELF_NOTHING_RE.exec(p.text.trim());
  if (nothing?.groups?.verb) {
    const r = trimRange(text, p);
    add.push({ decision: 'exclusions', kind: 'statement', label: 'confirmed', value: SELF_NOTHING_VALUE[nothing.groups.verb.toLowerCase()] ?? 'This part of the work', start: r.start, end: r.end, reason: 'The client explicitly does not want this.' });
    return { add, replaced };
  }
  const objects: Range[] = [];
  for (const m of p.text.matchAll(NEG_PRE_ALL)) {
    // "Photography and translation are excluded from the scope": the subject before "are excluded" is what is ruled out.
    if (/^exclud/i.test(m[0]) && /\b(?:is|are|will be|shall be)\s*$/i.test(p.text.slice(0, m.index))) {
      objects.push({ start: p.start, end: p.start + m.index });
      continue;
    }
    const start = p.start + m.index + m[0].length;
    let obj = text.slice(start, p.end);
    const stop = EXCL_STOP_RE.exec(obj);
    if (stop) obj = obj.slice(0, stop.index);
    objects.push({ start, end: start + obj.length });
  }
  if (!objects.length) {
    // "Photography and translation are excluded from the scope": the subject is what is ruled out.
    const post = NEG_POST_ONE.exec(p.text);
    if (post && post.index !== undefined) objects.push({ start: p.start, end: p.start + post.index });
  }
  for (const o of objects) readExclusionObject(text, o, items, add, replaced);
  return { add, replaced };
}

function readExclusionObject(text: string, o: Range, items: Candidate[], add: Candidate[], replaced: Candidate[]): void {
  // No real exclusion list runs past a few hundred characters; a longer "object" is a parsing artefact of a long paste
  // (critic review: 'no ' x 15,000 made this quadratic).
  if (o.end - o.start > 400) return;
  const objStart = o.start;
  const obj = text.slice(o.start, o.end).replace(/\s+(?:is|are|will be)\s*$/i, '');
  const sepRe = /\s*(?:,|\bor\b|\band\b|\bnor\b|\bya\b|\baur\b|\/)\s*/gi;
  const ranges: Range[] = [];
  let cursor = 0;
  for (const m of obj.matchAll(sepRe)) {
    // Do not split on "/" inside parentheses such as "Custom mobile app (iOS/Android)".
    if (m[0].includes('/')) {
      const before = obj.slice(0, m.index);
      if ((before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0)) continue;
    }
    ranges.push({ start: objStart + cursor, end: objStart + m.index });
    cursor = m.index + m[0].length;
  }
  ranges.push({ start: objStart + cursor, end: objStart + obj.length });
  for (const raw of ranges) {
    let r = trimRange(text, raw);
    const lead = /^(?:(?:(?:please|pls|kindly)\s+)?keep\s+|(?:the|any|a|an|our|my|extra|other|koi|kisi|bhi)\s+)+/i.exec(text.slice(r.start, r.end));
    if (lead) r = { start: r.start + lead[0].length, end: r.end };
    const trail = /\s+(?:abhi|bilkul|for now|right now|currently|at this stage|yet)\s*$/i.exec(text.slice(r.start, r.end));
    if (trail) r = { start: r.start, end: r.end - trail[0].length };
    const part = text.slice(r.start, r.end);
    if (!part || PRONOUN_OBJ_RE.test(part) || part.split(/\s+/).length > 5 || /^\d/.test(part)) continue;
    // "Website chahiye, blog aur shop nahi chahiye": the part before the comma is a request, not something ruled out.
    if (HINGLISH_WANT_RE.test(part)) continue;
    const inside = items.filter((c) => c.start < r.end && c.end > r.start);
    if (inside.length) {
      const extra = part.toLowerCase().split(/\s+/).filter((w) => !EXCL_FILLER.has(w) && !inside.some((c) => text.slice(c.start, c.end).toLowerCase().includes(w)));
      if (!extra.length || inside.some((c) => c.start < r.start || c.end > r.end)) continue;
      replaced.push(...inside);
    }
    if (add.some((c) => c.start === r.start && c.end === r.end)) continue;
    add.push({ decision: 'features', kind: 'item', label: 'confirmed', start: r.start, end: r.end, value: part.charAt(0).toUpperCase() + part.slice(1), reason: 'Stated in the request.' });
  }
}

function readIdea(text: string, p: Preliminary): Candidate | null {
  // Hinglish SOV question ("Drone shots add kar sakte ho kya?", "Kya aap drone shots add kar sakte ho?") extracts the object BEFORE the verb.
  const hq = HINGLISH_QUESTION_RE.exec(p.text);
  if (hq?.groups?.obj) {
    const obj = hq.groups.obj.replace(/^(?:kya\s+(?:aap|tum|bhai|bro|sir|madam)?\s*)/i, '').trim();
    if (obj && !PRONOUN_OBJ_RE.test(obj) && obj.split(/\s+/).length <= 6 && !ABSTRACT.has(headOf(obj))) {
      return {
        decision: 'features', kind: 'statement', label: 'unclear', facet: 'requirement',
        value: obj.charAt(0).toUpperCase() + obj.slice(1),
        start: p.start, end: p.end, reason: 'Asked as a question rather than confirmed.',
      };
    }
    return null;
  }
  // Hinglish hedged / third-party tentative request ("Shayad drone shots chahiye", "Rohan bol raha tha drone shots chahiye").
  const hr = HINGLISH_REQ_RE.exec(p.text);
  if (hr?.groups?.obj && !/\b(?:nahi|nahin|nai|nhi|mat|hona|hone|karna|karne|tak)\s*$/i.test(hr.groups.obj)) {
    const obj = hr.groups.obj
      .replace(/^(?:.*?\b(?:bol\s+rah[aei]\s+(?:tha|thi|the|hai|hain)|bola\s+tha|boli\s+thi|keh\s+rah[aei]\s+(?:tha|thi|the|hai|hain)|kaha\s+tha|suggest\s+kiya|ne\s+(?:bola|boli|kaha|kahaa|bataya|batayi|(?:suggest|recommend)\s+(?:kiya|kiyaa|kari)))\s*(?:ki\s+)?)/i, '')
      .replace(/^(?:(?:shayad|maybe|perhaps|possibly)\s+)+/i, '')
      .replace(HINGLISH_LEAD_RE, '')
      .trim();
    if (obj && !PRONOUN_OBJ_RE.test(obj) && obj.split(/\s+/).length <= 6 && !ABSTRACT.has(headOf(obj))) {
      return {
        decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement',
        value: obj.charAt(0).toUpperCase() + obj.slice(1),
        start: p.start, end: p.end, reason: 'Stated tentatively.',
      };
    }
  }
  // Strip trailing subordinate conditions ("when we have money", "if budget allows") before matching the tentative object.
  const stripped = p.text.replace(/\s+(?:when|if|once|unless)\s+(?:we|i|they|the|our|my)\b.*$/i, '').trim();
  const m = /\b(?:add|include|have|get|offer|do|consider|build|create|make|need|want)\s+(?<obj>(?:(?:a|an|the|some)\s+)?[a-z][\w'-]*(?:\s+[\w'-]+){0,5})\s*$/i.exec(stripped)
    ?? /\b(?:maybe|perhaps|possibly|probably)\s+(?:also\s+)?(?<obj>(?:(?:a|an|some)\s+)?[a-z][\w'-]*(?:\s+[\w'-]+){0,4})\s*$/i.exec(stripped);
  if (!m?.groups) return null;
  let obj = m.groups.obj!.replace(/^(?:a|an|the|some)\s+/i, '');
  const stop = /\s+(?:later|eventually|in (?:the )?future|down the line|after (?:the )?launch|too|as well|if possible|maybe|perhaps|someday)\b|[,;:(]/i.exec(obj);
  if (stop) obj = obj.slice(0, stop.index);
  obj = obj.trim();
  if (!obj || PRONOUN_OBJ_RE.test(obj) || /^(?:not|never|n't)\b/i.test(obj) || obj.split(/\s+/).length > 6 || ABSTRACT.has(headOf(obj))) return null;
  void text;
  return {
    decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', value: obj.charAt(0).toUpperCase() + obj.slice(1),
    start: p.start, end: p.end, reason: 'Stated tentatively.',
  };
}

/** Meaningful words of an action left after removing its verb and the lexicon items inside it. */
function leftover(text: string, start: number, end: number, lex: Candidate[], keepFirst = false): string[] {
  let s = text.slice(start, end);
  for (const c of [...lex].sort((a, b) => b.start - a.start)) {
    const a = Math.max(c.start, start) - start;
    const b = Math.min(c.end, end) - start;
    s = s.slice(0, a) + ' ' + s.slice(b);
  }
  const words = s.toLowerCase().split(/[^\w₹$€£'-]+/).filter(Boolean);
  return words.slice(keepFirst || lex.some((c) => c.start <= start) ? 0 : 1).filter((w) => !VP_STOP.has(w));
}

/** The noun that names the work. "typesetting of its Annual Report 2026" names a report. */
function headOf(obj: string): string {
  const pick = (phrase: string) => {
    const words = phrase.split(HEAD_CUT_RE)[0]!.trim().split(/\s+/).filter((w) => !/^\d[\d-]*$/.test(w));
    return singular((words.pop() ?? '').toLowerCase().replace(/[^\w-]/g, ''));
  };
  const head = pick(obj);
  const of = /\s+of\s+(.+)$/i.exec(obj);
  if (SERVICE_NOUNS.has(head) && of) return pick(of[1]!.replace(/^(?:its|our|my|the|their|a|an)\s+/i, ''));
  return head;
}

function singular(w: string): string {
  if (w.length > 3 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** The short name of a commissioned piece of work, for questions ("75-second film"). */
export function shortName(value: string): string {
  return value.split(HEAD_CUT_RE)[0]!.trim();
}

