import type { AiAssistantId } from '../utils/handoff';

/**
 * Compact, realistic destination brand icons so users see at a glance where each export goes:
 * - client: WhatsApp + Gmail
 * - brief: Structured Markdown / Brief Document
 * - prompt: ChatGPT, Claude, Gemini, Grok (+ more AI chats)
 */
export type ExportIconKind = 'client' | 'brief' | 'prompt';

export function WhatsAppGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="WhatsApp" aria-hidden="true" focusable="false">
      <path
        fill="#25D366"
        d="M8 1.2a6.7 6.7 0 0 0-5.82 10.02L1.3 14.7l3.56-.93A6.7 6.7 0 1 0 8 1.2Z"
      />
      <path
        fill="#FFFFFF"
        d="M11.35 9.48c-.18-.09-1.08-.53-1.25-.59-.17-.06-.29-.09-.41.09s-.47.59-.58.71c-.11.12-.21.14-.39.05-.18-.09-.77-.28-1.46-.9-.54-.48-.91-1.08-1.02-1.26-.11-.18-.01-.28.08-.37.08-.08.18-.21.27-.32.09-.1.12-.18.18-.3.06-.12.03-.23-.01-.32-.05-.09-.41-.99-.57-1.36-.15-.36-.3-.31-.41-.31h-.35c-.12 0-.32.05-.49.23-.17.18-.64.63-.64 1.53s.66 1.77.75 1.89c.09.12 1.29 1.97 3.13 2.76.44.19.78.3 1.05.38.44.14.84.12 1.15.07.35-.05 1.08-.44 1.23-.87.15-.43.15-.8.1-.87-.04-.08-.17-.12-.35-.21Z"
      />
    </svg>
  );
}

export function GmailGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Gmail" aria-hidden="true" focusable="false">
      <rect x="1.5" y="2.8" width="13" height="10.4" rx="1.4" fill="#FFFFFF" />
      <path fill="#4285F4" d="M1.5 11.9V4.8l2.8 2.1v6.3H2.6c-.6 0-1.1-.5-1.1-1.3Z" />
      <path fill="#34A853" d="M14.5 11.9V4.8l-2.8 2.1v6.3h1.7c.6 0 1.1-.5 1.1-1.3Z" />
      <path fill="#FBBC04" d="M11.7 6.9V3.2l1.1-.4c.9-.3 1.7.4 1.7 1.3v.7l-2.8 2.1Z" />
      <path fill="#EA4335" d="M4.3 6.9V3.2l3.7 2.8 3.7-2.8v3.7L8 9.7 4.3 6.9Z" />
      <path fill="#C5221F" d="M1.5 4.8v-.7c0-.9.8-1.6 1.7-1.3l1.1.4v3.7L1.5 4.8Z" />
    </svg>
  );
}

export function BriefDocGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Brief" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 1.8h5.4l3 3V14a.8.8 0 0 1-.8.8H4a.8.8 0 0 1-.8-.8V2.6a.8.8 0 0 1 .8-.8Zm5.2.2v2.9h2.9M5.4 8.2h5.2M5.4 10.9h3.4"
      />
    </svg>
  );
}

export function CopyGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="5" y="4.5" width="8.5" height="9.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11 4.5V3.1A1.1 1.1 0 0 0 9.9 2H3.6A1.1 1.1 0 0 0 2.5 3.1v7.3A1.1 1.1 0 0 0 3.6 11.5H5"
      />
    </svg>
  );
}

export function EmailGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="1.6" y="3" width="12.8" height="10" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" d="m2.2 4 5.8 4.4L13.8 4" />
    </svg>
  );
}

export function PrintGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4.5 5.5V2.3h7v3.2M4.5 11.5H2.8a1 1 0 0 1-1-1V6.8a1 1 0 0 1 1-1h10.4a1 1 0 0 1 1 1v3.7a1 1 0 0 1-1 1h-1.7"
      />
      <rect x="4.5" y="9.2" width="7" height="4.5" rx=".6" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function ChatGptGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="ChatGPT" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8 1.6a2.6 2.6 0 0 1 2.4 1.6 2.6 2.6 0 0 1 2.9 2.4 2.6 2.6 0 0 1-.2 3.7 2.6 2.6 0 0 1-2.5 3.1 2.6 2.6 0 0 1-3.7 1.4 2.6 2.6 0 0 1-3.8-1.4 2.6 2.6 0 0 1-1.3-3.6 2.6 2.6 0 0 1 1.4-3.7A2.6 2.6 0 0 1 8 1.6ZM6.1 6.9 8 5.8l1.9 1.1v2.2L8 10.2 6.1 9.1V6.9Z"
      />
    </svg>
  );
}

export function ClaudeGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Claude" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="#D97757"
        strokeWidth="1.5"
        strokeLinecap="round"
        d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2M5.2 2.1l5.6 11.8M10.8 2.1 5.2 13.9"
      />
    </svg>
  );
}

export function GeminiGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Gemini" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M8 1.1c.7 3.85 3.05 6.2 6.9 6.9-3.85.7-6.2 3.05-6.9 6.9-.7-3.85-3.05-6.2-6.9-6.9 3.85-.7 6.2-3.05 6.9-6.9Z"
      />
    </svg>
  );
}

export function GrokGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Grok" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        d="M12.7 4.7A5.6 5.6 0 1 0 13.2 10M3.2 12.8 13.3 2.7"
      />
    </svg>
  );
}

export function AiAssistantGlyph({ id }: { id: AiAssistantId }) {
  if (id === 'chatgpt') return <ChatGptGlyph />;
  if (id === 'claude') return <ClaudeGlyph />;
  if (id === 'gemini') return <GeminiGlyph />;
  return <GrokGlyph />;
}

/** Decorative destination icon cluster placed on the right side of export buttons. */
export function ExportIconCluster({ kind }: { kind: ExportIconKind }) {
  if (kind === 'client') {
    return (
      <span className="btn-dest-icons" aria-hidden="true">
        <WhatsAppGlyph />
        <GmailGlyph />
      </span>
    );
  }
  if (kind === 'brief') {
    return (
      <span className="btn-dest-icons" aria-hidden="true">
        <BriefDocGlyph />
      </span>
    );
  }
  return (
    <span className="btn-dest-icons" aria-hidden="true">
      <ChatGptGlyph />
      <ClaudeGlyph />
      <GeminiGlyph />
      <GrokGlyph />
      <span className="btn-dest-plus">+</span>
    </span>
  );
}
