/**
 * Assembles a Review from findings: decision statuses, readiness, the brief
 * (Confirmed only), the deliverables checklist, ranked client questions and
 * the grounding report. Pure: the UI can flip `userConfirmed` / `dismissed`
 * on findings and call `buildReview` again without touching any span.
 */
import type {
  BriefField, ChecklistItem, LaterValue, ClauseContext, ClauseReading, ClientQuestion, DecisionKey, DecisionStatus, DocText, Finding, GroundingReport, Label, ReplyDoc, Review, SourceSpan,
} from './types';
import { DECISIONS, DISPLAY_ORDER, META } from './lexicon';
import { dependencyQuestion } from './dependencies';
import { shortName } from './interpret';

/** Show all open client questions at once (up to 30, matching the shared link limit); any overflow waits in reserve. */
export const MAX_QUESTIONS = 30;

const PAYMENT_FEATURE_RE = /\b(?:online payments?|payment processing|payment gateway|checkout)\b/i;
const FORMAT_QUALIFIER_RE =
  /^(?:(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?)\s+only|only\s+(?:pdf|csv|xlsx|excel|json|xml|png|svg|mp3|mp4|jpg|jpeg|webp|docx?|pptx?))$/i;
const CROSS_SPEAKER_REASON_RE = /^(.+?) requested this, but (.+?) said "(.+)"\./;

function isPaymentFeature(f: Finding): boolean {
  return f.decision === 'features' && f.kind !== 'exclusion' && PAYMENT_FEATURE_RE.test(f.value) && !/^guest\s+checkout$/i.test(f.value);
}

function isAbstained(f: Finding): boolean {
  return Boolean((f.abstainedCategory || f.tentativeFiling) && !f.userConfirmed);
}

/** A finding the person dismissed, or a later reply settled: it stays as history but no longer counts. */
function isRetired(f: Finding): boolean {
  return Boolean(f.dismissed || f.supersededBy);
}

/** True when a finding marked `confirmed` violates typed FindingRelation invariants. */
export function hasInvalidConfirmedRelation(f: Finding): boolean {
  if (f.kind === 'missing' || isRetired(f) || f.userConfirmed) return false;
  if (f.label !== 'confirmed') return false;
  if (f.abstainedCategory || f.tentativeFiling) return true;
  if (f.relation?.phase === 'historical' || f.relation?.ambiguous) return true;
  if (f.decision === 'budget' && f.relation?.monetaryRole !== 'project_price') return true;
  if (f.decision === 'deadline' && f.relation?.milestoneRole !== 'launch') return true;
  if (isPaymentFeature(f) && f.relation?.userPaymentEvidence !== true) return true;
  return false;
}

function invalidRelationReason(f: Finding): string {
  if (f.relation?.phase === 'historical') return 'Described as historical context, not confirmed for this release.';
  if (f.decision === 'budget') return 'An amount is mentioned, but its role as the project budget is unconfirmed.';
  if (f.decision === 'deadline') return 'A date is mentioned, but its role as the launch deadline is unconfirmed.';
  if (isPaymentFeature(f)) return 'Payment wording lacks evidence of a user-facing payment or checkout feature.';
  return f.reason || 'Relation is ambiguous and requires confirmation.';
}

/** Validates typed FindingRelation invariants upstream of brief and checklist generation. */
function validateRelationsUpstream(findings: Finding[]): Finding[] {
  return findings.map((f) => {
    if (!hasInvalidConfirmedRelation(f)) return f;
    return {
      ...f,
      label: 'unclear',
      reason: invalidRelationReason(f),
      relation: f.relation ? { ...f.relation, ambiguous: true } : { polarity: 'unclear', phase: 'unknown', ambiguous: true },
    };
  });
}

