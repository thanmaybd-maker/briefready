export type CopyResult = 'copied' | 'manual';

/**
 * Copies text to the system clipboard inside a user gesture.
 * Resolves 'copied' only if navigator.clipboard.writeText succeeds;
 * otherwise resolves 'manual' so the UI focuses a selectable fallback field.
 */
export async function copyText(text: string): Promise<CopyResult> {
  if (typeof navigator === 'undefined') return 'manual';
  const clip = navigator.clipboard;
  const secure = typeof window === 'undefined' ? true : window.isSecureContext;
  if (!clip || typeof clip.writeText !== 'function' || !secure) {
    return 'manual';
  }
  try {
    await clip.writeText(text);
    return 'copied';
  } catch {
    return 'manual';
  }
}
