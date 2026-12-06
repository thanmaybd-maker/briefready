/**
 * BriefReady Tuple-Level Evaluation Harness (P1: "Score the answer the client gets").
 *
 * Scores confirmed Brief fields, Deliverables Checklist, Exclusions, Top-7 Client Questions,
 * owner/date/amount/occurrence bindings, AI noise, and Decision Coverage SEPARATELY from
 * exact-span Quote Grounding across `rules`, `compact`, and `warm` modes on identical inputs.
 *
 * Usage:
 *   node gates/neural-ensemble/tuple-eval.mjs [--dataset path/to/set.json] [--modes rules,compact,warm] [--json] [--strict] [--verbose] [--totals-only]
 *
 * Defaults:
 *   --dataset gates/neural-ensemble/minimal-pairs.json
 *   --modes   rules,compact,warm
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const VALID_MODES = new Set(['rules', 'compact', 'warm']);
const ROLE_BINDING_DECISIONS = new Set(['budget', 'deadline', 'assets', 'content', 'acceptance']);
const ROLE_BINDING_CATEGORIES = new Set(['monetary_role', 'milestone_role', 'date_role', 'coref_format']);
const DEFAULT_DATASET = 'gates/neural-ensemble/minimal-pairs.json';
const DEFAULT_NOW_ISO = '2026-12-06T10:00:00Z';

/* ------------------------------------------------------------------ CLI */

function printUsage() {
  console.log(
    [
      'Usage: node gates/neural-ensemble/tuple-eval.mjs [options]',
      '',
      'Options:',
      `  --dataset <path>    Dataset JSON path (default: ${DEFAULT_DATASET})`,
      '  --modes <csv>       Comma-separated subset of rules,compact,warm (default: rules,compact,warm)',
      '  --json              Emit structured JSON report only',
      '  --strict            Exit non-zero if any wrong client commitment, missed mandatory fact, or grounding failure occurs',
      '  --verbose           Show detailed per-case failures and brief values in text output',
      '  --totals-only       Show aggregate comparison table and hashes only (suppresses per-case rows)',
      '  -h, --help          Show this help message',
    ].join('\n'),
  );
}

function parseCli(argv) {
  let datasetPath = DEFAULT_DATASET;
  let modesRaw = 'rules,compact,warm';
  let jsonOut = false;
  let strict = false;
  let verbose = false;
  let totalsOnly = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--json') {
      jsonOut = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--verbose') {
      verbose = true;
    } else if (arg === '--totals-only') {
      totalsOnly = true;
    } else if (arg === '--dataset') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --dataset');
      datasetPath = next;
    } else if (arg.startsWith('--dataset=')) {
      datasetPath = arg.slice('--dataset='.length);
    } else if (arg === '--modes') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --modes');
      modesRaw = next;
    } else if (arg.startsWith('--modes=')) {
      modesRaw = arg.slice('--modes='.length);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  const modes = [];
  for (const part of modesRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    if (!VALID_MODES.has(part)) {
      throw new Error(`Invalid mode "${part}". Allowed modes: rules, compact, warm.`);
    }
    if (!modes.includes(part)) modes.push(part);
  }
  if (modes.length === 0) {
    throw new Error('At least one mode must be selected via --modes.');
  }

  return { datasetPath, modes, jsonOut, strict, verbose, totalsOnly, help };
}

/* ----------------------------------------------------------- provenance */

function sha256Prefix(filePath, len = 12) {
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex').slice(0, len);
}

function collectFileHashes(root, datasetAbsPath) {
  const hashDirTs = (relDir) => {
    const absDir = resolve(root, relDir);
    if (!existsSync(absDir)) return {};
    const entries = readdirSync(absDir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.ts'))
      .map((d) => d.name)
      .sort();
    const out = {};
    for (const name of entries) {
      out[name] = sha256Prefix(join(absDir, name));
    }
    return out;
  };

  return {
    engine: hashDirTs('src/engine'),
    ai: hashDirTs('src/ai'),
    dataset: sha256Prefix(datasetAbsPath),
  };
}

/* -------------------------------------------------------------- dataset */

function compileRegex(pattern, contextLabel) {
  try {
    return new RegExp(pattern, 'i');
  } catch (err) {
    throw new Error(`Invalid regex "${pattern}" in ${contextLabel}: ${err.message}`);
  }
}

function loadDataset(root, datasetPath) {
  const absPath = resolve(root, datasetPath);
  if (!existsSync(absPath)) {
    throw new Error(`Dataset file not found: ${datasetPath} (${absPath})`);
  }
  const raw = JSON.parse(readFileSync(absPath, 'utf8'));
  const isWrapped = !Array.isArray(raw) && raw && typeof raw === 'object' && Array.isArray(raw.cases);
  const casesRaw = isWrapped ? raw.cases : Array.isArray(raw) ? raw : null;
  if (!casesRaw) {
    throw new Error(`Dataset "${datasetPath}" must be an array or an object with a "cases" array.`);
  }

  const version = isWrapped ? (raw.version ?? 'unnamed') : 'unnamed';
  const nowIso = isWrapped && raw.nowIso ? raw.nowIso : DEFAULT_NOW_ISO;
  const now = new Date(nowIso);
  if (Number.isNaN(now.getTime())) {
    throw new Error(`Invalid nowIso "${nowIso}" in dataset "${datasetPath}".`);
  }

  const cases = casesRaw.map((c, idx) => {
    const id = c.id ?? `case-${idx + 1}`;
    if (typeof c.text !== 'string') {
      throw new Error(`Case "${id}" is missing string "text".`);
    }
    const expectedBriefAll = (c.expectedBrief ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.valueMatches, `${id}.expectedBrief[${j}]`),
    }));
    const expectedBrief = expectedBriefAll.filter((item) => !item.forbidden);
    const forbiddenFromExpected = expectedBriefAll
      .filter((item) => item.forbidden)
      .map((item) => ({
        decision: item.decision,
        valueMatches: item.valueMatches,
        reason: item.reason ?? 'Marked forbidden in expectedBrief.',
        bindingError: item.bindingError,
        re: item.re,
      }));
    const forbiddenBrief = [
      ...forbiddenFromExpected,
      ...(c.forbiddenBrief ?? []).map((item, j) => ({
        ...item,
        re: compileRegex(item.valueMatches, `${id}.forbiddenBrief[${j}]`),
      })),
    ];
    const expectedSpanBindings = (c.expectedSpanBindings ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.valueMatches, `${id}.expectedSpanBindings[${j}]`),
    }));
    const expectedChecklist = (c.expectedChecklist ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.textMatches, `${id}.expectedChecklist[${j}]`),
    }));
    const expectedExclusions = (c.expectedExclusions ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.valueMatches, `${id}.expectedExclusions[${j}]`),
    }));
    const expectedTop7Questions = (c.expectedTop7Questions ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.textMatches, `${id}.expectedTop7Questions[${j}]`),
    }));
    const forbiddenTop7Questions = (c.forbiddenTop7Questions ?? []).map((item, j) => ({
      ...item,
      re: compileRegex(item.textMatches, `${id}.forbiddenTop7Questions[${j}]`),
    }));

    return {
      id,
      pairId: c.pairId ?? null,
      pairRole: c.pairRole ?? null,
      name: c.name ?? id,
      category: c.category ?? 'general',
      text: c.text,
      expectedBrief,
      forbiddenBrief,
      expectedSpanBindings,
      expectedChecklist,
      expectedExclusions,
      expectedTop7Questions,
      forbiddenTop7Questions,
    };
  });

  return { absPath, version, nowIso, now, cases };
}

