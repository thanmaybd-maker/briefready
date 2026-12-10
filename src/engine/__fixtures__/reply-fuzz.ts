/**
 * Seeded generator and invariant checks for the reply merge, shared by the property test and gates/finals/fuzz-merge.mjs.
 * Pure and deterministic: the same seed always yields the same sequence of merges.
 */
import { analyze } from '../analyze';
import { createDraft, editField, recordSentQuestions } from '../draft';
import { analyzeReply, applyReply, docTexts } from '../reply';
import { verifyGrounding } from '../build';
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

const REQUESTS = [
  'Hi, I run a small bakery in Pune and need a website to take cake orders. We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which. I have a logo already. I would like an order form and some photos of cakes.',
  'Need an online store for handmade candles, around 40 products, with a cart and checkout. Not sure about payment options or shipping. Budget not final. Would like it before the wedding season.',
  'Our restaurant wants a website with menu, table reservations and online ordering. We also dream of a loyalty app. Launch planned for the new year. Budget not final.',
  'Looking for a portfolio website for my photography work. Gallery pages, an about page and a contact form. I may also want a blog later. Budget is 60k. No blog pls.',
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
];

export interface Step {
  reply: string;
  acceptAll: boolean;
  useClient: boolean;
}

export function genReply(r: () => number): string {
  const n = 1 + Math.floor(r() * 4);
  const eol = r() < 0.2 ? '\r\n' : '\n';
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const line = LINES[Math.floor(r() * LINES.length)]!;
    out.push(r() < 0.35 ? `${i + 1}. ${line}` : line);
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

/** Runs one random sequence of 1-3 merges and returns every invariant that failed. */
export function runSequence(seed: number, limit = 3): { merges: number; faults: Fault[]; repro: string[] } {
  const r = rng(seed);
  const faults: Fault[] = [];
  const repro: string[] = [];
  const request = REQUESTS[Math.floor(r() * REQUESTS.length)]!;
  const review0: Review = analyze(request, { now: FUZZ_NOW });
  let draft: Draft = recordSentQuestions(createDraft(review0));
  const keys: DecisionKey[] = draft.fields.map((f) => f.key);
  const editedKey = keys[Math.floor(r() * keys.length)]!;
  if (r() < 0.6) draft = editField(draft, editedKey, 'MY OWN WORDING 123');
  let conv: Conversation = { request, replies: [] };
  let review = review0;
  const steps = Math.min(limit, 1 + Math.floor(r() * 3));
  let merges = 0;
  for (let s = 0; s < steps; s++) {
    const reply = s > 0 && conv.replies.length > 0 && r() < 0.2 ? conv.replies[0]!.text : genReply(r);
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
