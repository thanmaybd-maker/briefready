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
import type { ClauseReading, ClauseRole, Constraint, DecisionKey, FindingFacet, Label } from './types';
import {
  CURRENT_STATE_RE, HEDGE_RE, NEGATION_POST_RE, NEGATION_PRE_RE, PAST_OR_COMPETITOR_RE, POLITE_REQUEST_Q_RE, REMOVAL_RE,
  REQUEST_VERB_RE,
} from './lexicon';
import { trimRange, type Range, type Structure } from './segment';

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
}

/* ------------------------------------------------------------------ cues */

const once = (re: RegExp) => new RegExp(re.source, re.flags.replace('g', ''));
const HEDGE_ONE = once(HEDGE_RE);
const NEG_PRE_ALL = new RegExp(NEGATION_PRE_RE.source, 'gi');
const NEG_POST_ONE = once(NEGATION_POST_RE);

/** Reference and example mentions: the thing named is context, not commissioned work. */
const CONTEXT_CUE_RE = /\b(?:for reference(?: only)?|as (?:a )?reference|reference only|just (?:a |an )?(?:reference|example)|for inspiration|as (?:an? )?(?:inspiration|example)|for comparison|is (?:only |just )?an example|(?:our|my|the) (?:current|existing|old|previous|present) (?:one|version|file|copy|site|website|app|brochure|logo|design|deck|handbook|document|menu|flyer|poster|video|sheet|spreadsheet|layout)|as examples?|(?:our|my|the) [\w-]+(?: [\w-]+)? (?:export|file|data|database|sheet|spreadsheet|list|catalogue|account) (?:has|have|is|are|contains|holds|lists)|check out|have a look at|take a look at)\b/i;
/** Explicit reference wording: every familiar noun in the clause is context. */
const REFERENCE_CUE_RE = /\b(?:for reference|as (?:a )?reference|reference only|for inspiration|as (?:an? )?(?:inspiration|examples?)|for comparison|mentioned only|just (?:so you know|fyi)|fyi|check out|have a look at|take a look at|(?:our|my|the) [\w-]+(?: [\w-]+)? (?:export|file|data|database|sheet|spreadsheet|list|catalogue|account) (?:has|have|is|are|contains|holds|lists))\b/i;