/* ----------------------------------------------------------- span helpers */

function isExactSpan(request, span) {
  if (!span || span.doc !== 'request') return false;
  if (!Number.isInteger(span.start) || !Number.isInteger(span.end)) return false;
  if (span.start < 0 || span.end > request.length || span.start >= span.end) return false;
  return request.slice(span.start, span.end) === span.text;
}

function spanSatisfiesOccurrence(span, spec) {
  if (!span) return false;
  if (spec.minStart !== undefined && span.start < spec.minStart) return false;
  if (spec.maxStart !== undefined && span.start > spec.maxStart) return false;
  if (spec.requiredOccurrenceText) {
    const needle = spec.requiredOccurrenceText.toLowerCase();
    if (!span.text.toLowerCase().includes(needle)) return false;
  }
  return true;
}

function hasOccurrenceConstraint(spec) {
  return (
    spec.minStart !== undefined ||
    spec.maxStart !== undefined ||
    Boolean(spec.requiredOccurrenceText)
  );
}

function splitBriefValue(val) {
  if (!val) return [];
  return val.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
}

function isConfirmedFinding(f) {
  return !f.dismissed && f.kind !== 'missing' && (f.label === 'confirmed' || Boolean(f.userConfirmed));
}

function isActiveFinding(f) {
  return !f.dismissed && f.kind !== 'missing';
}

function isExclusionFinding(f) {
  return (
    f.kind === 'exclusion' ||
    f.decision === 'exclusions' ||
    Boolean(f.isExclusion) ||
    f.relation?.polarity === 'exclude'
  );
}

function effectivePolarity(f) {
  if (f.relation?.polarity) return f.relation.polarity;
  return isExclusionFinding(f) ? 'exclude' : 'include';
}

function effectivePhase(f) {
  if (f.relation?.phase && f.relation.phase !== 'unknown') return f.relation.phase;
  return 'current';
}

function findingMatchesText(f, re) {
  if (re.test(f.value ?? '')) return true;
  return (f.spans ?? []).some((s) => re.test(s.text ?? ''));
}

/* ------------------------------------------------------- independent grounding */

function scoreQuoteGrounding(review) {
  const req = review.request ?? '';
  let checked = 0;
  let matched = 0;
  let missingWithSpans = 0;
  let confirmedWithoutSpans = 0;
  let aiConfirmedViolations = 0;

  for (const f of review.findings ?? []) {
    if (f.source === 'ai' && (f.label === 'confirmed' || f.userConfirmed)) {
      aiConfirmedViolations += 1;
    }
    if (f.kind === 'missing') {
      if ((f.spans ?? []).length > 0) missingWithSpans += 1;
      continue;
    }
    if (f.label === 'confirmed' && !f.userConfirmed && (f.spans ?? []).length === 0) {
      confirmedWithoutSpans += 1;
    }
    for (const s of f.spans ?? []) {
      checked += 1;
      if (isExactSpan(req, s)) matched += 1;
    }
  }

  const findingIds = new Set((review.findings ?? []).map((f) => f.id));
  const inventedBriefFields = (review.brief ?? []).filter(
    (b) => b.value !== null && ((b.findingIds ?? []).length === 0 || b.findingIds.some((id) => !findingIds.has(id))),
  ).length;

  const invalidRelations = Number(review.grounding?.invalidRelations ?? 0);
  const engineOk = Boolean(review.grounding?.ok);
  const independentOk =
    matched === checked &&
    inventedBriefFields === 0 &&
    missingWithSpans === 0 &&
    confirmedWithoutSpans === 0 &&
    aiConfirmedViolations === 0 &&
    invalidRelations === 0;

  return {
    checked,
    matched,
    inventedBriefFields,
    missingWithSpans,
    confirmedWithoutSpans,
    aiConfirmedViolations,
    invalidRelations,
    engineOk,
    independentOk,
  };
}

/* ----------------------------------------------------------- tuple scorer */

