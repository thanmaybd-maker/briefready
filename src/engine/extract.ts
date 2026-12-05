/**
 * Turns a request into findings. Every finding carries exact spans of the
 * original text; nothing here invents a value the text does not state.
 */
import * as chrono from 'chrono-node';
import type { ClauseReading, DecisionKey, Finding, FindingKind, Label, SourceSpan } from './types';
import {
  ALREADY_OR_NO_HAVE_RE, BARE_BUDGET_RE, BUDGET_CUE_RE, CURRENT_STATE_RE, DATE_SUBJECT_RE,
  REQUEST_VERB_RE, DEADLINE_CUE_RE, DEFER_RE, HEDGE_RE, PRICE_CONTEXT_RE, HOSTING_OWNER_RE, HOSTING_RE,
  ITEM_PATTERNS, MONEY_RE, NEGATION_COLON_POST_RE, NEGATION_POST_RE, NEGATION_PRE_RE, OPTIONS_CUE_RE,
  PAGE_COUNT_RE, PAGE_NAMES, PAGE_RANGE_RE, PAST_OR_COMPETITOR_RE, POLITE_REQUEST_Q_RE, REMOVAL_RE,
  REVISION_CUE_RE, SPEED_CONTEXT_RE, STATEMENT_PATTERNS, VAGUE_TERMS, toNumber,
} from './lexicon';
import { overlapsAny, phraseAround, rangeAt, segment, trimRange, type Range, type Structure } from './segment';
import { finalRoles, interpret, isHandoff, preliminaryRoles, type Candidate } from './interpret';

const ACCEPTANCE_RE = new RegExp(STATEMENT_PATTERNS.find((p) => p.decision === 'acceptance')!.re.source, 'i');


/** Decisions whose items can be excluded by a negation ("no login", "do not launch on 15 March"). */
const EXCLUDABLE = new Set<DecisionKey>(['deliverable', 'pages', 'features', 'integrations', 'platform', 'deadline']);

export interface ExtractResult {
  findings: Finding[];
  speakers: SourceSpan[];
  /** Every clause with what it is doing (request, exclusion, tentative, context, question, unresolved). */
  clauses: ClauseReading[];
}

