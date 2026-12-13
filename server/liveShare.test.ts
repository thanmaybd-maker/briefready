import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import gateway, { PublishedLink } from '../worker/src/index';
import { RETENTION, SHARE_BYTES, token, type LiveAnswer, type Owner, type Submission } from '../worker/src/share';
import type { LinkNamespace, LinkStorage } from '../worker/src/shareObject';
import { LocalLinks, shareMiddleware } from './liveShare';
import { revise } from '../src/ui/LiveClientView';
import {
  createShare, getReplies, liveURL, parseLiveLink, publishShare, readPublished, revokeShare, submitAnswers,
} from '../src/ui/liveApi';
import type { ClientSharePayload } from '../src/ui/clientLink';

const date = { id: 'date', decision: 'deadline' as const, text: 'Can we launch on 19 March?', options: ['Yes', 'No'] };
const sign = { id: 'sign', decision: 'acceptance' as const, text: 'Who signs off?', options: ['Priya', 'Sam'] };
const payload: ClientSharePayload = {
  v: 1, title: 'Pottery · ₹25K', scopeId: '#04FA', launch: ['Four pages'], later: ['HubSpot'],
  excluded: ['Payments'], questions: [date, sign],
};
const updated = { ...payload, questions: [{ ...date, text: 'Can we launch on 25 March?' }, sign] };
const priya: LiveAnswer = { questionId: 'sign', text: 'Priya', kind: 'text' };
const yes: LiveAnswer = { questionId: 'date', text: 'Yes', kind: 'choice' };
function submission(): Submission { return { version: 1, id: token(), answers: [priya] }; }
const close: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  while (close.length) await close.pop()!();
});

function local(path = ':memory:') {
  const links = new LocalLinks(path);
  close.push(() => links.close());
  return links;
}

function create(links: LocalLinks, now = 10): Owner {
  return links.handle({ action: 'create', payload }, now).body as Owner;
}

