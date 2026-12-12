/**
 * Round 3 · Improvement 3 — implied conflicts the rule table cannot see (written 11 Dec 2026).
 *
 * The rules in `src/engine/dependencies.ts` catch a feature and the clause that rules out what it needs when the
 * client uses familiar words. Paraphrases slip past them ("let regulars pull up what they bought last month" +
 * "sign-ups scare our buyers away"). This step asks the on-device models instead:
 *
 *   1. MiniLM (already loaded for routing) shortlists, per rule, the clauses closest to a plain sentence for the
 *      feature ("Customers can see their own past activity on the site") and for the exclusion ("Customers will not
 *      create accounts or log in").
 *   2. DeBERTa-v3 NLI checks each shortlisted clause against its sentence; both sides must be entailed.
 *
 * The result is only ever a candidate for an Unclear tension with both quotes. It never confirms anything, never
 * fires for a rule the rules engine already raised or the request already answers, and is bounded to a few NLI pairs
 * so it stays cheap on a 4 GB phone.
 */
import { DEPENDENCIES, ruleAnswered } from '../engine/dependencies';
import type { ClauseReading, Review, SourceSpan } from '../engine/types';
import type { NeuralDependencyCandidate, NliThreeWay } from './types';

/**
 * Short plain sentences per rule id. `want` sentences must be ENTAILED by the clause asking for the feature; `needs`
 * sentences state the needed capability positively and must be CONTRADICTED by the ruling-out clause. Measured on
 * 11 Dec: the q8 DeBERTa-v3-xsmall model handles short positive statements well and negated hypotheses badly ("There
 * are no customer accounts" scored 0.87 contradiction against "nobody should have to create an account"), so the
 * exclusion side is tested by contradiction of a positive sentence, never by entailment of a negative one.
 */
// Keep these checks deterministic. Sentence similarity cannot compare exact amounts, times,
// permissions or workarounds. Do not spend the phone's inference budget on unvalidated pairs.
const EXACT_DEPENDENCIES = {
  'publish-permission': { want: ['The contractor publishes the pages.'], needs: ['The contractor can publish.'] },
  'live-service': { want: ['The display pulls live information.'], needs: ['The device can reach the service.'] },
  'ad-rights': { want: ['The recording plays in a paid advert.'], needs: ['Advertising use is permitted.'] },
  'local-edits': { want: ['Edits appear on another device.'], needs: ['The changes can leave the browser.'] },
  'visitor-contact': { want: ['Visitors receive individual reminders.'], needs: ['The intended recipients can be identified.'] },
  'asset-deadline': { want: ['The final artwork includes supplied material.'], needs: ['The material is available before delivery.'] },
  'hourly-budget': { want: ['Coverage lasts the entire event.'], needs: ['The budget covers the hours worked.'] },
  'form-capacity': { want: ['One form collects the responses.'], needs: ['The form accepts enough responses.'] },
  'collection-window': { want: ['The report covers the full collection period.'], needs: ['The period finishes before the report is due.'] },
  'inventory-feed': { want: ['Stock counts change as soon as an item sells.'], needs: ['Each sale is reported immediately.'] },
  'draft-transfer': { want: ['Users resume unfinished forms on another device.'], needs: ['The draft can move between devices.'] },
  'repeat-customers': { want: ['The report counts returning customers.'], needs: ['Purchases can be linked to the same customer.'] },
  'automatic-debits': { want: ['Payments are collected automatically each month.'], needs: ['A recurring payment is authorised.'] },
  'offline-booking': { want: ['All counters sell the same seats.'], needs: ['Counters share the current seat inventory.'] },
  'suppression-list': { want: ['Past opt-outs are honoured on future imports.'], needs: ['Previous opt-outs can be identified.'] },
  'nearest-branch': { want: ['The nearest branch is chosen automatically.'], needs: ['The starting location is known.'] },
  'payment-reference': { want: ['Each bank transfer is matched automatically to its invoice.'], needs: ['Payments can be distinguished.'] },
  'attendance-proof': { want: ['Only attendees receive certificates.'], needs: ['There is an attendance record.'] },
  'remote-alerts': { want: ['The system sends an immediate remote alert.'], needs: ['A communication channel is available.'] },
  'private-indexing': { want: ['The public can search the full articles.'], needs: ['The search engine can read the articles.'] },
  'write-access': { want: ['The integration changes a record automatically.'], needs: ['The integration can write to the system.'] },
  'unique-vote': { want: ['Each person votes once.'], needs: ['Repeat votes can be identified.'] },
  'offline-stream': { want: ['A new visitor streams the recording.'], needs: ['The recording can be reached over the network.'] },
  'print-bleed': { want: ['Artwork covers the entire sheet.'], needs: ['Ink can reach the finished edges.'] },
  'footage-deadline': { want: ['The final cut includes the event.'], needs: ['The event happens before delivery.'] },
  'caption-source': { want: ['Speech is captioned live.'], needs: ['Captioners receive audio or a transcript.'] },
  'image-links': { want: ['The artwork contains interactive links.'], needs: ['The file supports link actions.'] },
  'price-allocation': { want: ['Both amounts are mandatory.'], needs: ['The combined costs fit the total budget.'] },
  'measurement-scale': { want: ['The image gives an exact physical dimension.'], needs: ['The image has a known scale.'] },
  'courier-delay': { want: ['The order arrives the same day.'], needs: ['The courier delivers the same day.'] },
  'recording-slot': { want: ['All recordings play in sequence.'], needs: ['The slot is long enough for the recordings.'] },
  'text-layer': { want: ['Readers can select text in the scanned pages.'], needs: ['The archive contains machine-readable text.'] },
  'display-input': { want: ['Visitors type on the display.'], needs: ['The device supports input.'] },
  'unit-budget': { want: ['Every item is made at the quoted rate.'], needs: ['The total budget covers every item at that rate.'] },
};

