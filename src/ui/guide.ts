/**
 * Local help for the guided review: example answers that need no network, and a check that an answer is
 * being saved under the field it actually describes. Everything here is deterministic and offline.
 */
import { analyze, classifyMonetaryRole, type DecisionKey } from '../engine';
import { currencyOf } from '../engine/scalar';

/** Matches an unfilled template slot such as "[date]" so it cannot be saved by accident. */
export const PLACEHOLDER_RE = /\[[^\]\n]{1,40}\]/;

const has = (text: string, re: RegExp) => re.test(text);

/**
 * Up to three editable starting points for one decision. They are proposals for the freelancer to pick
 * and edit, never facts about the client: bracketed parts must be filled in before saving.
 */
/** The client's own words quoted in a question: `You wrote "around 40k". …` gives `around 40k`. */
function quotedPhrase(question: string): string | null {
  const m = /["“]([^"”\n]{1,80})["”]/.exec(question);
  return m ? m[1]!.trim() : null;
}

/** True when the phrase holds an amount of money: a currency mark or word, a k/lakh/crore suffix, or 4+ digits. */
const MONEY_RE = /(?:[₹$£€]|\b(?:rs\.?|inr|usd|eur|gbp|rupees?|dollars?|pounds?|euros?)\b)\s*\d|\b\d[\d,.]*\s*(?:k|lakhs?|lacs?|l|cr|crores?|thousand|million|m)\b|\b\d{1,3}(?:,\d{2,3})+\b|\b\d{4,}\b/i;

export function localSuggestions(key: DecisionKey, request: string, question = ''): string[] {
  const t = request.toLowerCase();
  const threeD = has(t, /\b(?:3d|three\.?js|3\.js|webgl|glb|gltf|model)\b|\brotat|\bturn[s]? as\b|\bspin/);
  const photos = has(t, /\bphotos?\b|\bpictures?\b|\bimages?\b/);
  // "no 3D model", "don't have a model", "without a model": the client cannot supply one.
  const noModel = has(t, /\b(?:no|without(?: a| any)?|not? (?:have|got)(?: a| any)?|don['’]?t have(?: a| any)?|haven['’]?t got(?: a| any)?)\s+(?:3d\s+)?(?:model|glb|gltf)s?\b/);
  const booking = has(t, /\b(?:book(?:ing|ings)?|calendar|appointments?|reserv\w*|slots?)\b/);
  switch (key) {
    case 'deliverable':
      return ['A website for [business name]', 'A mobile app for [audience]', 'A simple website first; other formats can follow later'];
    case 'deadline':
      return ['Launch by [date]', 'Flexible: within [number] weeks of approving the design', 'No fixed date yet: agree one once the design is approved'];
    case 'pages':
      return ['Home, About, Services, Contact', 'One page with sections for [topics]', 'Advice needed: recommend the pages a business like this usually has'];
    case 'features':
      return threeD
        ? ['Scroll-driven 3D animation of [object]', 'A static image instead of an animation, to keep the budget low', 'Advice needed: which animation fits the budget and the files available']
        : ['[Feature] that visitors can use, for example a contact form or booking', 'Only the essentials at launch; extras in a second phase', 'Advice needed: recommend the features a site like this usually needs'];
    case 'integrations':
      return booking
        ? ['Only what the booking needs, such as a calendar or booking tool', 'No integrations needed at launch', 'Connect [service], for example payments, booking or email']
        : ['No integrations needed at launch', 'Connect [service], for example payments, booking or email', 'Advice needed: which tools should be connected'];
    case 'content':
      return ['The client writes and sends all text', 'Please quote for copywriting', 'We write first drafts and the client approves them'];
    case 'assets':
      if (threeD && noModel) {
        // The client said there is no model, so the defaults never claim they will supply one.
        return photos
          ? ["Build the 3D model from the client's photos (quoted separately)", 'Please quote for creating the 3D model', "Skip 3D: animate the client's photos instead"]
          : ['Please quote for creating the 3D model', 'Use a ready-made 3D model, bought or licensed', 'Skip 3D: use a still image instead'];
      }
      if (threeD) return ['The client will supply the 3D model (GLB or similar)', 'Please quote for creating the 3D model', photos ? 'Advice needed: are the existing photos enough for the 3D work?' : 'Advice needed: what files are needed for the 3D work?'];
      return [photos ? 'The client supplies the photos; we check they are good enough to use' : 'The client supplies the logo, photos and brand colours', 'Please quote for logo design and photography', 'Use good stock images to start, replaced later'];
    case 'platform':
      return ['Recommend the platform that fits the budget', 'WordPress or Webflow for easy client editing', 'The client prefers [platform]'];
    case 'hosting':
      // A default is a decision the freelancer can act on, not a guess about what the client owns.
      return ['Set up hosting and a domain, unless the client already has them', 'The client already has hosting and a domain', 'Please set up hosting and the domain'];
    case 'budget': {
      // The client already named a figure ("around 40k"): the default keeps it rather than discarding it.
      const said = quotedPhrase(question);
      if (said && MONEY_RE.test(said)) {
        const figure = said.charAt(0).toUpperCase() + said.slice(1);
        return [`${figure}, as the client said. Confirm the exact ceiling before quoting.`, 'Please quote separately for design and development', 'Budget to be agreed after a quote'];
      }
      return ['A fixed budget of [amount]', 'Please quote separately for design and development', 'Budget to be agreed after a quote'];
    }
    case 'acceptance':
      return ['The client approves the final version in writing', 'Two rounds of changes, then sign-off', 'The client reviews a preview link and confirms by email'];
    case 'exclusions':
      return ['Nothing is ruled out yet', 'Not included: [item]', 'Anything not listed in this brief is not included'];
    default:
      return [];
  }
}