describe('live link over a real HTTP connection, separate owner and client capabilities', () => {
  async function serve() {
    const links = local();
    const middleware = shareMiddleware(links);
    const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    close.push(() => new Promise<void>(resolve => server.close(() => resolve())));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    const origin = 'http://127.0.0.1:' + address.port;
    const location = new URL(origin + '/project/?private=discard#unrelated');
    const network = fetch;
    const requests: string[] = [];
    vi.stubGlobal('window', { location });
    vi.stubGlobal('location', location);
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
      requests.push(String(init.body));
      return network(new URL(path, origin), { ...init, headers: { ...init.headers, Origin: origin } });
    });
    return { requests, origin, network };
  }

  it('01/02/08 returns Priya only to the correct project and omits private fields before the first request', async () => {
    const { requests } = await serve();
    const privateDraft = {
      ...payload, paste: 'private-source', history: ['private-history'],
      questions: [{ ...sign, baseline: 'private-baseline' }],
    };
    const owner = await createShare(privateDraft);
    const link = liveURL(owner);
    expect(link).not.toContain(owner.ownerKey);
    expect(link).not.toContain('private');
    expect(requests[0]).not.toContain('private-');
    const client = parseLiveLink(new URL(link).hash)!;
    expect(client).toEqual({ id: owner.id, clientKey: owner.clientKey });
    const view = await readPublished(client);
    expect(view?.payload.questions).toEqual([sign]);
    expect(JSON.stringify(view)).not.toContain('Key');
    expect(await readPublished(client, 1)).toBeNull();
    expect(await getReplies(owner, 0)).toEqual([]);
    const receipt = await submitAnswers(client, submission());
    expect(receipt.seq).toBe(1);
    expect(await getReplies(owner, 0)).toEqual([{ ...receipt, answers: [priya] }]);
    expect(await getReplies(owner, receipt.seq)).toEqual([]);
    expect(await getReplies(await createShare(payload), 0)).toEqual([]);
    await expect(getReplies({ ...owner, ownerKey: client.clientKey })).rejects.toMatchObject({ status: 403 });
    await expect(readPublished({ ...client, clientKey: owner.ownerKey })).rejects.toMatchObject({ status: 403 });
    await expect(revokeShare({ ...owner, ownerKey: client.clientKey })).rejects.toMatchObject({ status: 403 });
    await revokeShare(owner);
    await expect(readPublished(client)).rejects.toMatchObject({ status: 410 });
    await expect(submitAnswers(client, submission())).rejects.toMatchObject({ status: 410 });
  });

  it('03/05 publication wins, rejects old replies, keeps the URL and retries a lost publish safely', async () => {
    await serve();
    const owner = await createShare(payload);
    await expect(publishShare(owner, { ...updated, questions: [sign, sign] })).rejects.toMatchObject({ status: 400 });
    expect((await readPublished(owner))?.payload).toEqual(payload);
    const next = await publishShare(owner, updated);
    expect(liveURL(next)).toBe(liveURL(owner));
    expect(await publishShare(owner, updated)).toEqual(next);
    const privateChange = { ...payload, title: '22 March' };
    await expect(publishShare(owner, privateChange)).rejects.toMatchObject({ status: 409 });
    await expect(submitAnswers(owner, submission())).rejects.toMatchObject({ status: 409, published: { version: 2, payload: updated } });
    expect((await readPublished(owner))?.payload).toEqual(updated);
    expect(await getReplies(next)).toEqual([]);
  });

  it('05 submission wins, retried ID receives the original receipt even after the next publication', async () => {
    await serve();
    const owner = await createShare(payload);
    const reply = { ...submission(), answers: [priya, yes] };
    const [receipt, duplicate] = await Promise.all([submitAnswers(owner, reply), submitAnswers(owner, reply)]);
    expect(duplicate).toEqual(receipt);
    const next = await publishShare(owner, updated);
    expect(await submitAnswers(owner, reply)).toEqual(receipt);
    await expect(submitAnswers(owner, { ...reply, answers: [yes] })).rejects.toMatchObject({ status: 422 });
    expect(await getReplies(next)).toEqual([{ ...reply, seq: 1 }]);
  });

  it('05 rejects invented choices, duplicate question IDs and empty or unconfirmed replies', async () => {
    await serve();
    const owner = await createShare(payload);
    for (const answers of [[], [priya, priya], [{ ...yes, text: 'New choice' }], [{ ...priya, questionId: 'unknown' }]]) {
      await expect(submitAnswers(owner, { ...submission(), answers })).rejects.toMatchObject({ status: 400 });
    }
    await expect(submitAnswers(owner, { ...submission(), approved: true })).rejects.toMatchObject({ status: 400 });
    const next = await publishShare(owner, { ...payload, questions: [] });
    const confirmation = { ...submission(), version: 2, answers: [], approved: true, note: 'Looks good' };
    await submitAnswers(next, confirmation);
    expect(await getReplies(next)).toEqual([{ ...confirmation, seq: 1 }]);
  });

  it('08 reads every page of the inbox in sequence from the saved cursor', async () => {
    await serve();
    const owner = await createShare(payload);
    for (let i = 0; i < 23; i++) await submitAnswers(owner, submission());
    expect((await getReplies(owner, 1)).map(r => r.seq)).toEqual(Array.from({ length: 22 }, (_, i) => i + 2));
  });

  it('local middleware enforces method, origin and request size', async () => {
    const { origin, network } = await serve();
    const url = origin + '/api/share';
    expect((await network(url)).status).toBe(405);
    expect((await network(url, { method: 'POST' })).status).toBe(403);
    const headers = { Origin: origin, 'Content-Type': 'application/json' };
    expect((await network(url, { method: 'POST', headers, body: '{' })).status).toBe(400);
    expect((await network(url, { method: 'POST', headers, body: 'x'.repeat(SHARE_BYTES + 1) })).status).toBe(413);
  });
});

describe('04 reconcile a form without reinterpreting a typed answer', () => {
  const initial = { version: 1, expiresAt: RETENTION, payload };
  const work = { ...revise(null, initial), answers: { date: yes, sign: priya }, note: 'Keep this' };

  it('reorders options and questions without asking the client to repeat them', () => {
    const reordered = { ...payload, questions: [sign, { ...date, options: ['No', 'Yes'] }] };
    const result = revise(work, { ...initial, version: 2, payload: reordered });
    expect(result.changes).toEqual({});
    expect(result.answers).toEqual(work.answers);
    expect(result.answers.sign?.kind).toBe('text');
  });

  it('tracks only the changed question, retaining the original text through consecutive updates', () => {
    const second = revise(work, { ...initial, version: 2, payload: updated });
    const third = revise(second, { ...initial, version: 3, payload: { ...updated, title: 'Another update' } });
    expect(third.changes).toEqual({ date: { question: date, answer: yes } });
    expect(third.answers).toEqual(work.answers);
    expect(third.note).toBe('Keep this');
    expect(revise(third, initial)).toBe(third);
  });

  it('preserves previous values when options disappear, context changes or questions are removed', () => {
    const changed = { ...payload, questions: [{ ...date, options: ['No', 'Maybe'] }, { ...sign, context: 'New contact' }] };
    const current = revise(work, { ...initial, version: 2, payload: changed });
    expect(current.changes.date?.answer).toEqual(yes);
    expect(current.changes.sign?.answer).toEqual(priya);
    const last = revise(current, { ...initial, version: 3, payload: { ...payload, questions: [date] } });
    expect(last.removed).toEqual([{ question: sign, answer: priya }]);
    expect(last.answers).toEqual({ date: yes });
    expect(last.changes).toEqual({});
  });
});