export function buildReview(
  request: string,
  extracted: Finding[],
  speakers: SourceSpan[] = [],
  clauses?: ClauseReading[],
  clauseContexts?: ClauseContext[],
  replies?: ReplyDoc[],
): Review {
  const isEmpty = !request.trim();
  const live = validateRelationsUpstream(extracted.filter((f) => f.kind !== 'missing'));
  const findings: Finding[] = [...live];

  for (const d of DECISIONS) {
    if (!live.some((f) => f.decision === d.key && !isRetired(f) && !isAbstained(f) && !isLaterScoped(f))) {
      const onlyLater = live.some((f) => f.decision === d.key && isLaterScoped(f));
      findings.push({
        id: `${d.key}-missing`, decision: d.key, kind: 'missing', label: 'missing', value: d.title, spans: [],
        reason: isEmpty ? 'No request yet.' : onlyLater ? 'Only mentioned for a later phase, so nothing is confirmed for the launch.' : 'The request does not mention this.', source: 'rules',
      });
    }
  }

  const decisions = DISPLAY_ORDER.map((key) => decisionStatus(key, findings));
  const confirmed = decisions.filter((d) => d.label === 'confirmed').length;
  const brief = DISPLAY_ORDER.map((key) => briefField(key, findings, decisions));
  const checklist = buildChecklist(findings, decisions);
  const ranked = isEmpty ? [] : buildQuestions(findings, decisions);
  const questions = ranked.slice(0, MAX_QUESTIONS);
  const laterQuestions = ranked.slice(MAX_QUESTIONS);
  const docs: DocText = { request };
  for (const r of replies ?? []) docs[`reply-${r.index}`] = r.text;
  const grounding = verifyGrounding(docs, findings, brief);

  return {
    request, isEmpty, findings, decisions, readiness: { confirmed, total: 12 }, brief, checklist, questions, grounding, speakers,
    ...(laterQuestions.length ? { laterQuestions } : {}),
    ...(clauses ? { clauses } : {}),
    ...(clauseContexts ? { clauseContexts } : {}),
    ...(replies?.length ? { replies } : {}),
  };
}

/* --------------------------------------------------------------- decisions */

function isOn(f: Finding): boolean {
  return !isRetired(f) && f.kind !== 'missing' && !isAbstained(f);
}

/** Decisions whose items can sit in a Later list. */
const LATER_KEYS: DecisionKey[] = ['deliverable', 'pages', 'features', 'integrations'];

/** A firm finding the client wants after launch: confirmed, but kept out of the launch scope. */
function isLaterScoped(f: Finding): boolean {
  if (f.kind === 'missing' || f.kind === 'exclusion' || isRetired(f) || isAbstained(f)) return false;
  if (!LATER_KEYS.includes(f.decision) || f.relation?.phase !== 'later') return false;
  if (f.userConfirmed) return true;
  return f.label === 'confirmed' && !hasInvalidConfirmedRelation(f);
}

function counts(f: Finding): 'confirmed' | 'unclear' | null {
  if (!isOn(f)) return null;
  if (isLaterScoped(f)) return null;
  if (f.userConfirmed) return 'confirmed';
  return f.label === 'confirmed' ? 'confirmed' : f.label === 'unclear' ? 'unclear' : null;
}

/** Urgency or price words do not unsettle a deadline or budget that is already stated exactly. */
function isSoft(f: Finding, all: Finding[]): boolean {
  if (f.kind !== 'vague' || (f.decision !== 'deadline' && f.decision !== 'budget')) return false;
  return all.some((o) => o.decision === f.decision && o.kind === 'item' && counts(o) === 'confirmed');
}

function hasBudgetCorePrice(mine: Finding[]): boolean {
  return mine.some((f) => counts(f) === 'confirmed' && f.facet !== 'constraint');
}

