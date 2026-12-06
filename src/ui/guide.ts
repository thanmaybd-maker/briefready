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
      return ['A website that works well on phones and desktops', 'Recommend the platform that fits the budget', 'The client prefers [platform]'];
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
