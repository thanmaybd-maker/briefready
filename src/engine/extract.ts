/**
 * Turns a request into findings. Every finding carries exact spans of the
 * original text; nothing here invents a value the text does not state.
 */
import * as chrono from 'chrono-node';
import type { DecisionKey, Finding, FindingKind, Label, SourceSpan } from './types';
import {
  BUDGET_CUE_RE, CURRENT_STATE_RE, DATE_SUBJECT_RE, REQUEST_VERB_RE, DEADLINE_CUE_RE, DEFER_RE, HEDGE_RE, PRICE_CONTEXT_RE, HOSTING_OWNER_RE, HOSTING_RE, ITEM_PATTERNS, MONEY_RE,
  NEGATION_POST_RE, NEGATION_PRE_RE, OPTIONS_CUE_RE, PAGE_COUNT_RE, PAGE_NAMES, PAGE_RANGE_RE,
  SPEED_CONTEXT_RE, STATEMENT_PATTERNS, VAGUE_TERMS, toNumber,
} from './lexicon';
import { overlapsAny, phraseAround, rangeAt, segment, trimRange, type Range, type Structure } from './segment';

const ACCEPTANCE_RE = new RegExp(STATEMENT_PATTERNS.find((p) => p.decision === 'acceptance')!.re.source, 'i');

type CandKind = 'item' | 'pagecount' | 'pagerange' | 'pagename' | 'date' | 'money' | 'statement' | 'vague';

interface Candidate {
  decision: DecisionKey;
  value: string;
  start: number;
  end: number;
  kind: CandKind;
  complex?: boolean;
  label?: Label;
  reason?: string;
  category?: string;
  /** Normalised comparison key for conflicts (ISO date, page count, amount). */
  key?: string;
}

/** Decisions whose items can be excluded by a negation ("no login"). */
const EXCLUDABLE = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'platform']);

export interface ExtractResult {
  findings: Finding[];
  speakers: SourceSpan[];
}

export function extract(request: string, now: Date = new Date()): ExtractResult {
  const st = segment(request);
  const speakers: SourceSpan[] = st.speakers.map((r) => span(request, r));
  if (!request.trim()) return { findings: [], speakers };

  let cands = collect(st, now);
  cands = cands.filter((c) => !overlapsAny(st.speakers, c.start, c.end));
  cands = resolveOverlaps(cands);

  const hedges = matches(request, HEDGE_RE);
  const negPre = matches(request, NEGATION_PRE_RE);
  const negPost = matches(request, NEGATION_POST_RE);

  const findings: Finding[] = [];
  const itemFindings: { f: Finding; c: Candidate; clause: Range }[] = [];

  for (const c of cands) {
    const clause = rangeAt(st.clauses, c.start) ?? { start: 0, end: request.length };
    const clauseText = request.slice(clause.start, clause.end);
    const describesToday = CURRENT_STATE_RE.test(clauseText) && !REQUEST_VERB_RE.test(clauseText);
    if (describesToday && c.kind === 'vague') continue; // "Right now everything happens on WhatsApp"
    if (describesToday && c.kind === 'item' && (c.decision === 'features' || c.decision === 'integrations' || c.decision === 'platform')) {
      findings.push(make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }], 'Described as how things work today, not asked for.'));
      continue;
    }
    if (c.kind === 'vague') {
      findings.push(make(request, c.decision, 'vague', 'unclear', c.value, [{ start: c.start, end: c.end }], c.reason ?? 'Vague wording.'));
      continue;
    }
    if (c.kind === 'statement') {
      findings.push(make(request, c.decision, 'item', c.label ?? 'confirmed', c.value, [{ start: c.start, end: c.end }], c.reason ?? ''));
      continue;
    }

    const hedge = hedgeFor(st, clause, c, hedges);
    const negated = EXCLUDABLE.has(c.decision) && isNegated(clause, c, negPre, negPost);

    if (negated) {
      const sp = hedge ? [union(hedge, c)] : [{ start: c.start, end: c.end }];
      findings.push({
        ...make(request, 'exclusions', 'exclusion', hedge ? 'unclear' : 'confirmed', c.value, sp,
          hedge ? 'An exclusion stated tentatively.' : 'The client explicitly does not want this.'),
        isExclusion: true,
      });
      continue;
    }
    if (c.kind === 'pagerange') {
      findings.push(make(request, 'pages', 'alternative', 'unclear', c.value, [hedge ? union(hedge, c) : { start: c.start, end: c.end }],
        'A range or choice of page counts, not one number.'));
      continue;
    }
    if (hedge) {
      const deferred = DEFER_RE.test(request.slice(hedge.start, hedge.end));
      findings.push(make(request, c.decision, 'hedge', 'unclear', c.value, [union(hedge, c)],
        deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : 'Stated tentatively, so it may not be needed at launch.'));
      continue;
    }
    const label: Label = c.label ?? 'confirmed';
    const f = make(request, c.decision, 'item', label, c.value, [{ start: c.start, end: c.end }], c.reason ?? 'Stated in the request.');
    itemFindings.push({ f, c, clause });
  }

  findings.push(...groupAlternatives(request, st, itemFindings));
  let out = resolveIncludeExclude(request, st, findings);
  out = resolveConflicts(request, out);
  out = addTensions(request, st, out, cands);
  out = dedupe(out);
  return { findings: out, speakers };
}

