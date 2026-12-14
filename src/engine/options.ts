/**
 * Quick replies offered to the client under each question ("1A, 2C"), and what each one means when the client
 * picks it. Owner: Claude (engine). The UI shows these plus the freelancer's own reply choices, filters out any
 * that name something the client ruled out, and records the exact list it sent (recordSentQuestions); the reply
 * engine reads a letter against that recorded list (reply.ts, readPicks).
 *
 * A built-in reply must answer the question as asked. The phase question "Is this needed at launch, later, or not
 * at all?" once offered "Just a contact form", because replies were chosen by decision alone (judge pass, 11 Dec).
 * Questions in a known form now get replies for that form; questions with no fitting replies get none, so the
 * client writes their own answer rather than pick a letter that means nothing.
 */
import type { DecisionKey } from './types';

/** What a picked reply does to the brief. */
export type ReplyMeaning =
  | 'answer' // the reply is the answer (a value for the question's decision)
  | 'launch' // the item the question names is needed at launch
  | 'later' // the item moves to a later phase
  | 'not-needed' // the item is ruled out
  | 'keep-out' // yes, the thing the question names stays out of scope
  | 'need-it' // no, the client needs the thing after all
  | 'pending' // the client will send or decide it later
  | 'delegate' // the client leaves it to the freelancer
  | 'unsure' // the client is not sure yet
  | 'no-fixed' // no fixed date or amount yet
  | 'alternatives'; // the reply names alternatives, so it does not settle which

interface QuestionLike {
  decision: DecisionKey | null;
  text: string;
}

export const PHASE_REPLIES = ['Needed at launch', 'Later, after launch', 'Not needed'] as const;

const PHASE_Q_RE = /\bat\s+launch\b[^?]*\blater\b[^?]*\bnot\s+at\s+all\b/i;
const NEEDED_OR_NOT_RE = /\bneeded or not\?/i;
const INCLUDE_OR_DROP_RE = /\bincluded in this release or dropped\?/i;
const CONFIRM_OUT_RE = /\bconfirm\b[^?]*\bout of scope\?/i;
const WHICH_ONE_RE = /\bwhich (?:one should i go with|one is correct|date is the real deadline)\?|how many pages do you need\?/i;
const DATE_CHOICE_RE = /\bwhich\s+(?:launch\s+)?date\b[^?]{0,75}\?/i;
/** Conflicts, two-part questions and questions about who or what: no built-in reply fits them. */
const OPEN_FORM_RE = /\bfirst version\?|\bfinal authority\b|\bwithout a login\b|\bwhen will the text be ready, and is the launch date fixed\?|\bwhich output, file, or artifact\b|\bwhich part of the project\b|\bis that right, and is it needed at launch\?|\bwhat should it include, and do you need it at launch\?|\bproject budget or another figure\?|\bconfirm exactly what you need\b|\b3d model\b/i;

const BY_DECISION: Partial<Record<DecisionKey, readonly string[]>> = {
  deliverable: ['A website', 'A mobile app', 'Both, website first'],
  deadline: ['Within 2–3 weeks of design approval', 'Within 1–2 months', 'No fixed date yet, flexible'],
  pages: ['Home, About, Services, Contact', 'One page with sections', 'Not sure, please recommend'],
  features: ['Just a contact form', 'Contact plus booking or payments', 'Not sure, please recommend'],
  integrations: ['Nothing at launch', 'WhatsApp, maps or a booking tool', 'Online payments'],
  content: ['I will write all the text', 'Please write it for me', 'You draft it, I approve'],
  platform: ['Whatever you recommend', 'WordPress', 'A custom build'],
  hosting: ['I already have hosting and a domain', 'Please set them up for me', 'Not sure'],
  budget: ['I have a fixed budget and will share it', 'Please quote first', 'Flexible for the right result'],
  acceptance: ['I approve it in writing at the end', 'Two rounds of changes, then sign-off', 'I review a preview link'],
  exclusions: ['Nothing else for now', 'I will list what is not included', 'Not sure yet'],
};
/**
 * Style options only when the question asks what a look means. The client's quoted words do not count: "Who will provide
 * the logo?" after quoting "a clean simple logo" still asks for sources (critic audit C10).
 */
