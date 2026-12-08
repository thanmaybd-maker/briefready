/**
 * Crisp inline target-app icons for export buttons so users immediately see where each copy action goes:
 * - client: WhatsApp, Discord, Email
 * - brief: Structured Markdown / Brief Document
 * - prompt: ChatGPT, Claude, Gemini (+ more AI chats)
 */
export type ExportIconKind = 'client' | 'brief' | 'prompt';

function WhatsAppGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="WhatsApp" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M8 1.5a6.4 6.4 0 0 0-5.48 9.7l-.72 2.9 2.96-.76A6.4 6.4 0 1 0 8 1.5Zm0 1.3a5.1 5.1 0 0 1 0 10.2c-.9 0-1.76-.24-2.5-.68l-.2-.12-1.73.44.44-1.68-.13-.22A5.1 5.1 0 0 1 8 2.8Zm-2.1 2.7c-.18 0-.4.07-.6.3-.2.22-.77.75-.77 1.82s.79 2.1.9 2.25c.11.14 1.52 2.4 3.74 3.26 1.85.73 2.22.58 2.62.55.4-.04 1.3-.53 1.48-1.05.18-.52.18-.96.13-1.05-.05-.1-.2-.16-.42-.27-.22-.1-1.3-.64-1.5-.71-.2-.08-.35-.11-.5.1-.14.22-.57.72-.7.86-.13.15-.26.17-.48.06-.22-.1-.93-.34-1.77-1.1-.66-.58-1.1-1.3-1.23-1.52-.13-.22-.01-.34.1-.45.1-.1.22-.25.33-.38.1-.13.14-.22.22-.36.07-.15.03-.28-.02-.38-.06-.11-.5-1.22-.7-1.66-.17-.43-.36-.37-.5-.37Z"
      />
    </svg>
  );
}

function DiscordGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Discord" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12.7 3.7a10.5 10.5 0 0 0-2.6-.8l-.3.6a9.8 9.8 0 0 0-3.6 0l-.3-.6c-.9.15-1.8.43-2.6.8C1.7 6.1 1.3 8.4 1.5 10.7c1.1.82 2.2 1.3 3.2 1.6l.66-1.07c-.38-.14-.74-.32-1.08-.53l.26-.2a7.5 7.5 0 0 0 6.92 0l.26.2c-.34.2-.7.39-1.08.53l.66 1.07c1-.3 2.1-.78 3.2-1.6.26-2.7-.43-5-1.8-7ZM6.1 9.4c-.58 0-1.05-.54-1.05-1.2s.46-1.2 1.05-1.2 1.06.54 1.05 1.2c0 .66-.46 1.2-1.05 1.2Zm3.8 0c-.58 0-1.05-.54-1.05-1.2s.46-1.2 1.05-1.2 1.06.54 1.05 1.2c0 .66-.46 1.2-1.05 1.2Z"
      />
    </svg>
  );
}

function MailGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Mail" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.2 3.8h11.6a.8.8 0 0 1 .8.8v6.8a.8.8 0 0 1-.8.8H2.2a.8.8 0 0 1-.8-.8V4.6a.8.8 0 0 1 .8-.8Zm0 .7 5.8 4 5.8-4"
      />
    </svg>
  );
}

function BriefDocGlyph() {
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

function ChatGptGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="ChatGPT" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <circle cx="8" cy="3.6" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="11.8" cy="5.8" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="11.8" cy="10.2" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="8" cy="12.4" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="4.2" cy="10.2" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="4.2" cy="5.8" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function ClaudeGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Claude" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        d="M8 1.8v12.4M1.8 8h12.4M3.6 3.6l8.8 8.8M12.4 3.6 3.6 12.4"
      />
    </svg>
  );
}

function GeminiGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" data-brand="Gemini" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M8 1.3c.65 3.6 2.9 5.85 6.7 6.7-3.8.85-6.05 3.1-6.7 6.7-.65-3.6-2.9-5.85-6.7-6.7C5.1 7.15 7.35 4.9 8 1.3Z"
      />
    </svg>
  );
}

/** Decorative destination icon cluster placed on the right side of export buttons. */
export function ExportIconCluster({ kind }: { kind: ExportIconKind }) {
  if (kind === 'client') {
    return (
      <span className="btn-dest-icons" aria-hidden="true">
        <WhatsAppGlyph />
        <DiscordGlyph />
        <MailGlyph />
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
      <span className="btn-dest-plus">+</span>
    </span>
  );
}