/* ------------------------------------------------------------------ collect */

function collect(st: Structure, now: Date): Candidate[] {
  const text = st.text;
  const out: Candidate[] = [];

  for (const p of ITEM_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const start = m.index;
      const end = start + m[0].length;
      const sentence = rangeAt(st.sentences, start) ?? { start: 0, end: text.length };
      if (p.accept && !p.accept({
        before: text.slice(Math.max(0, start - 30), start),
        after: text.slice(end, end + 30),
        match: m[0],
        sentence: text.slice(sentence.start, sentence.end),
      })) continue;
      const value = p.valueFromMatch ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : p.value;
      out.push({ decision: p.decision, value, start, end, kind: 'item', complex: p.complex });
    }
  }

  for (const m of text.matchAll(PAGE_RANGE_RE)) {
    out.push({ decision: 'pages', value: `${m[0].replace(/[- ]pages?$/i, '').trim()} pages`, start: m.index, end: m.index + m[0].length, kind: 'pagerange' });
  }
  for (const m of text.matchAll(PAGE_COUNT_RE)) {
    const numWord = m[0].replace(/^a /i, '').split(/[- ]/)[0] ?? '';
    const n = toNumber(numWord);
    if (n === null) continue;
    out.push({ decision: 'pages', value: n === 1 ? '1 page' : `${n} pages`, start: m.index, end: m.index + m[0].length, kind: 'pagecount', key: String(n) });
  }
  const names = pageNames(st);
  out.push(...names);
  // "Home and About, maybe a blog": a blog listed with page names is a page.
  const pageSentences = new Set(names.map((c) => (rangeAt(st.sentences, c.start) ?? { start: 0 }).start));
  for (const c of out) {
    if (c.decision === 'features' && c.value === 'Blog' && pageSentences.has((rangeAt(st.sentences, c.start) ?? { start: 0 }).start)) {
      c.decision = 'pages';
      c.value = 'Blog page';
    }
  }

  for (const r of chrono.en.GB.parse(text, now, { forwardDate: true })) {
    const certainDay = r.start.isCertain('day') || r.start.isCertain('weekday');
    if (!certainDay && !r.start.isCertain('month')) continue;
    let start = r.index;
    const end = r.index + r.text.replace(/\.$/, '').length;
    const before = text.slice(Math.max(0, start - 8), start);
    const endOf = /end of\s*$/i.exec(before);
    if (endOf && !/^end of/i.test(r.text)) start -= endOf[0].length;
    const clause = rangeAt(st.clauses, r.index) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    const nearby = text.slice(Math.max(0, start - 60), Math.min(text.length, end + 20));
    const isDuration = /^(?:within|in)\b/i.test(r.text) || /\bfrom now\b/i.test(r.text);
    if (!isDuration && !DEADLINE_CUE_RE.test(clauseText) && !DEADLINE_CUE_RE.test(nearby)) continue;
    const subject = lastSubject(text.slice(clause.start, start));
    if (subject && subject.group !== 'launch') {
      // A date for the text, images, a draft or a payment is a milestone, not the launch deadline.
      if (subject.group === 'content' || subject.group === 'assets') {
        const s0 = clause.start + subject.index;
        out.push({
          decision: subject.group, value: text.slice(s0, end), start: s0, end, kind: 'statement', label: 'unclear',
          reason: subject.group === 'content'
            ? 'A date for the text is given, but not who writes it.'
            : 'A date for images or brand files is given, but not who provides them.',
        });
      }
      continue;
    }
    const d = r.start.date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({
      decision: 'deadline',
      value: `${text.slice(start, end)} (${certainDay ? iso : iso.slice(0, 7)})`,
      start, end, kind: 'date', key: certainDay ? iso : iso.slice(0, 7),
      label: certainDay ? 'confirmed' : 'unclear',
      reason: certainDay ? 'A date is stated.' : 'Only a month is given, not a date.',
    });
  }

  for (const m of text.matchAll(MONEY_RE)) {
    const raw = m[0].trim();
    const clause = rangeAt(st.clauses, m.index) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    if (PRICE_CONTEXT_RE.test(clauseText) && !BUDGET_CUE_RE.test(clauseText)) continue; // "Tickets cost ₹500 each"

    out.push({ decision: 'budget', value: raw, start: m.index, end: m.index + raw.length, kind: 'money', key: raw.toLowerCase().replace(/\s+/g, '') });
  }

  for (const p of STATEMENT_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const clause = rangeAt(st.clauses, m.index) ?? { start: m.index, end: m.index + m[0].length };
      const r = trimRange(text, { start: Math.min(clause.start, m.index), end: Math.max(clause.end, m.index + m[0].length) });
      out.push({ decision: p.decision, value: text.slice(r.start, r.end), start: r.start, end: r.end, kind: 'statement', label: p.label, reason: p.reason });
    }
  }

  const hostingClauses = new Set<number>();
  for (const m of text.matchAll(HOSTING_RE)) {
    const clause = rangeAt(st.clauses, m.index);
    if (!clause || hostingClauses.has(clause.start)) continue;
    hostingClauses.add(clause.start);
    const r = trimRange(text, clause);
    const clauseText = text.slice(r.start, r.end);
    if (ACCEPTANCE_RE.test(clauseText)) continue; // "Done means all pages live on our domain"
    const owned = HOSTING_OWNER_RE.test(clauseText);
    out.push({
      decision: 'hosting', value: clauseText, start: r.start, end: r.end, kind: 'statement',
      label: owned ? 'confirmed' : 'unclear',
      reason: owned ? 'The request says who provides or sets up hosting and domain.' : 'Hosting or domain is mentioned, but not who provides it.',
    });
  }

  for (const v of VAGUE_TERMS) {
    for (const m of text.matchAll(v.re)) {
      const start = m.index;
      const word = /^asap\.$/i.test(m[0]) ? m[0].slice(0, -1) : m[0]; // "ASAP." ends a sentence
      const end = start + word.length;
      const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
      const clauseText = text.slice(clause.start, clause.end);
      if (v.category === 'speed' && !/^(?:a\.?s\.?a\.?p\.?|as soon as possible|urgent(?:ly)?|rush(?:ed)?)$/i.test(m[0]) && !SPEED_CONTEXT_RE.test(clauseText)) continue;
      let decision = v.decision;
      if (v.category === 'scope' && /^\s*(?:\w+\s+){0,2}pages?\b/i.test(text.slice(end, end + 30))) decision = 'pages';
      out.push({ decision, value: word, start, end, kind: 'vague', category: v.category, reason: v.why });
    }
  }

  return out;
}

