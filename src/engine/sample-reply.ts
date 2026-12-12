/**
 * An example client reply, for people who have no client at hand: a judge, a demo, a user test. It is built from the
 * questions that were actually sent and checked line by line against the real reply engine, so every line it keeps
 * merges cleanly: no Unclear change and no unmatched text. Where the built-in options would only stay Unclear
 * ("Please quote first", "No fixed date yet, flexible"), it types a concrete answer instead, and for a "launch, later
 * or not at all" question it picks "Later, after launch" so the example also shows a move to a later phase. It
 * answers at most three questions, so the person also sees questions that stay open.
 */
import { isWhichOneQuestion, PHASE_REPLIES, presetReplies, quotedAlternatives, sameReply } from './options';
import { analyzeReply, sentQuestionIds } from './reply';
import { findDates } from './reply-read';
import type { ChangeKind, Conversation, Draft, DraftQuestion, Review } from './types';

export interface SampleReplyOptions {
  /** Today, for the typed date. Defaults to the current time. */
  now?: Date;
}

const APPLIES: ReadonlySet<ChangeKind> = new Set<ChangeKind>(['answers', 'resolves', 'adds', 'removes', 'changes', 'defers']);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAX_ANSWERS = 3;
/** The typed date is this many days after today: soon enough to be a real launch date. */
const DATE_OFFSET_DAYS = 10;

const LATER = PHASE_REPLIES[1];

function optionsOf(draft: Draft, q: DraftQuestion): string[] {
  return draft.sentOptions?.[q.id] ?? presetReplies(q);
}

function isPhaseQuestion(options: string[]): boolean {
  return PHASE_REPLIES.every((p) => options.some((o) => sameReply(o, p)));
}

function typedAnswer(q: DraftQuestion, now: Date): string | null {
  // "Which date is the real deadline?": the client already named the dates; the example picks one of theirs (C8).
  if (isWhichOneQuestion(q.text)) return null;
  if (q.decision === 'deadline') {
    const d = new Date(now.getTime() + DATE_OFFSET_DAYS * 86_400_000);
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }
  if (q.decision === 'budget') return '50k is our budget';
  return null;
}

/**
 * Lines to try for one question, best first: a typed answer where one fits, then the options. A letter means the option
 * the client saw, so letters are used only when the sent message was recorded with its options; otherwise the option's
 * own words are typed ("2. Later, after launch"), which the reply reader understands without a record (C1).
 */
function candidates(draft: Draft, q: DraftQuestion, n: number, now: Date): string[] {
  if (q.decision === 'deadline') {
    // A rewritten question may have different letter choices, or no recorded letters at all.
    const dates = quotedAlternatives(q.text).filter(text => findDates(text, now).some(date => date.certainDay && !date.isRange));
    if (dates.length >= 2) {
      return dates.map(date => {
        const i = draft.sentOptions?.[q.id]?.findIndex(option => sameReply(option, date)) ?? -1;
        return i >= 0 && i < LETTERS.length ? `${n}${LETTERS[i]}` : `${n}. ${date}`;
      });
    }
  }
  const out: string[] = [];
  const typed = typedAnswer(q, now);
  if (typed) out.push(`${n}. ${typed}`);
  const options = optionsOf(draft, q).slice(0, LETTERS.length);
  const order = options.map((_, i) => i);
  if (isPhaseQuestion(options)) {
    const later = options.findIndex((o) => sameReply(o, LATER));
    order.sort((a, b) => Number(b === later) - Number(a === later));
  }
  const recorded = Boolean(draft.sentOptions?.[q.id]?.length);
  for (const i of order) out.push(recorded ? `${n}${LETTERS[i]}` : `${n}. ${options[i]}`);
  return out;
}

/** Questions in the order the example tries them: the deadline, phase questions, the budget, then the rest. */
function priority(draft: Draft, q: DraftQuestion): number {
  if (q.decision === 'deadline') return 0;
  if (isPhaseQuestion(optionsOf(draft, q))) return 1;
  if (q.decision === 'budget') return 2;
  return 3;
}

export function sampleReply(conv: Conversation, review: Review, draft: Draft, opts: SampleReplyOptions = {}): string | null {
  const now = opts.now ?? new Date();
  const sent = sentQuestionIds(draft)
    .map((id, i) => ({ q: draft.questions.find((x) => x.id === id), n: i + 1 }))
    .filter((s): s is { q: DraftQuestion; n: number } => !!s.q && !!s.q.text.trim());
  if (!sent.length) return null;
  const want = Math.min(MAX_ANSWERS, Math.max(1, sent.length - 1));

  const clean = (text: string, questionId?: string): boolean => {
    const a = analyzeReply(conv, review, draft, text, { now });
    if (!a.changes.length || a.unmatched.length || a.duplicateOf !== undefined) return false;
    if (!a.changes.every((c) => APPLIES.has(c.kind) && c.quotes.length > 0)) return false;
    return questionId === undefined || a.changes.some((c) => c.answersQuestionId === questionId);
  };

  const chosen: { n: number; line: string }[] = [];
  const ordered = [...sent].sort((a, b) => priority(draft, a.q) - priority(draft, b.q) || a.n - b.n);
  for (const { q, n } of ordered) {
    if (chosen.length >= want) break;
    const line = candidates(draft, q, n, now).find((c) => clean(c, q.id));
    if (line) chosen.push({ n, line });
  }
  chosen.sort((a, b) => a.n - b.n);

  // Lines can read differently together than alone; drop from the end until the whole reply still merges cleanly.
  while (chosen.length) {
    const text = chosen.map((c) => c.line).join('\n');
    if (clean(text)) return text;
    chosen.pop();
  }
  return null;
}