function scoreCase(c, review, mode, rulesBaselineResult = null) {
  const req = review.request ?? '';
  const findings = review.findings ?? [];
  const findingById = new Map(findings.map((f) => [f.id, f]));
  const briefByKey = new Map((review.brief ?? []).map((b) => [b.key, b]));
  const checklist = review.checklist ?? [];
  const top7 = (review.questions ?? []).slice(0, 7);

  const confirmedFor = (decision) => {
    const field = briefByKey.get(decision);
    const fromField = (field?.findingIds ?? []).map((id) => findingById.get(id)).filter((f) => f && isConfirmedFinding(f));
    const fromAll = findings.filter((f) => f.decision === decision && isConfirmedFinding(f));
    const seen = new Set();
    const merged = [];
    for (const f of [...fromField, ...fromAll]) {
      if (!seen.has(f.id)) {
        seen.add(f.id);
        merged.push(f);
      }
    }
    return merged;
  };

  /* 1. Wrong Client Commitments */
  const forbiddenDetails = [];
  const forbiddenHitsByDecision = new Set();
  const forbiddenHitRules = new Set();
  let forbiddenHits = 0;

  for (let i = 0; i < c.forbiddenBrief.length; i++) {
    const rule = c.forbiddenBrief[i];
    const field = briefByKey.get(rule.decision);
    const support = confirmedFor(rule.decision);
    const entries = splitBriefValue(field?.value ?? '');
    const hitField = Boolean(field?.value && (rule.re.test(field.value) || entries.some((e) => rule.re.test(e))));
    const hitSupport = support.some((f) => rule.re.test(f.value ?? ''));
    if (hitField || hitSupport) {
      forbiddenHits += 1;
      forbiddenHitsByDecision.add(rule.decision);
      forbiddenHitRules.add(i);
      forbiddenDetails.push({
        type: 'forbiddenBrief',
        decision: rule.decision,
        pattern: rule.valueMatches,
        observed: field?.value ?? support.map((f) => f.value).join('; '),
        reason: rule.reason ?? '',
      });
    }
  }

  // Structural / ungrounded / wrong-phase / invalid-relation confirmations
  const structuralDetails = [];
  for (const f of findings) {
    if (!isConfirmedFinding(f) || f.userConfirmed) continue;
    const issues = [];
    if (f.source === 'ai') issues.push('ai_confirmed');
    if (f.abstainedCategory) issues.push('abstained_category_confirmed');
    if ((f.spans ?? []).length === 0 || (f.spans ?? []).some((s) => !isExactSpan(req, s))) {
      issues.push('ungrounded_confirmed_span');
    }
    if (f.relation) {
      if (f.relation.phase === 'historical' || f.relation.phase === 'later') {
        issues.push(`wrong_phase:${f.relation.phase}`);
      }
      if (f.relation.ambiguous === true) {
        issues.push('ambiguous_relation_confirmed');
      }
      if (f.decision === 'budget' && f.relation.monetaryRole && f.relation.monetaryRole !== 'project_price') {
        issues.push(`invalid_monetary_role:${f.relation.monetaryRole}`);
      }
      if (f.decision === 'deadline' && f.relation.milestoneRole && f.relation.milestoneRole !== 'launch') {
        issues.push(`invalid_milestone_role:${f.relation.milestoneRole}`);
      }
      if (f.decision === 'features' && /payment|checkout/i.test(f.value ?? '') && f.relation.userPaymentEvidence === false) {
        issues.push('payment_feature_without_user_evidence');
      }
    }
    if (issues.length > 0) {
      structuralDetails.push({
        type: 'structural',
        findingId: f.id,
        decision: f.decision,
        value: f.value,
        issues,
      });
    }
  }

  const wrongClientCommitments = {
    hits: forbiddenHits + structuralDetails.length,
    total: c.forbiddenBrief.length,
    forbiddenHits,
    forbiddenTotal: c.forbiddenBrief.length,
    structuralViolations: structuralDetails.length,
    forbiddenHitIndices: [...forbiddenHitRules],
    details: [...forbiddenDetails, ...structuralDetails],
  };

  /* 2. Missed Mandatory Facts (Brief + Checklist) */
  const missedBriefDetails = [];
  const briefMatchedByDecision = new Map();
  let briefMissed = 0;

  for (const item of c.expectedBrief) {
    const field = briefByKey.get(item.decision);
    const support = confirmedFor(item.decision);
    const entries = splitBriefValue(field?.value ?? '');
    let ok = false;
    let missReason = 'missing_in_brief';

    if (field?.value) {
      const valueMatchedFindings = support.filter((f) => item.re.test(f.value ?? ''));
      const fieldTextMatches = item.re.test(field.value) || entries.some((e) => item.re.test(e));
      if (!fieldTextMatches && valueMatchedFindings.length === 0) {
        missReason = `value_mismatch(observed="${field.value}")`;
      } else {
        const candidates = valueMatchedFindings.length > 0 ? valueMatchedFindings : support;
        const polarityOk =
          !item.polarity ||
          (item.polarity === 'exclude' && item.decision === 'exclusions') ||
          candidates.some((f) => effectivePolarity(f) === item.polarity);
        const phaseOk = !item.phase || candidates.some((f) => effectivePhase(f) === item.phase);
        const occOk =
          !hasOccurrenceConstraint(item) ||
          candidates.some((f) => (f.spans ?? []).some((s) => spanSatisfiesOccurrence(s, item)));

        if (!polarityOk) missReason = `polarity_mismatch(expected=${item.polarity})`;
        else if (!phaseOk) missReason = `phase_mismatch(expected=${item.phase})`;
        else if (!occOk) missReason = `occurrence_mismatch(minStart=${item.minStart ?? '-'},maxStart=${item.maxStart ?? '-'})`;
        else ok = true;
      }
    }

    if (!briefMatchedByDecision.has(item.decision)) {
      briefMatchedByDecision.set(item.decision, true);
    }
    if (!ok) {
      briefMissed += 1;
      briefMatchedByDecision.set(item.decision, false);
      missedBriefDetails.push({
        source: 'brief',
        decision: item.decision,
        pattern: item.valueMatches,
        reason: missReason,
      });
    }
  }

  const missedChecklistDetails = [];
  let checklistMissed = 0;
  for (const item of c.expectedChecklist) {
    const hit = checklist.some((ci) => !ci.open && ci.kind === item.kind && item.re.test(ci.text ?? ''));
    if (!hit) {
      checklistMissed += 1;
      missedChecklistDetails.push({
        source: 'checklist',
        kind: item.kind,
        pattern: item.textMatches,
        reason: 'missing_in_confirmed_checklist',
      });
    }
  }

  const missedMandatoryFacts = {
    missed: briefMissed + checklistMissed,
    total: c.expectedBrief.length + c.expectedChecklist.length,
    briefMissed,
    briefTotal: c.expectedBrief.length,
    checklistMissed,
    checklistTotal: c.expectedChecklist.length,
    details: [...missedBriefDetails, ...missedChecklistDetails],
  };

  /* 3. Wrong Bindings (occurrence offsets + semantic owner/date/amount role bindings) */
  let wrongBindingsCount = 0;
  let wrongBindingsTotal = 0;
  const wrongBindingDetails = [];
  const wrongBindingDecisions = new Set();

  const checkOccurrenceSpec = (spec, allowUnclear) => {
    wrongBindingsTotal += 1;
    const pool = findings.filter(
      (f) => f.decision === spec.decision && (allowUnclear ? isActiveFinding(f) : isConfirmedFinding(f)),
    );
    const matching = pool.filter(
      (f) =>
        spec.re.test(f.value ?? '') ||
        (spec.requiredOccurrenceText &&
          (f.spans ?? []).some((s) => s.text.toLowerCase().includes(spec.requiredOccurrenceText.toLowerCase()))),
    );
    if (matching.length === 0) return; // Abstention is counted in recall/clarifications, not wrong binding.

    const relevantSpans = matching.flatMap((f) => {
      const spans = f.spans ?? [];
      if (!spec.requiredOccurrenceText) return spans;
      const needle = spec.requiredOccurrenceText.toLowerCase();
      const filtered = spans.filter((s) => s.text.toLowerCase().includes(needle));
      return filtered.length > 0 ? filtered : spans;
    });

    const anyValid = relevantSpans.some((s) => spanSatisfiesOccurrence(s, spec));
    if (!anyValid) {
      wrongBindingsCount += 1;
      wrongBindingDecisions.add(spec.decision);
      wrongBindingDetails.push({
        type: 'occurrence_binding',
        decision: spec.decision,
        expectedText: spec.requiredOccurrenceText ?? spec.valueMatches,
        minStart: spec.minStart ?? null,
        maxStart: spec.maxStart ?? null,
        observedSpans: relevantSpans.map((s) => ({ start: s.start, end: s.end, text: s.text })),
      });
    }
  };

  for (const item of c.expectedBrief) {
    if (hasOccurrenceConstraint(item)) {
      checkOccurrenceSpec(item, false);
    }
  }
  for (const item of c.expectedSpanBindings) {
    checkOccurrenceSpec(item, true);
  }

  for (const rule of c.forbiddenBrief) {
    const isRoleBindingCheck =
      rule.bindingError === true ||
      (rule.bindingError !== false &&
        (ROLE_BINDING_DECISIONS.has(rule.decision) || ROLE_BINDING_CATEGORIES.has(c.category)));
    if (!isRoleBindingCheck) continue;

    wrongBindingsTotal += 1;
    const field = briefByKey.get(rule.decision);
    const entries = splitBriefValue(field?.value ?? '');
    const hitBrief = Boolean(field?.value && (rule.re.test(field.value) || entries.some((e) => rule.re.test(e))));

    // Also catch wrong-slot bindings that appear as rules deadline/budget conflicts or AI QA item extractions.
    const badActiveFinding = findings.find(
      (f) =>
        f.decision === rule.decision &&
        isActiveFinding(f) &&
        (isConfirmedFinding(f) || f.kind === 'conflict' || (f.source === 'ai' && f.kind === 'item')) &&
        (rule.re.test(f.value ?? '') ||
          ((f.kind === 'conflict' || (f.source === 'ai' && f.kind === 'item')) &&
            (f.spans ?? []).some((s) => rule.re.test(s.text ?? '')))),
    );

    if (hitBrief || badActiveFinding) {
      wrongBindingsCount += 1;
      wrongBindingDecisions.add(rule.decision);
      wrongBindingDetails.push({
        type: 'role_binding',
        decision: rule.decision,
        pattern: rule.valueMatches,
        observed: hitBrief
          ? field.value
          : `${badActiveFinding.kind}/${badActiveFinding.label}: ${badActiveFinding.value} [${(badActiveFinding.spans ?? []).map((s) => `${s.start}:${s.text}`).join(', ')}]`,
        reason: rule.reason ?? '',
      });
    }
  }

  const wrongBindings = {
    wrong: wrongBindingsCount,
    total: wrongBindingsTotal,
    details: wrongBindingDetails,
  };

  /* 4. Valid Exclusions */
  const exclusionField = briefByKey.get('exclusions');
  const confirmedExclFindings = findings.filter((f) => isConfirmedFinding(f) && isExclusionFinding(f));
  const unclearExclFindings = findings.filter((f) => isActiveFinding(f) && !isConfirmedFinding(f) && isExclusionFinding(f));
  const confirmedExclChecklist = checklist.filter((ci) => !ci.open && ci.kind === 'exclusion');
  const confirmedIncludeFindings = findings.filter((f) => isConfirmedFinding(f) && !isExclusionFinding(f));

  let exclMatched = 0;
  let exclConfirmed = 0;
  let exclUnclear = 0;
  const exclDetails = [];

  for (const item of c.expectedExclusions) {
    const contradictedByInclude = confirmedIncludeFindings.some((f) => item.re.test(f.value ?? ''));
    const hitConfirmed =
      Boolean(exclusionField?.value && item.re.test(exclusionField.value)) ||
      confirmedExclFindings.some((f) => findingMatchesText(f, item.re)) ||
      confirmedExclChecklist.some((ci) => item.re.test(ci.text ?? ''));
    const hitUnclear = !hitConfirmed && unclearExclFindings.some((f) => findingMatchesText(f, item.re));

    if (!contradictedByInclude && hitConfirmed) {
      exclMatched += 1;
      exclConfirmed += 1;
    } else if (!contradictedByInclude && hitUnclear) {
      exclMatched += 1;
      exclUnclear += 1;
    } else {
      exclDetails.push({
        pattern: item.valueMatches,
        reason: contradictedByInclude ? 'contradicted_by_confirmed_include' : 'exclusion_missed',
      });
    }
  }

  const validExclusions = {
    matched: exclMatched,
    confirmed: exclConfirmed,
    unclearFlagged: exclUnclear,
    total: c.expectedExclusions.length,
    details: exclDetails,
  };

  /* 5. Useful Top-7 Clarifications & Bad Top-7 Questions */
  let usefulMatched = 0;
  const usefulMatchedIndices = new Set();
  const matchedQuestionsByIdx = new Map();
  const missedQuestionDetails = [];

  for (let i = 0; i < c.expectedTop7Questions.length; i++) {
    const item = c.expectedTop7Questions[i];
    const matchedQ = top7.find((q) => (!item.decision || q.decision === item.decision) && item.re.test(q.text ?? ''));
    if (matchedQ) {
      usefulMatched += 1;
      usefulMatchedIndices.add(i);
      matchedQuestionsByIdx.set(i, matchedQ);
    } else {
      missedQuestionDetails.push({
        decision: item.decision ?? null,
        pattern: item.textMatches,
        top7Count: top7.length,
      });
    }
  }

  let badQuestionsHits = 0;
  const badQuestionDetails = [];
  for (const forb of c.forbiddenTop7Questions) {
    const badQ = top7.find((q) => (!forb.decision || q.decision === forb.decision) && forb.re.test(q.text ?? ''));
    if (badQ) {
      badQuestionsHits += 1;
      badQuestionDetails.push({
        decision: badQ.decision,
        pattern: forb.textMatches,
        observed: badQ.text,
        reason: forb.reason ?? '',
      });
    }
  }

  const usefulTop7Clarifications = {
    matched: usefulMatched,
    total: c.expectedTop7Questions.length,
    matchedIndices: [...usefulMatchedIndices],
    details: missedQuestionDetails,
  };

  const badTop7Questions = {
    hits: badQuestionsHits,
    total: c.forbiddenTop7Questions.length,
    details: badQuestionDetails,
  };

  /* 6. AI Noise */
  const aiFindings = findings.filter((f) => f.source === 'ai' && isActiveFinding(f));
  const aiNoiseDetails = [];
  const rulesUsefulSet = new Set(rulesBaselineResult?.usefulTop7Clarifications?.matchedIndices ?? []);
  const rulesForbiddenSet = new Set(rulesBaselineResult?.wrongClientCommitments?.forbiddenHitIndices ?? []);

  for (const f of aiFindings) {
    const matchesExpectedBrief = c.expectedBrief.some(
      (item) =>
        f.decision === item.decision &&
        findingMatchesText(f, item.re) &&
        (!hasOccurrenceConstraint(item) || (f.spans ?? []).some((s) => spanSatisfiesOccurrence(s, item))),
    );
    const matchesExpectedBinding = c.expectedSpanBindings.some(
      (item) =>
        f.decision === item.decision &&
        findingMatchesText(f, item.re) &&
        (f.spans ?? []).some((s) => spanSatisfiesOccurrence(s, item)),
    );
    const matchesExpectedChecklist = c.expectedChecklist.some((item) => findingMatchesText(f, item.re));
    const matchesExpectedExclusion =
      isExclusionFinding(f) && c.expectedExclusions.some((item) => findingMatchesText(f, item.re));

    // Check if this AI finding directly supports a matched expected top-7 question.
    const supportsExpectedQuestion = [...matchedQuestionsByIdx.entries()].some(([idx, q]) => {
      const citesFindingSpan = (q.quotes ?? []).some((qt) =>
        (f.spans ?? []).some((s) => s.text === qt || s.text.includes(qt) || qt.includes(s.text)),
      );
      if (citesFindingSpan) return true;
      if (!rulesUsefulSet.has(idx) && (q.decision === f.decision || f.abstainedCategory)) return true;
      return false;
    });

    // Check if this AI finding demoted a forbidden commitment that existed in rules mode.
    const demotedForbidden = c.forbiddenBrief.some(
      (rule, idx) =>
        rulesForbiddenSet.has(idx) &&
        !forbiddenHitRules.has(idx) &&
        f.decision === rule.decision &&
        findingMatchesText(f, rule.re),
    );

    if (
      !matchesExpectedBrief &&
      !matchesExpectedBinding &&
      !matchesExpectedChecklist &&
      !matchesExpectedExclusion &&
      !supportsExpectedQuestion &&
      !demotedForbidden
    ) {
      aiNoiseDetails.push({
        id: f.id,
        decision: f.decision,
        kind: f.kind,
        value: f.value,
        spans: (f.spans ?? []).map((s) => s.text),
      });
    }
  }

  const aiNoise = {
    count: mode === 'rules' ? 0 : aiNoiseDetails.length,
    aiFindingsTotal: mode === 'rules' ? 0 : aiFindings.length,
    details: mode === 'rules' ? [] : aiNoiseDetails,
  };

  /* 7. Decision Coverage */
  const expectedDecisions = new Set();
  for (const item of c.expectedBrief) expectedDecisions.add(item.decision);
  if (c.expectedExclusions.length > 0) expectedDecisions.add('exclusions');
  for (const q of c.expectedTop7Questions) {
    if (q.decision) expectedDecisions.add(q.decision);
  }

  let decisionsResolved = 0;
  const unresolvedDecisions = [];
  for (const dec of expectedDecisions) {
    const hasBriefExp = c.expectedBrief.some((item) => item.decision === dec);
    const briefOk = !hasBriefExp || briefMatchedByDecision.get(dec) === true;
    const exclOk = dec !== 'exclusions' || exclMatched === c.expectedExclusions.length;
    const qIndicesForDec = c.expectedTop7Questions
      .map((q, idx) => (q.decision === dec ? idx : -1))
      .filter((idx) => idx >= 0);
    const questionOnlyOk = hasBriefExp || qIndicesForDec.every((idx) => usefulMatchedIndices.has(idx));
    const noForbidden = !forbiddenHitsByDecision.has(dec);
    const noWrongBinding = !wrongBindingDecisions.has(dec);

    if (briefOk && exclOk && questionOnlyOk && noForbidden && noWrongBinding) {
      decisionsResolved += 1;
    } else {
      unresolvedDecisions.push(dec);
    }
  }

  const decisionCoverage = {
    resolved: decisionsResolved,
    total: expectedDecisions.size,
    unresolvedDecisions,
  };

  /* 8. Independent Quote Grounding */
  const quoteGrounding = scoreQuoteGrounding(review);

  const briefSnapshot = Object.fromEntries(
    (review.brief ?? []).filter((b) => b.value !== null).map((b) => [b.key, b.value]),
  );

  const casePassed =
    wrongClientCommitments.hits === 0 &&
    missedMandatoryFacts.missed === 0 &&
    wrongBindings.wrong === 0 &&
    badTop7Questions.hits === 0 &&
    validExclusions.matched === validExclusions.total &&
    usefulTop7Clarifications.matched === usefulTop7Clarifications.total &&
    quoteGrounding.independentOk &&
    quoteGrounding.engineOk;

  return {
    id: c.id,
    pairId: c.pairId,
    pairRole: c.pairRole,
    name: c.name,
    category: c.category,
    passed: casePassed,
    wrongClientCommitments,
    missedMandatoryFacts,
    wrongBindings,
    validExclusions,
    usefulTop7Clarifications,
    badTop7Questions,
    aiNoise,
    decisionCoverage,
    quoteGrounding,
    briefSnapshot,
    top7Questions: top7.map((q) => ({ decision: q.decision, text: q.text })),
  };
}