function pageNames(st: Structure): Candidate[] {
  const text = st.text;
  const raw: { c: Candidate; sentence: Range }[] = [];
  for (const p of PAGE_NAMES) {
    for (const m of text.matchAll(p.re)) {
      const start = m.index;
      const end = start + m[0].length;
      const word = m[0];
      const after = text.slice(end, end + 20);
      if (/^\s*(?:forms?|buttons?|details|block|info(?:rmation)?|me\b|you\b|bar\b)/i.test(after)) continue;
      if (/^home\b/i.test(word) && /^\s*(?:d[ée]cor|owners?|loans?|delivery|made|-based|services)/i.test(after)) continue;
      if (p.needsCapitalOrPage) {
        const capital = /^[A-Z]/.test(word);
        const qualified = /\b(?:page|section|us|me)\b/i.test(word);
        if (!capital && !qualified) continue;
      }
      const sentence = rangeAt(st.sentences, start) ?? { start: 0, end: text.length };
      raw.push({ c: { decision: 'pages', value: p.value, start, end, kind: 'pagename' }, sentence });
    }
  }
  return raw
    .filter(({ c, sentence }) => {
      const s = text.slice(sentence.start, sentence.end);
      if (/\b(?:pages?|sections?|navigation|menu|structure|sitemap)\b/i.test(s)) return true;
      if (/page|section/i.test(text.slice(c.start, c.end))) return true;
      const sameSentence = raw.filter((o) => o.sentence.start === sentence.start && o.c.value !== c.value);
      return sameSentence.length >= 1;
    })
    .map(({ c }) => c);
}

