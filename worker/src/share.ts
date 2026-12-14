import { META } from '../../src/engine/lexicon';
import type { DecisionKey } from '../../src/engine/types';

export const SHARE_BYTES = 96 * 1024;
export const RETENTION = 14 * 24 * 60 * 60 * 1000;
export const TOKEN_PATTERN = /^[a-f0-9]{48}$/;

export interface Owner {
  id: string;
  ownerKey: string;
  clientKey: string;
  version: number;
  expiresAt: number;
}

export interface LiveAnswer {
  questionId: string;
  text: string;
  kind: 'choice' | 'text';
}

export interface LiveReply {
  id: string;
  seq: number;
  version: number;
  answers: LiveAnswer[];
  note?: string;
  approved?: boolean;
}

export type Submission = Omit<LiveReply, 'seq'>;
export type Receipt = Pick<LiveReply, 'id' | 'seq' | 'version'>;
export type Input = Record<string, unknown>;
export interface ShareStore {
  get<T>(key: string): T | undefined;
  put(key: string, value: unknown): void;
}
export interface Result {
  status: number;
  body: unknown;
  cleanup?: 'delete' | number;
}

export function token(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
}

function object(value: unknown): value is Input {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function line(value: unknown, max = 8000): value is string {
  return typeof value === 'string' && value.length <= max && !!value.trim();
}
function lines(value: unknown, max = 80): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(x => line(x));
}

// Project at both boundaries. A caller accidentally passing a draft, history or private
// per-question fields must never send those details to storage or the client.
export function publishedOnly(value: unknown) {
  if (!object(value)) return null;
  const { v, scopeId, title, launch, later, excluded, questions, assumptions } = value;
  if (assumptions !== undefined && !lines(assumptions)) return null;
  if (v !== 1 || !line(scopeId, 32) || !line(title) || !lines(launch) || !lines(later) ||
      !lines(excluded) || !Array.isArray(questions) || questions.length > 30) return null;
  const clean = [];
  const ids = new Set<string>();
  for (const question of questions) {
    if (!object(question)) return null;
    const { id, decision, text, options, context } = question;
    if (!line(id, 120) || ids.has(id) || /\s/.test(id) || Object.hasOwn(Object.prototype, id) ||
        !(decision === null || (typeof decision === 'string' && Object.hasOwn(META, decision))) ||
        !line(text) || !lines(options, 8) || new Set(options).size !== options.length ||
        (context !== undefined && (typeof context !== 'string' || context.length > 8000))) return null;
    ids.add(id);
    clean.push({ id, decision: decision as DecisionKey | null, text, options, ...(context !== undefined ? { context } : {}) });
  }
  return { v: 1 as const, scopeId, title, launch, later, excluded, ...(assumptions ? { assumptions } : {}), questions: clean };
}
type Payload = NonNullable<ReturnType<typeof publishedOnly>>;

function submission(raw: unknown): Submission | null {
  if (!object(raw)) return null;
  const { id, version, note, approved } = raw;
  if (!line(id, 64) || !/^[a-zA-Z0-9_-]{16,64}$/.test(id) || typeof version !== 'number' ||
      !Number.isSafeInteger(version) || version < 1 || !Array.isArray(raw.answers) || raw.answers.length > 30 ||
      (note !== undefined && !line(note)) || (approved !== undefined && typeof approved !== 'boolean')) return null;
  const answers: LiveAnswer[] = [];
  const ids = new Set<string>();
  for (const answer of raw.answers) {
    if (!object(answer)) return null;
    const { questionId, text, kind } = answer;
    if (!line(questionId, 120) || !line(text) || (kind !== 'choice' && kind !== 'text') || ids.has(questionId)) return null;
    ids.add(questionId);
    answers.push({ questionId, text, kind });
  }
  if (!answers.length && !note && !approved) return null;
  return { id, version, answers, ...(note ? { note } : {}), ...(approved ? { approved } : {}) };
}

export function parseShareRequest(input: unknown): (Input & { id: string }) | null {
  if (!object(input)) return null;
  if (input.action === 'create') return { action: 'create', id: token(), payload: input.payload };
  if (!['publish', 'read', 'submit', 'revoke', 'replies'].includes(String(input.action)) ||
      typeof input.id !== 'string' || !TOKEN_PATTERN.test(input.id)) return null;
  return { ...input, id: input.id };
}