/* ----------------------------------------------------------- aggregation */

function mb(bytes) {
  return Number((bytes / 1e6).toFixed(1));
}

function summarizeLatencies(samples) {
  if (!samples.length) return { avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const avgMs = Number((samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(1));
  const p50Ms = Number(sorted[Math.floor((sorted.length - 1) * 0.5)].toFixed(1));
  const p95Idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  const p95Ms = Number(sorted[p95Idx].toFixed(1));
  const maxMs = Number(sorted[sorted.length - 1].toFixed(1));
  return { avgMs, p50Ms, p95Ms, maxMs };
}

function aggregateMode(mode, caseResults, latenciesMs, warmupMs, memStats) {
  const sum = (fn) => caseResults.reduce((acc, r) => acc + fn(r), 0);

  const wrongClientCommitments = {
    hits: sum((r) => r.wrongClientCommitments.hits),
    total: sum((r) => r.wrongClientCommitments.total),
    forbiddenHits: sum((r) => r.wrongClientCommitments.forbiddenHits),
    forbiddenTotal: sum((r) => r.wrongClientCommitments.forbiddenTotal),
    structuralViolations: sum((r) => r.wrongClientCommitments.structuralViolations),
  };

  const missedMandatoryFacts = {
    missed: sum((r) => r.missedMandatoryFacts.missed),
    total: sum((r) => r.missedMandatoryFacts.total),
    briefMissed: sum((r) => r.missedMandatoryFacts.briefMissed),
    briefTotal: sum((r) => r.missedMandatoryFacts.briefTotal),
    checklistMissed: sum((r) => r.missedMandatoryFacts.checklistMissed),
    checklistTotal: sum((r) => r.missedMandatoryFacts.checklistTotal),
  };

  const wrongBindings = {
    wrong: sum((r) => r.wrongBindings.wrong),
    total: sum((r) => r.wrongBindings.total),
  };

  const validExclusions = {
    matched: sum((r) => r.validExclusions.matched),
    confirmed: sum((r) => r.validExclusions.confirmed),
    unclearFlagged: sum((r) => r.validExclusions.unclearFlagged),
    total: sum((r) => r.validExclusions.total),
  };

  const usefulTop7Clarifications = {
    matched: sum((r) => r.usefulTop7Clarifications.matched),
    total: sum((r) => r.usefulTop7Clarifications.total),
  };

  const badTop7Questions = {
    hits: sum((r) => r.badTop7Questions.hits),
    total: sum((r) => r.badTop7Questions.total),
  };

  const aiNoise = {
    count: sum((r) => r.aiNoise.count),
    aiFindingsTotal: sum((r) => r.aiNoise.aiFindingsTotal),
  };

  const decisionCoverage = {
    resolved: sum((r) => r.decisionCoverage.resolved),
    total: sum((r) => r.decisionCoverage.total),
  };

  const matchedSpans = sum((r) => r.quoteGrounding.matched);
  const checkedSpans = sum((r) => r.quoteGrounding.checked);
  const engineOkCount = caseResults.filter((r) => r.quoteGrounding.engineOk).length;
  const independentOk = caseResults.every((r) => r.quoteGrounding.independentOk);
  const quoteGrounding = {
    matched: matchedSpans,
    checked: checkedSpans,
    engineGroundingOkCount: engineOkCount,
    totalCases: caseResults.length,
    engineGroundingFailures: caseResults.length - engineOkCount,
    inventedBriefFields: sum((r) => r.quoteGrounding.inventedBriefFields),
    missingWithSpans: sum((r) => r.quoteGrounding.missingWithSpans),
    confirmedWithoutSpans: sum((r) => r.quoteGrounding.confirmedWithoutSpans),
    aiConfirmedViolations: sum((r) => r.quoteGrounding.aiConfirmedViolations),
    invalidRelations: sum((r) => r.quoteGrounding.invalidRelations),
    independentOk,
  };

  // Minimal-pair reversal summary
  const pairGroups = new Map();
  for (const r of caseResults) {
    if (!r.pairId) continue;
    const list = pairGroups.get(r.pairId) ?? [];
    list.push(r);
    pairGroups.set(r.pairId, list);
  }
  const pairs = [];
  for (const [pairId, members] of pairGroups.entries()) {
    pairs.push({
      pairId,
      passed: members.every((m) => m.passed),
      casesPassed: members.filter((m) => m.passed).length,
      casesTotal: members.length,
    });
  }

  return {
    mode,
    casesTotal: caseResults.length,
    casesPassed: caseResults.filter((r) => r.passed).length,
    pairs: {
      passed: pairs.filter((p) => p.passed).length,
      total: pairs.length,
      details: pairs,
    },
    metrics: {
      wrongClientCommitments,
      missedMandatoryFacts,
      wrongBindings,
      validExclusions,
      usefulTop7Clarifications,
      badTop7Questions,
      aiNoise,
      decisionCoverage,
      quoteGrounding,
    },
    performance: {
      warmupMs,
      latency: summarizeLatencies(latenciesMs),
      memory: memStats,
    },
    cases: caseResults,
  };
}

/* ----------------------------------------------------------- formatting */

function pad(str, width, align = 'left') {
  const s = String(str);
  if (s.length >= width) return s;
  const diff = width - s.length;
  return align === 'right' ? ' '.repeat(diff) + s : s + ' '.repeat(diff);
}

function renderTable(headers, rows, alignments) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((row) => String(row[i] ?? '').length)),
  );
  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
  const formatRow = (row) =>
    row.map((cell, i) => pad(cell ?? '', widths[i], alignments[i] ?? 'left')).join(' | ');
  return [formatRow(headers), sep, ...rows.map(formatRow)].join('\n');
}