/* ------------------------------------------------------------- context rules */

function hedgeFor(st: Structure, clause: Range, c: Candidate, hedges: Range[]): Range | null {
  const text = st.text;
  const phrase = phraseAround(st, clause, c.start, c.end);
  let lead: Range | null = null;
  let best: Range | null = null;
  for (const h of hedges) {
    if (h.start >= c.start && h.end <= c.end) continue; // hedge word inside the item itself
    if (h.start < clause.start || h.end > clause.end) continue;
    if (h.start >= phrase.start && h.end <= phrase.end) {
      best = best ? union(best, h) : h;
      continue;
    }
    const before = text.slice(clause.start, h.start).trim();
    if (!lead && h.end <= c.start && before.split(/\s+/).filter(Boolean).length <= 2 && !/[,]/.test(before)) lead = h;
  }
  return best ?? lead;
}

function isNegated(clause: Range, c: Candidate, pre: Range[], post: Range[]): boolean {
  for (const n of pre) {
    if (n.end <= c.start && n.start >= clause.start) return true;
  }
  for (const n of post) {
    if (n.start >= c.end && n.end <= clause.end) return true;
  }
  return false;
}

/** Same-decision items in one clause joined by "or" become one alternative finding. */
function groupAlternatives(request: string, st: Structure, items: { f: Finding; c: Candidate; clause: Range }[]): Finding[] {
  const out: Finding[] = [];
  const used = new Set<Finding>();
  const byClause = new Map<string, { f: Finding; c: Candidate; clause: Range }[]>();
  for (const it of items) {
    const k = `${it.clause.start}:${it.f.decision}`;
    byClause.set(k, [...(byClause.get(k) ?? []), it]);
  }
  const groupable = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'platform', 'budget']);
  for (const group of byClause.values()) {
    const decision = group[0]!.f.decision;
    if (!groupable.has(decision)) continue;
    group.sort((a, b) => a.c.start - b.c.start);
    const chains: (typeof group)[] = [];
    let chain: typeof group = [group[0]!];
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1]!;
      const cur = group[i]!;
      const between = request.slice(prev.c.end, cur.c.start);
      if (/\b(?:or|either)\b|\//i.test(between) && !/\band\b/i.test(between)) chain.push(cur);
      else {
        chains.push(chain);
        chain = [cur];
      }
    }
    chains.push(chain);
    for (const ch of chains) {
      const clauseText = request.slice(ch[0]!.clause.start, ch[0]!.clause.end);
      const options = decision === 'platform' && OPTIONS_CUE_RE.test(clauseText);
      if (ch.length >= 2 || options) {
        ch.forEach((x) => used.add(x.f));
        const spans = ch.map((x) => ({ start: x.c.start, end: x.c.end }));
        const value = ch.map((x) => x.f.value).join(' or ');
        out.push(make(request, decision, 'alternative', 'unclear', options && ch.length === 1 ? `${value} (or another option)` : value, spans,
          options ? 'Options are offered rather than one choice.' : 'Two or more options are given, not one choice.'));
      }
    }
  }
  for (const it of items) if (!used.has(it.f)) out.push(it.f);
  void st;
  return out;
}