export const DEPENDENCY_HYPOTHESES: Record<string, { want: string[]; needs: string[] }> = {
  ...EXACT_DEPENDENCIES,
  accounts: { want: ['Customers can look at their previous orders.', 'Customers have a personal page on the site.', 'Customers save their details on the site.'], needs: ['Customers sign up.', 'Customers log in.'] },
  'email-list': { want: ['Subscribers get emails.', 'People sign up for email updates.'], needs: ['The website collects email addresses.'] },
  'booking-calendar': { want: ['Customers book appointments online.', 'Customers choose a time slot on the website.'], needs: ['The website has a booking calendar.'] },
  'self-editing': { want: ['Staff update the website.', 'Staff update the menu.', 'The owner edits the content.'], needs: ['The website has an admin panel.'] },
  'data-storage': { want: ['People upload files on the website.', 'The website stores submitted forms.'], needs: ['The website has a database.'] },
  'third-party-script': { want: ['The website has a live chat.', 'The website shows a Google map.', 'The website embeds videos from YouTube.'], needs: ['The website uses third-party services.'] },
  'analytics-cookies': { want: ['The business tracks website visitors.'], needs: ['The website uses cookies.'] },
  'online-payments': { want: ['Customers pay online.'], needs: ['The website takes payments.'] },
  'second-language': { want: ['The website is in two languages.'], needs: ['The website is in two languages.'] },
  'user-posts': { want: ['Customers post reviews on the website.', 'Visitors write comments.'], needs: ['Someone checks every review before it appears.'] },
  'push-notifications': { want: ['Users get push notifications.'], needs: ['There is a mobile app.'] },
  delivery: { want: ['Orders are delivered to customers.'], needs: ['The business delivers orders.'] },
  'own-domain': { want: ['The business wants email addresses with its own name.'], needs: ['The business buys a domain name.'] },
  'search-visibility': { want: ['The business wants to rank on Google.'], needs: ['The website is public.'] },
  'running-costs': { want: ['Customers get automatic text messages.', 'Customers get WhatsApp reminders.'], needs: ['The business pays a monthly fee.'] },
  'whatsapp-number': { want: ['Visitors can message the business on WhatsApp.'], needs: ['The phone number is shown on the website.'] },
  'map-address': { want: ['The website shows a map with the location.'], needs: ['The address is shown on the website.'] },
  'offline-live': { want: ['The page shows the newest posts automatically.'], needs: ['The site is connected to the internet.'] },
  'heavy-media': { want: ['The page plays a large video.'], needs: ['The site uses a fast internet connection.'] },
  'sync-without-server': { want: ['Users continue their work on another device.'], needs: ['The data is stored on a server.'] },
  'contact-alerts': { want: ['People receive text message alerts.', 'Customers get reminders on their phones.'], needs: ['The website collects phone numbers.', 'The website asks for contact details.'] },
  'shared-state': { want: ['A booking blocks the date for all other visitors.'], needs: ['The bookings are stored on a server.'] },
};