/** Verbs that commission a piece of work. */
const COMMISSION_VERBS = 'build|create|make|design|develop|deliver|produce|shoot|film|edit|write|draft|prepare|set up|put together|record|animate|illustrate|code|program|compile|translate';
const COMMISSION_START_RE = new RegExp(
  `^(?:(?:please|kindly|also|and|so|then|just)\\s+)*(?:(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?)?(?:(?:we|i)(?:'d|’d|\\s+would)?\\s+(?:need|want|like|require)\\s+(?:you\\s+)?to\\s+)?(?:you\\s+(?:need|have)\\s+to\\s+)?(?<verb>${COMMISSION_VERBS})\\s+(?<obj>.+?)\\s*$`,
  'i',
);
/** "We need a new logo", "Looking for a 30-second reel". The object must start with a determiner or number. */
const NEED_START_RE = /^(?:(?:also|and|so)\s+)?(?:(?:we|i)(?:'d|’d|\s+would)?\s+(?:need|want|like|require|are looking for|am looking for)|(?:looking for|need|want))\s+(?<obj>(?:a|an|one|two|three|four|five|six|some|\d+|new)\b.+?)\s*$/i;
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

const ACTOR = `(?:(?:each|every|all|any|our|the|their|registered|logged-in|signed-in|new|returning|paying|other)\\s+)*[a-z][\\w'’-]*(?:\\s+[a-z][\\w'’-]*){0,3}?`;
const ABILITY_RE = new RegExp(
  `^(?<lead>(?:(?:and|also|then|so|plus)\\s+)?)(?<actor>${ACTOR})\\s+(?<modal>(?:must|should|shall|will|would|might|may|could|need to|needs to|have to|has to|ought to)(?:\\s+(?:not|never))?|mustn'?t|shouldn'?t|won'?t|can'?t|cannot)\\s+(?:(?:also|still|easily)\\s+)?be\\s+able\\s+to\\s+(?<vp>.+?)\\s*$`,
  'i',
);
const CAN_RE = new RegExp(`^(?<lead>(?:(?:and|also|then|so|plus)\\s+)?)(?<actor>${ACTOR})\\s+(?<modal>can(?:not)?|can'?t|could)\\s+(?:(?:also|easily)\\s+)?(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
const LET_RE = new RegExp(`\\b(?<verb>let|lets|allow|allows|enable|enables)\\s+(?<actor>${ACTOR})\\s+(?:to\\s+)?(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
const WHERE_CAN_RE = new RegExp(`\\b(?:where|so that|so|that|which lets|to let)\\s+(?<actor>${ACTOR})\\s+(?<modal>can(?:not)?|can'?t|could|will be able to|are able to|is able to)\\s+(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
/** "Students should be able to X and teachers should be able to Y": two actors, two clauses. */
const ACTOR_COORD_RE = new RegExp(`,?\\s+(?:and|while|whereas)\\s+(?=(?:(?:the|our|each|all|every)\\s+)?[a-z][\\w'’-]*(?:\\s+[a-z][\\w'’-]*)?\\s+(?:must|should|shall|will|can|could|might|may|need to|needs to|have to|has to)\\b)`, 'gi');
const FOR_TO_RE = new RegExp(`\\bfor\\s+(?<actor>${ACTOR})\\s+to\\s+(?<vp>(?:${VERB_ALT})\\b.*?)\\s*$`, 'i');
const BAD_ACTOR_RE = /^(?:you|it|this|that|there|i|we|me|us|him|her|them)\b|\b(?:please|maybe|probably)\b/i;
/** The work itself as subject: "The app should send a reminder", "It should have one tab per flat and a summary tab". */
const WORK_SUBJECT = '(?:it|(?:the|our|this|each|every)\\s+(?:[a-z][\\w-]*\\s+){0,2}?(?:app|website|site|system|platform|portal|tool|bot|chatbot|dashboard|sheet|spreadsheet|workbook|file|deck|presentation|brochure|video|film|report|form|page|tracker|template|game|kiosk))';
const WORK_MODAL = '(?:must|should|shall|will|needs? to|has to|have to)';
const WORK_HAS_RE = new RegExp(`^(?<subject>${WORK_SUBJECT})\\s+${WORK_MODAL}\\s+(?:also\\s+)?(?<verb>have|include|contain|show|display|list|feature|offer|cover|provide|use|support)\\s+(?<obj>.+?)\\s*$`, 'i');
const WORK_ACT_RE = new RegExp(`^(?<subject>${WORK_SUBJECT})\\s+(?<modal>${WORK_MODAL}(?:\\s+(?:not|never))?|mustn'?t|shouldn'?t|won'?t|cannot|can'?t)\\s+(?:also\\s+|automatically\\s+)?(?<verb>${SYSTEM_VERBS.join('|')})\\b.+$`, 'i');
const PART_SPLIT_RE = /\s*(?:,\s*(?:and\s+)?|\s+and\s+|\s+plus\s+)(?=(?:a|an|the|one|two|three|four|five|separate|another|\d+)\b)/gi;

/** Owners: a capitalised name, a role on the client's side, the client, or "we/I". */
const NAME = "(?!(?:Each|Every|All|Any|The|This|That|These|Those|It|Please|Also|Then|And|But|Maybe|Probably|Our|My|We|You|They|He|She|Visitors|Customers|Users|Members|Guests|Students|Clients|Staff|Someone|Somebody|Anyone|Nobody|Photos|Images|Logo|Copy|Content|Text)\\b)[A-Z][a-z][\\w'’-]*(?:\\s+[A-Z][a-z][\\w'’-]*)?";
const ROLE = "(?:our|my|the|their)\\s+(?:[a-z][\\w-]*\\s+){0,2}?(?:team|manager|designer|developer|photographer|writer|copywriter|nephew|niece|son|daughter|partner|cousin|brother|sister|friend|agency|staff|owner|department|marketing|admin|founder|ceo|cto|accountant|it|person|guy|lead|coordinator|editor|client)|the client|client|we(?:'ll|’ll)?|i(?:'ll|’ll)?";
const OWNER_VERBS = 'supplies|supply|provides|provide|gives|give|emails|email|mails|mail|forwards|forward|sends|send|delivers|deliver|shares|share|hands over|hand over|uploads|upload|writes|write|prepares|prepare|takes|take|shoots|shoot|creates|create|designs|design|gives|give|handles|handle|owns|own|sets up|set up|buys|buy|registers|register|arranges|arrange|organises|organizes|organise|organize|collects|collect|translates|translate|records|record|films|film';
const AUX = "(?:(?:will|shall|can|is going to|are going to|plans? to|promised to|agreed to|has agreed to)\\s+)?";
const HONORIFIC = '(?:(?:Dr|Mr|Mrs|Ms|Prof)\\.?\\s+)?';
/** "Rajesh from our sales team", "HR manager Meena", "our director Mrs. Menon", "Karan, our designer,". */
const NAME_SUFFIX = '(?:\\s+(?:ji|bhai|bhaiya|didi|sir|madam|garu|anna|akka))?';
const NAMED_ACTOR = `(?:(?:(?:our|my|the)\\s+)?(?:[A-Z]{2,}|[a-z]+)(?:\\s+[a-z]+){0,2}\\s+)?${HONORIFIC}${NAME}${NAME_SUFFIX}(?:\\s*\\([^)]{1,30}\\))?(?:\\s+(?:from|of|at|in)\\s+(?:our|the|my)\\s+(?:[A-Za-z][\\w-]*\\s+){0,3}?[A-Za-z][\\w-]*)?(?:,\\s+(?:our|my|the)\\s+[^,]{1,30},)?`;
const NAME_OWNER_RE = new RegExp(`^(?<actor>${NAMED_ACTOR})\\s+${AUX}(?<verb>${OWNER_VERBS})\\s+(?<obj>.+?)\\s*$`);
/** Object first: "Logo Sunil bhaiya will share by Friday". */
const OBJ_FIRST_OWNER_RE = new RegExp(`^(?<obj>(?:(?:[Tt]he|[Oo]ur|[Mm]y)\\s+)?(?:[Ll]ogos?|[Pp]hotos?|[Ii]mages?|[Cc]opy|[Cc]ontent|[Tt]ext|[Ss]cripts?|[Ff]iles?|[Dd]ata|[Ee]xports?|[Aa]ssets|[Aa]rtwork|[Vv]ideos?)(?:\\s+[a-z]+){0,2}?)\\s+(?<actor>${NAMED_ACTOR})\\s+${AUX}(?<verb>share|send|give|provide|supply|deliver|upload|email|forward)\\b`);
const ROLE_OWNER_RE = new RegExp(`^(?<actor>${ROLE})\\s+${AUX}(?<verb>${OWNER_VERBS})\\s+(?<obj>.+?)\\s*$`, 'i');
const BY_OWNER_RE = new RegExp(`\\bby\\s+(?:${NAME}|(?:our|my|the)\\s+[a-z][\\w -]{0,25}?(?:team|manager|designer|photographer|writer|client|agency)|us|me|the client)\\b`);
const PASSIVE_SUPPLY_RE = /\b(?:will be|are|is|shall be|to be|gets?|will get|being)\s+(?:supplied|provided|sent|delivered|shared|handed over|uploaded|written|prepared|taken|shot|created|designed|translated)\b/i;
const INDEFINITE_APPROVER_RE = /^(?:someone|somebody|anyone|anybody|a person|whoever|people|they)\b/i;

const CONTENT_NOUN_RE = /\b(?:copy|content|text|texts|wording|scripts?|articles?|blog posts?|product descriptions?|descriptions?|bios?|translations?|tables?|data|exports?|spreadsheets?|records|price lists?|menu items|inventory|csv)\b/i;
const ASSET_NOUN_RE = /\b(?:photos?|photographs?|images?|pictures?|logos?|graphics|videos?|footage|assets|brand(?:ing| files| guidelines| kit| colou?rs)|icons|illustrations|product shots|imagery|fonts|jingles?|music|audio|soundtracks?|recordings?|art(?:work)?|sprites|textures|files?)\b/i;
const HOSTING_NOUN_RE = /\b(?:hosting|domain(?: name)?|server|ssl|dns)\b/i;

/** Heads that name a piece of work someone can deliver. */
const ARTIFACTS = new Set([
  'film', 'video', 'reel', 'short', 'animation', 'explainer', 'commercial', 'ad', 'advert', 'advertisement', 'documentary', 'trailer',
  'teaser', 'podcast', 'jingle', 'voiceover', 'montage', 'workbook', 'spreadsheet', 'sheet', 'tracker', 'template', 'report',
  'presentation', 'deck', 'slide', 'slideshow', 'poster', 'flyer', 'leaflet', 'banner', 'billboard', 'catalogue', 'catalog',
  'card', 'invitation', 'sticker', 'label', 'packaging', 'logo', 'mascot', 'icon', 'illustration', 'infographic', 'ebook',
  'book', 'magazine', 'newsletter', 'manual', 'guide', 'handbook', 'documentation', 'script', 'article', 'essay', 'whitepaper',
  'proposal', 'pitch', 'mockup', 'mock-up', 'wireframe', 'prototype', 'extension', 'plugin', 'add-on', 'bot', 'chatbot', 'game',
  'tool', 'calculator', 'database', 'api', 'form', 'survey', 'quiz', 'course', 'curriculum', 'photoshoot', 'shoot', 'portrait',
  'mural', 'map', 'chart', 'diagram', 'campaign', 'audit', 'font', 'typeface', 'theme', 'software', 'program', 'application',
  'automation', 'workflow', 'pipeline', 'model', 'menu', 'dashboard', 'kiosk', 'system', 'identity', 'emailer', 'mailer',
  'carousel', 'gif', 'sticker', 'wallpaper', 'thumbnail', 'storyboard', 'transcript', 'subtitles', 'brochure', 'letterhead',
  'level', 'episode', 'chapter', 'module', 'lesson', 'pdf', 'apk', 'build', 'release', 'mod', 'skin', 'asset', 'layout',
]);
const ABSTRACT = new Set([
  'sense', 'feeling', 'impression', 'experience', 'vibe', 'buzz', 'awareness', 'trust', 'presence', 'impact', 'difference', 'way',
  'effort', 'decision', 'progress', 'money', 'profit', 'sales', 'customer', 'traffic', 'growth', 'help', 'look', 'feel', 'sure',
  'change', 'improvement', 'name', 'point', 'case', 'call', 'mistake', 'mess', 'start', 'plan', 'lot', 'bit', 'time', 'use',
]);
const PRONOUN_OBJ_RE = /^(?:it|this|that|them|these|those|something|anything|everything|sure|changes?|the same|us|me|one(?=\s*$)|more|things?)\b/i;
const OBJ_STOP_RE = /\s+(?:by|before|until|within|asap|as soon as|so that|so we|so i|because|since|which will|that will|to be ready|in time for|quickly|soon|urgently|next (?:week|month)|this (?:week|month)|and (?:we|i|you)|but)\b|,(?!\s*(?:in|with|including|featuring|showing|covering|explaining|plus)\b)|[;:(]/i;
const HEAD_CUT_RE = /\s(?:with|in|for|of|on|about|from|to|that|which|showing|featuring|explaining|covering|including|like)\b/i;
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
const UNIT = '(?:kb|mb|gb|tb|px|pixels?|ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|characters?|chars?|words?|items?|products?|users?|images?|photos?|files?|%|percent|mbps|fps|dpi|p|s)';
const CONSTRAINT_RE = new RegExp(
  `^(?<subject>.*?)\\b(?<modal>must|should|shall|has to|have to|needs?(?: to)?|cannot|can'?t|can|will)\\b(?<mid>(?:\\s+(?:not|be|stay|remain|load|loads|take|takes|weigh|run|last|contain|have|in|support|handle|allow|accept|hold|fit))*)\\s+(?<cmp>${CMP})\\s+(?<num>\\d+(?:\\.\\d+)?)(?:\\s*(?:and|-|–|to)\\s*(?<num2>\\d+(?:\\.\\d+)?))?\\s*(?<unit>${UNIT})(?![\\w])`,
  'i',
);
const TIME_UNIT_RE = /^(?:seconds?|secs?|s|minutes?|mins?|hours?|hrs?|ms|milliseconds?)$/i;
const DEADLINE_WORD_RE = /\b(?:ready|deliver(?:ed|y)?|launch(?:ed)?|done|finish(?:ed)?|complete(?:d)?|live)\b/i;

/** True when a clause hands material over ("Meera will send the jingle file by 9 Nov"); its date is a handoff, not the launch. */
export function isHandoff(clause: string): boolean {
  const t = clause.trim().replace(/^[\s,;:—–\-•*(]+/, '');
  const m = NAME_OWNER_RE.exec(t) ?? ROLE_OWNER_RE.exec(t) ?? OBJ_FIRST_OWNER_RE.exec(t);
  if (m?.groups && !/^you\b/i.test(m.groups.actor ?? '')) return true;
  return PASSIVE_SUPPLY_RE.test(t) && (CONTENT_NOUN_RE.test(t) || ASSET_NOUN_RE.test(t));
}

/** Instructions that start with a task verb: "Please dedupe on email and standardise phone numbers to +91 format". */
const TASK_VERBS = 'dedupe|de-dupe|deduplicate|standardi[sz]e|clean up|clean|remove|merge|format|convert|cut|trim|mix|master|transcribe|caption|subtitle|resize|compress|optimi[sz]e|proofread|typeset|retouch|colou?r[- ]correct|sort|tag|label|rename|migrate|import|export|fix|replace|add|include|use|keep|ensure|make sure|flag|highlight|check|verify|update|insert|attach|embed|link|connect|integrate|configure|enable|disable|show|display|list|translate|sync|send|email|schedule|split|combine|blur|mute|normali[sz]e|enhance|crop|reorder|group|filter|validate|map|fill|correct';
const TASK_START_RE = new RegExp(`^(?:(?:please|pls|plz|kindly|also|and|then|just)\\s+)*(?<verb>${TASK_VERBS})\\b`, 'i');
const TASK_SPLIT_RE = new RegExp(`\\s*(?:,\\s*and\\s+|,\\s+|\\s+and\\s+|\\s+then\\s+)(?=(?:${TASK_VERBS})\\b)`, 'gi');
const PART_VERBS_RE = /^(?:add|include|use|keep|insert|attach|embed|show|display|list)$/i;
/** "Deliver as MP3 at 320 kbps", "Export it in 4K". */
const FORMAT_RE = /^(?:(?:please|pls|kindly)\s+)?(?:deliver(?:ed)?|export(?:ed)?|send|provide|hand over|share)\s+(?:it|them|everything|all|the (?:final )?(?:files?|output|episodes?|videos?))?\s*(?:as|in)\s+(?<fmt>.+?)\s*$/i;
/** "The deliverables shall be a print-ready PDF and the editable InDesign files". */
const DELIVERABLES_LIST_RE = /^(?:the\s+)?(?:final\s+)?(?:deliverables?|outputs?|final files?)\s+(?:shall|will|must|should|would)?\s*(?:be|are|is|include|includes|comprise)\s*:?\s+(?<obj>.+?)\s*$/i;
/** "the Foundation requires typesetting of its Annual Report" (any named requester). */
const REQUIRES_RE = /\b(?:the|our|my)\s+(?:[A-Za-z][\w&.'-]*\s+){0,3}?(?:requires|needs|wants|is looking for)\s+(?<obj>.+?)\s*$/i;
/** "Android only", "English only": a stated limit on channel, platform or language. */
const ONLY_RE = /\b(?<x>android|ios|iphone|web|desktop|mobile|english|hindi|kannada|tamil|telugu|marathi|bengali|gujarati|malayalam|punjabi|urdu|arabic|french|spanish|german|print|digital|cash on delivery|cod|upi|pickup|pick-up|takeaway|delivery|veg|vegetarian|weekends?|weekdays?|india|b2b|b2c)\s+only\b/i;
/** Limits without a modal: "max 5 sections", "40 dishes max", "within 5 km". */
const COUNT_UNITS = '(?:sections?|slides?|dishes|items?|products?|rows?|words?|characters?|chars?|photos?|images?|episodes?|screens?|questions?|levels?|minutes?|mins?|seconds?|secs?|hours?|hrs?|mb|gb|kb|px|kbps|mbps|fps|dpi|colou?rs|fonts?|users?|seats?|people|guests?|tables?|lines?|bullets?)';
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
export function preliminaryRoles(st: Structure): Preliminary[] {
  const text = st.text;
  return st.clauses.map((raw) => {
    const r = trimRange(text, raw);
    const t = text.slice(r.start, r.end);
    const sentence = st.sentences.find((s) => s.start <= raw.start && raw.start < s.end) ?? raw;
    const after = text.slice(sentence.end, Math.min(text.length, sentence.end + 2));
    const isQuestion = after.includes('?') && !POLITE_REQUEST_Q_RE.test(text.slice(sentence.start, sentence.end));
    let role: ClauseRole | null = null;
    if (isQuestion) role = 'question';
    else if (isExclusion(t)) role = 'exclusion';
    else if (HEDGE_ONE.test(t)) role = 'tentative';
    else if (isContext(t)) role = 'context';
    return { ...r, text: t, role, isQuestion };
  });
}

function isExclusion(t: string): boolean {
  for (const m of t.matchAll(NEG_PRE_ALL)) {
    if (t.slice(0, m.index).trim().split(/\s+/).filter(Boolean).length <= 3) return true;
  }
  if (NEG_POST_ONE.test(t)) return true;
  return /^(?:please\s+)?(?:remove|delete|drop|get rid of|take down)\b/i.test(t) && REMOVAL_RE.test(t);
}

/** Verbs that change something the client already has; a clause using one is a request, not context. */
const CHANGE_VERB_RE = /\b(?:re-?design|revamp|re-?build|redo|update|refresh|migrate|move|improve|fix|replace|convert|upgrade|moderni[sz]e|overhaul|keep|reuse|extend|translate)\b/i;

function isContext(t: string): boolean {
  const commissions = REQUEST_VERB_RE.test(t) || COMMISSION_START_RE.test(t) || CHANGE_VERB_RE.test(t);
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

/* --------------------------------------------------------------- interpret */

export interface Interpretation {
  add: Candidate[];
  drop: Set<Candidate>;
}

const LEXICAL = new Set<CandKind>(['item', 'pagename', 'pagecount', 'pagerange']);

export function interpret(st: Structure, pre: Preliminary[], cands: Candidate[]): Interpretation {
  const text = st.text;
  const add: Candidate[] = [];
  const drop = new Set<Candidate>();
  const inRange = (c: Candidate, r: Range) => c.start < r.end && c.end > r.start;

  let carry: { who: string; negated: boolean; sentence: number } | null = null;
  for (const p of pre) {
    if (!p.text) continue;
    const here = cands.filter((c) => inRange(c, p));
    const sentenceStart = st.sentences.find((s) => s.start <= p.start && p.start < s.end)?.start ?? -1;

    // 1. Context: a familiar deliverable noun in a reference or current-state clause is not commissioned work.
    if (p.role === 'context') {
      const reference = REFERENCE_CUE_RE.test(p.text);
      for (const c of here) {
        if ((c.kind === 'item' && (c.decision === 'deliverable' || (reference && (c.decision === 'features' || c.decision === 'integrations'))))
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
    const owners = readResponsibility(p);
    const owner = owners[0] ?? null;
    for (const o of owners) {
      found.push(o);
      if (o.label !== 'confirmed') continue;
      for (const c of here) {
        if (c.kind === 'statement' && c.decision === o.decision && (c.label === 'unclear' || (c.start === o.start && c.end === o.end))) drop.add(c);
      }
    }

    // 5. Actor abilities, split into independent rows. A clause that only continues the list
    // ("..., add to cart and order for home delivery") keeps the actor of the clause before it.
    if (!limit && !owner) {
      let abilities = readAbilities(text, p);
      if (!abilities.length && carry && carry.sentence === sentenceStart && new RegExp(`^(?:${VERB_ALT})\\b`, 'i').test(p.text)) {
        abilities = continueAbility(text, p, carry.who, carry.negated);
      }
      if (abilities.length) {
        const first = abilities[0]!.cand.value;
        carry = { who: first.slice(0, first.indexOf(abilities[0]!.negated ? ' cannot ' : ' can ')), negated: abilities[0]!.negated, sentence: sentenceStart };
      }
      for (const a of abilities) {
        const lex = here.filter((c) => LEXICAL.has(c.kind) && c.start < a.vpEnd && c.end > a.vpStart && c.decision !== 'deadline');
        // "pay a ₹500 deposit", "cancel up to 2 hours before": product data, not the project budget or deadline.
        here.filter((c) => (c.kind === 'money' || c.kind === 'date') && c.start >= a.vpStart && c.end <= a.vpEnd).forEach((c) => drop.add(c));
        if (a.negated) {
          lex.filter((c) => c.decision !== 'integrations').forEach((c) => drop.add(c));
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

    // 5a. Task instructions: "Please dedupe on email and standardise phone numbers to +91 format".
    if (!limit && !owner && !found.length && p.role !== 'exclusion') {
      const tasks = readTasks(text, p, lexItems);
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
    if (!limit && !owner && !found.length) {
      const fmt = FORMAT_RE.exec(p.text);
      if (fmt?.groups && !/^(?:soon|time|a week|\d+\s+(?:days?|weeks?))\b/i.test(fmt.groups.fmt!)) {
        found.push({
          decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: p.start, end: p.end,
          value: p.text.replace(/^(?:please|pls|kindly)\s+/i, '').replace(/^./, (c) => c.toUpperCase()), reason: 'The stated delivery format.',
        });
      }
      const list = DELIVERABLES_LIST_RE.exec(p.text);
      if (list?.groups) {
        const objStart = p.start + p.text.lastIndexOf(list.groups.obj!);
        const parts = readParts(text, { start: objStart, end: p.end }, lexItems);
        found.push(...parts.add.map((c) => ({ ...c, decision: 'deliverable' as DecisionKey, kind: 'item' as CandKind, facet: undefined, reason: 'A listed deliverable.' })));
      }
    }

    // 5d. "Android only", "English only".
    if (p.role === null) {
      const only = ONLY_RE.exec(p.text);
      if (only && only.index !== undefined) {
        const start = p.start + only.index;
        const end = start + only[0].length;
        if (!here.some((c) => LEXICAL.has(c.kind) && c.start < end && c.end > start)) {
          found.push({ decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start, end,
            value: only[0].charAt(0).toUpperCase() + only[0].slice(1), reason: 'A stated limit on platform, language or channel.' });
        }
      }
    }

    // 6. Commissioned work with an unfamiliar object ("Deliver a 75-second film ...").
    const lexHere = here.filter((c) => LEXICAL.has(c.kind) || (c.kind === 'statement'));
    if (!limit && !owner && !found.length) {
      const work = readCommission(text, p, lexHere);
      if (work) found.push(work);
    }

    // 7. A tentative or questioned idea the lexicon did not recognise ("Maybe add a glaze gallery later").
    if (!found.length && (p.role === 'tentative' || p.role === 'question') && !here.some((c) => LEXICAL.has(c.kind) || c.kind === 'statement')) {
      const idea = readIdea(text, p);
      if (idea) found.push(idea);
    }

    // 7b. Exclusions of things the lexicon does not know ("No video consultation", "don't add any macros or GST calculations").
    if (p.role === 'exclusion') {
      const ex = readExclusions(text, p, here.filter((c) => c.kind === 'item'));
      found.push(...ex.add);
      ex.replaced.forEach((c) => drop.add(c));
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
  const m = ABILITY_RE.exec(t) ?? CAN_RE.exec(t);
  if (m?.groups) {
    actor = m.groups.actor!;
    actorStart = p.start + (m.groups.lead?.length ?? 0);
    vp = m.groups.vp!;
    negated = /\b(?:not|never)\b|n't|cannot/i.test(m.groups.modal!);
  } else {
    const l = LET_RE.exec(t) ?? WHERE_CAN_RE.exec(t) ?? FOR_TO_RE.exec(t);
    if (!l?.groups) return [];
    actor = l.groups.actor!;
    actorStart = p.start + l.index + l[0].indexOf(actor, l.groups.verb?.length ?? 0);
    vp = l.groups.vp!;
    negated = /\b(?:not|never)\b|n't/i.test(t.slice(0, l.index)) || /not|n't/i.test(l.groups.modal ?? '');
  }
  if (!actor || BAD_ACTOR_RE.test(actor) || !vp.trim()) return [];
  // The action phrase is the tail of the trimmed clause, so its last occurrence is the match itself.
  const vpStart = p.start + t.lastIndexOf(vp);
  const who = actor.charAt(0).toUpperCase() + actor.slice(1);
  const modal = negated ? 'cannot' : 'can';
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

function readResponsibility(p: Preliminary): Candidate[] {
  const t = p.text;
  const m = NAME_OWNER_RE.exec(t) ?? ROLE_OWNER_RE.exec(t) ?? OBJ_FIRST_OWNER_RE.exec(t);
  if (m?.groups) {
    const when = /\b(?:by|before|on|until)\s+\S/.test(t);
    return objectDecisions(m.groups.obj!).map((decision) => ({
      decision, kind: 'statement', label: 'confirmed', facet: 'responsibility', value: t, start: p.start, end: p.end,
      reason: `The request names who supplies this${when ? ' and when' : ''}.`,
    }));
  }
  if (PASSIVE_SUPPLY_RE.test(t)) {
    const named = BY_OWNER_RE.test(t.replace(/\bby\s+(?:\d|the end|end of|(?:mon|tues|wednes|thurs|fri|satur|sun)day|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|next|this|tomorrow|tonight)\w*/gi, ''));
    return objectDecisions(t).map((decision) => ({
      decision, kind: 'statement', label: named ? 'confirmed' : 'unclear', facet: 'responsibility', value: t, start: p.start, end: p.end,
      reason: named ? 'The request names who supplies this.' : 'The request says this will be supplied, but not by whom.',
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

function readConstraint(p: Preliminary): Candidate | null {
  const m = CONSTRAINT_RE.exec(p.text);
  if (!m?.groups) return readLimit(p);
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
function readTasks(text: string, p: Preliminary, lex: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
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
  for (const raw of rows) {
    const r = trimRange(text, raw);
    const row = text.slice(r.start, r.end);
    const verb = new RegExp(`^(?:${TASK_VERBS})\\b`, 'i').exec(row)?.[0] ?? '';
    if (!verb) continue;
    // "Send me a quote", "Email us if you have questions": a message to the builder, not scope.
    if (/^\S+(?:\s+\S+)?\s+(?:me|us)\b/i.test(row) || /\bif you\b/i.test(row)) continue;
    if (PART_VERBS_RE.test(verb)) {
      const objStart = r.start + verb.length;
      const parts = readParts(text, { start: objStart, end: r.end }, lex);
      add.push(...parts.add);
      replaced.push(...parts.replaced);
      continue;
    }
    const inside = lex.filter((c) => c.start < r.end && c.end > r.start);
    if (inside.length && !leftover(text, r.start, r.end, inside).length) continue;
    add.push({
      decision: 'features', kind: 'statement', label: 'confirmed', facet: 'requirement', start: r.start, end: r.end,
      value: row.charAt(0).toUpperCase() + row.slice(1), reason: 'A stated task the work must include.',
    });
  }
  return { add, replaced };
}

/**
 * Splits a listed object into rows. A row the lexicon fully names stays the lexicon value; a row
 * that starts with a lexicon item and says more ("a contact form that emails both of us",
 * "a whatsapp enquiry button") replaces it, so the detail survives.
 */
function readParts(text: string, range: Range, lex: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const add: Candidate[] = [];
  const replaced: Candidate[] = [];
  const obj = text.slice(range.start, range.end);
  const parts: Range[] = [];
  let cursor = 0;
  for (const sp of obj.matchAll(PART_SPLIT_RE)) {
    parts.push({ start: range.start + cursor, end: range.start + sp.index });
    cursor = sp.index + sp[0].length;
  }
  parts.push({ start: range.start + cursor, end: range.start + obj.length });
  for (const raw of parts) {
    const r = trimRange(text, raw);
    if (r.end <= r.start) continue;
    const art = /^(?:a|an|the|some)\s+/i.exec(text.slice(r.start, r.end));
    const start = r.start + (art?.[0].length ?? 0);
    const part = text.slice(start, r.end);
    if (!part || PRONOUN_OBJ_RE.test(part)) continue;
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

function readCommission(text: string, p: Preliminary, lexHere: Candidate[]): Candidate | null {
  const m = COMMISSION_START_RE.exec(p.text) ?? NEED_START_RE.exec(p.text) ?? REQUIRES_RE.exec(p.text);
  if (!m?.groups?.obj) return null;
  const strictArtifact = !COMMISSION_START_RE.test(p.text) && !NEED_START_RE.test(p.text);
  const rawObj = m.groups.obj;
  const objOffset = p.start + p.text.lastIndexOf(rawObj);
  const stop = OBJ_STOP_RE.exec(rawObj);
  let obj = stop ? rawObj.slice(0, stop.index) : rawObj;
  let start = objOffset;
  const article = /^(?:a|an|the|some)\s+/i.exec(obj);
  if (article) { start += article[0].length; obj = obj.slice(article[0].length); }
  const r = trimRange(text, { start, end: start + obj.length });
  obj = text.slice(r.start, r.end);
  if (!obj || PRONOUN_OBJ_RE.test(obj)) return null;
  // A print size inside the object ("an A3 poster") describes the work; it does not replace it.
  if (lexHere.some((c) => c.start < r.end && c.end > r.start && !/^A[0-6]\b/.test(c.value))) return null;
  const head = headOf(obj);
  const value = obj.charAt(0).toUpperCase() + obj.slice(1);
  // "Write the copy for all pages", "Shoot the product photos": the builder supplies text or images.
  if (!ARTIFACTS.has(head) && (CONTENT_NOUN_RE.test(head) || ASSET_NOUN_RE.test(head))) {
    const decision: DecisionKey = CONTENT_NOUN_RE.test(head) ? 'content' : 'assets';
    return {
      decision, kind: 'statement', label: 'confirmed', facet: 'responsibility', value: p.text, start: p.start, end: p.end,
      reason: decision === 'content' ? 'The client asks the builder to write the text.' : 'The client asks the builder to produce the images.',
    };
  }
  if (ARTIFACTS.has(head)) {
    return { decision: 'deliverable', kind: 'item', label: 'confirmed', value, start: r.start, end: r.end, reason: 'The request commissions this piece of work.' };
  }
  if (ABSTRACT.has(head) || strictArtifact) return null;
  return {
    decision: 'features', kind: 'review', label: 'unclear', value: p.text, start: p.start, end: p.end,
    reason: 'A request for something the rules do not recognise. Check what should be delivered.',
  };
}

function readWork(text: string, p: Preliminary, lex: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const h = WORK_HAS_RE.exec(p.text);
  if (h?.groups) {
    const obj = h.groups.obj!;
    const objStart = p.start + p.text.lastIndexOf(obj);
    return readParts(text, { start: objStart, end: objStart + obj.length }, lex);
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
  return { add: [], replaced: [] };
}

const EXCL_STOP_RE = /\s+(?:in this version|for now|at (?:this|the) (?:stage|moment)|this time|right now|now|please|pls|plz|thx|bro|ok|okay|because|since|as|they|it|we|i|needed|required|necessary|wanted|at all|either|in it|on it|thanks?|from (?:the )?scope|nahi|nahin)\b|[,;.(]/i;
const EXCL_FILLER = new Set(['any', 'the', 'a', 'an', 'our', 'my', 'online', 'of', 'kind', 'sort', 'type', 'extra', 'other']);

/**
 * Splits the object of an exclusion into its items. A part the lexicon only half-names
 * ("membership prices" against "membership") replaces the lexicon item, so the exclusion
 * says what the client actually ruled out.
 */
function readExclusions(text: string, p: Preliminary, items: Candidate[]): { add: Candidate[]; replaced: Candidate[] } {
  const add: Candidate[] = [];
  const replaced: Candidate[] = [];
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
  const objStart = o.start;
  const obj = text.slice(o.start, o.end).replace(/\s+(?:is|are|will be)\s*$/i, '');
  const sepRe = /\s*(?:,|\bor\b|\band\b|\bnor\b|\/)\s*/gi;
  const ranges: Range[] = [];
  let cursor = 0;
  for (const m of obj.matchAll(sepRe)) {
    ranges.push({ start: objStart + cursor, end: objStart + m.index });
    cursor = m.index + m[0].length;
  }
  ranges.push({ start: objStart + cursor, end: objStart + obj.length });
  for (const raw of ranges) {
    let r = trimRange(text, raw);
    const lead = /^(?:(?:the|any|a|an|our|my|extra|other)\s+)+/i.exec(text.slice(r.start, r.end));
    if (lead) r = { start: r.start + lead[0].length, end: r.end };
    const part = text.slice(r.start, r.end);
    if (!part || PRONOUN_OBJ_RE.test(part) || part.split(/\s+/).length > 5 || /^\d/.test(part)) continue;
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
  const m = /\b(?:add|include|have|get|offer|do|consider|build|create|make|need|want)\s+(?<obj>(?:a|an|the|some)\s+.+?)\s*$/i.exec(p.text)
    ?? /\b(?:maybe|perhaps|possibly|probably)\s+(?:also\s+)?(?<obj>(?:a|an|some)\s+.+?)\s*$/i.exec(p.text);
  if (!m?.groups) return null;
  let obj = m.groups.obj!.replace(/^(?:a|an|the|some)\s+/i, '');
  const stop = /\s+(?:later|eventually|in (?:the )?future|down the line|after (?:the )?launch|too|as well|if possible|maybe|perhaps|someday)\b|[,;:(]/i.exec(obj);
  if (stop) obj = obj.slice(0, stop.index);
  obj = obj.trim();
  if (!obj || PRONOUN_OBJ_RE.test(obj) || obj.split(/\s+/).length > 6) return null;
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