export function extract(request: string, now: Date = new Date()): ExtractResult {
  const st = segment(request);
  const speakers: SourceSpan[] = st.speakers.map((r) => span(request, r));
  if (!request.trim()) return { findings: [], speakers, clauses: [] };

  let cands = collect(st, now);
  cands = cands.filter((c) => !overlapsAny(st.speakers, c.start, c.end));
  // Decide what each clause is doing before trusting familiar nouns, then read whole-clause shapes.
  const pre = preliminaryRoles(st);
  const reading = interpret(st, pre, cands);
  cands = [...cands.filter((c) => !reading.drop.has(c)), ...reading.add];
  cands = resolveOverlaps(cands);

  const hedges = matches(request, HEDGE_RE);
  const negPre = matches(request, NEGATION_PRE_RE);
  const negPost = matches(request, NEGATION_POST_RE);
  const negColonPost = matches(request, NEGATION_COLON_POST_RE);

  const findings: Finding[] = [];
  const itemFindings: { f: Finding; c: Candidate; clause: Range }[] = [];

  for (const c of cands) {
    if (c.kind === 'review') {
      findings.push(tag(make(request, c.decision, 'review', 'unclear', c.value, [{ start: c.start, end: c.end }], c.reason ?? 'Needs your review.'), c));
      continue;
    }
    const clause = rangeAt(st.clauses, c.start) ?? { start: 0, end: request.length };
    const sentence = rangeAt(st.sentences, c.start) ?? clause;
    const phrase = phraseAround(st, clause, c.start, c.end);
    const clauseText = request.slice(clause.start, clause.end);
    const sentenceText = request.slice(sentence.start, sentence.end);
    const endPunct = request.slice(sentence.end, Math.min(request.length, sentence.end + 2));
    const isQuestion = endPunct.includes('?') && !POLITE_REQUEST_Q_RE.test(sentenceText);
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

    const hedge = hedgeFor(st, clause, phrase, c, hedges, c.kind === 'statement');
    const negated = EXCLUDABLE.has(c.decision) && isNegated(request, clause, phrase, c, negPre, negPost, negColonPost);

    if (negated) {
      const sp = hedge ? [union(hedge, c)] : [{ start: c.start, end: c.end }];
      findings.push({
        ...make(request, 'exclusions', 'exclusion', hedge ? 'unclear' : 'confirmed', c.value, sp,
          hedge ? 'An exclusion stated tentatively.' : 'The client explicitly does not want this.'),
        isExclusion: true,
      });
      continue;
    }

    // Explicit removal directives ("Please remove the blog") are exclusions, never additions.
    if (c.kind === 'item' && EXCLUDABLE.has(c.decision) && c.decision !== 'deadline') {
      const lead = request.slice(clause.start, c.start);
      // "Drop the blog from the website": the website is where it is removed from, not removed itself.
      if (REMOVAL_RE.test(lead) && /\bfrom\s+(?:the\s+|our\s+|my\s+|this\s+)?(?:current\s+|existing\s+|old\s+)?$/i.test(lead)) continue;
      if (REMOVAL_RE.test(lead) && !/\bdrop\s+(?:by|in|us|me|a line)\b/i.test(clauseText)) {
        findings.push({
          ...make(request, 'exclusions', 'exclusion', 'confirmed', c.value, [{ start: c.start, end: c.end }],
            'The client asked to remove this rather than include it.'),
          isExclusion: true,
        });
        continue;
      }
    }

    if (c.kind === 'statement') {
      if (c.label !== 'unclear' && hedge) {
        const deferred = DEFER_RE.test(request.slice(hedge.start, hedge.end));
        findings.push(tag(make(request, c.decision, 'hedge', 'unclear', c.value, [{ start: c.start, end: c.end }],
          deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : 'Stated tentatively, so confirm before relying on it.'), c));
        continue;
      }
      if (c.label !== 'unclear' && isQuestion) {
        findings.push(tag(make(request, c.decision, 'hedge', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Asked as a question rather than confirmed.'), c));
        continue;
      }
      findings.push(tag(make(request, c.decision, 'item', c.label ?? 'confirmed', c.value, [{ start: c.start, end: c.end }], c.reason ?? ''), c));
      continue;
    }

    // "Connect to our existing Shopify store": an integration with something they own, not a new build.
    if (c.kind === 'item' && (c.decision === 'deliverable' || c.decision === 'features')
      && INTEGRATE_VERB_RE.test(clauseText)
      && /\b(?:our|my|existing|current)\s+(?:\w+\s+)?$/i.test(request.slice(clause.start, c.start))) continue;

    // "Shop: later", "Blog: maybe" — an answer after a label colon qualifies the item before it.
    const colonHedge = colonAnswerAfter(request, c, clause, COLON_HEDGE_RE);
    if (c.kind === 'item' && colonHedge) {
      const deferred = DEFER_RE.test(request.slice(colonHedge.start, colonHedge.end));
      findings.push(make(request, c.decision, 'hedge', 'unclear', c.value, [union(colonHedge, c)],
        deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : 'Stated tentatively, so it may not be needed at launch.'));
      continue;
    }

    if (c.kind === 'pagerange') {
      findings.push(make(request, 'pages', 'alternative', 'unclear', c.value, [hedge ? union(hedge, c) : { start: c.start, end: c.end }],
        'A range or choice of page counts, not one number.'));
      continue;
    }

    // Current-possession or past/competitor references ("We don't have a website yet", "Our old site had a blog")
    if (c.kind === 'item' && c.value !== 'Website redesign') {
      const phraseLead = request.slice(phrase.start, c.start);
      const hasRedesign = /\b(?:re-?design|revamp|re-?buil[dt]|redo|upgrade|updat(?:e|ing))\b/i.test(clauseText);
      if (!hasRedesign && ALREADY_OR_NO_HAVE_RE.test(phraseLead)) {
        findings.push(make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Described as current status rather than a new item to build.'));
        continue;
      }
      if (!hasRedesign && PAST_OR_COMPETITOR_RE.test(clauseText) && !REQUEST_VERB_RE.test(clauseText)
        && !(c.decision === 'integrations' && INTEGRATE_VERB_RE.test(clauseText))) {
        findings.push(make(request, c.decision, 'item', 'unclear', c.value, [{ start: c.start, end: c.end }],
          'Mentioned as past or competitor context, not requested.'));
        continue;
      }
    }

    if (hedge) {
      const deferred = DEFER_RE.test(request.slice(hedge.start, hedge.end));
      findings.push(tag(make(request, c.decision, 'hedge', 'unclear', c.value, [union(hedge, c)],
        deferred ? 'Mentioned for a later phase, so it is not part of the launch scope.' : 'Stated tentatively, so it may not be needed at launch.'), c));
      continue;
    }

    if (isQuestion && (c.label ?? 'confirmed') === 'confirmed') {
      findings.push(make(request, c.decision, 'hedge', 'unclear', c.value, [{ start: c.start, end: c.end }],
        'Asked as a question rather than confirmed.'));
      continue;
    }

    const label: Label = c.label ?? 'confirmed';
    const f = tag(make(request, c.decision, 'item', label, c.value, [{ start: c.start, end: c.end }], c.reason ?? 'Stated in the request.'), c);
    itemFindings.push({ f, c, clause });
  }

  findings.push(...groupAlternatives(request, st, itemFindings));
  let out = resolveIncludeExclude(request, st, findings);
  out = resolveConflicts(request, st, out);
  out = addTensions(request, st, out, cands);
  out = dedupe(out);
  return { findings: out, speakers, clauses: finalRoles(pre, cands) };
}

/** Carries the clause-level shape (ability, owner, limit) from a candidate onto its finding. */
function tag(f: Finding, c: Candidate): Finding {
  if (c.facet) f.facet = c.facet;
  if (c.constraint) f.constraint = c.constraint;
  return f;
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
        before: text.slice(Math.max(0, start - 48), start),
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

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const r of chrono.en.GB.parse(text, now, { forwardDate: true })) {
    const rawDate = r.text.trim();
    if (/^(?:right\s+)?now$/i.test(rawDate)) continue;
    // "book a tractor by the hour", "paid by the day": a rate, not a date.
    if (/^(?:the\s+)?(?:hour|day|week|month|minute|night)$/i.test(rawDate)) continue;
    // "cancel up to 2 hours before the slot", "the evening before": an offset from an event, not a launch date.
    if (/^(?:\d+|an?|one|two|three)\s*(?:minutes?|mins?|hours?|hrs?)\s+(?:before|after|earlier|later|prior)\b/i.test(rawDate)
      || /^(?:the\s+)?(?:evening|night|morning|day)\s+(?:before|after)$/i.test(rawDate)) continue;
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
    const isDuration = /^(?:within|in)\s+\d+/i.test(rawDate) || /\bfrom now\b/i.test(rawDate);
    if (!isDuration && !DEADLINE_CUE_RE.test(clauseText) && !DEADLINE_CUE_RE.test(nearby)) continue;
    // "Meera will send the jingle file by 9 Nov": the date belongs to a handoff, not to the launch.
    // Only the stretch of the clause that leads to this date counts: "Photos will be shared by 20 Dec and the site must be live by 10 Jan".
    const leadText = text.slice(clause.start, start);
    const cut = [...leadText.matchAll(/[,;]|\b(?:but|while|then|and (?=the|our|we|i|it|launch|go|site|app))\b/gi)].pop();
    if (!isDuration && isHandoff(cut ? leadText.slice((cut.index ?? 0) + cut[0].length) : leadText)) continue;
    const subject = lastSubject(text.slice(clause.start, start));
    if (subject && subject.group !== 'launch') {
      // A date for the text, images, a draft or a payment is a milestone, not the launch deadline.
      if (subject.group === 'content' || subject.group === 'assets') {
        const s0 = clause.start + subject.index;
        out.push({
          decision: subject.group, value: text.slice(s0, end), start: s0, end, kind: 'statement', label: 'unclear', category: 'milestone',
          reason: subject.group === 'content'
            ? 'A date for the text is given, but not who writes it.'
            : 'A date for images or brand files is given, but not who provides them.',
        });
      }
      continue;
    }
    if (isDuration) {
      out.push({
        decision: 'deadline',
        value: text.slice(start, end),
        start, end, kind: 'date', key: `duration:${rawDate.toLowerCase()}`,
        label: 'unclear',
        reason: 'A relative duration without a fixed calendar launch date.',
      });
      continue;
    }
    const d = r.start.date();
    const isPastDate = r.start.isCertain('year') && d < today;
    if (isPastDate && /\b(?:opened|founded|started|established|created|was built|since)\b/i.test(text.slice(clause.start, start))) {
      continue;
    }
    if (r.end) {
      out.push({
        decision: 'deadline',
        value: text.slice(start, end),
        start, end, kind: 'date', key: `range:${text.slice(start, end).toLowerCase()}`,
        label: 'unclear',
        reason: 'A date range is given, not one fixed date.',
      });
      continue;
    }
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({
      decision: 'deadline',
      value: `${text.slice(start, end)} (${certainDay ? iso : iso.slice(0, 7)})`,
      start, end, kind: 'date', key: certainDay ? iso : iso.slice(0, 7),
      label: isPastDate || !certainDay ? 'unclear' : 'confirmed',
      reason: isPastDate
        ? 'This date is in the past; confirm the intended launch year.'
        : certainDay
          ? 'A date is stated.'
          : 'Only a month is given, not a date.',
    });
  }

  const moneyRanges: Range[] = [];
  for (const m of text.matchAll(MONEY_RE)) {
    const raw = m[0].trim();
    const clause = rangeAt(st.clauses, m.index) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    if (PRICE_CONTEXT_RE.test(clauseText) && !BUDGET_CUE_RE.test(clauseText)) continue; // "Tickets cost ₹500 each"
    const end = m.index + raw.length;
    moneyRanges.push({ start: m.index, end });
    out.push({ decision: 'budget', value: raw, start: m.index, end, kind: 'money', key: raw.toLowerCase().replace(/\s+/g, '') });
  }

  for (const m of text.matchAll(BARE_BUDGET_RE)) {
    const start = m.index;
    const raw = m[0].trim();
    const end = start + raw.length;
    if (overlapsAny(moneyRanges, start, end)) continue;
    const after = text.slice(end, end + 24);
    if (/^\s*(?:pages?|screens?|products?|items?|users?|members?|days?|weeks?|months?|years?|rounds?|revisions?|hours?|%|px|mb|gb)\b/i.test(after)) continue;
    const clause = rangeAt(st.clauses, start) ?? { start: 0, end: text.length };
    const clauseText = text.slice(clause.start, clause.end);
    if (!BUDGET_CUE_RE.test(clauseText) || PRICE_CONTEXT_RE.test(clauseText)) continue;
    out.push({ decision: 'budget', value: raw, start, end, kind: 'money', key: raw.toLowerCase().replace(/\s+/g, '') });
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

const PAGE_LIST_CUE_RE = /\b(?:pages?|sections?)\s+(?:for|including|include|such as|like)\s+|\b(?:pages?|sections?)\s*:\s*/gi;
const INTEGRATE_VERB_RE = /\b(?:connect(?:ed|ing)?|integrat(?:e|ed|ion|ing)|sync(?:ed|ing)?|link(?:ed)? (?:to|with)|plug(?:ged)? into|hook(?:ed)? up)\b/i;
const COLON_HEDGE_RE = /[*_]*\s*[:\-–—]\s*[*_]*(?:later|maybe|perhaps|optional|tbd|tbc|not sure|nice to have|undecided|if possible|phase (?:2|two|ii)|future|eventually)\b/gi;

/** A label answer such as ": later" directly after the item, within its clause. */
function colonAnswerAfter(text: string, c: Candidate, clause: Range, re: RegExp): Range | null {
  re.lastIndex = c.end;
  const m = re.exec(text);
  if (!m || m.index + m[0].length > clause.end) return null;
  if (!/^[\s*_)]*$/.test(text.slice(c.end, m.index))) return null;
  return { start: m.index, end: m.index + m[0].length };
}
const PAGE_STOP_RE = /\b(?:with|that|where|need|want|budget|launch|deadline|should|plus|also)\b/i;

const PRE_PAGES_ITEMS: { value: string; re: RegExp; checkHome?: boolean }[] = [
  { value: 'Home page', re: /\bhome$/i, checkHome: true },
  { value: 'About page', re: /\babout(?: us| me)?$/i },
  { value: 'Services page', re: /\bservices$/i },
  { value: 'Contact page', re: /\bcontact(?: us)?$/i },
  { value: 'Gallery page', re: /\b(?:photo )?gallery$/i },
  { value: 'Portfolio page', re: /\bportfolio$/i },
  { value: 'Pricing page', re: /\bpricing$/i },
  { value: 'FAQ page', re: /\bfaqs?$/i },
  { value: 'Blog page', re: /\bblog$/i },
  { value: 'Testimonials page', re: /\btestimonials?$/i },
  { value: 'Reviews page', re: /\breviews$/i },
  { value: 'Team page', re: /\b(?:our )?team$/i },
  { value: 'Projects page', re: /\bprojects$/i },
  { value: 'News page', re: /\bnews$/i },
  { value: 'Events page', re: /\bevents$/i },
  { value: 'Staff page', re: /\bstaff(?: profiles?)?$/i },
  { value: 'Products page', re: /\bproducts$/i },
  { value: 'Careers page', re: /\bcareers$/i },
  { value: 'Menu page', re: /\bmenu$/i },
  { value: 'Shop page', re: /\bshop$/i },
  { value: 'Privacy policy page', re: /\bprivacy policy$/i },
];

const PRE_PAGES_SEP_RE = /(?:,\s*(?:\band\b|\bor\b)|,|&|\/|\band\b|\bor\b)\s*$/i;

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
        if (!qualified && !/^\s*(?:$|[,;/&|\n.)]|(?:and|or)\b)/.test(after)) continue;
      }
      const sentence = rangeAt(st.sentences, start) ?? { start: 0, end: text.length };
      raw.push({ c: { decision: 'pages', value: p.value, start, end, kind: 'pagename' }, sentence });
    }
  }
  const explicit: Candidate[] = [];
  for (const m of text.matchAll(PAGE_LIST_CUE_RE)) {
    const listStart = m.index + m[0].length;
    const clause = rangeAt(st.clauses, listStart) ?? { start: listStart, end: text.length };
    const slice = text.slice(listStart, clause.end);
    const stop = PAGE_STOP_RE.exec(slice);
    const listEnd = stop ? listStart + stop.index : clause.end;
    let cursor = listStart;
    const listSlice = text.slice(listStart, listEnd);
    const sepRe = /\s*(?:,|&|\band\b|\bor\b)\s*/gi;
    // "Landing page for our coffee brand": a singular cue with one item names a purpose, not a page list.
    const plural = /\b(?:pages|sections)\b/i.test(m[0]) || m[0].includes(':');
    const itemsInList = listSlice.split(/\s*(?:,|&|\band\b|\bor\b)\s*/i).filter((x) => x.trim()).length;
    if (!plural && itemsInList < 2) continue;
    const pushItem = (rawStart: number, rawEnd: number) => {
      const r = trimRange(text, { start: rawStart, end: rawEnd });
      if (r.start >= r.end) return;
      const chunk = text.slice(r.start, r.end).trim();
      if (!chunk || chunk.length > 35 || chunk.split(/\s+/).length > 3) return;
      if (/^(?:a|an|the)\s+(?:contact|booking|enquiry|inquiry|order|registration|sign-?up|search|login)\b/i.test(chunk)) return;
      if (raw.some((x) => x.c.start < r.end && x.c.end > r.start)) return;
      const named = PAGE_NAMES.find((p) => new RegExp(`^(?:${p.re.source})$`, 'i').test(chunk));
      if (named) {
        explicit.push({ decision: 'pages', value: named.value, start: r.start, end: r.end, kind: 'pagename' });
        return;
      }
      if (/^(?:more|etc\.?|others?|soon)$/i.test(chunk)) return;
      if (/^(?:our|my|your|their|his|her|its|the|a|an)\b/i.test(chunk)) return; // "for our fans" is a purpose
      const val = chunk.charAt(0).toUpperCase() + chunk.slice(1).toLowerCase();
      const value = /\bpages?$/i.test(val) ? val : `${val} page`;
      explicit.push({ decision: 'pages', value, start: r.start, end: r.end, kind: 'pagename' });
    };
    for (const s of listSlice.matchAll(sepRe)) {
      pushItem(cursor, listStart + s.index);
      cursor = listStart + s.index + s[0].length;
    }
    pushItem(cursor, listEnd);
  }
  for (const m of text.matchAll(/\b(?:pages|sections)\b/gi)) {
    const clause = rangeAt(st.clauses, m.index) ?? { start: 0, end: text.length };
    let cursor = m.index;
    const found: Candidate[] = [];
    while (cursor > clause.start) {
      let slice = text.slice(clause.start, cursor);
      if (found.length > 0) {
        const sep = PRE_PAGES_SEP_RE.exec(slice);
        if (!sep) break;
        cursor -= sep[0].length;
        slice = text.slice(clause.start, cursor);
      }
      const trimmedEnd = slice.replace(/\s+$/, '').length;
      if (trimmedEnd === 0) break;
      const trimmedSlice = slice.slice(0, trimmedEnd);
      const itemEnd = clause.start + trimmedEnd;
      let bestMatch: { value: string; len: number; checkHome?: boolean } | null = null;
      for (const item of PRE_PAGES_ITEMS) {
        const im = item.re.exec(trimmedSlice);
        if (im && (!bestMatch || im[0].length > bestMatch.len)) {
          bestMatch = { value: item.value, len: im[0].length, checkHome: item.checkHome };
        }
      }
      if (!bestMatch) break;
      const itemStart = itemEnd - bestMatch.len;
      if (bestMatch.checkHome && /^\s*(?:d[ée]cor|owners?|loans?|delivery|made|-based|services)/i.test(text.slice(itemEnd, itemEnd + 20))) {
        break;
      }
      found.push({ decision: 'pages', value: bestMatch.value, start: itemStart, end: itemEnd, kind: 'pagename' });
      cursor = itemStart;
    }
    if (found.length === 1 && /^about$/i.test(text.slice(found[0]!.start, found[0]!.end))) {
      found.length = 0;
    }
    found.reverse();
    for (const c of found) {
      if (!raw.some((x) => x.c.start < c.end && x.c.end > c.start) && !explicit.some((x) => x.start < c.end && x.end > c.start)) {
        explicit.push(c);
      }
    }
  }
  const filtered = raw
    .filter(({ c, sentence }) => {
      const s = text.slice(sentence.start, sentence.end);
      if (/\b(?:pages?|sections?|navigation|menu|structure|sitemap)\b/i.test(s)) return true;
      if (/page|section/i.test(text.slice(c.start, c.end))) return true;
      const sameSentence = raw.filter((o) => o.sentence.start === sentence.start && o.c.value !== c.value);
      return sameSentence.length >= 1;
    })
    .map(({ c }) => c);
  return [...filtered, ...explicit];
}

