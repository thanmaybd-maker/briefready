/**
 * Assembles a Review from findings: decision statuses, readiness, the brief
 * (Confirmed only), the deliverables checklist, ranked client questions and
 * the grounding report. Pure: the UI can flip `userConfirmed` / `dismissed`
 * on findings and call `buildReview` again without touching any span.
 */
import type {
  BriefField, ChecklistItem, ClauseReading, ClientQuestion, DecisionKey, DecisionStatus, Finding, GroundingReport, Label, Review, SourceSpan,
} from './types';
import { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
import { shortName } from './interpret';

const MAX_QUESTIONS = 7;

export function buildReview(request: string, extracted: Finding[], speakers: SourceSpan[] = [], clauses?: ClauseReading[]): Review {
  const isEmpty = !request.trim();
  const live = extracted.filter((f) => f.kind !== 'missing');
  const findings: Finding[] = [...live];

  for (const d of DECISIONS) {
    if (!live.some((f) => f.decision === d.key && !f.dismissed)) {
      findings.push({
        id: `${d.key}-missing`, decision: d.key, kind: 'missing', label: 'missing', value: d.title, spans: [],
        reason: isEmpty ? 'No request yet.' : 'The request does not mention this.', source: 'rules',
      });
    }
  }

  const decisions = DISPLAY_ORDER.map((key) => decisionStatus(key, findings));
  const confirmed = decisions.filter((d) => d.label === 'confirmed').length;
  const brief = DISPLAY_ORDER.map((key) => briefField(key, findings, decisions));
  const checklist = buildChecklist(findings, decisions);
  const questions = isEmpty ? [] : buildQuestions(findings, decisions);
  const grounding = verifyGrounding(request, findings, brief);

  return {
    request, isEmpty, findings, decisions, readiness: { confirmed, total: 12 }, brief, checklist, questions, grounding, speakers,
    ...(clauses ? { clauses } : {}),
  };
}

/* --------------------------------------------------------------- decisions */

function isOn(f: Finding): boolean {
  return !f.dismissed && f.kind !== 'missing';
}

function counts(f: Finding): 'confirmed' | 'unclear' | null {
  if (!isOn(f)) return null;
  if (f.userConfirmed) return 'confirmed';
  return f.label === 'confirmed' ? 'confirmed' : f.label === 'unclear' ? 'unclear' : null;
}

/** Urgency or price words do not unsettle a deadline or budget that is already stated exactly. */
function isSoft(f: Finding, all: Finding[]): boolean {
  if (f.kind !== 'vague' || (f.decision !== 'deadline' && f.decision !== 'budget')) return false;
  return all.some((o) => o.decision === f.decision && o.kind === 'item' && counts(o) === 'confirmed');
}

function decisionStatus(key: DecisionKey, findings: Finding[]): DecisionStatus {
  const mine = findings.filter((f) => f.decision === key && isOn(f));
  let label: Label = 'missing';
  if (mine.some((f) => counts(f) === 'unclear' && !isSoft(f, mine))) label = 'unclear';
  else if (mine.some((f) => counts(f) === 'confirmed')) label = 'confirmed';
  else if (mine.some((f) => counts(f) === 'unclear')) label = 'unclear';
  return { ...META[key], label, findingIds: findings.filter((f) => f.decision === key).map((f) => f.id) };
}

/* ------------------------------------------------------------------- brief */

function displayValue(f: Finding): string {
  return f.userConfirmed && f.label !== 'confirmed' ? `${f.value} (confirmed by you)` : f.value;
}

function briefField(key: DecisionKey, findings: Finding[], decisions: DecisionStatus[]): BriefField {
  const support = findings.filter((f) => f.decision === key && counts(f) === 'confirmed');
  const status = decisions.find((d) => d.key === key)!;
  const values = unique(support.map(displayValue));
  return {
    key,
    title: META[key].title,
    value: values.length ? values.join('; ') : null,
    partial: values.length > 0 && status.label === 'unclear',
    findingIds: support.map((f) => f.id),
  };
}

/* --------------------------------------------------------------- checklist */

function buildChecklist(findings: Finding[], decisions: DecisionStatus[]): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  const add = (kind: ChecklistItem['kind'], f: Finding, text: string) =>
    out.push({ id: `check-${f.id}`, kind, text, open: false, findingIds: [f.id] });

  const confirmed = (key: DecisionKey) => findings.filter((f) => f.decision === key && counts(f) === 'confirmed');
  for (const f of confirmed('deliverable')) add('deliverable', f, displayValue(f));
  for (const f of confirmed('pages')) add('page', f, displayValue(f));
  for (const f of confirmed('features')) add('feature', f, displayValue(f));
  for (const f of confirmed('integrations')) add('integration', f, displayValue(f));
  // Who supplies what, and measurable limits, travel with the checklist so they survive copy and export.
  for (const f of findings.filter((x) => x.facet === 'responsibility' && counts(x) === 'confirmed')) add('responsibility', f, displayValue(f));
  for (const f of findings.filter((x) => x.facet === 'constraint' && counts(x) === 'confirmed')) add('constraint', f, displayValue(f));
  for (const f of confirmed('exclusions')) add('exclusion', f, `Not included: ${displayValue(f)}`);

  for (const key of ['deliverable', 'pages', 'features', 'integrations'] as DecisionKey[]) {
    const d = decisions.find((x) => x.key === key)!;
    if (d.label !== 'confirmed') {
      out.push({ id: `check-open-${key}`, kind: 'open', text: `${META[key].title}: To be confirmed`, open: true, findingIds: d.findingIds });
    }
  }
  return dedupeChecklist(out);
}

