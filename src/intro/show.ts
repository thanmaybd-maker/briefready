/**
 * When the opening intro plays. It plays once per browser session, never under automated
 * browsers (so the Playwright suites see the app exactly as before), and the URL can force it:
 * `?intro=1` always plays it, `?intro=0` never does.
 */

export const INTRO_SEEN_KEY = 'briefready:intro-seen';
/** If nobody picks Start a brief or the tour, the dots reveal the app by themselves after this long. */
export const AUTO_REVEAL_MS = 120_000;
/** Fired on window by the masthead wordmark: play the intro again over the current work. */
export const REPLAY_INTRO_EVENT = 'briefready:replay-intro';

export interface IntroEnv {
  search: string;
  hash?: string;
  webdriver: boolean;
  seen: boolean;
}

/** Shared client confirmation links (#client=... or ?client=...) must land straight on the scope view, never the new-user intro. */
export function isClientShareLocation(hash?: string, search?: string): boolean {
  const cleanHash = (hash ?? '').trim();
  if (cleanHash.startsWith('#client=') || cleanHash.startsWith('#live=')) return true;
  return /(?:^|[?&])client=/.test(search ?? '');
}

export function decideIntro(env: IntroEnv): boolean {
  const flag = new URLSearchParams(env.search).get('intro');
  if (flag === '1') return true;
  if (flag === '0') return false;
  if (isClientShareLocation(env.hash, env.search)) return false;
  if (env.webdriver) return false;
  return !env.seen;
}

export function shouldShowIntro(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  let seen = false;
  try {
    seen = window.sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    // Storage can be blocked (private mode, sandboxed frames); treat as not seen.
  }
  return decideIntro({
    search: window.location.search,
    hash: window.location.hash,
    webdriver: typeof navigator !== 'undefined' && navigator.webdriver === true,
    seen,
  });
}

export function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Nothing to do: the intro simply plays again next load.
  }
}