/** An item both excluded and asked for ("No login ... we need login") is a conflict: neither side is confirmed. */
function resolveIncludeExclude(request: string, st: Structure, findings: Finding[]): Finding[] {
  const removed = new Set<Finding>();
  const added: Finding[] = [];
  for (const x of findings) {
    if (x.kind !== 'exclusion' || x.label !== 'confirmed') continue;
    const asked = findings.filter((f) => f.kind === 'item' && f.label === 'confirmed' && f.decision !== 'exclusions' && f.value === x.value);
    if (!asked.length) continue;
    removed.add(x);
    for (const f of asked) removed.add(f);
    const ranges = [x, ...asked].map((f) => {
      const at = f.spans[0]!.start;
      return trimRange(request, rangeAt(st.clauses, at) ?? { start: at, end: f.spans[0]!.end });
    });
    added.push(make(request, asked[0]!.decision, 'conflict', 'unclear', x.value, ranges, 'The request both rules this out and asks for it.'));
  }
  return [...findings.filter((f) => !removed.has(f)), ...added];
}

/** Different confirmed values for one decision become a single Unclear conflict. */
function resolveConflicts(request: string, findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  const keyed = new Map<DecisionKey, Finding[]>();
  const conflictable = new Set<DecisionKey>(['deadline', 'pages', 'budget']);
  for (const f of findings) {
    const hedgedDate = f.decision === 'deadline' && f.kind === 'hedge'; // "10 Jan, maybe 15 Jan"
    if (conflictable.has(f.decision) && ((f.kind === 'item' && f.label === 'confirmed') || hedgedDate) && isComparable(f)) {
      keyed.set(f.decision, [...(keyed.get(f.decision) ?? []), f]);
    } else out.push(f);
  }
  for (const [decision, list] of keyed) {
    const distinct = new Map<string, Finding>();
    for (const f of list) {
      const k = compareKey(f);
      if (!distinct.has(k)) distinct.set(k, f);
    }
    if (distinct.size >= 2) {
      const parts = [...distinct.values()].sort((a, b) => a.spans[0]!.start - b.spans[0]!.start);
      const spans = parts.flatMap((f) => f.spans);
      const value = parts.map((f) => f.spans[0]!.text).join(' or ');
      out.push(make(request, decision, 'conflict', 'unclear', value, spans.map((s) => ({ start: s.start, end: s.end })),
        decision === 'deadline' ? 'The request gives two different dates.' : decision === 'pages' ? 'The request gives two different page counts.' : 'The request gives two different amounts.'));
    } else out.push(...list);
  }
  return out;
}

function isComparable(f: Finding): boolean {
  if (f.decision === 'pages') return /^\d+ pages?$/.test(f.value);
  return true;
}

function compareKey(f: Finding): string {
  if (f.decision === 'deadline') return /\((\d{4}-\d{2}(?:-\d{2})?)\)$/.exec(f.value)?.[1] ?? f.value;
  return f.value.toLowerCase().replace(/\s+/g, '');
}

/** Scope tension ("simple" + a large feature list) and schedule tension ("ASAP" + content not ready). */
function addTensions(request: string, st: Structure, findings: Finding[], cands: Candidate[]): Finding[] {
  const out = [...findings];
  const scopeVague = findings.find((f) => f.kind === 'vague' && f.decision === 'features' && /^(?:simple|basic|small|straightforward|just a|keep it (?:simple|basic|small)|nothing fancy|no frills)$/i.test(f.value));
  const complex = cands.filter((c) => c.complex && findings.some((f) => f.kind === 'item' && f.label === 'confirmed' && f.spans[0]?.start === c.start));
  if (scopeVague && complex.length >= 3) {
    const bySentence = new Map<number, Candidate[]>();
    for (const c of complex) {
      const s = rangeAt(st.sentences, c.start)?.start ?? 0;
      bySentence.set(s, [...(bySentence.get(s) ?? []), c]);
    }
    const best = [...bySentence.values()].sort((a, b) => b.length - a.length)[0]!;
    const first = Math.min(...best.map((c) => c.start));
    const last = Math.max(...best.map((c) => c.end));
    out.push(make(request, 'features', 'tension', 'unclear', `${scopeVague.value} vs ${complex.length} complex features`,
      [{ start: scopeVague.spans[0]!.start, end: scopeVague.spans[0]!.end }, { start: first, end: last }],
      'The request calls the project simple but lists several large features.'));
  }
  const speed = findings.find((f) => f.kind === 'vague' && f.decision === 'deadline');
  const notReady = findings.find((f) => f.decision === 'content' && f.label === 'unclear' && f.kind === 'item');
  if (speed && notReady) {
    out.push(make(request, 'deadline', 'tension', 'unclear', `${speed.value} while content is not ready`,
      [{ start: speed.spans[0]!.start, end: speed.spans[0]!.end }, { start: notReady.spans[0]!.start, end: notReady.spans[0]!.end }],
      'The request is urgent, but the content it depends on is not ready.'));
  }
  return out;
}

