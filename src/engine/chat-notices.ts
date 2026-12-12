/**
 * WhatsApp chat exports carry lines the client never typed: the end-to-end encryption banner, group events, security
 * code notices, and placeholders for deleted messages, media and calls. Read as text, "not even WhatsApp, can read or
 * listen to them" became a confirmed "WhatsApp" feature (critic audit C2, 12 Dec). These are blanked with spaces of the
 * same length before anything is read, so nothing in them can be quoted or read as a date, and every other offset
 * stays exact. The original text is never changed: quotes are still sliced from what the person pasted.
 *
 * A timestamped export line with no "Name:" sender is a system line in any language (every message has a sender), so
 * it is blanked whole. A message whose whole body is a known notice or placeholder is blanked whole too, sender
 * included, and Android's "<This message was edited>" suffix is blanked from the end of a message.
 */

const LEAD = String.raw`^[‎‏﻿]*`;
const DATE = String.raw`\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4},?\s+`;
const TIME = String.raw`\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[ap]\.?\s*m\.?)?`;
/** Android "12/12/26, 9:41 pm - ", iPhone "[12/12/26, 9:41:05 PM] ", WhatsApp Web "[9:41 pm, 12/12/2026] ". */
const TIMESTAMP = new RegExp(
  `${LEAD}(?:\\[${DATE}${TIME}\\]\\s*|${DATE}${TIME}\\s*[-–]\\s+|\\[${TIME},\\s*\\d{1,2}[\\/.-]\\d{1,2}[\\/.-]\\d{2,4}\\]\\s*)`,
  'i',
);
const SENDER = /^[^:\n]{1,60}:\s*/;
const INVISIBLE = /[‎‏‪-‮⁦-⁩﻿]/g;

/** A whole message body that is a notice or a placeholder, not something the client wrote. */
const NOTICE_FULL = new RegExp(
  [
    String.raw`<media omitted>`,
    String.raw`(?:image|video|audio|sticker|gif|document|contact card|photo|voice message)\s+omitted`,
    String.raw`<attached:[^>\n]*>`,
    String.raw`this message was deleted\.?`,
    String.raw`you deleted this message\.?`,
    String.raw`missed (?:voice|video|group voice|group video) call(?:,.*)?`,
    String.raw`waiting for this message\.?(?: this may take a while\.?)?`,
    String.raw`<this message was edited>`,
    String.raw`messages (?:and calls )?(?:to this (?:chat|group) )?are (?:now )?(?:secured with )?end-to-end encrypt.*`,
    String.raw`your security code with .{1,60} changed\..*`,
    String.raw`.{1,60} (?:created group|added you|joined using this group's invite link|changed the subject|changed this group's icon|changed the group description|changed their phone number).*`,
    String.raw`disappearing messages (?:are on|were turned (?:on|off)|now on).*`,
  ].map((p) => `^(?:${p})$`).join('|'),
  'i',
);
const EDITED_SUFFIX = /\s*<this message was edited>\s*$/i;
/** Cheap test: only text that could hold an export line or a placeholder is scanned line by line. */
const MAYBE = /\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|omitted|deleted|<attached:|<this message was edited>|end-to-end encrypt/i;

const blank = (s: string) => ' '.repeat(s.length);
const isNotice = (body: string) => NOTICE_FULL.test(body.replace(INVISIBLE, '').trim());

function blankLine(line: string): string {
  const ts = TIMESTAMP.exec(line);
  let out = line;
  if (ts) {
    const rest = line.slice(ts[0].length);
    const sender = SENDER.exec(rest);
    if (!sender) return isNotice(rest) ? blank(line) : line;
    const bodyStart = ts[0].length + sender[0].length;
    if (isNotice(line.slice(bodyStart))) return blank(line);
    // Some exports omit the space after the sender. Remove just that prefix without moving offsets.
    if (sender[0].endsWith(':')) out = blank(line.slice(0, bodyStart)) + line.slice(bodyStart);
  } else if (isNotice(line)) {
    return blank(line);
  }
  const edited = EDITED_SUFFIX.exec(out);
  if (edited) out = out.slice(0, edited.index) + blank(out.slice(edited.index));
  return out;
}