const STYLE_ASK = /\blooks?\s+like\b|\b(?:style|feel|vibe|aesthetic)\b/i;
const withoutQuotes = (t: string) => t.replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, ' ');
const SOURCE_ASK = /\b(?:who\s+(?:will|can|is going to)|(?:do|will|can|could)\s+you\s+(?:already\s+)?(?:have|provide|send|supply|share)|where\s+(?:will|do|can))\b[^?!.]{0,120}\b(?:logos?|photos?|images?|brand\s+assets?|style\s+guide)\b/i;
const ASSETS_STYLE = ['Clean and minimal, lots of white space', 'Bold and colourful', 'I will send 2–3 sites I like'];
const ASSETS_SOURCE = ['I will send my logo, photos and colours', 'Please create the logo and photos', 'Use stock images for now'];

/** "You mentioned "10 Jan" and "25 Jan". Which date is the real deadline?": its options are the client's own. */
export function isWhichOneQuestion(text: string): boolean {
  return WHICH_ONE_RE.test(text) || (DATE_CHOICE_RE.test(text) && quotedAlternatives(text).length >= 2);
}

/** A question about one item's place in the scope: at launch, later, or not at all; needed or not; include or drop. */
export function isItemQuestion(text: string): boolean {
  return PHASE_Q_RE.test(text) || NEEDED_OR_NOT_RE.test(text) || INCLUDE_OR_DROP_RE.test(text);
}

/** The client's own alternatives quoted in "You wrote "A" and "B". Which one should I go with?", at most three. */
export function quotedAlternatives(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/["\u201c]([^"\u201d\n]{1,60})["\u201d]/g)) {
    const t = m[1]!.trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out.slice(0, 3);
}

/**
 * Up to three built-in replies in the client's own voice for one question. A question the freelancer added (no
 * decision) and a question in an open form get none: only the freelancer's custom choices fit those.
 */
export function presetReplies(q: QuestionLike): string[] {
  const t = q.text;
  if (PHASE_Q_RE.test(t)) return [...PHASE_REPLIES];
  if (NEEDED_OR_NOT_RE.test(t)) return ['Needed', 'Not needed'];
  if (INCLUDE_OR_DROP_RE.test(t)) return ['Include it in this release', 'Drop it'];
  if (CONFIRM_OUT_RE.test(t)) return ['Yes, leave it out', 'No, I need it', 'Not sure yet'];
  if (isWhichOneQuestion(t)) {
    const alts = quotedAlternatives(t);
    return alts.length >= 2 ? [...alts, q.decision === 'deadline' ? 'Not sure yet' : 'Not sure, please recommend'] : [];
  }
  if (OPEN_FORM_RE.test(t) || !q.decision) return [];
  if (q.decision === 'assets') {
    const ask = withoutQuotes(t);
    return [...(STYLE_ASK.test(ask) && !SOURCE_ASK.test(ask) ? ASSETS_STYLE : ASSETS_SOURCE)];
  }
  return [...(BY_DECISION[q.decision] ?? [])];
}

const norm = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[‐-―]/g, '-').replace(/[“”"'’]/g, '').replace(/\s+/g, ' ').replace(/[\s.!]+$/, '').trim();

const MEANINGS: Record<string, ReplyMeaning> = Object.fromEntries(([
  ['Needed at launch', 'launch'], ['Needed', 'launch'], ['Include it in this release', 'launch'],
  ['Later, after launch', 'later'],
  ['Not needed', 'not-needed'], ['Drop it', 'not-needed'],
  ['Yes, leave it out', 'keep-out'], ['No, I need it', 'need-it'],
  ['Not sure, please recommend', 'delegate'], ['Whatever you recommend', 'delegate'],
  ['Not sure', 'unsure'], ['Not sure yet', 'unsure'],
  ['I will send 2–3 sites I like', 'pending'], ['I have a fixed budget and will share it', 'pending'],
  ['Please quote first', 'pending'], ['I will list what is not included', 'pending'],
  ['No fixed date yet, flexible', 'no-fixed'], ['Flexible for the right result', 'no-fixed'],
  ['WhatsApp, maps or a booking tool', 'alternatives'], ['Contact plus booking or payments', 'alternatives'],
] as [string, ReplyMeaning][]).map(([k, v]) => [norm(k), v]));

/** What a reply means; a reply the freelancer typed, or one of the client's own alternatives, is the answer itself. */
export function replyMeaning(reply: string): ReplyMeaning {
  return MEANINGS[norm(reply)] ?? 'answer';
}

/** The same reply, ignoring case, quotes, dashes, spacing and closing full stops: "later, after launch." equals option B. */
export function sameReply(a: string, b: string): boolean {
  return norm(a) === norm(b) && norm(a).length > 0;
}
