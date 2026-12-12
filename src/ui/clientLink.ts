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

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string | null {
  try {
    const padLen = (4 - (encoded.length % 4)) % 4;
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function clipText(text: string, max: number): string {
  const clean = cleanLine(text);
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function encodeClientShareHash(payload: ClientSharePayload): string {
  const direct = `${CLIENT_HASH_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
  if (direct.length <= MAX_HASH_CHARS) return direct;

  const compactItemCaps = [120, 64, 40];
  for (const itemCap of compactItemCaps) {
    const candidate: ClientSharePayload = {
      ...payload,
      title: clipText(payload.title, 120),
      launch: payload.launch.map((s) => clipText(s, itemCap)),
      later: payload.later.map((s) => clipText(s, itemCap)),
      excluded: payload.excluded.map((s) => clipText(s, itemCap)),
    };
    const encoded = `${CLIENT_HASH_PREFIX}${toBase64Url(JSON.stringify(candidate))}`;
    if (encoded.length <= MAX_HASH_CHARS) return encoded;
  }

  for (const countCap of [6, 4, 2, 0]) {
    const candidate: ClientSharePayload = {
      ...payload,
      title: clipText(payload.title, 96),
      launch: payload.launch.slice(0, countCap).map((s) => clipText(s, 48)),
      later: payload.later.slice(0, countCap).map((s) => clipText(s, 48)),
      excluded: payload.excluded.slice(0, countCap).map((s) => clipText(s, 48)),
    };
    const encoded = `${CLIENT_HASH_PREFIX}${toBase64Url(JSON.stringify(candidate))}`;
    if (encoded.length <= MAX_HASH_CHARS) return encoded;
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
  return `${CLIENT_HASH_PREFIX}${toBase64Url(JSON.stringify(trimmedQuestions))}`;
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

export function decodeClientShareHash(hash: string): ClientSharePayload | null {
  if (!hash || !hash.startsWith(CLIENT_HASH_PREFIX) || hash.length > MAX_HASH_CHARS) {
    return null;
  }
  const json = fromBase64Url(hash.slice(CLIENT_HASH_PREFIX.length));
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