function decisionStatus(key: DecisionKey, findings: Finding[]): DecisionStatus {
  const mine = findings.filter((f) => f.decision === key && isOn(f));
  let label: Label = 'missing';
  if (mine.some((f) => counts(f) === 'unclear' && !isSoft(f, mine))) label = 'unclear';
  else if (key === 'budget' && mine.length > 0 && !hasBudgetCorePrice(mine)) label = 'unclear';
  else if (mine.some((f) => counts(f) === 'confirmed')) label = 'confirmed';
  else if (mine.some((f) => counts(f) === 'unclear')) label = 'unclear';
  return { ...META[key], label, findingIds: findings.filter((f) => f.decision === key && !isAbstained(f)).map((f) => f.id) };
}

/* ------------------------------------------------------------------- brief */

function displayValue(f: Finding): string {
  return f.userConfirmed && f.label !== 'confirmed' ? `${f.value} (confirmed by you)` : f.value;
}

function briefField(key: DecisionKey, findings: Finding[], decisions: DecisionStatus[]): BriefField {
  const support = findings.filter((f) => f.decision === key && counts(f) === 'confirmed');
  const status = decisions.find((d) => d.key === key)!;
  const values = unique(support.map(displayValue));
  const later = laterValues(findings.filter((f) => f.decision === key && isLaterScoped(f)));
  return {
    key,
    title: META[key].title,
    value: values.length ? values.join('; ') : null,
    partial: values.length > 0 && status.label === 'unclear',
    findingIds: support.map((f) => f.id),
    ...(later.length ? { later } : {}),
  };
}

/** One entry per distinct value (case-insensitive), with every finding behind it. */
function laterValues(fs: Finding[]): LaterValue[] {
  const byKey = new Map<string, LaterValue>();
  for (const f of fs) {
    const value = displayValue(f);
    const k = value.trim().toLowerCase();
    const have = byKey.get(k);
    if (have) have.findingIds.push(f.id);
    else byKey.set(k, { value, findingIds: [f.id] });
  }
  return [...byKey.values()];
}

/* --------------------------------------------------------------- checklist */

function buildChecklist(findings: Finding[], decisions: DecisionStatus[]): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  const add = (kind: ChecklistItem['kind'], f: Finding, text: string) =>
    out.push({ id: `check-${f.id}`, kind, text, open: false, findingIds: [f.id], ...(isLaterScoped(f) ? { phase: 'later' as const } : {}) });
  const withLater = (key: DecisionKey) => findings.filter((f) => f.decision === key && (counts(f) === 'confirmed' || isLaterScoped(f)));

  const confirmed = (key: DecisionKey) => findings.filter((f) => f.decision === key && counts(f) === 'confirmed');
  for (const f of withLater('deliverable')) add('deliverable', f, displayValue(f));
  for (const f of withLater('pages')) add('page', f, displayValue(f));
  for (const f of withLater('features')) add('feature', f, displayValue(f));
  for (const f of withLater('integrations')) add('integration', f, displayValue(f));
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
    const k = `${i.kind}|${i.phase ?? 'launch'}|${i.text.toLowerCase()}`;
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

interface ScoredQuestion {
  band: number;
  severity: number;
  order: number;
  q: ClientQuestion;
}

function findingSeverity(f: Finding): number {
  if (f.kind === 'conflict' || f.kind === 'tension') return 0;
  if (f.kind === 'review' && (FORMAT_QUALIFIER_RE.test(f.value.trim()) || /format restriction/i.test(f.reason))) return 0.5;
  if (f.kind === 'alternative' || f.kind === 'review' || f.abstainedCategory) return 1;
  if (f.kind === 'hedge' || f.kind === 'item') return 2;
  return 3;
}

