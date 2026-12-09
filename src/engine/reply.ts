/**
 * Round 3 · Improvement 1 — merging a client's reply into the brief (contract frozen 10 Dec 2026).
 *
 * Owner: Claude (src/engine/**). The UI builds against these signatures.
 *
 *   analyzeReply  reads a pasted reply and proposes changes, each quoting the reply exactly.
 *   applyReply    applies only the changes the person accepted and keeps their manual edits.
 *
 * Contract stage: analyzeReply already detects a second paste of the same reply and lists every reply
 * line as unmatched (so nothing is ever hidden), but it proposes no changes yet; applyReply records the
 * reply in the conversation and changes nothing else. The matching and applying logic replaces these
 * bodies without changing the signatures.
 */
import type { Conversation, DocText, Draft, EditChoice, ReplyAnalysis, ReplyDoc, Review, SourceSpan } from './types';

/** The span document id for reply number `index` (1-based). */
export function replyDocId(index: number): `reply-${number}` {
  return `reply-${index}`;
}

/** Text compared for a repeated paste: case, surrounding space and runs of whitespace are ignored. */
function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** True when two replies are the same text apart from case and whitespace. */
export function sameReplyText(a: string, b: string): boolean {
  const na = normalise(a);
  return na.length > 0 && na === normalise(b);
}

/** Every message's text keyed by span document id, for grounding quotes from any message. */
export function docTexts(conv: Conversation): DocText {
  const out: DocText = { request: conv.request };
  for (const r of conv.replies) out[replyDocId(r.index)] = r.text;
  return out;
}

/** Each non-empty line of the reply as an exact span, trimmed of surrounding spaces. */
function lineSpans(text: string, index: number): SourceSpan[] {
  const doc = replyDocId(index);
  const spans: SourceSpan[] = [];
  const re = /[^\r\n]+/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (!body) continue;
    const start = m.index + lead;
    spans.push({ doc, start, end: start + body.length, text: body });
  }
  return spans;
}

/** Ids of the questions as last sent; falls back to the included questions in draft order. */
export function sentQuestionIds(draft: Draft): string[] {
  return draft.sentQuestionIds ?? draft.questions.filter((q) => q.included && q.text.trim()).map((q) => q.id);
}

/**
 * Reads a reply against the current conversation, review and draft, and proposes changes.
 * Nothing is applied here.
 */
export function analyzeReply(conv: Conversation, _review: Review, draft: Draft, replyText: string): ReplyAnalysis {
  const duplicate = conv.replies.find((r) => sameReplyText(r.text, replyText));
  if (duplicate) {
    return { replyIndex: duplicate.index, text: replyText, changes: [], unmatched: [], duplicateOf: duplicate.index, stillOpenQuestionIds: [] };
  }
  const replyIndex = conv.replies.length + 1;
  return {
    replyIndex,
    text: replyText,
    changes: [],
    unmatched: lineSpans(replyText, replyIndex),
    stillOpenQuestionIds: sentQuestionIds(draft),
  };
}

/**
 * Applies the accepted changes (by id) and returns the new conversation, review and draft.
 * A duplicate reply changes nothing. Changes that touch a field the person edited follow `choices`
 * (default 'keep-mine'). The caller keeps the previous triple for Undo.
 */
export function applyReply(
  conv: Conversation,
  review: Review,
  draft: Draft,
  analysis: ReplyAnalysis,
  _accepted: string[],
  _choices: Record<string, EditChoice> = {},
): { conversation: Conversation; review: Review; draft: Draft } {
  if (analysis.duplicateOf !== undefined || !analysis.text.trim()) return { conversation: conv, review, draft };
  const reply: ReplyDoc = { index: analysis.replyIndex, text: analysis.text };
  const conversation: Conversation = { ...conv, replies: [...conv.replies, reply] };
  return { conversation, review: { ...review, replies: conversation.replies }, draft };
}