export function fieldPresets(key: DecisionKey, request: string, excluded: string, question = ''): string[] {
  const pool: Record<DecisionKey, string[]> = {
    deliverable: [
      'Responsive website for desktop and mobile',
      'Mobile app (iOS and Android)',
      'Simple launch website first; extra formats in phase two',
    ],
    deadline: [
      'Launch within 2–3 weeks of design approval',
      'Launch within 1–2 months of kickoff',
      'No fixed date yet: agree one once the design is approved',
    ],
    pages: [
      'Home, About, Services, Contact',
      'One-page site with clear sections',
      'Home, Portfolio or Products, About, Contact',
    ],
    features: [
      'Contact form and mobile-friendly navigation',
      'Only the essentials at launch; extras in phase two',
      'Searchable catalogue or gallery with inquiry form',
    ],
    integrations: [
      'No integrations needed at launch',
      'Google Maps and WhatsApp inquiry link',
      'Booking calendar or email notification tool',
    ],
    content: [
      'The client writes and sends all text',
      'Freelancer drafts text; client reviews and approves',
      'Copywriting quoted separately',
    ],
    assets: [
      'The client supplies logo, photos and brand colours',
      'Use clean stock images at launch, replaced later',
      'Brand styling and photography quoted separately',
    ],
    platform: [
      'Recommend the simplest platform that fits the budget',
      'WordPress or Webflow for easy client editing',
      'Custom static build for fast load speed',
    ],
    hosting: [
      'Set up hosting and domain under the client’s account',
      'The client already has hosting and a domain',
      'Deploy on managed static hosting (Netlify/Vercel/Cloudflare)',
    ],
    budget: [
      'Budget to be agreed after a written quote',
      'Quote separately for design and development',
      'Keep to core essentials to fit a lean budget',
    ],
    acceptance: [
      'The client approves the final version in writing',
      'Two rounds of revisions, then written sign-off',
      'The client reviews a staging preview link before launch',
    ],
    exclusions: [
      'Anything not listed in this brief is out of scope',
      'No online shop or checkout in phase one',
      'Ongoing maintenance quoted separately after launch',
    ],
  };
  const combined = [...localSuggestions(key, request, question), ...pool[key]];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of combined) {
    const t = raw.trim();
    if (!t || PLACEHOLDER_RE.test(t) || /^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(t) || t.endsWith('?')) continue;
    const checked = fitsClient(t, request, excluded, key);
    if (!checked) continue;
    const norm = checked.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(checked);
    if (out.length >= 3) break;
  }
  return out;
}