function dedupeChecklist(items: ChecklistItem[]): ChecklistItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = `${i.kind}|${i.text.toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* --------------------------------------------------------------- questions */

const MISSING_Q: Record<DecisionKey, string> = {
  deliverable: 'What exactly should be built: a website, an online store, an app or something else?',
  deadline: 'By what date does this need to be live?',
  pages: 'Which pages do you need at launch (for example Home, About, Services, Contact)?',
  features: 'What should visitors be able to do on it, for example contact you, book, pay or log in?',
  budget: 'What budget have you set for this project?',
  content: 'Who will write the text for the pages, and when will it be ready?',
  integrations: 'Does it need to connect to any other service, such as payments, WhatsApp, maps or a booking tool?',
  platform: 'Do you prefer a platform (for example WordPress, Webflow or custom code), or should I choose?',
  assets: 'Do you have a logo, brand colours and photos, or should I source them?',
  hosting: 'Do you already have a domain and hosting, or should I set them up?',
  acceptance: 'How will you decide the work is finished, who signs it off, and how many rounds of changes are included?',
  exclusions: 'Is there anything you definitely do not want included at this stage?',
};

const VAGUE_Q: Record<string, (q: string) => string> = {
  assets: (q) => `You wrote "${q}". What does that look like to you? Please share two or three websites you like.`,
  deadline: (q) => `You wrote "${q}". What exact date does this need to go live?`,
  features: (q) => `You wrote "${q}". Which features must the first version include?`,
  pages: (q) => `You wrote "${q}". How many pages do you need at launch, and which ones?`,
  acceptance: (q) => `You wrote "${q}". How will you check this when the work is delivered?`,
  budget: (q) => `You wrote "${q}". What budget range have you set?`,
};

const PRIORITY: Record<string, number> = { conflict: 0, tension: 1, alternative: 2, review: 2.5, hedge: 3, item: 4, vague: 5, exclusion: 6 };

/** Deliverables that make page, hosting, platform and integration questions relevant. */
const WEB_DELIVERABLE_RE = /^(?:website|website redesign|landing page|online store|web app|portfolio website|mobile app)$/i;
const WEB_HEAD_RE = /\b(?:web ?sites?|site|app|application|portal|platform|store|shop|page|dashboard|extension|plugin|software|system|tool)\b/i;

/**
 * 'web' when a confirmed deliverable is a site or app, 'other' when every confirmed deliverable is
 * something else (a film, a workbook, a brochure), 'unknown' when nothing is confirmed.
 */
function medium(findings: Finding[]): { kind: 'web' | 'other' | 'unknown'; name: string } {
  const ds = findings.filter((f) => f.decision === 'deliverable' && counts(f) === 'confirmed' && (f.kind === 'item'));
  if (!ds.length) return { kind: 'unknown', name: '' };
  const web = ds.some((f) => WEB_DELIVERABLE_RE.test(f.value) || WEB_HEAD_RE.test(shortName(f.value)));
  // A commissioned piece of work keeps the client's own casing ("PowerPoint training deck"); a lexicon value is lowercased.
  const d = ds[0]!;
  const quoted = d.spans[0]?.text ?? '';
  const name = quoted.toLowerCase() === d.value.toLowerCase() ? shortName(quoted) : shortName(d.value).toLowerCase();
  return { kind: web ? 'web' : 'other', name };
}

/** Web-only prompts are dropped for a film or a workbook; the rest name the actual deliverable. */
const OTHER_MEDIUM_SKIP = new Set<DecisionKey>(['pages', 'hosting', 'platform', 'integrations']);
const OTHER_MISSING_Q: Partial<Record<DecisionKey, (n: string) => string>> = {
  deadline: (n) => `By what date do you need the ${n} delivered?`,
  features: (n) => `Beyond what you described, what must the ${n} include?`,
  content: (n) => `Who will provide the text, data or script for the ${n}, and when will it be ready?`,
  assets: (n) => `Which source files, images or brand assets will you provide for the ${n}, and when?`,
  acceptance: (n) => `How will you decide the ${n} is finished, who signs it off, and how many rounds of changes are included?`,
};

function buildQuestions(findings: Finding[], decisions: DecisionStatus[]): ClientQuestion[] {
  const out: ClientQuestion[] = [];
  // P0 decisions keep the fixed order. Below P0, a decision the client actually wrote about
  // (Unclear, with their words to quote) is asked before a generic prompt for a Missing one,
  // so the seven-question cap never drops "who supplies the photos?" in favour of "which platform?".
  const rank = (d: DecisionStatus) => (d.tier === 'P0' ? 0 : d.label === 'unclear' ? 1 : 2);
  const ordered = [...decisions].sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  const m = medium(findings);
  for (const d of ordered) {
    if (out.length >= MAX_QUESTIONS) break;
    if (d.label === 'confirmed') continue;
    if (d.label === 'missing') {
      if (m.kind === 'other' && OTHER_MEDIUM_SKIP.has(d.key)) continue;
      const other = m.kind === 'other' ? OTHER_MISSING_Q[d.key] : undefined;
      out.push({ id: `q-${d.key}`, decision: d.key, tier: d.tier, text: other ? other(m.name) : MISSING_Q[d.key], quotes: [] });
      continue;
    }
    const open = findings
      .filter((f) => f.decision === d.key && counts(f) === 'unclear')
      .sort((a, b) => (PRIORITY[a.kind] ?? 9) - (PRIORITY[b.kind] ?? 9));
    const f = open[0];
    if (!f) continue;
    const quotes = f.spans.map((s) => s.text);
    out.push({ id: `q-${d.key}`, decision: d.key, tier: d.tier, text: questionFor(f, quotes), quotes });
  }
  return out;
}

function questionFor(f: Finding, quotes: string[]): string {
  const q = quotes[0] ?? f.value;
  switch (f.kind) {
    case 'conflict': {
      const list = quotes.map((x) => `"${x}"`).join(' and ');
      if (f.decision === 'deadline') return `You mentioned ${list}. Which date is the real deadline?`;
      if (f.decision === 'pages') return `You mentioned ${list}. How many pages do you need?`;
      if (f.reason.startsWith('The request both rules')) return `You wrote ${list}. Is ${f.value.toLowerCase()} needed or not?`;
      return `You mentioned ${list}. Which one is correct?`;
    }
    case 'tension':
      if (f.decision === 'deadline') return `You wrote "${quotes[0]}" and "${quotes[1]}". When will the text be ready, and is the launch date fixed?`;
      return `You wrote "${quotes[0]}" but also asked for "${quotes[1]}". Which of these must be in the first version?`;
    case 'alternative':
      if (f.decision === 'pages') return `You wrote "${q}". How many pages exactly, and which ones?`;
      return `You wrote ${quotes.map((x) => `"${x}"`).join(' and ')}. Which one should I go with?`;
    case 'hedge':
      if (f.decision === 'budget') return `You wrote "${q}". What is the maximum budget?`;
      if (f.decision === 'deadline') return `You wrote "${q}". What exact date does this need to go live?`;
      if (f.decision === 'pages') return `You wrote "${q}". How many pages do you need at launch, and which ones?`;
      if (f.decision === 'platform') return `You wrote "${q}". Which platform should I use?`;
      return `You wrote "${q}". Is this needed at launch, later, or not at all?`;
    case 'vague':
      return (VAGUE_Q[f.decision] ?? ((x: string) => `You wrote "${x}". Can you say exactly what you need here?`))(q);
    case 'exclusion':
      return `You wrote "${q}". Can you confirm this is out of scope?`;
    case 'review':
      return `You wrote "${q}". What exactly should this do, and is it part of the first version?`;
    default:
      if (f.decision === 'content') return `You wrote "${q}". Who will write the text, and when will it be ready?`;
      if (f.decision === 'assets') return `You wrote "${q}". Who will provide the logo and images, and when?`;
      if (f.decision === 'hosting') return `You mentioned "${q}". Do you already have a domain and hosting, or should I set them up?`;
      if (f.decision === 'deadline') return `You wrote "${q}". What exact date does this need to go live?`;
      if (f.decision === 'acceptance') return `You wrote "${q}". Who signs off the finished work, and what must it pass first?`;
      return `You wrote "${q}". Can you confirm exactly what you need here?`;
  }
}

/* --------------------------------------------------------------- grounding */

export function verifyGrounding(request: string, findings: Finding[], brief: BriefField[]): GroundingReport {
  let checked = 0;
  let matched = 0;
  for (const f of findings) {
    if (f.kind === 'missing') continue;
    for (const s of f.spans) {
      checked++;
      if (s.doc === 'request' && s.start >= 0 && s.end <= request.length && s.start < s.end && request.slice(s.start, s.end) === s.text) matched++;
    }
  }
  const ids = new Set(findings.map((f) => f.id));
  const invented = brief.filter((b) => b.value !== null && (b.findingIds.length === 0 || b.findingIds.some((id) => !ids.has(id)))).length;
  const missingWithSpans = findings.some((f) => f.kind === 'missing' && f.spans.length > 0);
  const confirmedWithoutSpans = findings.some((f) => f.label === 'confirmed' && f.kind !== 'missing' && f.spans.length === 0 && !f.userConfirmed);
  return { checked, matched, invented, ok: matched === checked && invented === 0 && !missingWithSpans && !confirmedWithoutSpans };
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
