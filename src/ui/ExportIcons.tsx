import { useId } from 'react';
import type { AiAssistantId } from '../utils/handoff';

/**
 * Compact, realistic destination brand icons so users see at a glance where each export goes:
 * - client: WhatsApp + Gmail
 * - brief: Structured Markdown / Brief Document
 * - prompt: ChatGPT, Claude, Gemini, Grok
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

export function DownloadGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8 2.2v7.6m0 0-3-3m3 3 3-3M2.8 11.8v1.2a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.2"
      />
    </svg>
  );
}

// Brand paths adapted from Lobe Icons 1.107.0 (MIT). See public/LobeIcons-LICENSE.txt.
export function ChatGptGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 24 24" data-brand="ChatGPT" aria-hidden="true" focusable="false" fill="currentColor" fillRule="evenodd">
      <path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z" />
    </svg>
  );
}

export function ClaudeGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 24 24" data-brand="Claude" aria-hidden="true" focusable="false">
      <path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757" fillRule="nonzero" />
    </svg>
  );
}

export function GeminiGlyph() {
  const gradient = useId();
  return (
    <svg className="btn-dest-svg" viewBox="0 0 24 24" data-brand="Gemini" aria-hidden="true" focusable="false">
      <path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="#3186FF" />
      <path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill={"url(#" + gradient + "0)"} />
      <path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill={"url(#" + gradient + "1)"} />
      <path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill={"url(#" + gradient + "2)"} />
      <defs>
        <linearGradient gradientUnits="userSpaceOnUse" id={gradient + "0"} x1="7" x2="11" y1="15.5" y2="12">
          <stop stopColor="#08B962" />
          <stop offset="1" stopColor="#08B962" stopOpacity="0" />
        </linearGradient>
        <linearGradient gradientUnits="userSpaceOnUse" id={gradient + "1"} x1="8" x2="11.5" y1="5.5" y2="11">
          <stop stopColor="#F94543" />
          <stop offset="1" stopColor="#F94543" stopOpacity="0" />
        </linearGradient>
        <linearGradient gradientUnits="userSpaceOnUse" id={gradient + "2"} x1="3.5" x2="17.5" y1="13.5" y2="12">
          <stop stopColor="#FABC12" />
          <stop offset=".46" stopColor="#FABC12" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function GrokGlyph() {
  return (
    <svg className="btn-dest-svg" viewBox="0 0 24 24" data-brand="Grok" aria-hidden="true" focusable="false" fill="currentColor" fillRule="evenodd">
      <path d="M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815" />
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
    </span>
  );
}