/** True when a proposed preset or suggestion names something the client explicitly ruled out. */
export function isContradictingExclusion(text: string, excluded: string, decision: DecisionKey): boolean {
  return decision !== 'exclusions' && contradictsExclusion(text, excluded);
}

/**
 * The client's vague words, read the way an experienced freelancer would, as a default the client can
 * confirm. These rules are the last tier of "Let AI decide": they always answer, with no network.
 */
// A style word describes the look, so its reading only ever answers Visual assets and brand.
const VAGUE: { re: RegExp; keys: DecisionKey[]; answer: string }[] = [
  { re: /\b(?:quick(?:ly)?|asap|urgent(?:ly)?|soon|fast|immediately|right away|at the earliest|yesterday|rush)\b/i, keys: ['deadline'], answer: 'Launch within two to three weeks of design approval; exact date to be confirmed with the client.' },
  { re: /\b(?:modern|clean|minimal(?:ist)?|sleek|simple|contemporary|fresh)\b/i, keys: ['assets'], answer: 'A clean, modern look: plenty of white space, one strong typeface and simple navigation; the client shares two or three sites they like to confirm it.' },
  { re: /\b(?:premium|luxur\w*|elegant|high[- ]end|classy|sophisticated)\b/i, keys: ['assets'], answer: 'A premium, understated look: generous spacing, refined type, a restrained palette and high-quality imagery; to be confirmed with two or three reference sites.' },
  { re: /\b(?:fun|playful|colou?rful|bold|vibrant|quirky)\b/i, keys: ['assets'], answer: 'A bright, playful look with bold colour and friendly type; to be confirmed with two or three reference sites.' },
  { re: /\b(?:professional|corporate|trustworthy|serious)\b/i, keys: ['assets'], answer: 'A professional, trustworthy look: calm colours, clear type and a tidy layout; to be confirmed with two or three reference sites.' },
  { re: /\b(?:cheap|affordable|low[- ]cost|low budget|tight budget|small budget|budget[- ]friendly)\b/i, keys: ['budget'], answer: 'Keep to the essentials to fit a tight budget; a fixed quote follows once the scope is agreed.' },
  { re: /\b(?:big|large|huge|complete|full)\b/i, keys: ['pages'], answer: 'Home, About, Services, Portfolio or Products, Blog and Contact, refined once the client confirms what they offer.' },
  { re: /\b(?:small|basic|starter|one[- ]page|single[- ]page|landing)\b/i, keys: ['pages'], answer: 'A single page with sections for what the client offers, about, and contact.' },
];

/** A default for every field, used only when nothing better fits. Never empty, never a placeholder. */
const DEFAULT_ANSWER: Record<DecisionKey, string> = {
  deliverable: 'A website that works well on phones and desktops.',
  deadline: 'No fixed date yet: agree one once the design is approved.',
  pages: 'Home, About, Services, Contact.',
  features: 'Only the essentials at launch, such as a contact form; extras in a second phase.',
  integrations: 'No integrations needed at launch.',
  content: 'The client writes and sends all text.',
  assets: 'The client supplies the logo, photos and brand colours.',
  platform: 'Recommend the platform that fits the budget.',
  hosting: 'Set up hosting and a domain, unless the client already has them.',
  budget: 'Budget to be agreed after a quote.',
  acceptance: 'The client approves the final version in writing.',
  exclusions: 'Anything not listed in this brief is not included.',
};

