import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Connect, Plugin, PreviewServer, ViteDevServer } from 'vite';
import { SHARE_BYTES, badRequest, failure, parseShareRequest, transact, type Result } from '../worker/src/share';

/** One local database per checkout and mode, outside Vite's public files. */
export class LocalLinks {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
    this.db.exec('CREATE TABLE IF NOT EXISTS records (link TEXT, slot TEXT, value TEXT, expiry INTEGER, PRIMARY KEY(link, slot))');
    this.db.exec('CREATE INDEX IF NOT EXISTS deadlines ON records(expiry) WHERE expiry IS NOT NULL');
    this.cleanup();
  }

  close() { this.db.close(); }

  cleanup(now = Date.now()) {
    this.db.prepare('DELETE FROM records WHERE link IN (SELECT link FROM records WHERE expiry <= ?)').run(now);
  }

  handle(input: unknown, now = Date.now()): Result {
    const command = parseShareRequest(input);
    if (!command) return badRequest();
    const id = command.id;
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const read = db.prepare('SELECT value FROM records WHERE link=? AND slot=?');
      const write = db.prepare('INSERT OR REPLACE INTO records(link,slot,value,expiry) VALUES(?,?,?,?)');
      const result = transact({
        get<T>(slot: string) {
          const row = read.get(id, slot);
          return row ? JSON.parse(String(row.value)) as T : undefined;
        },
        put(slot, value) {
          const expiry = slot === 'head' ? (value as { expiresAt: number }).expiresAt : null;
          write.run(id, slot, JSON.stringify(value), expiry);
        },
      }, command, now);
      if (result.cleanup === 'delete') db.prepare('DELETE FROM records WHERE link=?').run(id);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

export function shareMiddleware(links: LocalLinks): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/share') return next();
    const respond = ({ status, body }: Result) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    const protocol = 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http';
    if (req.method !== 'POST') return respond(failure(405, 'Use POST.'));
    if (req.headers.origin !== protocol + '://' + req.headers.host) return respond(failure(403, 'Open the link on this site.'));
    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return respond(failure(415, 'Send a JSON request.'));
    }
    const tooLarge = failure(413, 'This link is too large. Shorten the shared content.');
    if (Number(req.headers['content-length']) > SHARE_BYTES) return respond(tooLarge);
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > SHARE_BYTES) return respond(tooLarge);
        chunks.push(chunk);
      }
      let input: unknown;
      try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
      catch { return respond(badRequest()); }
      respond(links.handle(input));
    } catch {
      respond(failure(503, 'Live sharing is temporarily unavailable.'));
    }
  };
}

function install(server: ViteDevServer | PreviewServer, mode: string) {
  const checkout = createHash('sha256').update(server.config.root).digest('hex').slice(0, 16);
  const directory = join(homedir(), '.briefready', checkout);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const links = new LocalLinks(join(directory, mode + '.sqlite'));
  const sweep = setInterval(() => links.cleanup(), 60_000);
  sweep.unref();
  server.middlewares.use(shareMiddleware(links));
  server.httpServer?.once('close', () => { clearInterval(sweep); links.close(); });
}

export function sharePlugin(): Plugin {
  return {
    name: 'briefready-live-links',
    configureServer(server) { install(server, 'dev'); },
    configurePreviewServer(server) { install(server, 'preview'); },
  };
}
