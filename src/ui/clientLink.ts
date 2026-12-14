import {
  launchFieldValue,
  META,
  projectScope,
  type DecisionKey,
  type Draft,
  type Review,
} from '../engine';
import type { StoredAppliedReply } from '../utils/storage';
import { clientOptions, sharedAssumptions } from './changes';
import { buildSentSnapshot } from '../engine/draft';

export const CLIENT_HASH_PREFIX = '#client=';
const MAX_HASH_CHARS = 8_000;
const MAX_DECOMPRESSED_BYTES = 32_768;
const MAX_ITEMS_PER_BUCKET = 80;
const MAX_SHARE_QUESTIONS = 30;
const MAX_SHARE_OPTIONS = 8;
const MAX_SHARE_STRING_CHARS = 8_000;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export interface ClientShareQuestion {
  id: string;
  decision: DecisionKey | null;
  text: string;
  options: string[];
  /** Public field context on live links. Legacy snapshots omit it. */
  context?: string;
}

export interface ClientSharePayload {
  v: 1;
  scopeId: string;
  title: string;
  launch: string[];
  later: string[];
  excluded: string[];
  assumptions?: string[];
  questions: ClientShareQuestion[];
}

function cleanLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Use the same ordered choices and scope snapshot as the saved sent message. */
export function computeScopeId(draft: Draft, _review: Review): string {
  return buildSentSnapshot(draft, q => clientOptions(q, draft)).sentScopeId;
}

