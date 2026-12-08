/**
 * Local help for the guided review: example answers that need no network, and a check that an answer is
 * being saved under the field it actually describes. Everything here is deterministic and offline.
 */
import { analyze, type DecisionKey } from '../engine';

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
      return ['Recommend the platform that fits the budget', 'A website that works well on phones and desktops', 'The client prefers [platform]'];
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

/**
 * The rules' own pick for one open point: a reading of the client's vague word when the question quotes
 * one, otherwise the first usable built-in suggestion, otherwise the field's safe default.
 */
export function ruleAnswer(key: DecisionKey, request: string, question = ''): string {
  const quoted = quotedPhrase(question) ?? '';
  for (const v of VAGUE) {
    if (v.keys.includes(key) && (v.re.test(quoted) || (!quoted && v.re.test(request)))) return v.answer;
  }
  const usable = localSuggestions(key, key === 'features' ? question || request : request, question)
    .find((s) => s.trim() && !PLACEHOLDER_RE.test(s) && !/^(?:to be confirmed|advice needed|ask the client|not sure)\b/i.test(s.trim()));
  return usable ?? DEFAULT_ANSWER[key];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi;
const AMOUNT_RE = /(?:[₹$£€]|\b(?:rs\.?|inr|usd|eur|gbp)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?|cr|crores?|thousand|million|m)?\b/gi;
const HEDGE_RE = /\b(?:around|about|approx\w*|roughly|nearly|circa|or so|ballpark)\b|~/i;
const SERVICES = ['whatsapp', 'google maps', 'instagram', 'facebook', 'mailchimp', 'stripe', 'razorpay', 'paypal', 'calendly', 'zapier', 'hubspot', 'salesforce', 'shopify', 'woocommerce', 'google analytics', 'tawk', 'intercom'];

const dates = (text: string): string[] => [...text.matchAll(DATE_RE)].map((m) => {
  const day = Number(m[1] ?? m[4]);
  const month = MONTHS.indexOf((m[2] ?? m[3])!.slice(0, 3).toLowerCase());
  return `${day}-${month}`;
});

/** Money amounts with a currency mark or a k/lakh/crore suffix, as plain numbers, each with whether it was hedged. */
function amounts(text: string): { value: number; hedged: boolean }[] {
  const out: { value: number; hedged: boolean }[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const hasMark = /^(?:[₹$£€]|rs|inr|usd|eur|gbp)/i.test(m[0]);
    const suffix = (m[2] ?? '').toLowerCase();
    if (!hasMark && !suffix) continue; // a bare number is a count or a year, not money
    const scale = suffix.startsWith('k') || suffix === 'thousand' ? 1e3 : suffix.startsWith('la') ? 1e5 : suffix.startsWith('cr') ? 1e7 : suffix === 'm' || suffix === 'million' ? 1e6 : 1;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 14), m.index ?? 0);
    out.push({ value: Number(m[1]!.replace(/,/g, '')) * scale, hedged: HEDGE_RE.test(before) });
  }
  return out;
}

/**
 * Checks an AI-suggested answer against what the client actually wrote, before it can be chosen. Returns
 * the answer in the brief's voice ("the client's photos", not "your photos"), or null when it invents a
 * date or amount, turns "around 40k" into a fixed figure, adds a service the client never named to the
 * integrations, or contradicts something the client ruled out.
 */
export function fitsClient(suggestion: string, request: string, excluded: string, decision: DecisionKey): string | null {
  const text = suggestion.trim()
    .replace(/\byour\b/gi, "the client's")
    .replace(/\byou\b/gi, 'the client');
  if (!text) return null;
  const req = request.toLowerCase();
  const said = new Set(dates(request));
  if (dates(text).some((d) => !said.has(d))) return null;
  const given = amounts(request);
  for (const a of amounts(text)) {
    const match = given.find((g) => g.value === a.value);
    if (!match) return null;
    if (match.hedged && !HEDGE_RE.test(text)) return null;
  }
  // A named service the client never mentioned is invented, whatever field it was typed for. A platform
  // answer may name the tool to build on: that is the freelancer's proposal, checked with the client.
  if (decision !== 'platform' && SERVICES.some((name) => text.toLowerCase().includes(name) && !req.includes(name))) return null;
  const ex = excluded.toLowerCase();
  if (/\b(?:shop|store|e-?commerce|selling online)\b/.test(ex) && /\b(?:woocommerce|shopify|e-?commerce|online (?:store|shop)|shopping cart|checkout)\b/i.test(text)) return null;
  if (/\bpayments?\b/.test(ex) && /\b(?:payment gateway|razorpay|stripe|paypal|online payments?)\b/i.test(text)) return null;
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
