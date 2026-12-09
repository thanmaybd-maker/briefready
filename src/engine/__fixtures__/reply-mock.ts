/**
 * Round 3 UI mock for the reply merge (contract, 10 Dec 2026). Owner: Claude.
 *
 * A real review of a sample request plus a hand-made ReplyAnalysis whose quotes are exact slices of the
 * sample reply, covering the main change kinds. Antigravity builds the reply review screen against this
 * until analyzeReply proposes changes on its own. Do not import it from production code paths.
 */
import { analyze } from '../index';
import { createDraft, recordSentQuestions } from '../draft';
import type { Conversation, DecisionKey, Draft, ReplyAnalysis, ReplyChange, Review, SourceSpan } from '../types';

export const MOCK_REQUEST = [
  'hi! need a website for my bakery Crumbs & Co. 5 pages i think - home, menu, about, gallery, contact.',
  'people should be able to order cakes online and pay by UPI. no blog pls. budget around 40k.',
  'want it live before christmas, maybe 20 dec? our insta bio says launching 15 dec though.',
  'later we might do a mobile app and a loyalty program',
].join(' ');

export const MOCK_REPLY = [
  '1. yes 5 pages is fine',
  '2. go with 20 dec, the insta one was a mistake',
  '3. upi only, no cards',
  'app can wait till next year',
].join('\n');

export interface ReplyMockScenario {
  conversation: Conversation;
  review: Review;
  draft: Draft;
  analysis: ReplyAnalysis;
}

/** Builds the scenario. `now` fixes relative dates so the mock is stable. */
export function mockReplyScenario(now: Date = new Date('2026-12-10T12:00:00+05:30')): ReplyMockScenario {
  const review = analyze(MOCK_REQUEST, { now });
  const draft = recordSentQuestions(createDraft(review));
  const conversation: Conversation = { request: MOCK_REQUEST, replies: [] };

  const quote = (phrase: string): SourceSpan => {
    const start = MOCK_REPLY.indexOf(phrase);
    if (start < 0) throw new Error(`mock phrase not in reply: ${phrase}`);
    return { doc: 'reply-1', start, end: start + phrase.length, text: phrase };
  };
  const before = (key: DecisionKey): ReplyChange['before'] => {
    const status = review.decisions.find((d) => d.key === key);
    const findings = review.findings.filter((f) => status?.findingIds.includes(f.id));
    return {
      value: draft.fields.find((f) => f.key === key)?.value ?? null,
      label: status?.label ?? 'missing',
      findingIds: status?.findingIds ?? [],
      quotes: findings.flatMap((f) => f.spans),
    };
  };
  const questionFor = (key: DecisionKey): string | undefined => draft.questions.find((q) => q.decision === key)?.id;
  const change = (key: DecisionKey, kind: ReplyChange['kind'], phrases: string | string[], after: ReplyChange['after'], reason: string, defaultAccept = true): ReplyChange => {
    const quotes = (Array.isArray(phrases) ? phrases : [phrases]).map(quote);
    const q = quotes[0]!;
    const answers = questionFor(key);
    return {
      id: `${q.doc}:${key}:${q.start}-${q.end}`,
      decision: key,
      kind,
      before: before(key),
      after,
      quotes,
      ...(answers ? { answersQuestionId: answers } : {}),
      reason,
      touchesEditedField: false,
      defaultAccept,
    };
  };

  const changes: ReplyChange[] = [
    change('pages', 'answers', '5 pages is fine', { value: '5 pages', label: 'confirmed' }, 'Answers question 1 about the number of pages.'),
    change('deadline', 'resolves', ['go with 20 dec', 'the insta one was a mistake'], { value: '20 December 2026', label: 'confirmed' }, 'Picks 20 Dec over the 15 Dec date in the Instagram bio.'),
    change('integrations', 'answers', 'upi only', { value: 'UPI payments', label: 'confirmed' }, 'Confirms UPI as the only payment method.'),
    change('exclusions', 'removes', 'no cards', { value: 'Card payments', label: 'confirmed' }, 'The client rules out card payments.'),
    change('features', 'defers', 'app can wait till next year', { value: 'Mobile app', label: 'confirmed', phase: 'later' }, 'Moves the mobile app to Later (phase 2).'),
  ];
  const answered = new Set(changes.map((c) => c.answersQuestionId).filter(Boolean));
  const analysis: ReplyAnalysis = {
    replyIndex: 1,
    text: MOCK_REPLY,
    changes,
    unmatched: [],
    stillOpenQuestionIds: (draft.sentQuestionIds ?? []).filter((id) => !answered.has(id)),
  };
  return { conversation, review, draft, analysis };
}