function buildQuestions(findings: Finding[], decisions: DecisionStatus[]): ClientQuestion[] {
  // Rank-before-cap: generate and score ALL candidate questions; the caller keeps MAX_QUESTIONS and reserves the rest.
  // Bands keep Rules findings strictly above AI-only additions and prioritize grounded unresolved
  // ambiguities over generic P1/P2 Missing templates:
  //   Band 0: Rules P0 Unclear (grounded unresolved price, scope, authority, format qualifier, deadline)
  //   Band 1: P0 Missing (or AI-enriched P0 Unclear) in fixed P0 order
  //   Band 2: Rules P1/P2 Unclear & Rules abstainedCategory clarifications (by severity, then order)
  //   Band 3: AI-only P1/P2 Unclear & AI abstainedCategory clarifications (by severity, then order)
  //   Band 4: Generic P1/P2 Missing templates (by fixed order)
  const candidates: ScoredQuestion[] = [];
  const m = medium(findings);

  for (const d of decisions) {
    if (d.key === 'acceptance' && d.label === 'confirmed') {
      const accText = findings
        .filter((f) => f.decision === 'acceptance' && counts(f) === 'confirmed')
        .map((f) => f.value)
        .join(' ');
      const hasRounds =
        /\b(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:rounds?\s+of\s+)?(?:free\s+)?(?:revisions?|changes|edits)|revisions?\s+(?:based\s+on|(?:are\s+|will\s+be\s+)?included))\b/i.test(accText);
      const hasSignOff =
        /\b(?:signs?[- ]?off|signed[- ]off|signing[- ]off|approv(?:ed|es|al|e)|definition\s+of\s+done|acceptance\s+criteria|(?:complete|done|finished)\s+(?:once|when|means)|before\s+the\s+final\s+(?:milestone|payment)|(?:final\s+)?(?:nod|go[- ]?ahead|green\s+light|thumbs\s+up)|test(?:ed|ing)?\s+(?:it\s+|everything\s+)?(?:end[- ]to[- ]end|on\s+|before)|must\s+(?:load|pass|work))\b/i.test(accText);
      if (hasRounds && !hasSignOff) {
        candidates.push({
          band: 4,
          severity: 4,
          order: d.order,
          q: {
            id: 'q-acceptance',
            decision: 'acceptance',
            tier: d.tier,
            text: 'How will you decide the work is finished, and who signs it off?',
            quotes: [],
          },
        });
      }
      continue;
    }
    if (d.label === 'confirmed') continue;
    if (d.label === 'missing') {
      if (m.kind === 'other' && OTHER_MEDIUM_SKIP.has(d.key)) continue;
      const other = m.kind === 'other' ? OTHER_MISSING_Q[d.key] : undefined;
      candidates.push({
        band: d.tier === 'P0' ? 1 : 4,
        severity: 4,
        order: d.order,
        q: { id: `q-${d.key}`, decision: d.key, tier: d.tier, text: other ? other(m.name) : MISSING_Q[d.key], quotes: [] },
      });
      continue;
    }

    const open = findings
      .filter((f) => f.decision === d.key && counts(f) === 'unclear')
      .sort((a, b) => {
        const srcDiff = (a.source === 'ai' ? 1 : 0) - (b.source === 'ai' ? 1 : 0);
        if (srcDiff !== 0) return srcDiff;
        return (PRIORITY[a.kind] ?? 9) - (PRIORITY[b.kind] ?? 9);
      });
    const f = open[0];
    if (!f) {
      if (d.key === 'budget') {
        candidates.push({
          band: d.tier === 'P0' ? 1 : 4,
          severity: 4,
          order: d.order,
          q: { id: `q-${d.key}`, decision: d.key, tier: d.tier, text: MISSING_Q[d.key], quotes: [] },
        });
      }
      continue;
    }

    const hasRulesUnclear = open.some((x) => x.source !== 'ai');
    const quotes = f.spans.map((s) => s.text);
    const band =
      d.tier === 'P0'
        ? hasRulesUnclear
          ? 0
          : 1
        : hasRulesUnclear
          ? 2
          : 3;

    candidates.push({
      band,
      severity: findingSeverity(f),
      order: d.order,
      q: { id: `q-${d.key}`, decision: d.key, tier: d.tier, text: questionFor(f, quotes), quotes },
    });
  }

  // Grounded clarification candidates for abstained-category findings (never flip their fallback decision).
  // A clause the rules already confirmed part of is understood ("rotate as I scroll" inside "Make the hero
  // vase rotate as I scroll, like their Three.js intro"), so asking what it applies to repeats it.
  const confirmedSpans = findings.filter((f) => counts(f) === 'confirmed').flatMap((f) => f.spans);
  const placed = (f: Finding) => f.spans.some((sp) => confirmedSpans.some((c) => c.doc === sp.doc && c.start < sp.end && c.end > sp.start));
  const abstained = findings.filter((f) => !isRetired(f) && isAbstained(f) && !placed(f));
  for (const f of abstained) {
    const quotes = f.spans.map((s) => s.text);
    const qText = abstainedQuestionFor(f, quotes);
    candidates.push({
      band: f.source === 'ai' ? 3 : 2,
      severity: findingSeverity(f),
      order: META[f.decision].order,
      q: {
        id: `q-unassigned-${f.id}`,
        decision: f.decision,
        tier: META[f.decision].tier,
        text: qText,
        quotes,
      },
    });
  }

  candidates.sort((a, b) => a.band - b.band || a.severity - b.severity || a.order - b.order);
  const seenTexts = new Set<string>();
  const uniqueQuestions: ClientQuestion[] = [];
  for (const { q } of candidates) {
    const key = q.text.trim().toLowerCase();
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    uniqueQuestions.push(q);
  }
  return uniqueQuestions;
}

