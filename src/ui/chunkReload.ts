const CHUNK_RELOAD_KEY = 'briefready:chunk-reload-ts';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_ERR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i;

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return CHUNK_ERR_RE.test(msg);
}

/**
 * Reloads once per 15s when a dynamic JS chunk from an older deployment returns 404 after a deploy,
 * preventing infinite reload loops when completely offline.
 */
export function reloadOnceForChunkError(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const prev = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
    if (Number.isFinite(prev) && now - prev < CHUNK_RELOAD_COOLDOWN_MS) return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}