/** Neutral fallbacks used only if every other built-in answer mentions something the client ruled out. */
const SAFE_FALLBACK: Record<DecisionKey, string> = {
  deliverable: 'Core deliverable agreed with the client.',
  deadline: 'No fixed date yet: agree one once the design is approved.',
  pages: 'Core pages agreed with the client at kickoff.',
  features: 'Only the essentials agreed at kickoff; extras in a second phase.',
  integrations: 'No third-party integrations at launch.',
  content: 'The client supplies all text before build.',
  assets: 'The client supplies visual assets before build.',
  platform: 'Recommend a simple platform that fits the budget.',
  hosting: 'Set up hosting and a domain, unless the client already has them.',
  budget: 'Budget to be agreed after a quote.',
  acceptance: 'The client approves the final version in writing.',
  exclusions: 'Anything not listed in this brief is not included.',
};

/** Phrases where "small", "fresh", "fast", "quick", "full" are literal domain nouns/modifiers, not vague scope words. */
const NON_VAGUE_MODIFIERS_RE = /\b(?:fast[- ]load(?:ing)?|loads? fast|quick(?:est)?\s+(?:question|chat|call|note|check|look)|small\s+(?:bakery|cafe|business|company|shop|store|firm|team|studio|clinic|restaurant|salon|batch|scale)|fresh\s+(?:flowers?|food|produce|bread|coffee|milk|fruit|vegetables?|fish|meat|ingredients?|bakes?|air|water)|full[- ]time)\b/gi;

/**
 * The rules' own pick for one open point: a reading of the client's vague word when the question quotes
 * one, otherwise the first usable built-in suggestion, otherwise the field's safe default.
 */
export function ruleAnswer(key: DecisionKey, request: string, question = ''): string {
  const quoted = quotedPhrase(question) ?? '';
  const cleanedReq = quoted ? '' : request.replace(NON_VAGUE_MODIFIERS_RE, ' ');
  for (const v of VAGUE) {
    if (v.keys.includes(key) && (v.re.test(quoted) || (!quoted && v.re.test(cleanedReq)))) return v.answer;
  }
  const usable = localSuggestions(key, key === 'features' ? question || request : request, question)
    .find((s) => s.trim() && !PLACEHOLDER_RE.test(s) && !/^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(s.trim()));
  return usable ?? DEFAULT_ANSWER[key];
}

/**
 * The rules' reading of the client's own words for this point, when there is one: a vague word the question
 * quotes (or the request uses) read as a default, or a figure the client named kept as the budget. Such a
 * reading answers the client directly, so "Let AI decide" never trades it for a generic option.
 */
export function ruleReading(key: DecisionKey, request: string, question = ''): string | null {
  const quoted = quotedPhrase(question) ?? '';
  const cleanedReq = quoted ? '' : request.replace(NON_VAGUE_MODIFIERS_RE, ' ');
  for (const v of VAGUE) {
    if (v.keys.includes(key) && (v.re.test(quoted) || (!quoted && v.re.test(cleanedReq)))) return v.answer;
  }
  if (key === 'budget' && quoted && MONEY_RE.test(quoted)) return localSuggestions(key, request, question)[0] ?? null;
  return null;
}

/**
 * Rules fallback checked through `fitsClient`: if the first rule reading mentions something the client
 * ruled out (for example "big" proposing a Blog page when the client wrote "No blog"), try the remaining
 * built-in options and finally a neutral exclusion-free default.
 */
export function safeRuleAnswer(key: DecisionKey, request: string, excluded: string, question = '', allowed?: (answer: string) => boolean): string {
  const candidates = [
    ruleAnswer(key, request, question),
    ...localSuggestions(key, key === 'features' ? question || request : request, question),
    DEFAULT_ANSWER[key],
  ];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed || PLACEHOLDER_RE.test(trimmed) || /^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(trimmed) || trimmed.endsWith('?')) continue;
    const checked = fitsClient(trimmed, request, excluded, key);
    if (checked && (!allowed || allowed(checked))) return checked;
  }
  return SAFE_FALLBACK[key];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:[\s,]+(20\d{2}))?\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?(?:[\s,]+(20\d{2}))?\b|\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b|\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/gi;
