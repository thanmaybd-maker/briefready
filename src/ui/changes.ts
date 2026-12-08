/**
 * One source of truth for "what changed": everything here is derived from the draft and the review on
 * each render, so an answer saved anywhere (the brief, the one-by-one step, Let AI decide, the editor)
 * shows up at once in the updated request, the updated findings, the client questions and every copy.
 */
import { contradictsExclusion } from './guide';
import { DECISIONS, DISPLAY_ORDER, type DecisionKey, type Draft, type DraftField, type DraftQuestion, type Review } from '../engine';

const TITLE: Record<string, string> = Object.fromEntries(DECISIONS.map((d) => [d.key, d.title]));

export type NowStatus = 'client' | 'ai' | 'you' | 'open';

export interface DecisionChange {
  key: DecisionKey;
  title: string;
  before: { label: 'confirmed' | 'unclear' | 'missing'; text: string };
  now: { status: NowStatus; text: string; by: string };
}

/** Who settled a field, in words for a tag. */
export function settledBy(field: DraftField): { status: NowStatus; by: string } {
  if (field.decidedByAi) {
    const aiLabel = field.decidedBy && field.decidedBy !== 'Rules' ? `Chosen by ${field.decidedBy}` : field.decidedBy === 'Rules' ? 'Chosen by BriefReady’s rules' : 'Chosen by AI';
    return { status: 'ai', by: field.customWording ? `${aiLabel} + custom wording` : aiLabel };
  }
  if (field.customWording) return { status: 'you', by: 'Custom wording' };
  if (field.answeredInReview || field.edited) return { status: 'you', by: 'Your answer' };
  return field.value?.trim() ? { status: 'client', by: 'The client said' } : { status: 'open', by: 'Still open' };
}

/** Before (what the rules read in the client's words) and now (what the brief says), per decision. */
export function decisionChanges(draft: Draft, review: Review): DecisionChange[] {
  return DISPLAY_ORDER.map((key) => {
    const decision = review.decisions.find((d) => d.key === key);
    const field = draft.fields.find((f) => f.key === key);
    const findings = review.findings.filter((f) => f.decision === key && !f.dismissed);
    const label = (decision?.label ?? 'missing') as 'confirmed' | 'unclear' | 'missing';
    const unclearQuote = findings.find((f) => f.label === 'unclear')?.spans[0]?.text;
    const before = label === 'confirmed'
      ? { label, text: findings.find((f) => f.label === 'confirmed' || f.userConfirmed)?.value ?? field?.original ?? 'Confirmed' }
      : label === 'unclear'
        ? { label, text: unclearQuote ? `“${unclearQuote}” is unclear` : 'Unclear' }
        : { label, text: 'Not mentioned' };
    const s = field ? settledBy(field) : { status: 'open' as const, by: 'Still open' };
    const text = field?.customWording
      ? field.value ?? ''
      : field?.decidedByAi || field?.answeredInReview
        ? field.reviewAnswer ?? field.value ?? ''
        : field?.value ?? '';
    return { key, title: TITLE[key] ?? key, before, now: { ...s, text: text.trim() || 'To be confirmed with the client' } };
  });
}

export function settledCount(draft: Draft): number {
  return draft.fields.filter((f) => f.value?.trim()).length;
}

/** The request as it reads now: the client's words, plus every decision since, each with who made it. */
export function updatedRequestLines(draft: Draft, review: Review): { title: string; text: string; by: string; status: NowStatus }[] {
  return decisionChanges(draft, review)
    .filter((c) => c.now.status !== 'open')
    .map((c) => ({ title: c.title, text: c.now.text, by: c.now.by, status: c.now.status }));
}

export function updatedRequestText(draft: Draft, review: Review): string {
  const lines = updatedRequestLines(draft, review);
  const open = decisionChanges(draft, review).filter((c) => c.now.status === 'open').map((c) => c.title.toLowerCase());
  const out = [`Original request: “${review.request.trim()}”`, '', 'Updated request:'];
  lines.forEach((l) => out.push(`- ${l.title}: ${l.text}${l.status === 'ai' ? ' (AI pick, to confirm)' : ''}`));
  if (open.length) out.push('', `Still to confirm with the client: ${open.join(', ')}.`);
  return out.join('\n') + '\n';
}

/* ---------- client questions ---------- */

