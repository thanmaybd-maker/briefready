export type AiAssistantId = 'chatgpt' | 'claude' | 'gemini' | 'grok';

export interface AiAssistantOption {
  id: AiAssistantId;
  label: string;
  supportsQueryPrefill: boolean;
}

export const AI_ASSISTANTS: readonly AiAssistantOption[] = [
  { id: 'chatgpt', label: 'ChatGPT', supportsQueryPrefill: true },
  { id: 'claude', label: 'Claude', supportsQueryPrefill: true },
  { id: 'gemini', label: 'Gemini', supportsQueryPrefill: false },
  { id: 'grok', label: 'Grok', supportsQueryPrefill: false },
] as const;

const PREFILL_MAX_CHARS = 2000;
const COMPOSE_MAX_CHARS = 3500;

/** Encode malformed UTF-16 (e.g. a pasted half emoji) without throwing from a click handler. */
function encodePart(text: string): string {
  return encodeURIComponent(text.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'));
}

export function buildAiAssistantUrl(
  id: AiAssistantId,
  prompt: string,
): { url: string; prefilled: boolean } {
  const clean = prompt.trim();
  const canPrefill = clean.length > 0 && clean.length <= PREFILL_MAX_CHARS;
  switch (id) {
    case 'chatgpt':
      return canPrefill
        ? { url: `https://chatgpt.com/?q=${encodePart(clean)}`, prefilled: true }
        : { url: 'https://chatgpt.com/', prefilled: false };
    case 'claude':
      return canPrefill
        ? { url: `https://claude.ai/new?q=${encodePart(clean)}`, prefilled: true }
        : { url: 'https://claude.ai/new', prefilled: false };
    case 'gemini':
      return { url: 'https://gemini.google.com/app', prefilled: false };
    case 'grok':
      return { url: 'https://grok.com/', prefilled: false };
  }
}

/** A partial answer or a truncated link can change the meaning of a client confirmation.
 * Measure the whole encoded URL and fall back to copying the complete message. */
function compose(prefix: string, body: string, subject?: string): { url: string; truncated: boolean } {
  const cleanSubject = subject === undefined ? '' : subject.replace(/[\r\n]+/g, ' ').trim() || 'Quick questions about your project brief';
  const header = subject === undefined ? '' : encodePart(cleanSubject) + '&body=';
  const url = prefix + header + encodePart(body.trim());
  if (url.length <= COMPOSE_MAX_CHARS) return { url, truncated: false };
  return { url: prefix, truncated: true };
}

export function buildWhatsAppUrl(message: string): { url: string; truncated: boolean } {
  return compose('https://wa.me/?text=', message);
}

export function buildEmailUrl(subject: string, body: string): { url: string; truncated: boolean } {
  return compose('mailto:?subject=', body, subject);
}

export function buildGmailComposeUrl(subject: string, body: string): { url: string; truncated: boolean } {
  return compose('https://mail.google.com/mail/?view=cm&fs=1&su=', body, subject);
}

export function openExternalHandoff(url: string): boolean {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  } catch {
    return false;
  }
}