/**
 * True for a "which part does this apply to?" question about a clause no field could take. Its decision
 * is only a fallback, so it is shown as "To clarify" and never answered by "Let AI decide".
 */
export function isClarification(q: { id: string }): boolean {
  return q.id.startsWith('q-unassigned-');
}

function abstainedQuestionFor(f: Finding, quotes: string[]): string {
  const q = quotes[0] ?? f.value;
  if (FORMAT_QUALIFIER_RE.test(q.trim())) {
    return `You wrote "${q}". Which output, file, or artifact must be ${q}?`;
  }
  if (f.tentativeFiling) return `You wrote "${q}". Should this be included at launch, left for later, or kept out of scope?`;
  return `You wrote "${q}". Which part of the project does this apply to, and is it required for this release?`;
}

function questionFor(f: Finding, quotes: string[]): string {
  const q = quotes[0] ?? f.value;
  switch (f.kind) {
    case 'conflict': {
      const cross = CROSS_SPEAKER_REASON_RE.exec(f.reason);
      if (cross && quotes.length >= 2) {
        const [, speakerA, speakerB] = cross;
        return `${speakerA} requested "${quotes[0]}", but ${speakerB} said "${quotes[1]}". Who has final authority on whether ${f.value.toLowerCase()} is included in this release?`;
      }
      const list = quotes.map((x) => `"${x}"`).join(' and ');
      if (f.decision === 'deadline') return `You mentioned ${list}. Which date is the real deadline?`;
      if (f.decision === 'pages') return `You mentioned ${list}. How many pages do you need?`;
      if (f.reason.startsWith('The request both rules')) return `You wrote ${list}. Is ${f.value.toLowerCase()} needed or not?`;
      if (f.reason.startsWith('The request first asked for this')) return `You wrote ${list}. Should ${f.value.toLowerCase()} be included in this release or dropped?`;
      return `You mentioned ${list}. Which one is correct?`;
    }
    case 'tension':
      if (f.dependency) {
        const dq = dependencyQuestion(f, quotes);
        if (dq) return dq;
      }
      if (f.decision === 'deadline') return `You wrote "${quotes[0]}" and "${quotes[1]}". When will the text be ready, and is the launch date fixed?`;
      if (f.decision === 'pages' && /names only (\d+) pages/i.test(f.reason)) {
        const listedCount = /names only (\d+) pages/i.exec(f.reason)?.[1] ?? '';
        const listedNames = quotes.slice(1).join(', ');
        return `You wrote "${quotes[0]}" but named only ${listedCount} pages (${listedNames}). Which page is missing, or should the count be ${listedCount}?`;
      }
      if (f.decision === 'pages') return `You wrote "${quotes[0]}" but also listed "${quotes[1]}". How many pages should be in launch scope, and which ones?`;
      if (/how users access/i.test(f.reason)) {
        return `You wrote "${quotes[0]}" and "${quotes[1]}". How should users access this without a login (for example via a private link or magic link)?`;
      }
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
      if (FORMAT_QUALIFIER_RE.test(q.trim()) || /format restriction/i.test(f.reason)) {
        return `You wrote "${q}". Which output, file, or artifact must be ${q}?`;
      }
      return `You mentioned "${q}". What should it include, and do you need it at launch?`;
    default:
      if (f.decision === 'content') return `You wrote "${q}". Who will write the text, and when will it be ready?`;
      if (f.decision === 'assets' && /\b3d\b|\bmodels?\b/i.test(q)) return `You wrote "${q}". Should I create the 3D model (quoted separately), or work from your photos?`;
      if (f.decision === 'assets') return `You wrote "${q}". Who will provide the logo and images, and when?`;
      if (f.decision === 'hosting') return `You mentioned "${q}". Do you already have a domain and hosting, or should I set them up?`;
      if (f.decision === 'deadline') return `You wrote "${q}". What exact date does this need to go live?`;
      if (f.decision === 'budget' && /range/i.test(f.reason)) return `You wrote "${q}". What exact budget within that range are you aiming for?`;
      if (f.decision === 'budget') return `You wrote "${q}". Is this the project budget or another figure?`;
      if (f.decision === 'acceptance') return `You wrote "${q}". Who signs off the finished work, and what must it pass first?`;
      return `You wrote "${q}". Can you confirm exactly what you need here?`;
  }
}

