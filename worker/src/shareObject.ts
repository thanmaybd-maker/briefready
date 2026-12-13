import { Limiter } from '../../server/gemini-core';
import { badRequest, failure, parseShareRequest, transact, type Owner, type Result, type ShareStore } from './share';

// Only these platform capabilities are needed. The gateway also runs under Node in tests.
export interface LinkNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init: RequestInit): Promise<Response> };
}
export interface LinkStorage {
  kv: ShareStore;
  transactionSync<T>(callback: () => T): T;
  setAlarm(timestamp: number): Promise<void>;
  deleteAll(): Promise<void>;
}

export class PublishedLink {
  private readonly storage: LinkStorage;

  constructor(state: { storage: LinkStorage }) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    // Only routeShare can send commands to the object. The public endpoint cannot pick a create ID.
    const command = await request.json() as Record<string, unknown> & { id: string };
    const store = this.storage;
    const result = store.transactionSync(() => transact(store.kv, command));
    if (result.cleanup === 'delete') await store.deleteAll();
    else if (result.cleanup) await store.setAlarm(result.cleanup);
    return Response.json(result.body, { status: result.status });
  }

  async alarm(): Promise<void> {
    const expiresAt = this.storage.kv.get<Owner>('head')?.expiresAt;
    if (expiresAt && expiresAt > Date.now()) await this.storage.setAlarm(expiresAt);
    else await this.storage.deleteAll();
  }
}

const createLimit = new Limiter(12, 8);
const requestLimit = new Limiter(180, 32);

export async function routeShare(namespace: LinkNamespace | undefined, input: unknown, origin: string, ip: string): Promise<Result> {
  if (!namespace) return failure(503, 'Live sharing is unavailable. Copy the questions instead.');
  const command = parseShareRequest(input);
  if (!command) return badRequest();
  const limit = command.action === 'create' ? createLimit : requestLimit;
  if (!limit.take(ip, Date.now())) return failure(429, 'Please try again in a minute.');
  try {
    // Origin is part of the object name. A preview and a public site can never read each other's links.
    const object = namespace.get(namespace.idFromName(origin + '/' + command.id));
    const response = await object.fetch('https://link.internal/', { method: 'POST', body: JSON.stringify(command) });
    return { status: response.status, body: await response.json() };
  } finally {
    limit.release();
  }
}