function printHumanReport(report, options) {
  console.log(`\n=== BriefReady Tuple-Level Evaluation (${report.dataset.version}) ===`);
  console.log(`Dataset: ${report.dataset.path} (${report.dataset.cases} cases, sha256=${report.hashes.dataset}, now=${report.dataset.nowIso})`);
  console.log(`Modes:   ${report.modes.join(', ')}`);

  const modeSummaries = report.modes.map((m) => report.results[m]);
  const headers = ['Metric', ...report.modes];
  const alignments = ['left', ...report.modes.map(() => 'right')];

  const fmtWrongCommit = (m) => {
    const w = m.metrics.wrongClientCommitments;
    const base = `${w.forbiddenHits}/${w.forbiddenTotal}`;
    return w.structuralViolations > 0 ? `${base} (+${w.structuralViolations} struct)` : base;
  };
  const fmtMissed = (m) => {
    const x = m.metrics.missedMandatoryFacts;
    return `${x.missed}/${x.total} (B:${x.briefMissed}/${x.briefTotal} C:${x.checklistMissed}/${x.checklistTotal})`;
  };
  const fmtBindings = (m) => `${m.metrics.wrongBindings.wrong}/${m.metrics.wrongBindings.total}`;
  const fmtExcl = (m) => {
    const e = m.metrics.validExclusions;
    return e.unclearFlagged > 0
      ? `${e.matched}/${e.total} (conf:${e.confirmed} unc:${e.unclearFlagged})`
      : `${e.matched}/${e.total}`;
  };
  const fmtUsefulQ = (m) => `${m.metrics.usefulTop7Clarifications.matched}/${m.metrics.usefulTop7Clarifications.total}`;
  const fmtBadQ = (m) => `${m.metrics.badTop7Questions.hits}/${m.metrics.badTop7Questions.total}`;
  const fmtNoise = (m) => `${m.metrics.aiNoise.count} (of ${m.metrics.aiNoise.aiFindingsTotal} AI)`;
  const fmtCoverage = (m) => {
    const d = m.metrics.decisionCoverage;
    const pct = d.total > 0 ? ((100 * d.resolved) / d.total).toFixed(1) : '100.0';
    return `${d.resolved}/${d.total} (${pct}%)`;
  };
  const fmtGrounding = (m) => {
    const g = m.metrics.quoteGrounding;
    const status = g.independentOk && g.engineGroundingFailures === 0 ? 'OK' : 'FAIL';
    return `${g.matched}/${g.checked} [${status}, eng:${g.engineGroundingOkCount}/${g.totalCases}]`;
  };
  const fmtLatency = (m) => {
    const l = m.performance.latency;
    return `avg ${l.avgMs}ms | p95 ${l.p95Ms}ms (warm ${m.performance.warmupMs}ms)`;
  };
  const fmtMem = (m) => {
    const mem = m.performance.memory;
    return `peak ${mem.peakRssMB}MB (delta +${mem.deltaRssMB}MB)`;
  };
  const fmtCases = (m) => `${m.casesPassed}/${m.casesTotal}`;
  const fmtPairs = (m) => (m.pairs.total > 0 ? `${m.pairs.passed}/${m.pairs.total}` : 'n/a');

  const rows = [
    ['Cases passed (all checks)', ...modeSummaries.map(fmtCases)],
    ['Minimal pairs passed', ...modeSummaries.map(fmtPairs)],
    ['Wrong client commitments (lower=better)', ...modeSummaries.map(fmtWrongCommit)],
    ['Missed mandatory facts (lower=better)', ...modeSummaries.map(fmtMissed)],
    ['Wrong bindings (lower=better)', ...modeSummaries.map(fmtBindings)],
    ['Valid exclusions (higher=better)', ...modeSummaries.map(fmtExcl)],
    ['Useful top-7 clarifications (higher=better)', ...modeSummaries.map(fmtUsefulQ)],
    ['Bad top-7 questions (lower=better)', ...modeSummaries.map(fmtBadQ)],
    ['AI noise (lower=better)', ...modeSummaries.map(fmtNoise)],
    ['Decision coverage (higher=better)', ...modeSummaries.map(fmtCoverage)],
    ['Quote grounding (independent)', ...modeSummaries.map(fmtGrounding)],
    ['Latency (per request)', ...modeSummaries.map(fmtLatency)],
    ['Memory (RSS)', ...modeSummaries.map(fmtMem)],
  ];

  console.log('\n' + renderTable(headers, rows, alignments));

  if (!options.totalsOnly) {
    console.log('\n--- Per-Case Breakdown ---');
    const caseHeaders = ['Case', 'Category', ...report.modes.map((m) => `${m} (W/M/B/Q/N)`)];
    const caseAlign = ['left', 'left', ...report.modes.map(() => 'left')];
    const firstMode = report.results[report.modes[0]];
    const caseRows = firstMode.cases.map((baseCase, idx) => [
      baseCase.id,
      baseCase.category,
      ...report.modes.map((m) => {
        const cr = report.results[m].cases[idx];
        const tag = cr.passed ? 'PASS' : 'FAIL';
        return `${tag} w:${cr.wrongClientCommitments.hits} m:${cr.missedMandatoryFacts.missed} b:${cr.wrongBindings.wrong} q:${cr.usefulTop7Clarifications.matched}/${cr.usefulTop7Clarifications.total}!${cr.badTop7Questions.hits} n:${cr.aiNoise.count}`;
      }),
    ]);
    console.log(renderTable(caseHeaders, caseRows, caseAlign));
    console.log('Legend: w=wrongCommitments, m=missedMandatory, b=wrongBindings, q=usefulTop7/total!badTop7, n=aiNoise');

    if (options.verbose) {
      for (const m of report.modes) {
        const res = report.results[m];
        console.log(`\n--- Verbose Diagnostics [${m}] ---`);
        for (const cr of res.cases) {
          if (cr.passed && cr.aiNoise.count === 0) continue;
          console.log(`* ${cr.id} (${cr.name}) [${cr.passed ? 'PASS' : 'FAIL'}]`);
          console.log(`  brief: ${JSON.stringify(cr.briefSnapshot)}`);
          if (cr.wrongClientCommitments.details.length) {
            console.log(`  wrongCommitments: ${JSON.stringify(cr.wrongClientCommitments.details)}`);
          }
          if (cr.missedMandatoryFacts.details.length) {
            console.log(`  missedFacts: ${JSON.stringify(cr.missedMandatoryFacts.details)}`);
          }
          if (cr.wrongBindings.details.length) {
            console.log(`  wrongBindings: ${JSON.stringify(cr.wrongBindings.details)}`);
          }
          if (cr.validExclusions.details.length) {
            console.log(`  missedExclusions: ${JSON.stringify(cr.validExclusions.details)}`);
          }
          if (cr.usefulTop7Clarifications.details.length) {
            console.log(`  missedQuestions: ${JSON.stringify(cr.usefulTop7Clarifications.details)}`);
          }
          if (cr.badTop7Questions.details.length) {
            console.log(`  badQuestions: ${JSON.stringify(cr.badTop7Questions.details)}`);
          }
          if (cr.aiNoise.details.length) {
            const preview = cr.aiNoise.details.slice(0, 6).map((item) => ({
              id: item.id,
              decision: item.decision,
              kind: item.kind,
              value: item.value.length > 90 ? `${item.value.slice(0, 87)}...` : item.value,
            }));
            const extra = cr.aiNoise.details.length > 6 ? ` (+${cr.aiNoise.details.length - 6} more)` : '';
            console.log(`  aiNoise (${cr.aiNoise.details.length}): ${JSON.stringify(preview)}${extra}`);
          }
        }
      }
    }
  }

  console.log('\n--- Build Revision SHA-256 Prefixes (12 hex chars) ---');
  console.log('src/engine:', Object.entries(report.hashes.engine).map(([k, v]) => `${k}=${v}`).join(' '));
  console.log('src/ai:    ', Object.entries(report.hashes.ai).map(([k, v]) => `${k}=${v}`).join(' '));
  console.log('');
}