const STYLE_WORD = /\b(?:modern|clean|minimal\w*|sleek|simple|premium|luxur\w*|elegant|fun|playful|bold|professional|corporate|fresh|contemporary)\b/i;

/**
 * Up to three built-in short replies the client can pick, in the client's own voice, plus any custom reply
 * choices added on Step 3. With the draft given, a built-in reply that names something the client ruled out
 * ("Online payments" after "No online payments") is left out; a custom choice the freelancer typed stays.
 */
export function clientOptions(q: DraftQuestion, draft?: Draft): string[] {
  const all = presetOptions(q);
  const ruledOut = draft?.fields.find((f) => f.key === 'exclusions')?.value?.trim() ?? '';
  const base = !ruledOut || q.decision === 'exclusions' ? all : all.filter((o) => !contradictsExclusion(o, ruledOut));
  const custom = q.customOptions ?? [];
  if (!custom.length) return base;
  const out = [...base];
  const seen = new Set(out.map((s) => s.toLowerCase()));
  for (const c of custom) {
    const t = c.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** A question the freelancer added (no field) gets no built-in replies: only the custom ones fit it. */
function presetOptions(q: DraftQuestion): string[] {
  switch (q.decision) {
    case 'deliverable': return ['A website', 'A mobile app', 'Both, website first'];
    case 'deadline': return ['Within 2–3 weeks of design approval', 'Within 1–2 months', 'No fixed date yet, flexible'];
    case 'pages': return ['Home, About, Services, Contact', 'One page with sections', 'Not sure, please recommend'];
    case 'features': return ['Just a contact form', 'Contact plus booking or payments', 'Not sure, please recommend'];
    case 'integrations': return ['Nothing at launch', 'WhatsApp, maps or a booking tool', 'Online payments'];
    case 'content': return ['I will write all the text', 'Please write it for me', 'You draft it, I approve'];
    case 'assets':
      return STYLE_WORD.test(q.text)
        ? ['Clean and minimal, lots of white space', 'Bold and colourful', 'I will send 2–3 sites I like']
        : ['I will send my logo, photos and colours', 'Please create the logo and photos', 'Use stock images for now'];
    case 'platform': return ['Whatever you recommend', 'WordPress', 'A custom build'];
    case 'hosting': return ['I already have hosting and a domain', 'Please set them up for me', 'Not sure'];
    case 'budget': return ['I have a fixed budget and will share it', 'Please quote first', 'Flexible for the right result'];
    case 'acceptance': return ['I approve it in writing at the end', 'Two rounds of changes, then sign-off', 'I review a preview link'];
    case 'exclusions': return ['Nothing else for now', 'I will list what is not included', 'Not sure yet'];
    default: return [];
  }
}

export function openQuestions(draft: Draft): DraftQuestion[] {
  return draft.questions.filter((q) => q.included && q.text.trim());
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/**
 * A message ready to paste into WhatsApp, email or a chat: numbered questions, each with lettered quick
 * replies, so a busy client can answer "1A, 2C" in seconds.
 */
export function clientMessage(draft: Draft): string {
  const qs = openQuestions(draft);
  const assumed = draft.fields.filter((f) => f.decidedByAi && f.value?.trim());
  if (!qs.length && !assumed.length) return 'Thanks for the details. I have everything I need to prepare a quote.\n';
  const lines = qs.length
    ? [
      'Hi! Thanks for sharing the project. A few quick questions so I can quote accurately.',
      'Reply with the number and a letter, like “1A, 2C”, or just write your own answer.',
      '',
    ]
    : [
      'Hi! Thanks for sharing the project. Before I prepare a quote, could you check what I have assumed?',
      '',
    ];
    qs.forEach((q, i) => {
    lines.push(`${i + 1}. ${q.text.replace(/\s+/g, ' ').trim()}`);
    clientOptions(q, draft).forEach((o, j) => lines.push(`   ${LETTERS[j] ?? String(j + 1)}) ${o}`));
    lines.push('');
  });
  if (assumed.length) {
    lines.push('I have assumed the following. Tell me if any of it is wrong:');
    for (const f of assumed) {
      const text = (f.reviewAnswer ?? f.value!).replace(/\s+/g, ' ').trim();
      lines.push(`- ${f.title}: ${text}`);
    }
    lines.push('');
  }
  lines.push('Thanks!');
  return lines.join('\n') + '\n';
}