const AMOUNT_RE = /(?:([₹$£€])|\b(rs\.?|inr|usd|eur|gbp|rupees?|dollars?|pounds?|euros?)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?|cr|crores?|thousand|million|m)?(?:\s*(inr|usd|eur|gbp|rupees?|dollars?|pounds?|euros?))?\b/gi;
const RESOLUTION_AFTER_RE = /^\s*(?:video|videos|footage|display|displays|screen|screens|monitor|monitors|tv|resolution|camera|cameras|uhd|hdr|streaming?)\b/i;
const MONEY_BEFORE_RE = /\b(?:budget|cost|price|quote|fee|pay(?:ment)?|spend|worth|around|about|approx\w*|up to|under|max)\b/i;
const HEDGE_RE = /\b(?:around|about|approx\w*|roughly|nearly|circa|or so|ballpark)\b|~/i;
const DATE_HANDOFF_LEAD_RE = /\b(?:photos?|images?|pictures?|pics?|logos?|assets?|branding|copy|content|text|wording|footage|videos?|send|supply|provide|share|deliver(?:ing)?\s+(?:the\s+)?(?:photos?|images?|logos?|copy|content|text|files?))\b/i;
const DATE_LAUNCH_LEAD_RE = /\b(?:launch(?:ed|ing)?|go[- ]?live|live|deadline|due|deliver(?:y|ed)?|release|open(?:ing)?|finish(?:ed)?|ready)\b/i;
const SERVICES = ['whatsapp', 'google maps', 'instagram', 'facebook', 'mailchimp', 'stripe', 'razorpay', 'paypal', 'calendly', 'zapier', 'hubspot', 'salesforce', 'shopify', 'woocommerce', 'google analytics', 'tawk', 'intercom'];

/** Known exclusion synonym families so "No online shop" also blocks WooCommerce and "No login" blocks Sign-in. */
const EXCLUSION_FAMILIES: { trigger: RegExp; block: RegExp }[] = [
  { trigger: /\b(?:shop|store|e-?commerce|selling online)\b/i, block: /\b(?:woocommerce|shopify|e-?commerce|online (?:store|shop)|shopping cart|checkout|storefront)\b/gi },
  { trigger: /\bpayments?\b/i, block: /\b(?:payment gateway|razorpay|stripe|paypal|paytm|online payments?|card payments?|upi payments?|checkout)\b/gi },
  { trigger: /\b(?:log ?-?in|accounts?|authentication|sign[- ]?(?:in|up)|members?(?:hip)? (?:area|portal|section))\b/i, block: /\b(?:log ?-?in|sign[- ]?(?:in|up)|(?:user|customer|member)s? accounts?|members?(?:hip)? (?:area|portal|section)|authentication|password)\b/gi },
  { trigger: /\b(?:book(?:ing|ings)?|appointments?|reservations?)\b/i, block: /\b(?:book(?:ing|ings)?|appointments?|reservations?|calendly)\b/gi },
  { trigger: /\bblogs?(?:ging)?\b/i, block: /\bblogs?(?:ging)?\b/gi },
  { trigger: /\b(?:newsletters?|mailing lists?|email (?:sign[- ]?up|subscription|list))\b/i, block: /\b(?:newsletters?|mailing lists?|email (?:sign[- ]?up|subscription|list)|mailchimp)\b/gi },
  { trigger: /\b(?:live chat|chat ?bots?|chat widgets?|whats ?app)\b/i, block: /\b(?:live chat|chat ?bots?|chat widgets?|whats ?app|intercom|tawk)\b/gi },
  { trigger: /\b(?:forums?|community boards?)\b/i, block: /\b(?:forums?|community boards?|discussion boards?)\b/gi },
  { trigger: /\b(?:third[- ]?party|external|outside)\s+(?:scripts?|plugins?|embeds?|widgets?|services?|code|apis?)\b/i, block: /\b(?:google\s+maps?|maps?\s+embed|calendly|intercom|tawk(?:\.to)?|crisp|zendesk|freshchat|tidio|live\s+chat|chat\s?bots?|chat\s+widgets?|re-?captcha|disqus|facebook\s+pixel|google\s+analytics|hotjar|youtube\s+embed|instagram\s+feed)\b/gi },
];