/* --------------------------------------------------------------- grounding */

/**
 * Checks every quote against the exact text it claims to come from. Round 2 passed the request string;
 * Round 3 passes every message (request + replies) so a quote from a client reply is checked against
 * that reply. A quote naming a document that is not supplied never matches.
 */
export function verifyGrounding(docs: string | DocText, findings: Finding[], brief: BriefField[]): GroundingReport {
  const texts: DocText = typeof docs === 'string' ? { request: docs } : docs;
  let checked = 0;
  let matched = 0;
  let invalidRelations = 0;
  const byId = new Map<string, Finding>();
  let duplicateId = false;
  for (const f of findings) {
    if (byId.has(f.id)) duplicateId = true;
    byId.set(f.id, f);
    if (f.kind === 'missing') continue;
    if (hasInvalidConfirmedRelation(f)) invalidRelations++;
    for (const s of f.spans) {
      checked++;
      const source = texts[s.doc];
      if (typeof source === 'string' && s.start >= 0 && s.end <= source.length && s.start < s.end && source.slice(s.start, s.end) === s.text) matched++;
    }
  }
  const invented = brief.filter((b) =>
    b.value !== null && (
      b.findingIds.length === 0 ||
      b.findingIds.some((id) => {
        const f = byId.get(id);
        return !f || f.kind === 'missing' || isRetired(f);
      })
    ),
  ).length;
  const laterInvented = brief.some((b) => (b.later ?? []).some((l) => !l.findingIds.length || l.findingIds.some((id) => {
    const f = byId.get(id);
    return !f || f.kind === 'missing' || isRetired(f) || f.spans.length === 0;
  })));
  const missingWithSpans = findings.some((f) => f.kind === 'missing' && f.spans.length > 0);
  const nonMissingWithoutSpans = findings.some((f) => f.kind !== 'missing' && f.spans.length === 0 && !f.userConfirmed);
  return {
    checked,
    matched,
    invented,
    invalidRelations,
    ok: matched === checked && invented === 0 && !laterInvented && invalidRelations === 0 && !missingWithSpans && !nonMissingWithoutSpans && !duplicateId,
  };
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