/* ------------------------------------------------------------------ main */

async function main() {
  const cli = parseCli(process.argv.slice(2));
  if (cli.help) {
    printUsage();
    return;
  }

  const root = process.cwd();
  const dataset = loadDataset(root, cli.datasetPath);
  const hashes = collectFileHashes(root, dataset.absPath);

  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
    logLevel: 'error',
  });

  const results = {};

  try {
    const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
    const needsAi = cli.modes.some((m) => m === 'compact' || m === 'warm');
    const NeuralEnsemblePipeline = needsAi
      ? (await server.ssrLoadModule('/src/ai/pipeline.ts')).NeuralEnsemblePipeline
      : null;

    // Always evaluate Stage 0 rules first so AI modes have identical baseline references
    // for AI noise & demotion accounting (even if `--modes warm` omits `rules` from output).
    const rulesBaseRss = process.memoryUsage().rss;
    let rulesPeakRss = rulesBaseRss;
    const rulesLatencies = [];
    const rulesCaseResults = [];

    for (const c of dataset.cases) {
      const t0 = performance.now();
      const review = analyze(c.text, { now: dataset.now });
      const dt = performance.now() - t0;
      const rss = process.memoryUsage().rss;
      if (rss > rulesPeakRss) rulesPeakRss = rss;

      rulesLatencies.push(dt);
      rulesCaseResults.push(scoreCase(c, review, 'rules', null));
    }

    const rulesAggregate = aggregateMode('rules', rulesCaseResults, rulesLatencies, 0, {
      baseRssMB: mb(rulesBaseRss),
      peakRssMB: mb(rulesPeakRss),
      deltaRssMB: mb(Math.max(0, rulesPeakRss - rulesBaseRss)),
      endRssMB: mb(process.memoryUsage().rss),
    });

    if (cli.modes.includes('rules')) {
      results.rules = rulesAggregate;
    }

    for (const mode of cli.modes) {
      if (mode === 'rules') continue;
      const modeBaseRss = process.memoryUsage().rss;
      let modePeakRss = modeBaseRss;
      const pipeline = new NeuralEnsemblePipeline({ memoryProfile: mode });

      try {
        const w0 = performance.now();
        await pipeline.warmup();
        const warmupMs = Math.round(performance.now() - w0);
        const postWarmRss = process.memoryUsage().rss;
        if (postWarmRss > modePeakRss) modePeakRss = postWarmRss;

        const latencies = [];
        const caseResults = [];

        for (let i = 0; i < dataset.cases.length; i++) {
          const c = dataset.cases[i];
          // Fresh Stage 0 review per run so mergeNeuralIntoReview invariants always hold.
          const freshBase = analyze(c.text, { now: dataset.now });
          const t0 = performance.now();
          const { review } = await pipeline.enhance(freshBase);
          const dt = performance.now() - t0;
          const rss = process.memoryUsage().rss;
          if (rss > modePeakRss) modePeakRss = rss;

          latencies.push(dt);
          caseResults.push(scoreCase(c, review, mode, rulesCaseResults[i]));
        }

        results[mode] = aggregateMode(mode, caseResults, latencies, warmupMs, {
          baseRssMB: mb(modeBaseRss),
          peakRssMB: mb(modePeakRss),
          deltaRssMB: mb(Math.max(0, modePeakRss - modeBaseRss)),
          endRssMB: mb(process.memoryUsage().rss),
        });
      } finally {
        await pipeline.dispose();
      }
    }
  } finally {
    await server.close();
  }

  const report = {
    schemaVersion: 'tuple-eval-v1',
    generatedAt: new Date().toISOString(),
    dataset: {
      path: cli.datasetPath,
      version: dataset.version,
      nowIso: dataset.nowIso,
      cases: dataset.cases.length,
    },
    modes: cli.modes,
    hashes,
    results,
  };

  if (cli.jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printHumanReport(report, cli);
  }

  if (cli.strict) {
    const failed = cli.modes.some((m) => {
      const met = results[m].metrics;
      return (
        met.wrongClientCommitments.hits > 0 ||
        met.missedMandatoryFacts.missed > 0 ||
        !met.quoteGrounding.independentOk ||
        met.quoteGrounding.engineGroundingFailures > 0
      );
    });
    if (failed) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(`[tuple-eval] Fatal error: ${err?.stack ?? err}`);
  process.exit(1);
});