/** Filler/negation words ignored when extracting arbitrary excluded nouns from confirmed exclusions. */
const EXCL_STOP = new Set([
  'no', 'not', 'without', 'skip', 'skipping', 'omit', 'exclude', 'excluded', 'excluding', 'avoid', 'drop', 'forget',
  'leave', 'out', 'off', 'doing', 'need', 'needed', 'want', 'wanted', 'require', 'required', 'necessary', 'included',
  'including', 'adding', 'building', 'making', 'using', 'have', 'having', 'any', 'the', 'and', 'for', 'with', 'from',
  'this', 'that', 'these', 'those', 'our', 'your', 'their', 'all', 'now', 'yet', 'here', 'there', 'online', 'web',
  'site', 'website', 'app', 'page', 'pages', 'section', 'sections', 'feature', 'features', 'system', 'area', 'button',
  'widget', 'form', 'forms', 'facility', 'tool', 'tools', 'support', 'option', 'options', 'stage', 'version', 'launch',
  'phase', 'scope', 'stuff', 'thing', 'things', 'user', 'users', 'customer', 'customers', 'client', 'clients', 'member',
  'members', 'item', 'items', 'new', 'extra', 'other', 'only', 'just', 'please', 'pls', 'bro', 'sir', 'none', 'nothing',
]);

const NEGATED_BEFORE_RE = /\b(?:no|not|without|skip(?:ping)?|exclud(?:e|ing|ed)|omit(?:ting|ted)?|avoid(?:ing)?|rather than|instead of)\b(?:\s+(?:a|an|the|any|adding|using|including|building|having|creating|setting up))?\s*$/i;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasUnnegatedMatch(text: string, re: RegExp): boolean {
  const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  for (const m of text.matchAll(global)) {
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 48), start);
    const clauseBefore = before.slice(Math.max(before.lastIndexOf(','), before.lastIndexOf(';'), before.lastIndexOf('.')) + 1);
    if (!NEGATED_BEFORE_RE.test(clauseBefore)) return true;
  }
  return false;
}

function excludedTerms(excluded: string): string[] {
  const words = excluded.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)?/g) ?? [];
  const terms = new Set<string>();
  for (const w of words) {
    if (EXCL_STOP.has(w)) continue;
    if (w.length < 3 && !/^(?:3d|2d|ai|vr|ar)$/.test(w)) continue;
    const stem = w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
    terms.add(stem);
  }
  return [...terms];
}

export function contradictsExclusion(text: string, excluded: string): boolean {
  const ex = excluded.trim();
  if (!ex) return false;
  for (const fam of EXCLUSION_FAMILIES) {
    if (fam.trigger.test(ex) && hasUnnegatedMatch(text, fam.block)) return true;
  }
  for (const term of excludedTerms(ex)) {
    const base = escapeRe(term);
    const pattern = term.endsWith('y') && term.length > 3
      ? `\\b(?:${base}|${escapeRe(term.slice(0, -1))}ies)\\b`
      : `\\b${base}(?:e?s|ing)?\\b`;
    if (hasUnnegatedMatch(text, new RegExp(pattern, 'gi'))) return true;
  }
  return false;
}

interface DateToken {
  day: number;
  month: number;
  year: string;
  handoffOnly: boolean;
}