/** Builds a compact, PII-minimal client confirmation snapshot strictly from confirmed draft + open questions. */
export function buildClientSharePayload(draft: Draft, review: Review): ClientSharePayload {
  // Use the single shared scope projection so Launch, Later, Exclusions and Questions match across every surface.
  const scope = projectScope(draft, review);
  const later = scope.later.map((l) => cleanLine(l.value)).filter(Boolean);
  const excluded = scope.exclusions.map((c) => cleanLine(c.text.replace(/^Not included:\s*/i, ''))).filter(Boolean);

  const snapshot = buildSentSnapshot(draft, q => clientOptions(q, draft));
  const byId = new Map(draft.questions.map(q => [q.id, q]));
  const questions: ClientShareQuestion[] = snapshot.sentQuestions.map(q => ({
    id: q.id,
    decision: byId.get(q.id)?.decision ?? null,
    text: cleanLine(q.text),
    options: snapshot.sentOptions[q.id]!,
  }));
  const assumptions = sharedAssumptions(draft, review);
  const hidePublicEmail = excluded.some((item) => /\bpublic\s+e-?mail\b/i.test(item));
  const disputedLaunchItems = new Set<string>();
  for (const q of questions) {
    for (const m of q.text.matchAll(/["\u201c]([^"\u201d\n]{1,80})["\u201d]/g)) {
      if (m[1]) disputedLaunchItems.add(m[1].trim().toLowerCase());
    }
    if (q.decision && /\b(?:payment|pay\s+online|upi|cards?|gateway)\b/i.test(q.text)) {
      disputedLaunchItems.add('online payments');
      if (/\bupi\b/i.test(q.text)) disputedLaunchItems.add('upi');
    }
  }
  const launch = scope.launch
    .map((c) => cleanLine(c.text))
    .filter((item) => {
      if (!item) return false;
      if (hidePublicEmail && /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(item)) return false;
      if (disputedLaunchItems.has(item.toLowerCase())) return false;
      return true;
    });

  const deliverableField = draft.fields.find((f) => f.key === 'deliverable');
  const editedDeliverable = deliverableField && (deliverableField.edited || deliverableField.answeredInReview || deliverableField.customWording)
    ? cleanLine(launchFieldValue(draft, deliverableField, review))
    : '';
  const title = editedDeliverable ? `Project brief: ${editedDeliverable}` : cleanLine(draft.title || 'Project brief');

  return {
    v: 1,
    scopeId: snapshot.sentScopeId,
    title,
    launch,
    later,
    excluded,
    ...(assumptions.length ? { assumptions } : {}),
    questions,
  };
}

function toBase64UrlBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlBytes(encoded: string): Uint8Array | null {
  try {
    const padLen = (4 - (encoded.length % 4)) % 4;
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    const binary = atob(base64);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function fromBase64Url(encoded: string): string | null {
  const bytes = fromBase64UrlBytes(encoded);
  if (!bytes) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Lightweight deterministic byte-level LZ77 codec so normal client scope links stay well under WhatsApp limits. */
function compressBytes(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  const lits: number[] = [];
  const flushLits = () => {
    let off = 0;
    while (off < lits.length) {
      const n = Math.min(128, lits.length - off);
      out.push(n - 1);
      for (let k = 0; k < n; k++) out.push(lits[off + k]!);
      off += n;
    }
    lits.length = 0;
  };
  let i = 0;
  while (i < input.length) {
    const maxDist = Math.min(2048, i);
    let bestLen = 0;
    let bestDist = 0;
    const maxLen = Math.min(18, input.length - i);
    if (maxLen >= 3) {
      for (let d = 1; d <= maxDist; d++) {
        let len = 0;
        while (len < maxLen && input[i - d + len] === input[i + len]) len++;
        if (len > bestLen) {
          bestLen = len;
          bestDist = d;
          if (bestLen === 18) break;
        }
      }
    }
    if (bestLen >= 3) {
      flushLits();
      const b0 = 0x80 | (((bestLen - 3) & 0x0f) << 3) | (((bestDist - 1) >> 8) & 0x07);
      const b1 = (bestDist - 1) & 0xff;
      out.push(b0, b1);
      i += bestLen;
    } else {
      lits.push(input[i]!);
      i++;
    }
  }
  flushLits();
  return Uint8Array.from(out);
}

function decompressBytes(src: Uint8Array): Uint8Array | null {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    const tag = src[i++]!;
    if ((tag & 0x80) === 0) {
      const litLen = tag + 1;
      if (i + litLen > src.length || out.length + litLen > MAX_DECOMPRESSED_BYTES) return null;
      for (let k = 0; k < litLen; k++) out.push(src[i++]!);
    } else {
      if (i >= src.length) return null;
      const b1 = src[i++]!;
      const matchLen = ((tag >> 3) & 0x0f) + 3;
      const dist = (((tag & 0x07) << 8) | b1) + 1;
      if (dist > out.length || out.length + matchLen > MAX_DECOMPRESSED_BYTES) return null;
      for (let k = 0; k < matchLen; k++) out.push(out[out.length - dist]!);
    }
  }
  return Uint8Array.from(out);
}

type CompactV2Tuple = [
  2,
  string,
  string,
  string[],
  string[],
  string[],
  [string, DecisionKey | null, string, string[]][],
  string[]?,
];

function toCompactTuple(payload: ClientSharePayload): CompactV2Tuple {
  return [
    2,
    payload.scopeId,
    payload.title,
    payload.launch,
    payload.later,
    payload.excluded,
    payload.questions.map((q) => [q.id, q.decision, q.text, q.options]),
    ...(payload.assumptions ? [payload.assumptions] as const : [] as const),
  ];
}

/** Do not produce a link if a complete, decodable snapshot will not fit. */
export function encodeClientShareHash(
  payload: ClientSharePayload,
  maxHashChars: number = MAX_HASH_CHARS,
): string {
  if (!validSnapshot(payload)) return '';
  const bytes = new TextEncoder().encode(JSON.stringify(toCompactTuple(payload)));
  if (bytes.length > MAX_DECOMPRESSED_BYTES) return '';
  const hash = `${CLIENT_HASH_PREFIX}2_${toBase64UrlBytes(compressBytes(bytes))}_2`;
  return hash.length <= Math.min(MAX_HASH_CHARS, maxHashChars) ? hash : '';
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((x) => typeof x === 'string');
}

function isClientQuestion(val: unknown): val is ClientShareQuestion {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.text === 'string' &&
    isStringArray(obj.options)
  );
}

function validSnapshot(payload: ClientSharePayload): boolean {
  if (!/^#[0-9a-f]{4}$/i.test(payload.scopeId)) return false;
  if (!payload.title.trim() || payload.title.length > MAX_SHARE_STRING_CHARS) return false;
  for (const list of [payload.launch, payload.later, payload.excluded, payload.assumptions ?? []]) {
    if (list.length > MAX_ITEMS_PER_BUCKET) return false;
    if (list.some((item) => !item.trim() || item.length > MAX_SHARE_STRING_CHARS)) return false;
  }
  if (payload.questions.length > MAX_SHARE_QUESTIONS) return false;
  const seen = new Set<string>();
  for (const q of payload.questions) {
    if (!q.id.trim() || q.id.length > 120 || /\s/.test(q.id) || Object.hasOwn(Object.prototype, q.id) || seen.has(q.id)) return false;
    if (!q.text.trim() || q.text.length > MAX_SHARE_STRING_CHARS) return false;
    if (q.options.length > MAX_SHARE_OPTIONS || q.options.some((opt) => !opt.trim() || opt.length > MAX_SHARE_STRING_CHARS)) return false;
    if (q.decision !== null && (typeof q.decision !== 'string' || !Object.hasOwn(META, q.decision))) return false;
    seen.add(q.id);
  }
  return true;
}

function decodeV2Tuple(parsed: unknown): ClientSharePayload | null {
  if (!Array.isArray(parsed) || (parsed.length !== 7 && parsed.length !== 8) || parsed[0] !== 2) return null;
  const [, scopeId, title, launch, later, excluded, rawQuestions, assumptions] = parsed;
  if (assumptions !== undefined && !isStringArray(assumptions)) return null;
  if (
    typeof scopeId !== 'string' ||
    typeof title !== 'string' ||
    !isStringArray(launch) ||
    !isStringArray(later) ||
    !isStringArray(excluded) ||
    !Array.isArray(rawQuestions)
  ) {
    return null;
  }
  const questions: ClientShareQuestion[] = [];
  for (const item of rawQuestions) {
    if (!Array.isArray(item) || item.length !== 4) return null;
    const [id, decision, text, options] = item;
    if (
      typeof id !== 'string' ||
      (decision !== null && typeof decision !== 'string') ||
      typeof text !== 'string' ||
      !isStringArray(options)
    ) {
      return null;
    }
    questions.push({ id, decision: decision as DecisionKey | null, text, options });
  }
  return { v: 1, scopeId, title, launch, later, excluded, questions, ...(assumptions ? { assumptions } : {}) };
}

function stripTrailingChatPunctuation(raw: string): string {
  return raw.trim().replace(/[.,;:!?…)\]}>'"]+$/, '');
}

export function decodeClientShareHash(hash: string): ClientSharePayload | null {
  const cleaned = stripTrailingChatPunctuation(hash);
  if (!cleaned || !cleaned.startsWith(CLIENT_HASH_PREFIX) || cleaned.length > MAX_HASH_CHARS) {
    return null;
  }
  const token = cleaned.slice(CLIENT_HASH_PREFIX.length);
  if (token.startsWith('2_') && token.endsWith('_2') && token.length > 4) {
    const compressed = fromBase64UrlBytes(token.slice(2, -2));
    if (!compressed) return null;
    const rawBytes = decompressBytes(compressed);
    if (!rawBytes) return null;
    try {
      const json = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
      const payload = decodeV2Tuple(JSON.parse(json));
      return payload && validSnapshot(payload) ? payload : null;
    } catch {
      return null;
    }
  }
  const json = fromBase64Url(token);
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (
      obj.v !== 1 ||
      typeof obj.scopeId !== 'string' ||
      typeof obj.title !== 'string' ||
      !isStringArray(obj.launch) ||
      !isStringArray(obj.later) ||
      !isStringArray(obj.excluded) ||
      (obj.assumptions !== undefined && !isStringArray(obj.assumptions)) ||
      !Array.isArray(obj.questions) ||
      !obj.questions.every(isClientQuestion)
    ) {
      return null;
    }
    const payload = parsed as ClientSharePayload;
    return validSnapshot(payload) ? payload : null;
  } catch {
    return null;
  }
}

export function readClientShareFromLocation(loc: {
  hash?: string;
  search?: string;
}): { payload: ClientSharePayload | null; invalid: boolean } {
  const hash = (loc.hash ?? '').trim();
  if (hash.startsWith(CLIENT_HASH_PREFIX)) {
    const payload = decodeClientShareHash(hash);
    return { payload, invalid: payload === null };
  }
  try {
    const param = new URLSearchParams(loc.search ?? '').get('client');
    if (param !== null && param.trim().length > 0) {
      const payload = decodeClientShareHash(`${CLIENT_HASH_PREFIX}${stripTrailingChatPunctuation(param)}`);
      return { payload, invalid: payload === null };
    }
  } catch {
    // Ignore malformed search query strings.
  }
  return { payload: null, invalid: false };
}

/**
 * Formats selected answers for the saved question order. Include the scope reference so an old
 * link's numbered answers cannot silently use the next version's options.
 * - Matching a listed option index outputs `<n><LETTER>` (e.g., `1A`, `2B`)
 * - Custom typed client text outputs `<n>. <text>`
 */
export function buildClientReplyText(
  payload: ClientSharePayload,
  answers: Record<string, string>,
  scopeConfirmed = false,
): string {
  const lines: string[] = [];
  payload.questions.forEach((q, idx) => {
    const val = (answers[q.id] ?? '').trim();
    if (!val) return;
    const optIdx = q.options.indexOf(val);
    if (optIdx >= 0 && optIdx < LETTERS.length) {
      lines.push(`${idx + 1}${LETTERS[optIdx]}`);
    } else {
      lines.push(`${idx + 1}. ${cleanLine(val)}`);
    }
  });
  if (lines.length) {
    lines.push(`[Scope ${payload.scopeId}]`);
  } else if (payload.questions.length === 0 && scopeConfirmed) {
    lines.push(`[Scope ${payload.scopeId}]`, 'Scope confirmed.');
  }
  return lines.join('\n');
}

export function buildClientWhatsAppShareText(shareUrl: string, payload: ClientSharePayload): string {
  const ask = payload.questions.length
    ? `answer ${payload.questions.length} open ${payload.questions.length === 1 ? 'question' : 'questions'}`
    : 'confirm the scope';
  return [
    `Hi! Here is your quick scope summary for ${payload.title}.`,
    `Please tap to check Launch vs Phase 2 and ${ask} (no login needed):`,
    shareUrl,
  ].join('\n');
}

/** Polite WhatsApp scope-boundary & Phase-2 pushback message grounded in confirmed Launch / Later / Exclusions. */
export function buildScopePushbackMessage(
  draft: Draft,
  review: Review,
  scopeId: string,
  appliedReplies: StoredAppliedReply[] = [],
): string {
  const scope = projectScope(draft, review);
  const launch = scope.launch.map((c) => cleanLine(c.text));
  const later = scope.later.map((l) => cleanLine(l.value));
  const excluded = scope.exclusions.map((c) => cleanLine(c.text.replace(/^Not included:\s*/i, '')));
  const budgetField = scope.fields.find((f) => f.field.key === 'budget')?.confirmed.trim();
  const replyNote =
    appliedReplies.length > 0 ? ` and ${appliedReplies.length} merged ${appliedReplies.length === 1 ? 'reply' : 'replies'}` : '';

  const lines: string[] = [
    `Happy to add new items anytime! Per our confirmed scope (${scopeId}${replyNote}):`,
  ];
  if (launch.length > 0) {
    lines.push(`• Launch scope${budgetField ? ` (${budgetField})` : ''}: ${launch.join(', ')}`);
  }
  if (later.length > 0) {
    lines.push(`• Parked for Phase 2 (after launch): ${later.join(', ')}`);
  }
  if (excluded.length > 0) {
    lines.push(`• Not included: ${excluded.join(', ')}`);
  }
  lines.push(
    '',
    'How would you like to proceed with any extra request?',
    'A) Keep Launch on track as quoted and park extras in Phase 2 (separate quote)',
    'B) Add it to Launch now and let me share a revised cost and launch date',
  );
  return lines.join('\n');
}