describe('08 persistence and retention', () => {
  it('reopens SQLite with the same replies after owner and server restart, then clears expired records', () => {
    const directory = mkdtempSync(join(tmpdir(), 'briefready-links-'));
    close.push(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, 'local.sqlite');
    const first = new LocalLinks(path);
    const now = Date.now();
    const owner = create(first, now);
    const auth = { id: owner.id, key: owner.ownerKey };
    const reply = submission();
    first.handle({ action: 'submit', id: owner.id, key: owner.clientKey, reply }, now + 1);
    first.close();
    const restored = local(path);
    const replies = { action: 'replies', after: 0, ...auth };
    expect(restored.handle(replies, now + 2).body).toEqual({ replies: [{ ...reply, seq: 1 }], more: false });
    const newer = restored.handle({ action: 'publish', ...auth, version: 1, payload: updated }, now + 100).body as Owner;
    expect(newer.expiresAt).toBe(now + 100 + RETENTION);
    restored.cleanup(owner.expiresAt);
    expect(restored.handle(replies, owner.expiresAt).status).toBe(200);
    restored.cleanup(newer.expiresAt);
    restored.cleanup(newer.expiresAt);
    expect(restored.handle(replies, now).status).toBe(410);
  });

  it('checks expiry at read and submit time even before scheduled cleanup', () => {
    const links = local();
    for (const action of ['read', 'submit']) {
      const owner = create(links);
      const result = links.handle({ id: owner.id, key: owner.clientKey, action, reply: submission() }, owner.expiresAt);
      expect(result.status).toBe(410);
    }
  });
});

function memoryObject() {
  const items = new Map<string, unknown>();
  const storage: LinkStorage = {
    kv: { get: <T>(key: string) => items.get(key) as T, put: (key, value) => items.set(key, structuredClone(value)) },
    transactionSync: run => run(),
    deleteAll: vi.fn(async () => { items.clear(); }),
    setAlarm: vi.fn(async () => {}),
  };
  return { storage, link: new PublishedLink({ storage }), items };
}

describe('Worker dispatch through a simulated Durable Object binding without AI', () => {
  const origin = 'https://briefready-finals.pages.dev';
  const preview = 'https://ab123456.briefready-finals.pages.dev';
  function call(input: unknown, namespace?: LinkNamespace, site = origin) {
    return gateway.fetch(new Request('https://gateway.test/api/share', {
      method: 'POST', body: JSON.stringify(input), headers: { Origin: site, 'Content-Type': 'application/json' },
    }), { ALLOWED_ORIGINS: origin, PUBLISHED_LINKS: namespace });
  }

  it('keeps existing gateway restrictions and fails cleanly without storage', async () => {
    expect((await call({}, undefined, 'https://other.test')).status).toBe(403);
    expect((await call({ action: 'create', payload })).status).toBe(503);
    expect((await call({ body: 'x'.repeat(SHARE_BYTES) })).status).toBe(413);
  });

  it('routes a whole exchange, isolates previews and makes early and repeated alarms safe', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const objects = new Map<unknown, ReturnType<typeof memoryObject>>();
    const namespace: LinkNamespace = {
      idFromName: name => name,
      get(id) {
        if (!objects.has(id)) objects.set(id, memoryObject());
        return { fetch: (url, init) => objects.get(id)!.link.fetch(new Request(url, init)) };
      },
    };
    const response = await call({ action: 'create', payload }, namespace);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    const owner = await response.json() as Owner;
    const object = objects.get(origin + '/' + owner.id)!;
    expect(object.storage.setAlarm).toHaveBeenCalledWith(owner.expiresAt);
    const auth = { id: owner.id, key: owner.clientKey };
    expect((await call({ ...auth, action: 'read' }, namespace, preview)).status).toBe(410);
    const reply = submission();
    expect((await call({ ...auth, action: 'submit', reply }, namespace)).status).toBe(200);
    const inbox = await call({ action: 'replies', id: owner.id, key: owner.ownerKey, after: 0 }, namespace);
    expect(await inbox.json()).toEqual({ replies: [{ ...reply, seq: 1 }], more: false });
    vi.setSystemTime(owner.expiresAt - 1);
    const published = await call({ action: 'publish', id: owner.id, key: owner.ownerKey, version: 1, payload: updated }, namespace);
    const next = await published.json() as Owner;
    expect(object.items.get('v1')).toEqual(payload);
    expect(object.items.get('v2')).toEqual(updated);
    vi.setSystemTime(owner.expiresAt);
    await object.link.alarm();
    expect(object.storage.setAlarm).toHaveBeenLastCalledWith(next.expiresAt);
    expect(object.items.size).toBeGreaterThan(0);
    vi.setSystemTime(next.expiresAt);
    await object.link.alarm();
    await object.link.alarm();
    expect(object.items.size).toBe(0);
    expect((await call({ ...auth, action: 'read' }, namespace)).status).toBe(410);
  });
});