const dates = (text: string): DateToken[] => [...text.matchAll(DATE_RE)].map((m) => {
  const idx = m.index ?? 0;
  const lineStart = Math.max(0, text.lastIndexOf('\n', idx) + 1, text.lastIndexOf('.', idx) + 1);
  const lead = text.slice(lineStart, idx);
  const handoffOnly = DATE_HANDOFF_LEAD_RE.test(lead) && !DATE_LAUNCH_LEAD_RE.test(lead);
  if (m[7] && m[8] && m[9]) return { day: Number(m[9]), month: Number(m[8]) - 1, year: m[7], handoffOnly };
  if (m[10] && m[11] && m[12]) return { day: Number(m[10]), month: Number(m[11]) - 1, year: m[12], handoffOnly };
  const day = Number(m[1] ?? m[5]);
  const month = MONTHS.indexOf((m[2] ?? m[4])!.slice(0, 3).toLowerCase());
  const year = m[3] ?? m[6] ?? '';
  return { day, month, year, handoffOnly };
});

/** Money amounts with a currency mark/word or a genuine financial multiplier, each with currency, role and whether it was hedged. */
function amounts(text: string): { value: number; currency: string; nonBudget: boolean; hedged: boolean }[] {
  const out: { value: number; currency: string; nonBudget: boolean; hedged: boolean }[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const hasMark = Boolean(m[1] || m[2] || m[5]);
    const rawNum = m[3]!;
    const suffix = (m[4] ?? '').toLowerCase();
    if (!hasMark && !suffix) continue; // a bare number is a count or a year, not money
    const idx = m.index ?? 0;
    const after = text.slice(idx + m[0].length, idx + m[0].length + 24);
    const before = text.slice(Math.max(0, idx - 24), idx);
    // Reject 4K/8K media resolution tokens and bare metric dimensions ("5m wide") unless money-marked.
    if (!hasMark && suffix === 'k' && (RESOLUTION_AFTER_RE.test(after) || (/^[48]$/i.test(rawNum) && !MONEY_BEFORE_RE.test(before)))) continue;
    if (!hasMark && suffix === 'm' && !MONEY_BEFORE_RE.test(before)) continue;
    const scale = suffix.startsWith('k') || suffix === 'thousand' ? 1e3 : suffix.startsWith('la') || suffix === 'l' ? 1e5 : suffix.startsWith('cr') ? 1e7 : suffix === 'm' || suffix === 'million' ? 1e6 : 1;
    const sentStart = Math.max(0, text.lastIndexOf('\n', idx) + 1, text.lastIndexOf('.', idx) + 1);
    const sentEndRaw = text.slice(idx + m[0].length).search(/[.\n]/);
    const sentText = text.slice(sentStart, sentEndRaw < 0 ? text.length : idx + m[0].length + sentEndRaw);
    const role = classifyMonetaryRole(sentText, m[0], after);
    const nonBudget = role === 'turnover' || role === 'installment' || role === 'operating_cost' || role === 'other_price';
    const hedged = HEDGE_RE.test(before.slice(-14)) || /\b(?:or\s+so|approx(?:\.|imately)?|roughly)\b|-ish\b/i.test(after.slice(0, 20));
    out.push({ value: Number(rawNum.replace(/,/g, '')) * scale, currency: currencyOf(m[0]), nonBudget, hedged });
  }
  return out;
}

/**
 * Checks an AI-suggested answer against what the client actually wrote, before it can be chosen. Returns
 * the answer in the brief's voice ("the client's photos", not "your photos"), or null when it invents a
 * date or amount, changes currency or year, promotes turnover/handoffs to budget/deadline, or
 * contradicts something the client ruled out.
 */