export function failure(status: number, error: string): Result {
  return { status, body: { error } };
}
export const badRequest = () => failure(400, 'Check the questions and answers and try again.');
const forbidden = () => failure(403, 'This link does not grant that permission.');
const ok = (body: unknown): Result => ({ status: 200, body });
interface Head extends Owner { last: number }

function ownerOf(head: Head): Owner {
  const { id, ownerKey, clientKey, version, expiresAt } = head;
  return { id, ownerKey, clientKey, version, expiresAt };
}

/** Called in a single storage transaction for one link. Never await between version check and commit. */
export function transact(store: ShareStore, command: Input & { id: string }, now = Date.now()): Result {
  const head = store.get<Head>('head');
  const { action, id, key } = command;
  if (action === 'create') {
    const payload = publishedOnly(command.payload);
    if (head || !payload) return badRequest();
    const owner: Owner = { id, ownerKey: token(), clientKey: token(), version: 1, expiresAt: now + RETENTION };
    store.put('v1', payload);
    store.put('head', { ...owner, last: 0 });
    return { ...ok(owner), cleanup: owner.expiresAt };
  }
  if (!head || now >= head.expiresAt) {
    return { ...failure(410, 'This link expired or sharing stopped.'), cleanup: 'delete' };
  }
  const { expiresAt, version, last } = head;
  if (id !== head.id || key !== (action === 'read' || action === 'submit' ? head.clientKey : head.ownerKey)) {
    return forbidden();
  }
  if (action === 'revoke') return { ...ok({ revoked: true }), cleanup: 'delete' };
  if (action === 'replies') {
    const after = command.after;
    if (typeof after !== 'number' || !Number.isSafeInteger(after) || after < 0) return badRequest();
    const replies: LiveReply[] = [];
    for (let i = after + 1; i <= Math.min(last, after + 20); i++) {
      const reply = store.get<LiveReply>('r' + i);
      if (!reply) throw new Error('Missing reply.');
      replies.push(reply);
    }
    return ok({ replies, more: last > after + replies.length });
  }
  if (action === 'read' && command.version === version) return ok({ version, expiresAt });
  const current = store.get<Payload>('v' + version);
  if (!current) throw new Error('Missing publication.');
  const published = { version, expiresAt, payload: current };
  if (action === 'read') return ok(published);
  if (action === 'publish') {
    const payload = publishedOnly(command.payload);
    if (!payload) return badRequest();
    if (command.version !== version) {
      // A successful publish with a lost response is safe to retry against the same base.
      if (command.version === version - 1 && JSON.stringify(payload) === JSON.stringify(current)) return ok(ownerOf(head));
      return failure(409, 'A newer version is already shared. Reopen the saved brief to check it.');
    }
    const next = { ...head, version: version + 1, expiresAt: now + RETENTION };
    store.put('v' + next.version, payload);
    store.put('head', next);
    return { ...ok(ownerOf(next)), cleanup: next.expiresAt };
  }
  if (action !== 'submit') return badRequest();
  const reply = submission(command.reply);
  if (!reply) return badRequest();
  const receiptKey = 'receipt:' + reply.id;
  const previous = store.get<number>(receiptKey);
  // A reply accepted before a publication remains accepted even when its receipt was lost.
  if (previous !== undefined) {
    const saved = store.get<LiveReply>('r' + previous);
    if (!saved || JSON.stringify(saved) !== JSON.stringify({ ...reply, seq: previous })) {
      return failure(422, 'This submission ID was already used for different answers.');
    }
    return ok({ id: reply.id, seq: previous, version: reply.version });
  }
  if (reply.version !== version) return { status: 409, body: { published } };
  for (const answer of reply.answers) {
    const question = current.questions.find(q => q.id === answer.questionId);
    if (!question || (answer.kind === 'choice' && !question.options.includes(answer.text))) return badRequest();
  }
  if (reply.approved && current.questions.length) return badRequest();
  const seq = last + 1;
  store.put('r' + seq, { ...reply, seq });
  store.put(receiptKey, seq);
  store.put('head', { ...head, last: seq });
  return ok({ id: reply.id, version, seq });
}
