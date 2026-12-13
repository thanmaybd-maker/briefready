import { publishedOnly, SHARE_BYTES, TOKEN_PATTERN, type LiveReply, type Owner, type Receipt, type Submission } from '../../worker/src/share';
import type { ClientSharePayload } from './clientLink';

export type { LiveAnswer, LiveReply, Owner, Receipt, Submission } from '../../worker/src/share';
export const LIVE_HASH_PREFIX = '#live=';
export interface Published {
  version: number;
  expiresAt: number;
  payload: ClientSharePayload;
}
export type ClientLink = Pick<Owner, 'id' | 'clientKey'>;

export class LiveError extends Error {
  constructor(message: string, public readonly status: number, public readonly published?: Published) {
    super(message);
  }
}

export function liveURL({ id, clientKey }: ClientLink): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = LIVE_HASH_PREFIX + id + '.' + clientKey;
  return url.toString();
}

export function parseLiveLink(hash: string): ClientLink | null {
  if (!hash.startsWith(LIVE_HASH_PREFIX)) return null;
  const parts = hash.slice(LIVE_HASH_PREFIX.length).replace(/[.,;:!?…)\]}>'"]+$/, '').split('.');
  const [id, clientKey] = parts;
  return parts.length === 2 && id && clientKey && TOKEN_PATTERN.test(id) && TOKEN_PATTERN.test(clientKey)
    ? { id, clientKey } : null;
}

function endpoint(): string {
  // Vite dev and local preview always use the local adapter, even with AI disabled.
  const configured = (import.meta.env.VITE_REFINE_URL as string | undefined)?.trim();
  if (!configured || import.meta.env.DEV || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return '/api/share';
  return new URL('/api/share', new URL(configured, location.origin)).href;
}

async function post<T>(input: object): Promise<T> {
  const body = JSON.stringify(input);
  if (new TextEncoder().encode(body).byteLength > SHARE_BYTES) {
    throw new LiveError('This is too large to send. Shorten the content and try again.', 413);
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12_000);
  try {
    const response = await fetch(endpoint(), {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal,
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new LiveError('Live sharing is unavailable here. Try again later.', 503);
    }
    const data = await response.json();
    if (!response.ok) throw new LiveError(data.error || 'The shared questions changed.', response.status, data.published);
    return data as T;
  } catch (error) {
    if (error instanceof LiveError) throw error;
    throw new LiveError('Could not reach the shared link. Check your connection and retry.', 0);
  } finally {
    clearTimeout(timer);
  }
}

function publicView(input: ClientSharePayload) {
  const payload = publishedOnly(input);
  if (!payload) throw new LiveError('Check the shared questions and choices, or copy the questions instead.', 400);
  return payload;
}

export async function createShare(payload: ClientSharePayload): Promise<Owner> {
  return post({ action: 'create', payload: publicView(payload) });
}
export async function publishShare(owner: Owner, payload: ClientSharePayload): Promise<Owner> {
  return post({ action: 'publish', id: owner.id, key: owner.ownerKey, version: owner.version, payload: publicView(payload) });
}
export async function getReplies(owner: Owner, after = 0): Promise<LiveReply[]> {
  const result: LiveReply[] = [];
  for (;;) {
    const page = await post<{ replies: LiveReply[]; more: boolean }>({ action: 'replies', id: owner.id, key: owner.ownerKey, after });
    result.push(...page.replies);
    const cursor = page.replies.at(-1)?.seq;
    if (!page.more || !cursor || cursor <= after) return result;
    after = cursor;
  }
}
export async function revokeShare(owner: Owner): Promise<void> {
  await post({ action: 'revoke', id: owner.id, key: owner.ownerKey });
}

export async function readPublished(client: ClientLink, version?: number): Promise<Published | null> {
  const result = await post<Published>({ action: 'read', id: client.id, key: client.clientKey, version });
  return result.version === version ? null : result;
}
export async function submitAnswers(client: ClientLink, reply: Submission): Promise<Receipt> {
  const receipt = await post<Receipt>({ action: 'submit', id: client.id, key: client.clientKey, reply });
  if (receipt.id !== reply.id || receipt.version !== reply.version || !Number.isSafeInteger(receipt.seq) || receipt.seq < 1) {
    throw new LiveError('The receipt could not be verified. Retry to check it.', 0);
  }
  return receipt;
}