/* ------------------------------------------------------------------ helpers */

function resolveOverlaps(cands: Candidate[]): Candidate[] {
  const groupOf = (c: Candidate) => (c.kind === 'vague' ? `v:${c.decision}` : c.kind === 'statement' ? `s:${c.decision}` : `i:${c.decision}`);
  const sorted = [...cands].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept: Candidate[] = [];
  for (const c of sorted) {
    const g = groupOf(c);
    const clash = kept.some((k) => groupOf(k) === g && c.start < k.end && c.end > k.start);
    if (!clash) kept.push(c);
  }
  // A vague word inside a longer item of another decision ("easy-to-manage backend") is still kept;
  // a vague word that is the whole of an item match is dropped.
  return kept
    .filter((c) => c.kind !== 'vague' || !kept.some((k) => k.kind !== 'vague' && k.start <= c.start && k.end >= c.end && k.end - k.start > c.end - c.start && k.kind !== 'statement'))
    .sort((a, b) => a.start - b.start);
}

/** The last subject noun before a date in its clause, if any. */
function lastSubject(lead: string): { group: 'content' | 'assets' | 'other' | 'launch'; index: number } | null {
  let found: { group: 'content' | 'assets' | 'other' | 'launch'; index: number } | null = null;
  for (const m of lead.matchAll(DATE_SUBJECT_RE)) {
    const g = m.groups ?? {};
    const group = g.content ? 'content' : g.assets ? 'assets' : g.other ? 'other' : 'launch';
    found = { group, index: m.index };
  }
  return found;
}

function matches(text: string, re: RegExp): Range[] {
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

function union(a: Range, b: Range): Range {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

export function span(request: string, r: Range): SourceSpan {
  return { doc: 'request', start: r.start, end: r.end, text: request.slice(r.start, r.end) };
}

let counter = 0;
function make(request: string, decision: DecisionKey, kind: FindingKind, label: Label, value: string, ranges: Range[], reason: string): Finding {
  const spans = ranges.map((r) => span(request, r));
  const first = spans[0]?.start ?? 0;
  counter = (counter + 1) % 1_000_000;
  return { id: `${decision}-${kind}-${first}-${counter}`, decision, kind, label, value, spans, reason, source: 'rules' };
}

/** Keeps the first finding for each decision, kind, label and value; drops "Website" when a redesign is named. */
function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const hasRedesign = findings.some((f) => f.decision === 'deliverable' && f.value === 'Website redesign' && f.label === 'confirmed');
  const out: Finding[] = [];
  const deliverables = findings.filter((f) => f.decision === 'deliverable' && f.kind === 'item');
  for (const f of findings.sort((a, b) => (a.spans[0]?.start ?? 0) - (b.spans[0]?.start ?? 0))) {
    const s0 = f.spans[0];
    // "online store" is the deliverable; its word "store" is not a second feature.
    if (s0 && f.decision === 'features' && deliverables.some((d) => d.spans.some((x) => x.start <= s0.start && s0.end <= x.end))) continue;
    if (hasRedesign && f.decision === 'deliverable' && f.value === 'Website' && f.kind === 'item') continue;
    const k = `${f.decision}|${f.kind}|${f.label}|${f.value.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

/** Stable ids after extraction, so the UI can key on them. */
export function renumber(findings: Finding[]): Finding[] {
  const n = new Map<string, number>();
  return findings.map((f) => {
    const base = `${f.decision}-${f.kind}-${f.spans[0]?.start ?? 'x'}`;
    const i = n.get(base) ?? 0;
    n.set(base, i + 1);
    return { ...f, id: i ? `${base}-${i}` : base };
  });
}
