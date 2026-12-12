/**
 * Seeded generator and invariant checks for the reply merge, shared by the property test and gates/finals/fuzz-merge.mjs.
 * Pure and deterministic: the same seed always yields the same sequence of merges.
 *
 * Requests come from the sample switcher, the dev halves of the Round 3 sets and the spent unseen sets (never the
 * held-out halves). Replies mix ordinary answers, the dev set-R replies, sentences echoed from the request and
 * hostile text (markup, right-to-left script, zero-width and no-break spaces, emoji, lone CR, long lines), under
 * every numbering and speaker style the parser accepts.
 */
import devL from '../../../gates/finals/sets/dev/set-L.json';
import devR from '../../../gates/finals/sets/dev/set-R.json';
import devA from '../../../gates/finals/sets/dev/set-A.json';
import extraL2 from '../../../gates/finals/sets/extra/set-L2.json';
import unseen1 from '../../../gates/engine-repair/unseen-set-1.json';
import unseen2 from '../../../gates/engine-repair/unseen-set-2.json';
import { analyze } from '../analyze';
import { blankChatNotices } from '../chat-notices';
import { createDraft, editField, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply, docTexts, replyDocId, sentQuestionIds } from '../reply';
import { verifyGrounding } from '../build';
import { SAMPLES } from '../samples';
import type { Conversation, DecisionKey, Draft, EditChoice, Review } from '../types';

export const FUZZ_NOW = new Date('2026-12-10T12:00:00+05:30');

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_REQUESTS = [
  'Hi, I run a small bakery in Pune and need a website to take cake orders. We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which. I have a logo already. I would like an order form and some photos of cakes.',
  'Need an online store for handmade candles, around 40 products, with a cart and checkout. Not sure about payment options or shipping. Budget not final. Would like it before the wedding season.',
  'Our restaurant wants a website with menu, table reservations and online ordering. We also dream of a loyalty app. Launch planned for the new year. Budget not final.',
  'Looking for a portfolio website for my photography work. Gallery pages, an about page and a contact form. I may also want a blog later. Budget is 60k. No blog pls.',
];

const texts = (xs: { text?: string; request?: string }[]) => xs.map((x) => x.text ?? x.request ?? '').filter((t) => t.trim());

/** Every request the fuzz draws from: 4 hand-written, the samples, and the dev and spent sets. */
export const REQUESTS: string[] = [
  ...BASE_REQUESTS,
  ...SAMPLES.map((s) => s.text),
  ...texts(devL), ...texts(devR), ...texts(devA), ...texts(extraL2), ...texts(unseen1), ...texts(unseen2),
];

const LINES = [
  'yes', 'ok sure', 'thanks!', 'Hello', 'haan', 'No', '👍', '', 'whatever you think is best',
  'go with 20 December', 'let\'s go with 15 November, the event is the real deadline', 'need it live by 20 January', 'maybe 5 March, not sure',
  '40k', '1.5L', '₹60,000', 'budget is 2.5 lakh', 'can go up to 70k', 'around 50k maybe',
  'No reviews for now', 'skip the blog', 'we don\'t need cards', 'Blog not in first version',
  'Loyalty app is phase 2', 'online ordering also later', 'mobile app next year', 'maybe a blog later',
  'UPI and cards', 'Payment on delivery is fine', 'CSV export is needed', 'Android and iOS both',
  'Also can you add a WhatsApp order button and a blog for recipes?', 'riders should get a daily earnings summary',
  'we will send the cake photos ourselves next week', 'photos are already edited, will send in a zip',
  'let me check with my partner', 'not sure yet', 'will confirm tomorrow',
  '[10/12/26, 9:41 pm] Meera: need it live by 20 January', '[9:41 pm] Meera: 30k',
  'my number is 9876543210', 'we get 10k visitors a month', 'see attached', '😀', '1.', '2)', 'Q3 yes', '#4 5 March',
  'haan budget 50k tak chalega', 'launch 1st Jan pakka', 'no login needed, customers hate passwords', 'login is a must for members',
  'Phase 1: menu and booking. Phase 2: online orders', 'not now, maybe after launch', 'the blog can wait till next year',
  'deadline is flexible', 'ASAP please', 'by end of this month', 'before Holi', '3 to 5 pages', '5 pages', '10 products only',
  'we use Shopify already', 'hosting is with Hostinger', 'domain is already bought', 'Razorpay is fine', 'no payment gateway',
  'Yes to reviews, no to the newsletter', 'both are fine', 'same as before', 'as discussed on the call', 'ok',
];

