/**
 * WhatsApp export lines the client never typed (critic audit C2, 12 Dec, inside the Round 3 window). The end-to-end
 * encryption banner made "not even WhatsApp, can read" a confirmed "WhatsApp" feature, and the new .txt import makes
 * that banner the first line of every imported chat. System lines and placeholders are blanked with spaces of the same
 * length, so nothing in them is quoted or read as a date, and every other quote stays an exact substring.
 */
import { describe, expect, it } from 'vitest';
import { blankChatNotices } from '../chat-notices';
import { analyze } from '../analyze';
import { createDraft, recordSentQuestions } from '../draft';
import { presetReplies } from '../options';
import { analyzeReply } from '../reply';
import type { Finding, Review } from '../types';

const NOW = new Date('2026-12-12T09:00:00+05:30');
const on = (f: Finding) => !f.dismissed && f.kind !== 'missing';
const quotes = (r: Review) => r.findings.filter(on).flatMap((f) => f.spans.map((s) => s.text.toLowerCase()));
const verbatim = (r: Review, text: string) => r.findings.every((f) => f.spans.every((s) => s.doc !== 'request' || text.slice(s.start, s.end) === s.text));

const ANDROID = [
  '12/12/26, 9:41 pm - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
  '12/12/26, 9:42 pm - Riya: This message was deleted',
  '12/12/26, 9:42 pm - Riya: <Media omitted>',
  '12/12/26, 9:43 pm - Riya: Need a portfolio website for my interior design studio, 6 pages, budget 75k.',
  '12/12/26, 9:44 pm - Riya: No online payments.',
].join('\n');

const IOS = [
  '‎[12/12/26, 9:41:05 PM] Riya: ‎Messages and calls are end-to-end encrypted. Only people in this chat can read, listen to, or share them.',
  '[12/12/26, 9:42:10 PM] Riya: ‎image omitted',
  '[12/12/26, 9:42:30 PM] Riya: <attached: 00000012-PHOTO-2026-12-12-21-42-30.jpg>',
  '[12/12/26, 9:43:00 PM] Riya: Need a website for my bakery with a menu page and a contact form <This message was edited>',
].join('\n');

describe('blankChatNotices', () => {
  it('keeps the length, so every offset stays exact', () => {
    for (const t of [ANDROID, IOS, ANDROID.replace(/\n/g, '\r\n')]) expect(blankChatNotices(t)).toHaveLength(t.length);
  });

  it('blanks the encryption banner, deleted messages and media placeholders, and keeps real messages', () => {
    const out = blankChatNotices(ANDROID);
    expect(out).not.toMatch(/encrypted|WhatsApp|deleted|omitted/);
    expect(out).toContain('Need a portfolio website for my interior design studio');
    expect(out).toContain('No online payments.');
  });

  it('handles the iPhone export format, its invisible marks and the edited marker', () => {
    const out = blankChatNotices(IOS);
    expect(out).not.toMatch(/encrypted|omitted|attached|This message was edited/);
    expect(out).toContain('Need a website for my bakery with a menu page and a contact form');
  });

  it('leaves ordinary text alone', () => {
    const t = 'We sell on WhatsApp today. Need a website with a WhatsApp chat button by 12/01/27.';
    expect(blankChatNotices(t)).toBe(t);
  });
});

describe('a WhatsApp export reviewed as a request', () => {
  it('confirms nothing from the banner and still reads the real messages', () => {
    const r = analyze(ANDROID, { now: NOW });
    expect(quotes(r).some((q) => q.includes('whatsapp'))).toBe(false);
    expect(quotes(r).some((q) => q.includes('deleted') || q.includes('omitted'))).toBe(false);
    expect(r.findings.some((f) => on(f) && f.decision === 'budget' && f.label === 'confirmed')).toBe(true);
    expect(r.findings.some((f) => on(f) && f.kind === 'exclusion' && f.spans.some((s) => /online payments/i.test(s.text)))).toBe(true);
    expect(verbatim(r, ANDROID)).toBe(true);
  });

  it('still confirms WhatsApp when the client asks for it', () => {
    const t = `${ANDROID}\n12/12/26, 9:45 pm - Riya: Please add a WhatsApp chat button on every page.`;
    const r = analyze(t, { now: NOW });
    expect(r.findings.some((f) => on(f) && f.label === 'confirmed' && f.spans.some((s) => /whatsapp chat button/i.test(s.text)))).toBe(true);
    expect(verbatim(r, t)).toBe(true);
  });

  it('reads the iPhone export without the edited marker in any value', () => {
    const r = analyze(IOS, { now: NOW });
    expect(quotes(r).some((q) => q.includes('edited') || q.includes('encrypted') || q.includes('omitted'))).toBe(false);
    expect(verbatim(r, IOS)).toBe(true);
  });
});