/* ------------------------------------------------------------- context rules */

function hedgeFor(st: Structure, clause: Range, phrase: Range, c: Candidate, hedges: Range[], includeInside = false): Range | null {
  const text = st.text;
  let lead: Range | null = null;
  let best: Range | null = null;
  for (const h of hedges) {
    if (!includeInside && h.start >= c.start && h.end <= c.end) continue; // hedge word inside the item itself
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

function isNegated(
  text: string,
  clause: Range,
  phrase: Range,
  c: Candidate,
  pre: Range[],
  post: Range[],
  colonPost: Range[],
): boolean {
  const isLabelPostNegation = (n: Range) => /:\s*$/.test(text.slice(n.start, n.end));
  for (const n of pre) {
    if (n.end <= c.start && n.start >= clause.start) {
      // Colon labels like "**Not needed:** shop" or "Out of scope: payments" apply to items after ':' in this clause.
      if (isLabelPostNegation(n) && n.start < clause.start) continue;
      return true;
    }
  }
  for (const n of post) {
    if (n.start >= c.end && n.end <= clause.end) {
      // Avoid negating an earlier phrase when post-negation is attached after a comma/and to a later phrase,
      // unless they belong to the same phrase or only join via "or" / "and".
      if (n.start <= phrase.end || !/[,;]/.test(text.slice(c.end, n.start))) return true;
    }
  }
  for (const n of colonPost) {
    if (n.start >= c.end && n.end <= clause.end && /^[\s*_)]*$/.test(text.slice(c.end, n.start))) {
      return true;
    }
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
      const uniqueVals = [...new Set(ch.map((x) => x.f.value))];
      if (ch.length >= 2 && uniqueVals.length === 1 && !options) {
        ch.forEach((x) => used.add(x.f));
        const first = ch[0]!.c.start;
        const last = ch[ch.length - 1]!.c.end;
        out.push(make(request, decision, 'item', ch[0]!.f.label, uniqueVals[0]!, [{ start: first, end: last }], ch[0]!.f.reason));
      } else if (ch.length >= 2 || options) {
        ch.forEach((x) => used.add(x.f));
        const spans = ch.map((x) => ({ start: x.c.start, end: x.c.end }));
        const value = uniqueVals.join(' or ');
        out.push(make(request, decision, 'alternative', 'unclear', options && uniqueVals.length === 1 ? `${value} (or another option)` : value, spans,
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

/** Different confirmed or revised values for one decision become a single Unclear conflict. */
function resolveConflicts(request: string, st: Structure, findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  const keyed = new Map<DecisionKey, Finding[]>();
  const conflictable = new Set<DecisionKey>(['deadline', 'pages', 'budget']);
  const revConflictable = new Set<DecisionKey>(['deliverable', 'platform']);
  for (const f of findings) {
    const hedgedComparable = f.kind === 'hedge' && conflictable.has(f.decision) && isComparable(f);
    const sameClauseMonthRange =
      f.decision === 'deadline' && f.label === 'unclear' && /\(\d{4}-\d{2}\)$/.test(f.value);
    if ((conflictable.has(f.decision) && ((f.kind === 'item' && f.label === 'confirmed') || hedgedComparable || sameClauseMonthRange) && isComparable(f))
      || (revConflictable.has(f.decision) && f.kind === 'item' && f.label === 'confirmed')) {
      keyed.set(f.decision, [...(keyed.get(f.decision) ?? []), f]);
    } else out.push(f);
  }
  for (const [decision, list] of keyed) {
    const distinct = new Map<string, Finding>();
    for (const f of list) {
      const k = compareKey(f);
      if (!distinct.has(k)) distinct.set(k, f);
    }
    const parts = [...distinct.values()].sort((a, b) => a.spans[0]!.start - b.spans[0]!.start);
    if (parts.length >= 2) {
      if (revConflictable.has(decision)) {
        const laterHasRev = parts.slice(1).some((p) => {
          const s = rangeAt(st.sentences, p.spans[0]!.start) ?? rangeAt(st.clauses, p.spans[0]!.start);
          return s ? REVISION_CUE_RE.test(request.slice(s.start, s.end)) : false;
        });
        if (!laterHasRev) {
          out.push(...list);
          continue;
        }
      }
      // If two vague month mentions are joined as "between X and Y" in one clause, make it a range.
      if (decision === 'deadline' && parts.length === 2 && parts.every((p) => /\(\d{4}-\d{2}\)$/.test(p.value))) {
        const c0 = rangeAt(st.clauses, parts[0]!.spans[0]!.start);
        const c1 = rangeAt(st.clauses, parts[1]!.spans[0]!.start);
        const between = request.slice(parts[0]!.spans[0]!.end, parts[1]!.spans[0]!.start);
        if (c0 && c1 && c0.start === c1.start && /^\s*(?:and|to|-|–)\s*$/i.test(between)) {
          const start = parts[0]!.spans[0]!.start;
          const end = parts[1]!.spans[0]!.end;
          out.push(make(request, 'deadline', 'alternative', 'unclear', request.slice(start, end), [{ start, end }],
            'A date range is given, not one fixed date.'));
          continue;
        }
      }
      const spans = parts.flatMap((f) => f.spans);
      const value = parts.map((f) => f.spans[0]!.text).join(' or ');
      const reason = decision === 'deadline'
        ? 'The request gives two different dates.'
        : decision === 'pages'
          ? 'The request gives two different page counts.'
          : decision === 'budget'
            ? 'The request gives two different amounts.'
            : decision === 'platform'
              ? 'The request switches or contradicts the platform choice.'
              : 'The request contradicts or changes the deliverable.';
      out.push(make(request, decision, 'conflict', 'unclear', value, spans.map((s) => ({ start: s.start, end: s.end })), reason));
    } else out.push(...list);
  }
  return out;
}

function isComparable(f: Finding): boolean {
  if (f.decision === 'pages') return /^\d+ pages?$/.test(f.value);
  if (f.decision === 'deadline') return f.kind === 'item' || f.kind === 'hedge';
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
  const speed = findings.find((f) => f.kind === 'vague' && f.decision === 'deadline' && !/^(?:no rush|no hurry|not urgent|whenever|flexible)/i.test(f.value));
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
  const groupOf = (c: Candidate) => (c.kind === 'vague' ? `v:${c.decision}` : c.kind === 'statement' ? `s:${c.decision}` : c.kind === 'review' ? `r:${c.decision}` : `i:${c.decision}`);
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
