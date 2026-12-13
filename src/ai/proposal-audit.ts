import { analyze } from '../engine/analyze';
import { createDraft } from '../engine/draft';
import { ITEM_PATTERNS } from '../engine/lexicon';
import { projectScope } from '../engine/phase';
import type { Draft, Review } from '../engine/types';
import { localClient } from './localClient';
import { validProposalScores, type ProposalPair } from './types';

/** This object stays local. It is never part of a gateway request. */
export interface ProposalContext { review: Review; draft?: Draft }
interface Limit { subject: string; later: boolean }
interface Proposal { text: string; question?: string; decision?: string }

const clean = (s: string) => s.normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
const negative = /\b(?:no|without|exclude[ds]?|omit|skip|avoid|remove|never|not|do not|don['’]t|won['’]t|leave out)\b(?!-frills\b|\s+only\b)/i;
const deferred = /\b(?:later|phase\s*(?:2|two|ii)|v2|after launch|post[- ]launch|next release)\b/i;
const immediate = /\b(?:now|at launch|first (?:version|release)|phase\s*(?:1|one)|v1|immediately|from day one)\b/i;

function scopeLimits(request: string, context?: ProposalContext): Limit[] {
  const current = context?.review.request === request ? context : undefined;
  const review = current?.review ?? analyze(request);
  const draft = current?.draft ?? createDraft(review);
  const limits = new Map<string, Limit>();
  const add = (value: string, later: boolean) => {
    const subject = clean(value).replace(/^(?:no|without|exclude|not included:?)\s+/i, '');
    if (subject && !limits.has(subject.toLowerCase())) limits.set(subject.toLowerCase(), { subject, later });
  };
  if (current?.draft) {
    const scope = projectScope(draft, review);
    for (const c of scope.exclusions) add(c.text, false);
    for (const item of scope.later) add(item.value, true);
  } else {
    for (const f of review.findings) {
      if (f.decision !== 'exclusions' || f.dismissed || f.supersededBy || f.kind === 'missing') continue;
      if (f.label === 'confirmed' || f.userConfirmed) add(f.relation?.subject || f.value, false);
    }
    for (const item of projectScope(draft, review).later) add(item.value, true);
  }
  return [...limits.values()];
}

// Preserve the part before a negative qualifier ("blog without login"). Interpret
// a short answer against its question rather than treating every "yes" as inclusion.
function positiveParts({ text, question, decision }: Proposal): string[] {
  const answer = clean(text);
  const yes = /^(?:yes|yes please|correct|sure)[.!]?$/i.test(answer);
  const no = /^(?:no|no thanks|nope)[.!]?$/i.test(answer);
  if (question && (yes || no)) {
    const ask = clean(question);
    const excluding = negative.test(ask) || /\bout of scope\b/i.test(ask);
    return yes === excluding ? [] : [ask];
  }
  if (question && /^(?:include it|needed|include it in this release)[.!]?$/i.test(answer)) return [clean(question)];
  if (decision === 'exclusions' && !/\b(?:add|include|enable|require|build|allow|use)\b/i.test(answer)) return [];
  return answer.split(/[,;.!?():–—]|(?<=\s)-(?=\s)|\b(?:but|however|instead|plus|if|unless|while|though|although|and\s+(?=(?:add|include|enable|require|build|allow|use|offer|with|no|without|exclude)\b))\b/i)
    .map(s => s.trim())
    .filter(s => !/\b(?:(?:is|are)\s+excluded|out of scope|not (?:needed|required|included))\b/i.test(s))
    .map(s => {
      const m = negative.exec(s);
      if (!m) return s;
      // If a clause starts with "Not just X" / "No custom backend is needed", trim only the negative head
      // when followed by a positive alternative; only truncate suffix when negation trails index > 0.
      return m.index > 0 ? s.slice(0, m.index).trim() : '';
    })
    .filter(Boolean);
}

function mentions(part: string, limit: Limit): boolean {
  // "Sign in" can mean accounts, while newsletter signup does not.
  const subject = limit.subject.toLowerCase();
  for (const pattern of ITEM_PATTERNS) {
    if (pattern.value.toLowerCase() !== subject) continue;
    for (const match of part.matchAll(new RegExp(pattern.re.source, 'gi'))) {
      const before = part.slice(0, match.index);
      const after = part.slice(match.index + match[0].length);
      if (!pattern.accept || pattern.accept({ before, after, match: match[0], sentence: part })) return true;
    }
  }
  const words = (s: string) => ' ' + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  return words(part).includes(words(subject));
}

function inScope(parts: string[], limit: Limit): string[] {
  return parts.filter(part => !limit.later || !deferred.test(part) || immediate.test(part));
}

/** Reuse the same exclusions and phase limits when a local fallback takes over,
 * or when the person has edited the brief since a cloud response was requested. */
export function proposalAllowed(review: Review, draft?: Draft) {
  const limits = scopeLimits(review.request, { review, draft });
  return (proposal: Proposal): boolean => {
    if (!limits.length) return true;
    const parts = positiveParts(proposal);
    return !limits.some(limit => inScope(parts, limit).some(part => mentions(part, limit)));
  };
}

/** Rule matches always veto. A warm verifier can additionally veto paraphrases.
 * Bounded batches share one time budget. On abstention the deterministic checks still apply to every item.
 */
export async function auditCloud<T>(
  items: T[], describe: (item: T) => Proposal, request: string, signal: AbortSignal, context?: ProposalContext,
): Promise<T[]> {
  signal.throwIfAborted();
  if (!items.length) return [];
  const limits = scopeLimits(request, context);
  if (!limits.length) return items;
  const blocked = new Set<number>();
  const jobs: { index: number; pair: ProposalPair }[] = [];
  for (const [index, item] of items.entries()) {
    const proposal = describe(item);
    const parts = positiveParts(proposal);
    for (const limit of limits) {
      const active = inScope(parts, limit);
      if (!active.length) continue;
      if (active.some(part => mentions(part, limit))) {
        blocked.add(index);
        break;
      }
      // A bare platform name is not a feature promise (e.g. WordPress can be used without a blog).
      if (proposal.decision === 'platform' && /^[\w.-]+$/i.test(proposal.text)) continue;
      const premise = 'The project will not include ' + limit.subject + (limit.later ? ' at launch.' : '.');
      const hypothesis = 'At launch the project will include: ' + active.join(', ') + '.';
      if (premise.length <= 320 && hypothesis.length <= 320) jobs.push({ index, pair: { premise, hypothesis } });
    }
  }
  const activeJobs = jobs.filter(j => !blocked.has(j.index));
  if (activeJobs.length) {
    const timeout = AbortSignal.timeout(4000);
    const budget = AbortSignal.any([timeout, signal]);
    for (let start = 0; start < activeJobs.length && !budget.aborted; start += 24) {
      const batch = activeJobs.slice(start, start + 24);
      const scores = await localClient().verifyProposals(batch.map(j => j.pair), budget).catch(() => null);
      signal.throwIfAborted();
      if (!validProposalScores(scores, batch.length)) break;
      scores.forEach(({ contradiction }, i) => {
        if (contradiction >= 0.95) blocked.add(batch[i]!.index);
      });
    }
  }
  return items.filter((_, index) => !blocked.has(index));
}