it('keeps a compact iOS message after an invisible header and ignores the media placeholder', () => {
  const text = '\uFEFF[12/12/26, 9:41:19 PM] Riya:\u200E<Media omitted>\r\n[12/12/26, 9:42:20 PM] Riya:Need a website. Budget 40k. Live before 1 Feb.';
  const r = analyze(text, { now: NOW });
  expect(r.findings.some(f => on(f) && f.decision === 'budget' && /40/.test(f.value))).toBe(true);
  expect(r.findings.some(f => on(f) && f.decision === 'deadline' && f.spans.some(s => /1 Feb/.test(s.text)))).toBe(true);
  expect(quotes(r).join(' ')).not.toMatch(/omitted|Riya/i);
  expect(verbatim(r, text)).toBe(true);
});

describe('a WhatsApp export pasted as the client reply', () => {
  it('makes no change from the banner or placeholders', () => {
    const request = 'Need a website for my bakery with menu and online cake orders. Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';
    const review = analyze(request, { now: NOW });
    const draft = recordSentQuestions(createDraft(review), (q) => presetReplies(q));
    const reply = [
      '12/12/26, 9:41 pm - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.',
      '12/12/26, 9:50 pm - Asha: <Media omitted>',
      '12/12/26, 9:51 pm - Asha: This message was deleted',
    ].join('\n');
    const a = analyzeReply({ request, replies: [] }, review, draft, reply, { now: NOW });
    expect(a.changes).toEqual([]);
    expect(a.unmatched).toEqual([]);
  });
});

describe('chat export timestamps are message times, not deadlines (critic audit C3)', () => {
  const lines = (...msgs: string[]) => msgs.map((m, i) => `12/12/26, 9:4${i} pm - Riya: ${m}`).join('\n');

  it.each([
    ['live before 1 Feb', '1 Feb'],
    ['go live by 20 January', '20 January'],
    ['we need it live on 5 March', '5 March'],
  ])('"%s" in a timestamped chat is the deadline, not a feature', (phrase, date) => {
    const t = lines(`Need a portfolio website, 6 pages, budget 75k, ${phrase}.`, 'No online payments.');
    const r = analyze(t, { now: NOW });
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline' && f.spans.some((s) => s.text.includes(date)))).toBe(true);
    expect(r.findings.some((f) => on(f) && f.decision === 'features' && f.spans.some((s) => /live/i.test(s.text)))).toBe(false);
    expect(verbatim(r, t)).toBe(true);
  });

  it('a chat with no deadline does not take a message time as one', () => {
    const r = analyze(lines('Need a portfolio website with 6 pages.', 'Budget 75k.'), { now: NOW });
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline')).toBe(false);
  });
});

describe('launch phrases in a list are deadlines, not features (critic audit C3)', () => {
  it.each(['go live by 20 January', 'ready by Diwali', 'live before 1 Feb'])('"%s" in a list adds no feature', (phrase) => {
    const t = `For launch: home page, gallery, contact form, ${phrase}.`;
    const r = analyze(t, { now: NOW });
    expect(r.findings.some((f) => on(f) && f.decision === 'features' && f.spans.some((s) => /live|ready/i.test(s.text)))).toBe(false);
    expect(r.findings.some((f) => on(f) && f.decision === 'deadline')).toBe(true);
  });

  it.each(['live streaming', 'launch offer banner', 'live scores'])('"%s" in a list is still a requested thing', (thing) => {
    const r = analyze(`For launch: home page, ${thing}, contact form.`, { now: NOW });
    expect(r.findings.some((f) => on(f) && f.label === 'confirmed' && f.spans.some((s) => s.text.toLowerCase().includes(thing)))).toBe(true);
  });
});