/** Text that has broken parsers before: markup, right-to-left script, invisible characters, huge lines. */
const HOSTILE = [
  '<script>alert(1)</script> budget 40k', '<b>No blog</b>', '&lt;img src=x&gt; 20 January', 'مرحبا، الميزانية 40k',
  'שלום, need it by 20 January', '​No reviews​', '40k only', '\t\t2.\t40k', '———', '🙏🙏🙏', '👍🏽 go ahead',
  '“go with 20 December”', '‘skip the blog’', 'x'.repeat(600), 'budget '.repeat(40), '1. 2. 3.', '0. nothing', '99. 40k', '-1. 40k',
  '(2) 40k', 'Q2: 40k', 'Ans 2 - 40k', '>> earlier message quoted', '> need it live by 20 January', '-- \nThanks, Meera',
  'Sent from my iPhone', 'On Tue, 10 Dec 2026 at 9:41 pm, you wrote:', '{"budget": "40k"}', 'NULL', 'undefined', '\\n\\n',
  '12/12/26, 9:41 pm - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
  '12/12/26, 9:50 pm - Asha: <Media omitted>', '[12/12/26, 9:51:02 PM] Asha: \u200eimage omitted',
];

const NUMBERING = [(k: number) => `${k}. `, (k: number) => `${k}) `, (k: number) => `Q${k} `, (k: number) => `#${k} `, (k: number) => `(${k}) `, (k: number) => `${k} - `, (k: number) => `${k}.`];
const SPEAKERS = ['[10/12/26, 9:41 pm] Meera: ', 'Meera: ', 'Rahul (client): ', '> ', '- ', '* '];
const EDITS = ['MY OWN WORDING 123', 'Launch on 1 Feb (agreed on call)', '₹45,000 fixed', 'Home, About, Contact', 'स्वागत है', 'Menu + booking 🍰', ''];

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]!;
}

/** Sentences of a text, for a client echoing part of their own request. */
function sentences(t: string): string[] {
  return t.split(/(?<=[.!?])\s+|\r?\n/).map((s) => s.trim()).filter((s) => s.length > 2);
}

const REPLY_SENTENCES = devR.flatMap((c) => sentences(c.reply));

export function genReply(r: () => number, request = ''): string {
  const n = 1 + Math.floor(r() * 5);
  const x = r();
  const eol = x < 0.7 ? '\n' : x < 0.95 ? '\r\n' : '\r';
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const y = r();
    let line = y < 0.55 ? pick(r, LINES) : y < 0.7 ? pick(r, REPLY_SENTENCES) : y < 0.82 && request ? pick(r, sentences(request).concat([''])) : pick(r, HOSTILE);
    if (r() < 0.35) line = pick(r, NUMBERING)(r() < 0.8 ? i + 1 : 1 + Math.floor(r() * 7)) + line;
    if (r() < 0.1) line = pick(r, SPEAKERS) + line;
    if (r() < 0.08) line = ` \t${line}  `;
    out.push(line);
    if (r() < 0.08) out.push('');
  }
  return out.join(eol);
}

export interface Fault { invariant: string; detail: string }

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

/** Lines of a reply with their offsets, split the way every line ending (LF, CRLF, lone CR) ends a line. */
function lineRanges(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const re = /\r\n|\r|\n/g;
  let from = 0;
  for (const m of text.matchAll(re)) { out.push({ start: from, end: m.index }); from = m.index + m[0].length; }
  out.push({ start: from, end: text.length });
  return out;
}