export function fitsClient(suggestion: string, request: string, excluded: string, decision: DecisionKey): string | null {
  const text = suggestion.trim()
    .replace(/\byour\b/gi, "the client's")
    .replace(/\byou\b(?!\s+(?:(?:will|'ll|’ll|should|must|can|could|need\s+to)\s+)?(?:draft|build|design|develop|create|code|implement|deliver|handle|host|deploy|configure|set\s+up|maintain|update|integrate|migrate)\b)/gi, 'the client');
  if (!text) return null;
  const req = request.toLowerCase();
  const saidDates = dates(request);
  for (const d of dates(text)) {
    const match = saidDates.find((s) =>
      s.day === d.day && s.month === d.month
      && (!d.year || s.year === d.year)
      && (decision !== 'deadline' || !s.handoffOnly));
    if (!match) return null;
  }
  const given = amounts(request);
  for (const a of amounts(text)) {
    const match = given.find((g) =>
      g.value === a.value
      && (!a.currency || !g.currency || g.currency === a.currency)
      && (decision !== 'budget' || !g.nonBudget));
    if (!match) return null;
    if (match.hedged && !HEDGE_RE.test(text)) return null;
  }
  // A third-party SaaS/integration service the client never mentioned is invented on any field.
  if (SERVICES.some((name) => text.toLowerCase().includes(name) && !req.includes(name))) return null;
  if (decision !== 'exclusions' && contradictsExclusion(text, excluded)) return null;
  return text;
}

/** Words that show an answer is about the field it was typed for. */
const TOPIC: Partial<Record<DecisionKey, RegExp>> = {
  deliverable: /\b(?:website|web ?site|app|store|site|landing page)\b/i,
  deadline: /\b(?:deadline|date|launch\w*|go(?:es)? live|deliver(?:y|ed)?|due|weeks?|months?)\b/i,
  budget: /\b(?:budget|cost|price|quote|fee|rates?)\b|[₹$£€]/i,
  pages: /\b(?:pages?|screens?)\b/i,
  content: /\b(?:text|copy|content|wording|writes?|written|copywriting)\b/i,
  assets: /\b(?:logo|photos?|images?|pictures?|brand\w*|colou?rs?|models?|files?|assets?)\b/i,
  hosting: /\b(?:host(?:ing)?|domain|server)\b/i,
  platform: /\b(?:platform|wordpress|webflow|wix|squarespace|shopify|custom code|framework)\b/i,
  integrations: /\b(?:integrat\w*|connect\w*|api|plugins?|whatsapp|payments?|maps?)\b/i,
  acceptance: /\b(?:sign[- ]?off|signs? off|approv\w*|accept\w*|revisions?|rounds?)\b/i,
  exclusions: /\b(?:not included|exclud\w*|out of scope|no|without|skip)\b/i,
};

const INTERACTION_RE = /\b(?:animat\w*|scroll\w*|rotat\w*|spin\w*|three\.?js|3\.js|webgl|parallax|hover effect|interactive|3d (?:animation|viewer|scene))\b/i;

/**
 * Says where an answer belongs when it clearly describes a different field than the one selected.
 * "Create a 3.js animation of a rotating print block" under Visual assets is a feature, not an asset.
 * Returns null when the answer fits the selected field or the reading is not clear.
 */
export function betterHomeFor(answer: string, target: DecisionKey): DecisionKey | null {
  const text = answer.trim();
  if (text.length < 6) return null;
  if (target !== 'features' && INTERACTION_RE.test(text) && !/\b(?:model|file|photo|image|texture)s? (?:will be |are )?(?:supplied|provided|sent)\b/i.test(text)) {
    return 'features';
  }
  // An animation or 3D answer already filed under Core features is where it belongs.
  if (target === 'features' && INTERACTION_RE.test(text)) return null;
  // An answer that names its own field's topic stays: "Agree the print deadline once the design is
  // approved" is about the deadline, even though "approved" also reads as sign-off.
  if (TOPIC[target]?.test(text)) return null;
  let found: DecisionKey[] = [];
  try {
    found = [...new Set(analyze(text).findings.filter((f) => f.label === 'confirmed' && f.kind === 'item').map((f) => f.decision))];
  } catch {
    return null;
  }
  if (!found.length || found.includes(target)) return null;
  // Only redirect when the reading is unambiguous: exactly one field, and not the generic deliverable.
  return found.length === 1 && found[0] !== 'deliverable' ? found[0]! : null;
}