export function blankChatNotices(text: string): string {
  if (!MAYBE.test(text)) return text;
  let out = '';
  let changed = false;
  let start = 0;
  while (start <= text.length) {
    const nl = text.indexOf('\n', start);
    const end = nl === -1 ? text.length : nl;
    const cr = end > start && text[end - 1] === '\r' ? 1 : 0;
    const line = text.slice(start, end - cr);
    const next = blankLine(line);
    if (next !== line) changed = true;
    out += next + text.slice(end - cr, nl === -1 ? end : end + 1);
    if (nl === -1) break;
    start = nl + 1;
  }
  return changed ? out : text;
}

const QUOTED_MAYBE = /(?:^\s*>|wrote:|-----Original Message-----|Forwarded message|^_{5,})/im;
const ON_WROTE_LINE_RE = /^\s*On\s+.+\bwrote:\s*$/i;
const ON_LEAD_LINE_RE = /^\s*On\s+\S.*\S\s*$/i;
const WROTE_CONT_RE = /^\s*.+\bwrote:\s*$/i;
const EMAIL_DIVIDER_RE = /^\s*(?:-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}|_{5,})\s*$/i;
const EMAIL_HEADER_RE = /^\s*(?:From|Sent|To|Subject|Date|Cc|Reply-To):\s+\S/i;

/** Splits text into line bounds treating `\r\n`, `\n`, and bare `\r` identically. */
export function scanLineBounds(text: string): { start: number; bodyEnd: number; eolEnd: number }[] {
  const lines: { start: number; bodyEnd: number; eolEnd: number }[] = [];
  let pos = 0;
  for (const m of text.matchAll(/\r\n?|\n/g)) {
    const end = m.index;
    const eolEnd = end + m[0].length;
    lines.push({ start: pos, bodyEnd: end, eolEnd });
    pos = eolEnd;
  }
  lines.push({ start: pos, bodyEnd: text.length, eolEnd: text.length });
  return lines;
}

/**
 * Blanks quoted email reply history (`>` lines, "On ... wrote:" attributions, and
 * "-----Original Message-----" / header tails) with equal-length spaces so KF-11
 * quoted thread text is ignored while every reply span offset stays exact across LF, CRLF, and CR.
 */
export function blankQuotedEmail(text: string): string {
  if (!QUOTED_MAYBE.test(text)) return text;
  const lines = scanLineBounds(text);

  let seenReplyBody = false;
  let blankRest = false;
  let changed = false;
  let out = '';

  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i]!;
    const raw = text.slice(cur.start, cur.bodyEnd);
    const nextRaw = i + 1 < lines.length ? text.slice(lines[i + 1]!.start, lines[i + 1]!.bodyEnd) : '';
    const prevRaw = i > 0 ? text.slice(lines[i - 1]!.start, lines[i - 1]!.bodyEnd) : '';
    const eol = text.slice(cur.bodyEnd, cur.eolEnd);
    let hide = blankRest;

    if (!hide) {
      if (/^\s*>/.test(raw)) {
        hide = true;
      } else if (ON_WROTE_LINE_RE.test(raw)) {
        hide = true;
        if (seenReplyBody && EMAIL_HEADER_RE.test(nextRaw)) {
          blankRest = true;
        }
      } else if (ON_LEAD_LINE_RE.test(raw) && WROTE_CONT_RE.test(nextRaw)) {
        hide = true;
      } else if (i > 0 && WROTE_CONT_RE.test(raw) && ON_LEAD_LINE_RE.test(prevRaw)) {
        hide = true;
        if (seenReplyBody && EMAIL_HEADER_RE.test(nextRaw)) {
          blankRest = true;
        }
      } else if (seenReplyBody && EMAIL_DIVIDER_RE.test(raw)) {
        hide = true;
        blankRest = true;
      } else if (seenReplyBody && EMAIL_HEADER_RE.test(raw) && EMAIL_HEADER_RE.test(nextRaw)) {
        hide = true;
        blankRest = true;
      }
    }

    if (!hide && raw.trim().length > 0) {
      seenReplyBody = true;
    }
    if (hide && raw.length > 0) {
      changed = true;
      out += blank(raw) + eol;
    } else {
      out += raw + eol;
    }
  }
  return changed ? out : text;
}