/** Runs one random sequence of 1-3 merges and returns every invariant that failed. */
export function runSequence(seed: number, limit = 3): { merges: number; faults: Fault[]; repro: string[] } {
  const r = rng(seed);
  const faults: Fault[] = [];
  const repro: string[] = [];
  const request = pick(r, REQUESTS);
  const review0: Review = analyze(request, { now: FUZZ_NOW });
  let draft: Draft = createDraft(review0);
  if (r() < 0.85) draft = recordSentQuestions(draft);
  const keys: DecisionKey[] = draft.fields.map((f) => f.key);
  const edits = r() < 0.6 ? 1 + Math.floor(r() * 2) : 0;
  for (let e = 0; e < edits; e++) draft = editField(draft, pick(r, keys), pick(r, EDITS));
  let conv: Conversation = { request, replies: [] };
  let review = review0;
  const steps = Math.min(limit, 1 + Math.floor(r() * 3));
  let merges = 0;
  for (let s = 0; s < steps; s++) {
    const reply = s > 0 && conv.replies.length > 0 && r() < 0.2 ? conv.replies[0]!.text : genReply(r, request);
    const useClient = r() < 0.3;
    deepFreeze(conv); deepFreeze(review); deepFreeze(draft);
    const snap = JSON.stringify([conv, review, draft]);
    const fail = (invariant: string, detail: string) => { faults.push({ invariant, detail }); repro.push(JSON.stringify({ seed, step: s, request, reply })); };
    let analysis;
    try {
      analysis = analyzeReply(conv, review, draft, reply, { now: FUZZ_NOW });
    } catch (e) { fail('no-throw', String(e)); break; }
    const ids = analysis.changes.map((c) => c.id);
    if (new Set(ids).size !== ids.length) fail('unique-ids', ids.join(','));
    const doc = replyDocId(analysis.replyIndex);
    // Shown, never dropped: every line with a letter or digit is quoted by a change or listed as unmatched. The only
    // exception is a WhatsApp export notice (encryption banner, deleted or media placeholder): the client never wrote it.
    if (analysis.duplicateOf === undefined) {
      const clientText = blankChatNotices(reply);
      const shown = [...analysis.changes.flatMap((c) => c.quotes), ...analysis.unmatched];
      for (const u of analysis.unmatched) {
        if (u.doc !== doc || reply.slice(u.start, u.end) !== u.text) fail('unmatched-exact', JSON.stringify(u));
      }
      for (const ln of lineRanges(reply)) {
        if (!/[\p{L}\p{N}]/u.test(clientText.slice(ln.start, ln.end))) continue;
        if (!shown.some((q) => q.start < ln.end && q.end > ln.start)) fail('clause-covered', JSON.stringify(reply.slice(ln.start, ln.end)));
      }
      const sent = new Set(sentQuestionIds(draft));
      for (const id of analysis.stillOpenQuestionIds) if (!sent.has(id)) fail('still-open-known', id);
    }
    const accept = analysis.changes.filter((c) => c.defaultAccept || r() < 0.3).map((c) => c.id);
    const choices: Record<string, EditChoice> = {};
    for (const c of analysis.changes) if (useClient) choices[c.id] = 'use-client';
    let out;
    try {
      out = applyReply(conv, review, draft, analysis, accept, choices);
    } catch (e) { fail('no-throw', String(e)); break; }
    if (JSON.stringify([conv, review, draft]) !== snap) fail('inputs-unchanged', 'an input was modified');
    const again = applyReply(conv, review, draft, analysis, accept, choices);
    if (JSON.stringify(again) !== JSON.stringify(out)) fail('deterministic', 'two applies differ');
    const g = verifyGrounding(docTexts(out.conversation), out.review.findings, out.review.brief);
    if (!g.ok) fail('grounding', JSON.stringify(g).slice(0, 200));
    for (const f of out.review.findings) {
      if (f.label === 'confirmed' && f.kind !== 'missing' && f.spans.length === 0) fail('confirmed-has-quote', f.id);
      if (f.source === 'ai' && f.label === 'confirmed' && !f.userConfirmed) fail('ai-not-confirmed', f.id);
    }
    for (const c of analysis.changes) {
      for (const q of c.quotes) {
        if (analysis.text.slice(q.start, q.end) !== q.text) fail('quote-exact', c.id);
      }
      if (c.kind === 'unclear' && c.defaultAccept) fail('unclear-not-default', c.id);
    }
    const acceptedChanges = analysis.changes.filter((c) => accept.includes(c.id));
    for (const f of draft.fields) {
      if (!f.edited && !f.answeredInReview && !f.decidedByAi) continue;
      const nf = out.draft.fields.find((x) => x.key === f.key)!;
      const takenOver = acceptedChanges.some((c) => c.decision === f.key && c.kind !== 'unclear' && choices[c.id] === 'use-client');
      if (nf.value !== f.value && !takenOver) fail('edited-field-kept', `${f.key}: ${f.value} -> ${nf.value}`);
    }
    const dup = analyzeReply(out.conversation, out.review, out.draft, reply, { now: FUZZ_NOW });
    if (dup.duplicateOf === undefined && analysis.duplicateOf === undefined && reply.trim()) fail('duplicate-detected', reply);
    const none = applyReply(out.conversation, out.review, out.draft, dup, dup.changes.map((c) => c.id), choices);
    if (dup.duplicateOf !== undefined && (none.conversation !== out.conversation || none.draft !== out.draft || none.review !== out.review)) fail('duplicate-applies-nothing', reply);
    merges++;
    conv = out.conversation; review = out.review; draft = out.draft;
  }
  return { merges, faults, repro };
}
