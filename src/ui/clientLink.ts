import {
  laterEntries,
  scopeOf,
  TO_BE_CONFIRMED,
  type DecisionKey,
  type Draft,
  type Review,
} from '../engine';
import type { StoredAppliedReply } from '../utils/storage';
import { clientOptions, openQuestions } from './changes';

export const CLIENT_HASH_PREFIX = '#client=';
const MAX_HASH_CHARS = 8_000;
const WHATSAPP_SAFE_HASH_CHARS = 1_450;
const MAX_DECOMPRESSED_BYTES = 32_768;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export interface ClientShareQuestion {
  id: string;
  decision: DecisionKey | null;
  text: string;
  options: string[];
}

export interface ClientSharePayload {
  v: 1;
  scopeId: string;
  title: string;
  launch: string[];
  later: string[];
  excluded: string[];
  questions: ClientShareQuestion[];
}

function cleanLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Deterministic 4-hex scope fingerprint over confirmed Launch, Later, and Excluded items. */
export function computeScopeId(draft: Draft, review: Review): string {
  const launch = draft.fields
    .filter((f) => f.value && f.value.trim() && f.value.trim() !== TO_BE_CONFIRMED)
    .map((f) => `${f.key}:${cleanLine(f.value!)}`);
  const later = laterEntries(draft, review).map((l) => `${l.key}:${cleanLine(l.value)}`);
  const excluded = draft.checklist
    .filter((c) => c.kind === 'exclusion' && c.text.trim())
    .map((c) => cleanLine(c.text));
  const raw = JSON.stringify({ launch, later, excluded });
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `#${((hash >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Builds a compact, PII-minimal client confirmation snapshot strictly from confirmed draft + open questions. */
export function buildClientSharePayload(draft: Draft, review: Review): ClientSharePayload {
  const launchItems = draft.checklist
    .filter((c) => !c.open && c.kind !== 'exclusion' && scopeOf(c) === 'launch' && c.text.trim())
    .map((c) => cleanLine(c.text));
  const settledFields = draft.fields
    .filter((f) => f.key !== 'exclusions' && f.value && f.value.trim() && f.value.trim() !== TO_BE_CONFIRMED)
    .map((f) => `${f.title}: ${cleanLine(f.value!)}`);

  const launch = (launchItems.length > 0 ? launchItems : settledFields).slice(0, 12);
  const later = laterEntries(draft, review)
    .map((l) => cleanLine(l.value))
    .slice(0, 10);
  const excluded = draft.checklist
    .filter((c) => c.kind === 'exclusion' && c.text.trim())
    .map((c) => cleanLine(c.text.replace(/^Not included:\s*/i, '')))
    .slice(0, 10);

  const questions: ClientShareQuestion[] = openQuestions(draft).map((q) => ({
    id: q.id,
    decision: q.decision,
    text: cleanLine(q.text),
    options: clientOptions(q, draft),
  }));

  return {
    v: 1,
    scopeId: computeScopeId(draft, review),
    title: cleanLine(draft.title || 'Project brief'),
    launch,
    later,
    excluded,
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
    return new TextDecoder().decode(bytes);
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
  ];
}

function encodeV2Candidate(payload: ClientSharePayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(toCompactTuple(payload)));
  return `${CLIENT_HASH_PREFIX}2_${toBase64UrlBytes(compressBytes(bytes))}_2`;
}

function clipText(text: string, max: number): string {
  const clean = cleanLine(text);
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function encodeClientShareHash(
  payload: ClientSharePayload,
  maxHashChars: number = WHATSAPP_SAFE_HASH_CHARS,
): string {
  const direct = encodeV2Candidate(payload);
  if (direct.length <= maxHashChars) return direct;

  const compactItemCaps = [120, 64, 40];
  for (const itemCap of compactItemCaps) {
    const candidate: ClientSharePayload = {
      ...payload,
      title: clipText(payload.title, 120),
      launch: payload.launch.map((s) => clipText(s, itemCap)),
      later: payload.later.map((s) => clipText(s, itemCap)),
      excluded: payload.excluded.map((s) => clipText(s, itemCap)),
    };
    const encoded = encodeV2Candidate(candidate);
    if (encoded.length <= maxHashChars) return encoded;
  }

  for (const countCap of [6, 4, 2, 0]) {
    const candidate: ClientSharePayload = {
      ...payload,
      title: clipText(payload.title, 96),
      launch: payload.launch.slice(0, countCap).map((s) => clipText(s, 48)),
      later: payload.later.slice(0, countCap).map((s) => clipText(s, 48)),
      excluded: payload.excluded.slice(0, countCap).map((s) => clipText(s, 48)),
    };
    const encoded = encodeV2Candidate(candidate);
    if (encoded.length <= maxHashChars) return encoded;
  }

  const trimmedQuestions: ClientSharePayload = {
    v: 1,
    scopeId: payload.scopeId,
    title: clipText(payload.title, 72),
    launch: [],
    later: [],
    excluded: [],
    questions: payload.questions.map((q) => ({
      ...q,
      text: clipText(q.text, 140),
      options: q.options.slice(0, 6).map((opt) => clipText(opt, 72)),
    })),
  };
  return encodeV2Candidate(trimmedQuestions);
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

function decodeV2Tuple(parsed: unknown): ClientSharePayload | null {
  if (!Array.isArray(parsed) || parsed.length !== 7 || parsed[0] !== 2) return null;
  const [, scopeId, title, launch, later, excluded, rawQuestions] = parsed;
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
  return { v: 1, scopeId, title, launch, later, excluded, questions };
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
      const json = new TextDecoder().decode(rawBytes);
      return decodeV2Tuple(JSON.parse(json));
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
      !Array.isArray(obj.questions) ||
      !obj.questions.every(isClientQuestion)
    ) {
      return null;
    }
    return parsed as ClientSharePayload;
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
 * Formats selected answers cleanly so BriefReady's `analyzeReply` engine resolves every question
 * deterministically with zero unmatched noise lines:
 * - Matching a listed option index outputs `<n><LETTER>` (e.g., `1A`, `2B`)
 * - Custom typed client text outputs `<n>. <text>`
 */
export function buildClientReplyText(
  payload: ClientSharePayload,
  answers: Record<string, string>,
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
  return lines.join('\n');
}

export function buildClientWhatsAppShareText(shareUrl: string, payload: ClientSharePayload): string {
  return [
    `Hi! Here is your quick scope summary for ${payload.title} (Scope ${payload.scopeId}).`,
    `Please tap to check Launch vs Phase 2 and confirm the ${payload.questions.length} open ${payload.questions.length === 1 ? 'question' : 'questions'} (no login needed):`,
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
  const launch = draft.checklist
    .filter((c) => !c.open && c.kind !== 'exclusion' && scopeOf(c) === 'launch' && c.text.trim())
    .map((c) => cleanLine(c.text));
  const later = laterEntries(draft, review).map((l) => cleanLine(l.value));
  const excluded = draft.checklist
    .filter((c) => c.kind === 'exclusion' && c.text.trim())
    .map((c) => cleanLine(c.text.replace(/^Not included:\s*/i, '')));
  const budgetField = draft.fields.find((f) => f.key === 'budget')?.value?.trim();
  const replyNote =
    appliedReplies.length > 0 ? ` and ${appliedReplies.length} merged ${appliedReplies.length === 1 ? 'reply' : 'replies'}` : '';

  const lines: string[] = [
    `Happy to add new items anytime! Per our confirmed scope (${scopeId}${replyNote}):`,
  ];
  if (launch.length > 0) {
    lines.push(`• Launch scope${budgetField ? ` (${budgetField})` : ''}: ${launch.slice(0, 6).join(', ')}`);
  }
  if (later.length > 0) {
    lines.push(`• Parked for Phase 2 (after launch): ${later.slice(0, 5).join(', ')}`);
  }
  if (excluded.length > 0) {
    lines.push(`• Not included: ${excluded.slice(0, 5).join(', ')}`);
  }
  lines.push(
    '',
    'How would you like to proceed with any extra request?',
    'A) Keep Launch on track as quoted and park extras in Phase 2 (separate quote)',
    'B) Add it to Launch now and let me share a revised cost and launch date',
  );
  return lines.join('\n');
}