/**
 * Rules the NLI check never runs for. 'map-address': on blind set A2 the model read "a map of the plot locations" +
 * "no address of my office" and "a map image ... our address is public anyway" as conflicts (2 false alarms in 2 clean
 * map cases), while the rules catch the real ones; maps are named in plain words, so the rules suffice.
 * 'contact-alerts' and 'shared-state' (added 11 Dec from the cross-model read-back): on dev set A the model read push
 * notifications in a real app with member logins as alerts with no contact details (a clean-case false alarm), so both
 * stay rules-only until a labelled set shows the NLI adds catches without noise.
 */
export const NLI_RULES_OFF = new Set(['map-address', 'contact-alerts', 'shared-state', ...Object.keys(EXACT_DEPENDENCIES)]);

/** Words a wanted clause must contain before the NLI weighs it for that rule (rules where the model over-reads). */
export const WANT_ANCHORS: Partial<Record<string, RegExp>> = {
  'email-list': /\b(?:newsletters?|mailing\s+list|subscri\w*|sign[\s-]?ups?\s+for|(?:weekly|monthly|regular)\s+(?:updates|offers|mails?|e-?mails?)|offers?\s+(?:by|via|on)\s+e-?mail)/i,
};

/** Lower bound of MiniLM similarity for a clause to be worth an NLI check. */
export const DEPENDENCY_SIM_MIN = 0.25;
/** NLI entailment the wanted clause must reach, and contradiction the ruling-out clause must reach. */
export const DEPENDENCY_ENTAIL_MIN = 0.85;
export const DEPENDENCY_CONTRA_MIN = 0.85;
/** Most NLI pairs spent per review (about 30-60 ms each on a laptop, more on a phone). */
export const DEPENDENCY_MAX_PAIRS = 24;
/** Shortlisted clauses per side per rule. */
const TOP_K = 2;

