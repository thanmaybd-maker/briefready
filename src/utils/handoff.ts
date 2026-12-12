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
const LINK_BODY_MAX_CHARS = 3500;

export function buildAiAssistantUrl(
  id: AiAssistantId,
  prompt: string,
): { url: string; prefilled: boolean } {
  const clean = prompt.trim();
  const canPrefill = clean.length > 0 && clean.length <= PREFILL_MAX_CHARS;
  switch (id) {
    case 'chatgpt':
      return canPrefill
        ? { url: `https://chatgpt.com/?q=${encodeURIComponent(clean)}`, prefilled: true }
        : { url: 'https://chatgpt.com/', prefilled: false };
    case 'claude':
      return canPrefill
        ? { url: `https://claude.ai/new?q=${encodeURIComponent(clean)}`, prefilled: true }
        : { url: 'https://claude.ai/new', prefilled: false };
    case 'gemini':
      return { url: 'https://gemini.google.com/app', prefilled: false };
    case 'grok':
      return { url: 'https://grok.com/', prefilled: false };
  }
}

export function buildWhatsAppUrl(message: string): { url: string; truncated: boolean } {
  const clean = message.trim();
  if (clean.length <= LINK_BODY_MAX_CHARS) {
    return { url: `https://wa.me/?text=${encodeURIComponent(clean)}`, truncated: false };
  }
  const urlMatch = /https?:\/\/\S+/.exec(clean);
  if (urlMatch && urlMatch[0].length + 2 < LINK_BODY_MAX_CHARS) {
    const shareUrl = urlMatch[0];
    const headBudget = LINK_BODY_MAX_CHARS - shareUrl.length - 2;
    const head = clean.slice(0, urlMatch.index).trimEnd();
    const shortHead =
      head.length > headBudget
        ? `${head.slice(0, Math.max(0, headBudget - 1)).trimEnd()}…`
        : head;
    const combined = shortHead ? `${shortHead}\n${shareUrl}` : shareUrl;
    return { url: `https://wa.me/?text=${encodeURIComponent(combined)}`, truncated: true };
  }
  const clipped = `${clean.slice(0, LINK_BODY_MAX_CHARS - 1).trimEnd()}…`;
  return { url: `https://wa.me/?text=${encodeURIComponent(clipped)}`, truncated: true };
}

export function buildEmailUrl(
  subject: string,
  body: string,
): { url: string; truncated: boolean } {
  const cleanBody = body.trim();
  const cleanSubject = subject.trim() || 'Quick questions about your project brief';
  if (cleanBody.length <= LINK_BODY_MAX_CHARS) {
    return {
      url: `mailto:?subject=${encodeURIComponent(cleanSubject)}&body=${encodeURIComponent(cleanBody)}`,
      truncated: false,
    };
  }
  const clipped = `${cleanBody.slice(0, LINK_BODY_MAX_CHARS - 1).trimEnd()}…`;
  return {
    url: `mailto:?subject=${encodeURIComponent(cleanSubject)}&body=${encodeURIComponent(clipped)}`,
    truncated: true,
  };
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