/** An exclusion is said with a negation or "only"; a clause without one cannot rule anything out. */
const OUT_CUE_RE = /\b(?:no|not|never|without|nobody|none|nothing|only|don['’]?t|do\s+not|won['’]?t|will\s+not|can['’]?t|cannot|shouldn['’]?t|should\s+not|avoid|skip|scare|hate|hates|private|hidden|keep\s+(?:it|our|my|the))\b|n['’]t\b/i;
const MIN_CHARS = 12;

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length && i < b.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const hypCache = new Map<string, Float32Array>();

export interface DependencyNliInputs {
  review: Review;
  cleanSpans: Map<number, SourceSpan>;
  clauseEmbeddings: Map<number, Float32Array>;
  embed: (texts: string[]) => Promise<Float32Array[]>;
  score: (pairs: { premise: string; hypothesis: string }[]) => Promise<NliThreeWay[]>;
  maxPairs?: number;
}

interface Cand { index: number; sim: number }

function overlap(a: SourceSpan, b: SourceSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Implied conflicts found by the on-device models for rules the rules engine did not raise. */
export async function findDependencyConflicts(inp: DependencyNliInputs): Promise<NeuralDependencyCandidate[]> {
  const { review } = inp;
  const text = review.request;
  const clauses: ClauseReading[] = review.clauses ?? [];
  if (!text.trim() || clauses.length < 2) return [];
  const raised = new Set(review.findings.filter((f) => f.kind === 'tension' && f.dependency && !f.dismissed).map((f) => f.dependency!));
  const rules = DEPENDENCIES.filter((r) => DEPENDENCY_HYPOTHESES[r.id] && !NLI_RULES_OFF.has(r.id) && !raised.has(r.id) && !ruleAnswered(r, text));
  if (!rules.length) return [];

  const need = [...new Set(rules.flatMap((r) => [...DEPENDENCY_HYPOTHESES[r.id]!.want, ...DEPENDENCY_HYPOTHESES[r.id]!.needs]))].filter((h) => !hypCache.has(h));
  if (need.length) {
    const vecs = await inp.embed(need);
    need.forEach((h, i) => { if (vecs[i]) hypCache.set(h, vecs[i]!); });
  }

  const wantPool: number[] = [];
  const outPool: number[] = [];
  clauses.forEach((c, i) => {
    const span = inp.cleanSpans.get(i);
    if (!span || span.text.trim().length < MIN_CHARS || !inp.clauseEmbeddings.get(i)) return;
    const phaseCue = review.clauseContexts?.[i]?.phaseCue;
    if (c.role === 'request' && phaseCue !== 'later') wantPool.push(i);
    if (c.role !== 'question' && c.role !== 'tentative' && c.role !== 'context' && OUT_CUE_RE.test(span.text)) outPool.push(i);
  });
  if (!wantPool.length || !outPool.length) return [];

  const shortlist = (pool: number[], hyps: string[]): Cand[] => {
    const hvs = hyps.map((h) => hypCache.get(h)).filter((v): v is Float32Array => Boolean(v));
    if (!hvs.length) return [];
    return pool
      .map((index) => ({ index, sim: Math.max(...hvs.map((hv) => cosine(inp.clauseEmbeddings.get(index)!, hv))) }))
      .filter((c) => c.sim >= DEPENDENCY_SIM_MIN)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, TOP_K);
  };

  const plans = rules
    .map((rule) => {
      const h = DEPENDENCY_HYPOTHESES[rule.id]!;
      // A rule with a want anchor only weighs clauses that name its kind of thing (cross-model read-back, 11 Dec:
      // "download our PDF catalogue or email us via a mailto link" was entailed as a newsletter).
      const anchor = WANT_ANCHORS[rule.id];
      const pool = anchor ? wantPool.filter((i) => anchor.test(inp.cleanSpans.get(i)!.text)) : wantPool;
      const wants = shortlist(pool, h.want);
      const outs = shortlist(outPool, h.needs);
      return { rule, h, wants, outs, prio: (wants[0]?.sim ?? 0) + (outs[0]?.sim ?? 0) };
    })
    .filter((p) => p.wants.length && p.outs.length)
    .sort((a, b) => b.prio - a.prio);

  const maxPairs = inp.maxPairs ?? DEPENDENCY_MAX_PAIRS;
  const pairs: { premise: string; hypothesis: string }[] = [];
  const slots: { plan: number; side: 'want' | 'out'; index: number }[] = [];
  plans.forEach((p, pi) => {
    const add = p.wants.length * p.h.want.length + p.outs.length * p.h.needs.length;
    if (pairs.length + add > maxPairs) return;
    for (const w of p.wants) for (const h of p.h.want) { pairs.push({ premise: inp.cleanSpans.get(w.index)!.text, hypothesis: h }); slots.push({ plan: pi, side: 'want', index: w.index }); }
    for (const o of p.outs) for (const h of p.h.needs) { pairs.push({ premise: inp.cleanSpans.get(o.index)!.text, hypothesis: h }); slots.push({ plan: pi, side: 'out', index: o.index }); }
  });
  if (!pairs.length) return [];
  const scores = await inp.score(pairs);

  // Per plan and clause: the best entailment (wanted side) or contradiction (ruling-out side) over its sentences.
  const best = new Map<number, { wants: Map<number, number>; outs: Map<number, number> }>();
  slots.forEach((s, k) => {
    const sc = scores[k];
    if (!sc) return;
    const b = best.get(s.plan) ?? { wants: new Map<number, number>(), outs: new Map<number, number>() };
    const m = s.side === 'want' ? b.wants : b.outs;
    const v = s.side === 'want' ? sc.entailment : sc.contradiction;
    m.set(s.index, Math.max(m.get(s.index) ?? 0, v));
    best.set(s.plan, b);
  });

  const out: NeuralDependencyCandidate[] = [];
  for (const [pi, b] of best) {
    const plan = plans[pi]!;
    const wants = [...b.wants].filter(([, e]) => e >= DEPENDENCY_ENTAIL_MIN).sort((x, y) => y[1] - x[1]);
    const outs = [...b.outs].filter(([, c]) => c >= DEPENDENCY_CONTRA_MIN).sort((x, y) => y[1] - x[1]);
    let found: NeuralDependencyCandidate | null = null;
    for (const [wi, we] of wants) {
      for (const [oi, oc] of outs) {
        const ws = inp.cleanSpans.get(wi)!;
        const os = inp.cleanSpans.get(oi)!;
        if (wi === oi || overlap(ws, os)) continue;
        found = { rule: plan.rule.id, decision: plan.rule.decision, want: ws, out: os, wantEntailment: we, outContradiction: oc };
        break;
      }
      if (found) break;
    }
    if (found) out.push(found);
  }
  return out;
}
