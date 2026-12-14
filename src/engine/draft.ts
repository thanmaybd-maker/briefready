/**
 * The editable draft. The UI edits this copy; the Review and its evidence
 * spans are never changed by an edit.
 */
import { isClarification, MAX_QUESTIONS } from './build';
import { presetReplies } from './options';
import { isSettledLaunchField, launchFieldValue, projectScope, scopeOf, splitLaunchField } from './phase';
import type { ChecklistKind, ClientQuestion, DecisionKey, Draft, DraftChecklistItem, DraftField, DraftFieldSnapshot, DraftQuestion, RemovedChecklistEntry, Review, ScopeGroup } from './types';

export const MAX_QUESTION_OPTIONS = 8;

const AI_EMPTY_DEFAULT_RE =
  /^(?:nothing\s+(?:at\s+launch|else(?:\s+for\s+now)?|needed|is\s+ruled\s+out(?:\s+yet)?)|no\s+(?:third[- ]party\s+)?(?:integrations?|features?|pages?|extra\s+features?)(?:\s+needed)?(?:\s+(?:at\s+launch|right\s+now|for\s+now))?|none)\.?$/i;

/** Captures the current settled state of a DraftField for the undo history stack. */
export function snapshotField(field: DraftField): DraftFieldSnapshot {
  const snap: DraftFieldSnapshot = {
    value: field.value,
    edited: field.edited,
  };
  if (field.answeredInReview !== undefined) snap.answeredInReview = field.answeredInReview;
  if (field.decidedByAi !== undefined) snap.decidedByAi = field.decidedByAi;
  if (field.decidedBy !== undefined) snap.decidedBy = field.decidedBy;
  if (field.answeredQuestionId !== undefined) snap.answeredQuestionId = field.answeredQuestionId;
  if (field.reviewAnswer !== undefined) snap.reviewAnswer = field.reviewAnswer;
  if (field.manualAnswer !== undefined) snap.manualAnswer = field.manualAnswer;
  if (field.customWording !== undefined) snap.customWording = field.customWording;
  if (field.clientAnswer !== undefined) snap.clientAnswer = field.clientAnswer;
  if (field.decisionEvidence !== undefined) snap.decisionEvidence = field.decisionEvidence;
  return snap;
}

/** Appends a snapshot of `field` onto its `previousValues` stack, bounded to `maxHistory`. */
export function pushFieldHistory(field: DraftField, maxHistory = 20): DraftFieldSnapshot[] {
  const next = [...(field.previousValues ?? []), snapshotField(field)];
  return next.length > maxHistory ? next.slice(next.length - maxHistory) : next;
}

/** Pops the latest snapshot from `field.previousValues`, or returns null if none exists. */
export function popFieldHistory(field: DraftField): DraftField | null {
  if (!field.previousValues?.length) return null;
  const nextHistory = field.previousValues.slice(0, -1);
  const prev = field.previousValues[field.previousValues.length - 1]!;
  return {
    key: field.key,
    title: field.title,
    value: prev.value,
    original: field.original,
    edited: prev.edited,
    ...(prev.answeredInReview !== undefined ? { answeredInReview: prev.answeredInReview } : {}),
    ...(prev.decidedByAi !== undefined ? { decidedByAi: prev.decidedByAi } : {}),
    ...(prev.decidedBy !== undefined ? { decidedBy: prev.decidedBy } : {}),
    ...(prev.answeredQuestionId !== undefined ? { answeredQuestionId: prev.answeredQuestionId } : {}),
    ...(prev.reviewAnswer !== undefined ? { reviewAnswer: prev.reviewAnswer } : {}),
    ...(prev.manualAnswer !== undefined ? { manualAnswer: prev.manualAnswer } : {}),
    ...(prev.customWording !== undefined ? { customWording: prev.customWording } : {}),
    ...(prev.clientAnswer !== undefined ? { clientAnswer: prev.clientAnswer } : {}),
    ...(prev.decisionEvidence !== undefined ? { decisionEvidence: prev.decisionEvidence } : {}),
    ...(nextHistory.length ? { previousValues: nextHistory } : {}),
  };
}

/** True when a launch field is settled by client/person words OR carries an active AI default. */
export function isDecidedOrAssumedField(draft: Draft, field: DraftField, review?: Review): boolean {
  if (isSettledLaunchField(draft, field, review)) return true;
  return Boolean(field.decidedByAi && splitLaunchField(draft, field, review).assumed.length > 0);
}

/** Count of launch decisions settled by client/person OR carrying an AI default (0..12). */
export function decidedLaunchCount(draft: Draft, review?: Review): number {
  return draft.fields.filter((f) => isDecidedOrAssumedField(draft, f, review)).length;
}

export const NON_COMMITTING_ANSWER_RE =
  /^(?:not\s+sure(?:\s+yet)?(?:\s*,?\s*please\s+recommend)?|i\s+have\s+a\s+fixed\s+budget(?:\s+and\s+will\s+share\s+it)?|tbd|tbc|to\s+be\s+confirmed(?:\s+with\s+the\s+client)?|please\s+quote(?:\s+first)?|advice\s+needed|ask\s+the\s+client|maybe\s+later|you\s+recommend|(?:i\s+)?need\s+to\s+ask\s+my\s+partner|abhi\s+decide\s+nahin?\s+kiya|budget\s+pata\s+nahin?)\s*[.!?]?$/i;

const normPart = (s: string) => s.trim().toLowerCase();
const stripExclusionPrefix = (s: string) => s.replace(/^Not included:\s*/i, '').trim();
const splitParts = (s?: string | null) => (s ?? '').split(/;\s*/).map((p) => p.trim()).filter(Boolean);
const hasPart = (s: string | null | undefined, candidate: string): boolean => {
  const existing = new Set(splitParts(s).map(normPart));
  const target = splitParts(candidate).map(normPart);
  return target.length > 0 && target.every((p) => existing.has(p));
};

function restoreRemovedChecklist(
  checklist: DraftChecklistItem[],
  removedChecklist: RemovedChecklistEntry[] | undefined,
  shouldRestore: (r: RemovedChecklistEntry) => boolean,
): { checklist: DraftChecklistItem[]; removedChecklist?: RemovedChecklistEntry[] } {
  if (!removedChecklist?.length) return { checklist };
  const nextChecklist = [...checklist];
  const remaining: RemovedChecklistEntry[] = [];
  for (const r of removedChecklist) {
    if (shouldRestore(r)) {
      if (!nextChecklist.some((c) => c.id === r.id)) {
        nextChecklist.push({
          id: r.id,
          kind: r.kind,
          text: r.original,
          original: r.original,
          open: false,
          done: false,
          edited: false,
          added: false,
          ...(r.phase ? { phase: r.phase } : {}),
        });
      }
    } else {
      remaining.push(r);
    }
  }
  return {
    checklist: nextChecklist,
    ...(remaining.length ? { removedChecklist: remaining } : { removedChecklist: undefined }),
  };
}

function pruneRemovedEntries(
  removedChecklist: RemovedChecklistEntry[] | undefined,
  shouldDrop: (r: RemovedChecklistEntry) => boolean,
): RemovedChecklistEntry[] | undefined {
  if (!removedChecklist?.length) return undefined;
  const remaining = removedChecklist.filter((r) => !shouldDrop(r));
  return remaining.length ? remaining : undefined;
}

const KEY_OF_CHECKLIST_KIND: Partial<Record<ChecklistKind, DecisionKey>> = {
  deliverable: 'deliverable',
  page: 'pages',
  feature: 'features',
  integration: 'integrations',
  exclusion: 'exclusions',
};

/** Keeps the default draft title synced whenever the launch deliverable changes. */
export function syncTitle(d: Draft): Draft {
  if (d.title !== 'Project brief' && !d.title.startsWith('Project brief: ')) return d;
  const delivField = d.fields.find((f) => f.key === 'deliverable');
  const deliv = delivField ? launchFieldValue(d, delivField).trim() : '';
  const nextTitle = deliv ? `Project brief: ${deliv}` : 'Project brief';
  return d.title === nextTitle ? d : { ...d, title: nextTitle };
}

const toDraftQuestion = (q: ClientQuestion): DraftQuestion => ({
  ...(q.quotes?.[0] ? { sourceQuote: q.quotes[0] } : {}),
  id: q.id, decision: q.decision, tier: q.tier, text: q.text, original: q.text, included: true, edited: false, added: false,
});

export function createDraft(review: Review): Draft {
  const deliverable = review.brief.find((b) => b.key === 'deliverable')?.value;
  return {
    title: deliverable ? `Project brief: ${deliverable}` : 'Project brief',
    fields: review.brief.map<DraftField>((b) => ({ key: b.key, title: b.title, value: b.value, original: b.value, edited: false })),
    checklist: review.checklist.map<DraftChecklistItem>((c) => ({
      id: c.id, kind: c.kind, text: c.text, original: c.text, open: c.open, done: false, edited: false, added: false,
      ...(c.phase === 'later' ? { phase: 'later' as const } : {}),
    })),
    questions: review.questions.map(toDraftQuestion),
    ...(review.laterQuestions?.length ? { reserve: review.laterQuestions.map(toDraftQuestion) } : {}),
  };
}

/**
 * Moves reserved open points into the client message while it has room, most important first. A point
 * joins only while its field is still empty and no included question already asks about it, so nothing
 * settled is asked again.
 */
export function topUpQuestions(d: Draft): Draft {
  if (!d.reserve?.length) return d;
  const questions = [...d.questions];
  const included = () => questions.filter((q) => q.included && q.text.trim()).length;
  for (const r of d.reserve) {
    if (included() >= MAX_QUESTIONS) break;
    if (questions.some((q) => q.id === r.id)) continue;
    const field = d.fields.find((f) => f.key === r.decision);
    if (field && launchFieldValue(d, field)) continue;
    if (questions.some((q) => q.included && q.decision === r.decision)) continue;
    questions.push(r);
  }
  return questions.length === d.questions.length ? d : { ...d, questions };
}

/**
 * Sets a brief field. An empty string returns it to "To be confirmed". Typing over a guided answer makes
 * the text the person's own edit: the "Chosen by AI" mark goes, and emptying it brings its question back.
 */
export function editField(d: Draft, key: DraftField['key'], value: string): Draft {
  const before = d.fields.find((f) => f.key === key);
  const v = value.trim() ? value : null;
  const wasEmpty = !before?.value?.trim() || NON_COMMITTING_ANSWER_RE.test(before.value.trim());
  const open = !v || NON_COMMITTING_ANSWER_RE.test(v.trim());
  const settleOpen = Boolean(before && before.original === null && wasEmpty && !open);
  const reopen = open && (before?.answeredInReview || before?.answeredQuestionId) ? before.answeredQuestionId : undefined;
  const reopenManual = Boolean(open && !reopen && before && before.original === null && !wasEmpty);
  const newPartNorms = new Set(open ? [] : splitParts(v).map(normPart));
  const fieldPrefix = 'field-' + key + '-';
  const filteredChecklist = d.checklist.filter((c) => {
    if (!c.id.startsWith(fieldPrefix)) return true;
    const tNorm = normPart(stripExclusionPrefix(c.text));
    const oNorm = normPart(stripExclusionPrefix(c.original));
    return newPartNorms.has(tNorm) || newPartNorms.has(oNorm);
  });
  const { checklist: nextChecklist, removedChecklist: nextRemoved } = restoreRemovedChecklist(
    filteredChecklist,
    d.removedChecklist,
    (r) =>
      KEY_OF_CHECKLIST_KIND[r.kind] === key &&
      (newPartNorms.has(normPart(stripExclusionPrefix(r.text))) ||
        newPartNorms.has(normPart(stripExclusionPrefix(r.original)))),
  );
  const updated: Draft = {
    ...d,
    fields: d.fields.map((f) => {
      if (f.key !== key) return f;
      const next: DraftField = { ...f, value: v, edited: v !== f.original };
      if (!wasEmpty && !open && v !== f.value) {
        next.previousValues = pushFieldHistory(f);
      }
      if (v !== f.value) {
        if (v === null) delete next.clientAnswer;
        delete next.decisionEvidence;
      }
      if ((f.answeredInReview || f.decidedByAi) && v !== f.value) {
        // Editing one part is not consent to the AI assumptions still present in another part.
        const parts = splitParts(v);
        const partNorms = new Set(parts.map(normPart));
        const assumed = f.decidedByAi ? splitParts(f.reviewAnswer).filter((p) => partNorms.has(normPart(p))) : undefined;
        if (assumed?.length) {
          next.reviewAnswer = assumed.join('; ');
          const origNorms = new Set(splitParts(f.original).map(normPart));
          const assumedNorms = new Set(assumed.map(normPart));
          const customNorms = new Set(splitParts(f.customWording).map(normPart));
          next.manualAnswer = parts
            .filter((p) => {
              const n = normPart(p);
              return !assumedNorms.has(n) && !origNorms.has(n) && !customNorms.has(n);
            })
            .join('; ') || undefined;
        } else {
          delete next.answeredInReview;
          delete next.decidedByAi;
          delete next.decidedBy;
          if (open) delete next.answeredQuestionId;
          delete next.reviewAnswer;
          delete next.manualAnswer;
        }
      } else if (open && next.answeredQuestionId) {
        delete next.answeredQuestionId;
      }
      if (f.customWording) {
        const keptCustom = splitParts(f.customWording).filter((cw) => hasPart(v, cw));
        if (keptCustom.length) next.customWording = keptCustom.join('; ');
        else delete next.customWording;
      }
      return next;
    }),
    checklist: nextChecklist,
    removedChecklist: nextRemoved,
    ...(settleOpen
      ? {
          questions: d.questions.map((q) =>
            !q.added && q.decision === key && q.included ? { ...q, included: false } : q,
          ),
        }
      : {}),
    ...(reopen ? { questions: d.questions.map((q) => (q.id === reopen ? { ...q, included: true } : q)) } : {}),
    ...(reopenManual
      ? {
          questions: d.questions.map((q) =>
            !q.added && q.decision === key && !q.included ? { ...q, included: true } : q,
          ),
        }
      : {}),
  };
  return syncTitle(settleOpen ? topUpQuestions(updated) : updated);
}

export function resetField(d: Draft, key: DraftField['key']): Draft {
  const before = d.fields.find((f) => f.key === key);
  const reopenQid = before?.answeredQuestionId;
  const reopenManual = Boolean(!reopenQid && before && before.original === null && before.value?.trim());
  const filteredChecklist = d.checklist.filter((c) => !c.id.startsWith('field-' + key + '-'));
  const { checklist, removedChecklist } = restoreRemovedChecklist(
    filteredChecklist,
    d.removedChecklist,
    (r) => KEY_OF_CHECKLIST_KIND[r.kind] === key,
  );
  return syncTitle({
    ...d,
    fields: d.fields.map((f) => (f.key === key ? { ...f, value: f.original, edited: false, answeredInReview: false, decidedByAi: false, decidedBy: undefined, answeredQuestionId: undefined, reviewAnswer: undefined, manualAnswer: undefined, customWording: undefined, clientAnswer: undefined, decisionEvidence: undefined, previousValues: undefined } : f)),
    checklist,
    removedChecklist,
    ...(reopenQid
      ? { questions: d.questions.map((q) => (q.id === reopenQid ? { ...q, included: true } : q)) }
      : reopenManual
        ? { questions: d.questions.map((q) => (!q.added && q.decision === key && !q.included ? { ...q, included: true } : q)) }
        : {}),
  });
}

/**
 * Saves a guided-review answer into one field and marks the question that asked for it as answered.
 * Questions ask about what is open, so the answer is added after what the client already confirmed for
 * that field ("Client has photos" stays when the 3D model question is answered). The field remembers the
 * answer on its own and that it came from review, and the question leaves the client list. Answering the
 * same field again replaces the earlier answer, never the confirmed facts, manual edits, cloud picks, or custom wording.
 */
export function saveReviewAnswer(d: Draft, key: DraftField['key'], answer: string, questionId: string, by: 'person' | 'ai' = 'person', source?: string): Draft {
  const v = answer.trim();
  if (!v) return d;
  if (NON_COMMITTING_ANSWER_RE.test(v)) {
    return d;
  }
  const askedQ = d.questions.find((q) => q.id === questionId);
  const existingField = d.fields.find((f) => f.key === key);
  // An incompatible empty default must not close an existing integration conflict.
  if (by === 'ai' && existingField?.value?.trim() && !existingField.decidedByAi && AI_EMPTY_DEFAULT_RE.test(v)) return d;
  const storeSeparately =
    askedQ?.decision === null ||
    Boolean(existingField?.answeredInReview && existingField.answeredQuestionId && existingField.answeredQuestionId !== questionId);
  if (storeSeparately) {
    const nextAnswers = {
      ...(d.questionAnswers ?? {}),
      [questionId]: { text: askedQ?.text ?? questionId, answer: v, key, by },
    };
    return topUpQuestions({
      ...d,
      questionAnswers: nextAnswers,
      questions: d.questions.map((q) => (q.id === questionId ? { ...q, included: false } : q)),
    });
  }
  const vPartNorms = new Set(splitParts(v).map(normPart));
  const { checklist: restoredSaveChecklist, removedChecklist: restoredSaveRemoved } = restoreRemovedChecklist(
    d.checklist,
    d.removedChecklist,
    (r) =>
      KEY_OF_CHECKLIST_KIND[r.kind] === key &&
      (vPartNorms.has(normPart(stripExclusionPrefix(r.text))) ||
        vPartNorms.has(normPart(stripExclusionPrefix(r.original)))),
  );
  const updated = topUpQuestions({
    ...d,
    checklist: restoredSaveChecklist,
    removedChecklist: restoredSaveRemoved,
    fields: d.fields.map((f) => {
      if (f.key !== key) return f;
      const hasLayeredAi = Boolean(f.decidedByAi && f.reviewAnswer?.trim());
      const reansweringSameQ = Boolean(f.answeredInReview && f.answeredQuestionId === questionId);
      const currentParts = splitParts(f.value);
      let baseParts = currentParts;

      if (reansweringSameQ) {
        // Strip only the prior answer belonging to this question; keep original, customWording, and separate cloud picks.
        const stripStr = by === 'person' && hasLayeredAi && f.manualAnswer ? f.manualAnswer
          : hasLayeredAi && !f.manualAnswer ? f.reviewAnswer
          : f.reviewAnswer;
        const toStrip = new Set(splitParts(stripStr).map(normPart));
        const origNorms = new Set(splitParts(f.original).map(normPart));
        baseParts = currentParts.filter((p) => {
          const n = normPart(p);
          return !toStrip.has(n) || origNorms.has(n);
        });
      }

      const base = baseParts.join('; ');
      if (by === 'ai' && base && AI_EMPTY_DEFAULT_RE.test(v)) {
        return f;
      }
      const alreadyPresent = Boolean(base && hasPart(base, v));
      const value = !base ? v : alreadyPresent ? base : `${base}; ${v}`;
      const wasEmpty = !f.value?.trim() || NON_COMMITTING_ANSWER_RE.test(f.value.trim());
      const hasPriorAnswer = Boolean(f.answeredInReview || f.decidedByAi || f.edited || f.clientAnswer);
      const historyPatch =
        value !== f.value && !wasEmpty && hasPriorAnswer
          ? { previousValues: pushFieldHistory(f) }
          : {};
      const decisionEvidence = by === 'ai' && !alreadyPresent
        ? { source: source || 'AI (route unavailable)', value, ...(!askedQ?.edited && askedQ?.sourceQuote ? { quote: askedQ.sourceQuote } : {}) }
        : undefined;
      const keptCustom = splitParts(f.customWording).filter((cw) => hasPart(value, cw)).join('; ') || undefined;

      // Case 1: Person answering a field that already carries an accepted AI cloud addition.
      if (by === 'person' && hasLayeredAi && (!reansweringSameQ || Boolean(f.manualAnswer))) {
        const valueNorms = new Set(splitParts(value).map(normPart));
        const keptAi = splitParts(f.reviewAnswer).filter((p) => valueNorms.has(normPart(p))).join('; ');
        if (keptAi) {
          const prevManual = reansweringSameQ ? '' : (f.manualAnswer?.trim() ?? '');
          const manualAnswer = !prevManual
            ? v
            : hasPart(prevManual, v)
              ? prevManual
              : `${prevManual}; ${v}`;
          return {
            ...f,
            ...historyPatch,
            value,
            edited: value !== f.original,
            answeredInReview: true,
            decidedByAi: true,
            decidedBy: f.decidedBy,
            answeredQuestionId: questionId,
            reviewAnswer: keptAi,
            manualAnswer,
            ...(keptCustom ? { customWording: keptCustom } : { customWording: undefined }),
          };
        }
      }

      // Case 2: AI answering a field that already carries an accepted AI cloud addition (without questionId).
      if (by === 'ai' && hasLayeredAi && !f.answeredQuestionId) {
        const prevAi = f.reviewAnswer?.trim() ?? '';
        const reviewAnswer = !prevAi
          ? v
          : hasPart(prevAi, v)
            ? prevAi
            : `${prevAi}; ${v}`;
        const keptManual = splitParts(f.manualAnswer).filter((m) => hasPart(value, m)).join('; ') || undefined;
        return {
          ...f,
          ...historyPatch,
          value,
          edited: value !== f.original,
          answeredInReview: true,
          decidedByAi: true,
          decidedBy: source ?? f.decidedBy,
          decisionEvidence,
          clientAnswer: undefined,
          answeredQuestionId: questionId,
          reviewAnswer,
          ...(keptManual ? { manualAnswer: keptManual } : { manualAnswer: undefined }),
          ...(keptCustom ? { customWording: keptCustom } : { customWording: undefined }),
        };
      }

      if (by === 'ai' && alreadyPresent) {
        return {
          ...f,
          ...historyPatch,
          value,
          edited: value !== f.original,
          answeredInReview: false,
          decidedByAi: false,
          decidedBy: undefined,
          answeredQuestionId: questionId,
          reviewAnswer: undefined,
          manualAnswer: undefined,
          ...(keptCustom ? { customWording: keptCustom } : { customWording: undefined }),
        };
      }

      return {
        ...f,
        ...historyPatch,
        value,
        edited: value !== f.original,
        answeredInReview: true,
        decidedByAi: by === 'ai',
        decidedBy: by === 'ai' ? source : undefined,
        decisionEvidence,
        clientAnswer: undefined,
        answeredQuestionId: questionId,
        reviewAnswer: v,
        manualAnswer: undefined,
        ...(keptCustom ? { customWording: keptCustom } : { customWording: undefined }),
      };
    }),
    questions: d.questions.map((q) => (q.id === questionId && (!q.decision || q.decision === key || isClarification(q)) ? { ...q, included: false } : q)),
  });
  return syncTitle(updated);
}

/**
 * Saves an accepted cloud-spotted requirement into one field with AI provenance intact so the brief
 * tags it as an AI pick, reloads keep the tag, and client messages list it under assumptions to check.
 */
export function addCloudItem(d: Draft, key: DraftField['key'], item: string, source = 'Gemini'): Draft {
  const v = item.trim();
  if (!v) return d;
  const tag = source.trim() || 'Gemini';
  const vPartNorms = new Set(splitParts(v).map(normPart));
  const nextRemoved = pruneRemovedEntries(
    d.removedChecklist,
    (r) =>
      KEY_OF_CHECKLIST_KIND[r.kind] === key &&
      (vPartNorms.has(normPart(stripExclusionPrefix(r.text))) ||
        vPartNorms.has(normPart(stripExclusionPrefix(r.original)))),
  );
  return syncTitle({
    ...d,
    removedChecklist: nextRemoved,
    fields: d.fields.map((f) => {
      if (f.key !== key) return f;
      const base = f.value?.trim();
      // Already there, in the client's words or an earlier answer: nothing to add, and no AI tag on them.
      if (base && hasPart(base, v)) return f;
      const value = !base ? v : `${base}; ${v}`;
      const prevAnswer = f.decidedByAi ? f.reviewAnswer?.trim() : '';
      const manualAnswer = f.decidedByAi ? f.manualAnswer
        : f.reviewAnswer ?? (f.edited && !f.customWording ? base : undefined);
      const reviewAnswer = !prevAnswer
        ? v
        : hasPart(prevAnswer, v)
          ? prevAnswer
          : `${prevAnswer}; ${v}`;
      return {
        ...f,
        value,
        edited: value !== f.original,
        answeredInReview: true,
        decidedByAi: true,
        decidedBy: tag,
        ...(manualAnswer ? { manualAnswer } : {}),
        reviewAnswer,
      };
    }),
  });
}

/**
 * Adds separate manual custom wording to any of the 12 brief fields without overwriting client
 * source quotes or stripping existing AI provenance flags.
 */
export function addCustomWording(d: Draft, key: DraftField['key'], text: string): Draft {
  const v = text.trim();
  if (!v || NON_COMMITTING_ANSWER_RE.test(v)) return d;
  const before = d.fields.find((f) => f.key === key);
  const wasEmpty = !before?.value?.trim() || NON_COMMITTING_ANSWER_RE.test(before.value.trim());
  const settleOpen = Boolean(before && before.original === null && wasEmpty);
  const vPartNorms = new Set(splitParts(v).map(normPart));
  const { checklist: restoredChecklist, removedChecklist } = restoreRemovedChecklist(
    d.checklist,
    d.removedChecklist,
    (r) =>
      KEY_OF_CHECKLIST_KIND[r.kind] === key &&
      (vPartNorms.has(normPart(stripExclusionPrefix(r.text))) ||
        vPartNorms.has(normPart(stripExclusionPrefix(r.original)))),
  );
  const updated: Draft = {
    ...d,
    checklist: restoredChecklist,
    removedChecklist,
    fields: d.fields.map((f) => {
      if (f.key !== key) return f;
      const base = f.value?.trim();
      const baseOpen = !base || NON_COMMITTING_ANSWER_RE.test(base);
      const value = baseOpen ? v : hasPart(base, v) ? base : `${base}; ${v}`;
      const prevCustom = f.customWording?.trim() ?? '';
      const customWording = !prevCustom
        ? v
        : hasPart(prevCustom, v)
          ? prevCustom
          : `${prevCustom}; ${v}`;
      return {
        ...f,
        value,
        edited: value !== f.original,
        customWording,
      };
    }),
    ...(settleOpen
      ? {
          questions: d.questions.map((q) =>
            !q.added && q.decision === key && q.included ? { ...q, included: false } : q,
          ),
        }
      : {}),
  };
  return syncTitle(settleOpen ? topUpQuestions(updated) : updated);
}

/** Keeps included open-question count within MAX_QUESTIONS after reopening an undone question. */
function capQuestions(d: Draft, keepId?: string): Draft {
  const isIncluded = (q: DraftQuestion) => q.included && q.text.trim().length > 0;
  if (d.questions.filter(isIncluded).length <= MAX_QUESTIONS) return d;
  const reserveIds = new Set((d.reserve ?? []).map((r) => r.id));
  const questions = [...d.questions];
  const count = () => questions.filter(isIncluded).length;
  for (let i = questions.length - 1; i >= 0 && count() > MAX_QUESTIONS; i--) {
    const q = questions[i]!;
    if (q.id === keepId || q.added || q.edited || !isIncluded(q)) continue;
    if (reserveIds.has(q.id)) questions.splice(i, 1);
  }
  for (let i = questions.length - 1; i >= 0 && count() > MAX_QUESTIONS; i--) {
    const q = questions[i]!;
    if (q.id === keepId || q.added || q.edited || !isIncluded(q)) continue;
    questions[i] = { ...q, included: false };
  }
  return { ...d, questions };
}

/** Takes back an answer from the guided review, AskPage, or "Let AI decide": reverts only the chosen question or decision. */
export function undoDecision(d: Draft, key: DraftField['key'] | null, questionId?: string): Draft {
  if (questionId && d.questionAnswers && Object.hasOwn(d.questionAnswers, questionId)) {
    const { [questionId]: _removed, ...rest } = d.questionAnswers;
    const questionAnswers = Object.keys(rest).length ? rest : undefined;
    return capQuestions({
      ...d,
      questionAnswers,
      questions: d.questions.map((q) => (q.id === questionId ? { ...q, included: true } : q)),
    }, questionId);
  }
  if (!key) return d;
  const field = d.fields.find((f) => f.key === key);
  const qid = field?.answeredQuestionId;
  if (field?.decidedByAi && (field.manualAnswer || field.customWording)) {
    const ai = new Set(splitParts(field.reviewAnswer).map(normPart));
    const value = splitParts(field.value).filter((p) => !ai.has(normPart(p))).join('; ') || null;
    return syncTitle({
      ...d,
      fields: d.fields.map(f => f.key !== key ? f : {
        ...f, value, edited: value !== f.original, decidedByAi: false, decidedBy: undefined,
        answeredInReview: Boolean(f.manualAnswer && qid), reviewAnswer: qid ? f.manualAnswer : undefined, manualAnswer: undefined,
      }),
    });
  }
  if (field && !field.decidedByAi && field.answeredInReview && field.reviewAnswer && field.customWording) {
    const revNorms = new Set(splitParts(field.reviewAnswer).map(normPart));
    const origNorms = new Set(splitParts(field.original).map(normPart));
    const customNorms = new Set(splitParts(field.customWording).map(normPart));
    const remaining = splitParts(field.value).filter((p) => {
      const n = normPart(p);
      return !revNorms.has(n) || origNorms.has(n) || customNorms.has(n);
    });
    const nextValue = remaining.join('; ') || null;
    return syncTitle({
      ...d,
      fields: d.fields.map((f) =>
        f.key !== key
          ? f
          : {
              ...f,
              value: nextValue,
              edited: nextValue !== f.original,
              answeredInReview: false,
              answeredQuestionId: undefined,
              reviewAnswer: undefined,
              manualAnswer: undefined,
            },
      ),
      ...(qid ? { questions: d.questions.map((q) => (q.id === qid ? { ...q, included: true } : q)) } : {}),
    });
  }
  if (field?.previousValues?.length) {
    const restored = popFieldHistory(field);
    if (restored) {
      const restoredOpen = !restored.value?.trim() || NON_COMMITTING_ANSWER_RE.test(restored.value.trim());
      const reopenPrevQ = Boolean(qid && (restoredOpen || (restored.answeredQuestionId !== qid && !restored.edited)));
      return capQuestions(syncTitle({
        ...d,
        fields: d.fields.map((f) => (f.key === key ? restored : f)),
        ...(reopenPrevQ && qid ? { questions: d.questions.map((q) => (q.id === qid ? { ...q, included: true } : q)) } : {}),
      }), reopenPrevQ ? qid : undefined);
    }
  }
  const reset = resetField(d, key);
  return capQuestions(syncTitle(qid ? { ...reset, questions: reset.questions.map((q) => (q.id === qid ? { ...q, included: true } : q)) } : reset), qid);
}

/** Updates or clears an independent answered question stored in `draft.questionAnswers`. */
export function editQuestionAnswer(d: Draft, questionId: string, answer: string): Draft {
  const existing = d.questionAnswers?.[questionId];
  if (!existing) return d;
  const v = answer.trim();
  if (!v || NON_COMMITTING_ANSWER_RE.test(v)) {
    return undoDecision(d, existing.key, questionId);
  }
  const nextEntry =
    existing.by === 'client'
      ? { ...existing, answer: v }
      : { ...existing, answer: v, by: 'person' as const };
  return {
    ...d,
    questionAnswers: {
      ...d.questionAnswers,
      [questionId]: nextEntry,
    },
  };
}

// A row created by a manual field edit has no source quote. Give it durable progress and phase only on interaction.
function checklistWithRow(d: Draft, id: string): DraftChecklistItem[] {
  if (!id.startsWith('field-') || d.checklist.some(c => c.id === id)) return d.checklist;
  const scope = projectScope(d);
  const row = [...scope.launch, ...scope.exclusions].find(c => c.id === id);
  return row ? [...d.checklist, row] : d.checklist;
}

export function editChecklistItem(d: Draft, id: string, text: string): Draft {
  const checklist = checklistWithRow(d, id);
  const beforeRow = checklist.find((c) => c.id === id);
  const nextChecklist = checklist.map((c) => (c.id === id ? { ...c, text, edited: c.added ? false : text !== c.original } : c));
  const m = /^field-([a-z]+)-\d+$/.exec(id);
  if (m && beforeRow) {
    const key = m[1] as DecisionKey;
    const oldTextNorm = normPart(stripExclusionPrefix(beforeRow.text));
    const oldOrigNorm = normPart(stripExclusionPrefix(beforeRow.original));
    const cleanNew = key === 'exclusions' ? stripExclusionPrefix(text) : text.trim();
    const nextFields = d.fields.map((f) => {
      if (f.key !== key) return f;
      let replaced = false;
      const nextParts: string[] = [];
      for (const p of splitParts(f.value)) {
        const pn = normPart(p);
        if (!replaced && (pn === oldTextNorm || pn === oldOrigNorm)) {
          replaced = true;
          if (cleanNew) nextParts.push(cleanNew);
        } else {
          nextParts.push(p);
        }
      }
      if (!replaced && cleanNew) nextParts.push(cleanNew);
      const nextVal = nextParts.join('; ') || null;
      return { ...f, value: nextVal, edited: nextVal !== f.original };
    });
    return syncTitle({ ...d, fields: nextFields, checklist: nextChecklist });
  }
  return syncTitle({ ...d, checklist: nextChecklist });
}

export function toggleChecklistItem(d: Draft, id: string): Draft {
  return { ...d, checklist: checklistWithRow(d, id).map((c) => (c.id === id ? { ...c, done: !c.done } : c)) };
}

let added = 0;
function uniqueAddedId(prefix: string, existing: { id: string }[]): string {
  const used = new Set(existing.map((x) => x.id));
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().slice(0, 8) : '';
  let candidate = uuid ? `${prefix}-${uuid}` : `${prefix}-${Date.now()}-${++added}`;
  while (used.has(candidate)) {
    candidate = `${prefix}-${Date.now()}-${++added}`;
  }
  return candidate;
}

export function addChecklistItem(d: Draft, text: string): Draft {
  const item: DraftChecklistItem = { id: uniqueAddedId('check-user', d.checklist), kind: 'feature', text, original: text, open: false, done: false, edited: false, added: true };
  const tNorm = normPart(text);
  const removedChecklist = pruneRemovedEntries(
    d.removedChecklist,
    (r) => r.kind === 'feature' && (normPart(r.text) === tNorm || normPart(r.original) === tNorm),
  );
  return { ...d, checklist: [...d.checklist, item], removedChecklist };
}

export function removeChecklistItem(d: Draft, id: string): Draft {
  const m = /^field-([a-z]+)-(\d+)$/.exec(id);
  const inChecklist = d.checklist.find((c) => c.id === id);
  if (m) {
    const scope = projectScope(d);
    const target = inChecklist ?? [...scope.launch, ...scope.exclusions].find((c) => c.id === id);
    const key = m[1] as DraftField['key'];
    const field = d.fields.find((f) => f.key === key);
    const withoutRow: Draft = { ...d, checklist: d.checklist.filter((c) => c.id !== id) };
    if (target && field?.value) {
      const targetTextNorm = normPart(stripExclusionPrefix(target.text));
      const targetOrigNorm = normPart(stripExclusionPrefix(target.original));
      const kept = splitParts(field.value).filter((p) => {
        const pn = normPart(p);
        return pn !== targetTextNorm && pn !== targetOrigNorm;
      });
      return editField(withoutRow, key, kept.join('; '));
    }
    return syncTitle(withoutRow);
  }

  const target = inChecklist;
  const key = target ? KEY_OF_CHECKLIST_KIND[target.kind] : undefined;
  const field = key ? d.fields.find((f) => f.key === key) : undefined;
  const hadLaunch = Boolean(field && launchFieldValue(d, field));

  let nextRemoved = d.removedChecklist ? [...d.removedChecklist] : [];
  if (target && !target.added && !target.open) {
    const entry: RemovedChecklistEntry = {
      id: target.id,
      kind: target.kind,
      original: target.original,
      text: target.text,
      ...(target.phase ? { phase: target.phase } : {}),
    };
    if (!nextRemoved.some((r) => r.id === entry.id && r.original === entry.original)) {
      nextRemoved.push(entry);
    }
  }

  let next: Draft = {
    ...d,
    checklist: d.checklist.filter((c) => c.id !== id),
    ...(nextRemoved.length ? { removedChecklist: nextRemoved } : {}),
  };

  // If the field was edited/answered and still carries the removed item in its text, strip it so projectScope won't re-synthesize it.
  if (target && key && field && field.value && (field.edited || field.answeredInReview || field.customWording)) {
    const tNorm = normPart(stripExclusionPrefix(target.text));
    const oNorm = normPart(stripExclusionPrefix(target.original));
    const parts = splitParts(field.value);
    const kept = parts.filter((p) => {
      const pn = normPart(p);
      return pn !== tNorm && pn !== oNorm;
    });
    if (kept.length !== parts.length) {
      next = editField(next, key, kept.join('; '));
    }
  }

  if (key && field && hadLaunch && !launchFieldValue(next, next.fields.find((f) => f.key === key)!)) {
    next = {
      ...next,
      questions: next.questions.map((q) => {
        if (q.id === 'q-' + key && !q.added && (q.hiddenByPromotion || (!q.edited && !q.included))) {
          return { ...q, included: true, hiddenByPromotion: false };
        }
        return q;
      }),
    };
  }
  return syncTitle(next);
}

export function editQuestion(d: Draft, id: string, text: string): Draft {
  return { ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, text, edited: q.added ? false : text !== q.original } : q)) };
}

export function toggleQuestion(d: Draft, id: string): Draft {
  return { ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, included: !q.included } : q)) };
}

export function addQuestion(d: Draft, text: string): Draft {
  const q: DraftQuestion = { id: uniqueAddedId('q-user', d.questions), decision: null, tier: null, text, original: text, included: true, edited: false, added: true };
  return { ...d, questions: [...d.questions, q] };
}

export function addQuestionOption(d: Draft, id: string, option: string): Draft {
  const trimmed = option.replace(/\s+/g, ' ').trim();
  if (!trimmed) return d;
  return {
    ...d,
    questions: d.questions.map((q) => {
      if (q.id !== id) return q;
      const presets = presetReplies(q);
      const existing = q.customOptions ?? [];
      if (presets.length + existing.length >= MAX_QUESTION_OPTIONS) return q;
      const lower = trimmed.toLowerCase();
      if (presets.some((p) => p.toLowerCase() === lower) || existing.some((o) => o.toLowerCase() === lower)) return q;
      return { ...q, customOptions: [...existing, trimmed] };
    }),
  };
}

export function removeQuestion(d: Draft, id: string): Draft {
  let questionAnswers = d.questionAnswers;
  if (questionAnswers && Object.hasOwn(questionAnswers, id)) {
    const { [id]: _removed, ...rest } = questionAnswers;
    questionAnswers = Object.keys(rest).length ? rest : undefined;
  }
  return { ...d, questions: d.questions.filter((q) => q.id !== id), ...(questionAnswers ? { questionAnswers } : { questionAnswers: undefined }) };
}

export function moveQuestion(d: Draft, id: string, delta: -1 | 1): Draft {
  const i = d.questions.findIndex((q) => q.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= d.questions.length) return d;
  const qs = [...d.questions];
  [qs[i], qs[j]] = [qs[j]!, qs[i]!];
  return { ...d, questions: qs };
}

/** Keep recorded wording after edits. For older saves, recover only questions we can still identify. */
export function sentQuestionRows(d: Draft): NonNullable<Draft['sentQuestions']> {
  if (!Array.isArray(d.sentQuestionIds)) return [];
  const saved = Array.isArray(d.sentQuestions) ? d.sentQuestions : [];
  return d.sentQuestionIds.flatMap(id => {
    const row = saved.find(q => q?.id === id && typeof q.text === 'string' && typeof q.answered === 'boolean');
    if (row) return [row];
    const known = d.questions.find(q => q.id === id) ?? d.reserve?.find(q => q.id === id);
    return known?.text.trim() ? [{ id, text: known.text, answered: false }] : [];
  });
}

/**
 * Re-derives the draft from a changed Review (after confirm or dismiss) and keeps
 * everything the user did: edited fields, edited/added/ticked/removed checklist items,
 * edited/added/excluded questions and question order. Matching is by key or id.
 */
export function rebaseDraft(prev: Draft, review: Review): Draft {
  const next = createDraft(review);
  const fields = next.fields.map((f) => {
    const old = prev.fields.find((o) => o.key === f.key);
    if (!old?.edited && !old?.answeredInReview && !old?.decidedByAi && !old?.customWording && !old?.previousValues?.length) return f;
    // An answer from the guided review, cloud addition or manual custom wording keeps its provenance across re-checks.
    const flags = old.answeredInReview || old.decidedByAi
      ? { answeredInReview: Boolean(old.answeredInReview), decidedByAi: old.decidedByAi ?? false, ...(old.decidedBy ? { decidedBy: old.decidedBy } : {}), answeredQuestionId: old.answeredQuestionId, reviewAnswer: old.reviewAnswer }
      : {};
    return { ...f, value: old.value, edited: old.value !== f.original, ...flags,
      ...(old.clientAnswer ? { clientAnswer: old.clientAnswer } : {}),
      ...(old.decisionEvidence?.value === old.value ? { decisionEvidence: old.decisionEvidence } : {}),
      ...(old.manualAnswer ? { manualAnswer: old.manualAnswer } : {}), ...(old.customWording ? { customWording: old.customWording } : {}),
      ...(old.previousValues?.length ? { previousValues: old.previousValues } : {}) };
  });
  const removedList = prev.removedChecklist ?? [];
  const isRemoved = (c: DraftChecklistItem): boolean =>
    removedList.some(
      (r) => (r.id === c.id && r.original === c.original) || (r.kind === c.kind && normPart(r.original) === normPart(c.original)),
    );
  // Ids carry character offsets, so after the request is edited a different item can reuse an id.
  // An edit follows the engine wording it was made on: same id and same original text, or, failing
  // that, the one unclaimed item of the same kind whose original text is identical.
  const claimed = new Set<DraftChecklistItem>();
  const checklist: DraftChecklistItem[] = [];
  for (const c of next.checklist) {
    if (!c.open && isRemoved(c)) continue;
    const old = prev.checklist.find((o) => !o.added && !claimed.has(o) && o.id === c.id && o.original === c.original)
      ?? prev.checklist.find((o) => !o.added && !claimed.has(o) && o.kind === c.kind && o.original === c.original);
    if (!old) {
      checklist.push(c);
      continue;
    }
    claimed.add(old);
    // A Launch/Later move the person made outlives re-checks; otherwise the engine's phase stands.
    const moved = old.movedByPerson ? { phase: old.phase ?? 'launch', movedByPerson: true } : {};
    checklist.push({ ...c, done: old.done, text: old.edited ? old.text : c.text, edited: old.edited && old.text !== c.original, ...moved });
  }
  const fieldsByKey = new Map(fields.map((f) => [f.key, f]));
  for (const old of prev.checklist) {
    if (old.added) {
      checklist.push(old);
      continue;
    }
    if (old.id.startsWith('field-')) {
      const m = /^field-([a-z]+)-/.exec(old.id);
      const f = m ? fieldsByKey.get(m[1] as DecisionKey) : undefined;
      if (f && (f.edited || f.answeredInReview || f.decidedByAi || f.customWording)) {
        const partNorms = new Set(splitParts(f.value).map(normPart));
        if (partNorms.has(normPart(stripExclusionPrefix(old.text))) || partNorms.has(normPart(stripExclusionPrefix(old.original)))) {
          checklist.push(old);
        }
      }
    }
  }
  const nextIds = new Set(next.questions.map((q) => q.id));
  const kept: DraftQuestion[] = [];
  for (const old of prev.questions) {
    if (old.added) { kept.push(old); continue; }
    // A point moved up from the reserve keeps its place while the engine still has it waiting.
    const fresh = next.questions.find((q) => q.id === old.id) ?? next.reserve?.find((q) => q.id === old.id);
    if (!fresh) continue; // the decision is now settled, so its question goes
    kept.push({ ...fresh, included: old.included, text: old.edited ? old.text : fresh.text, edited: old.edited && old.text !== fresh.original, ...(old.customOptions?.length ? { customOptions: old.customOptions } : {}), ...(old.hiddenByPromotion ? { hiddenByPromotion: true } : {}) });
  }
  for (const q of next.questions) if (!prev.questions.some((o) => o.id === q.id) && nextIds.has(q.id)) kept.push(q);
  // The message survives a recheck even when a resolved question leaves the active list.
  const sent = prev.sentQuestionIds
    ? {
        sentQuestionIds: prev.sentQuestionIds,
        sentScopeId: prev.sentScopeId,
        sentOptions: prev.sentOptions,
        sentQuestions: sentQuestionRows(prev),
        ...(prev.previousSends?.length ? { previousSends: prev.previousSends } : {}),
      }
    : {};
  const questionAnswers = prev.questionAnswers && Object.keys(prev.questionAnswers).length ? { questionAnswers: prev.questionAnswers } : {};
  const confirmedScope = prev.confirmedScope ? { confirmedScope: prev.confirmedScope } : {};
  const removedChecklist = removedList.length ? { removedChecklist: removedList } : {};
  return syncTitle(topUpQuestions({
    ...next, title: next.title, fields, checklist, questions: kept, ...sent, ...questionAnswers, ...confirmedScope, ...removedChecklist,
    ...(prev.finishedAgreement ? { finishedAgreement: prev.finishedAgreement } : {}),
    ...(prev.pendingReplyConflicts?.length ? { pendingReplyConflicts: prev.pendingReplyConflicts } : {}),
    ...(prev.liveHistory ? { liveHistory: prev.liveHistory } : {}),
    ...(prev.liveCursor !== undefined ? { liveCursor: prev.liveCursor } : {}),
  }));
}

/** Short version reference shared by the link and its saved answer key. Exclude local progress ticks. */
function scopeReference(d: Draft, sent: DraftQuestion[], options: Record<string, string[]>): string {
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  const qAns = d.questionAnswers
    ? Object.entries(d.questionAnswers).sort(([a], [b]) => a.localeCompare(b)).map(([id, v]) => [id, v.key, clean(v.answer), v.by])
    : [];
  const raw = JSON.stringify([
    clean(d.title),
    d.fields.map(f => [f.key, clean(f.value ?? '')]),
    d.checklist.filter(c => !c.open && c.text.trim()).map(c => [c.kind, c.phase ?? 'launch', clean(c.text)]),
    sent.map(q => [q.id, q.decision, clean(q.text), options[q.id]]),
    qAns,
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 0x01000193);
  return '#' + (hash & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Round 3: remembers which questions went out in the client message, in message order, so a numbered
 * reply ("2. 40k") can be matched to the question it answers. Call it whenever the message is copied.
 * Keeps prior distinct sends in `previousSends` so unmarked replies across versions stay disambiguable.
 */
export function buildSentSnapshot(d: Draft, optionsOf?: (q: DraftQuestion) => string[]): import('./types').SentSnapshot {
  const sent = d.questions.filter((q) => q.included && q.text.trim());
  const ids = sent.map((q) => q.id);
  const sentOptions: Record<string, string[]> = {};
  for (const q of sent) {
    const options = optionsOf ? optionsOf(q) : [...presetReplies(q), ...(q.customOptions ?? [])];
    sentOptions[q.id] = options.map((o) => o.trim()).filter(Boolean).slice(0, MAX_QUESTION_OPTIONS);
  }
  const sentQuestions = sent.map(({ id, text }) => ({ id, text, answered: false }));
  const nextScopeId = scopeReference(d, sent, sentOptions);
  return { sentQuestionIds: ids, sentScopeId: nextScopeId, sentOptions, sentQuestions };
}

/** A copy can resolve after an edit. Remember the captured layout without undoing newer draft work. */
export function recordSentQuestions(d: Draft, optionsOf?: (q: DraftQuestion) => string[], source: Draft = d): Draft {
  const snapshot = buildSentSnapshot(source, optionsOf);
  const nextScopeId = snapshot.sentScopeId;
  if (d.sentScopeId === nextScopeId && d.sentQuestions && d.sentOptions) return d;
  let previousSends = (d.previousSends ?? []).filter(s => s.sentScopeId !== nextScopeId);
  if (d.sentScopeId && d.sentScopeId !== nextScopeId && d.sentQuestionIds && d.sentOptions) {
    const prevRows = sentQuestionRows(d);
    if (!previousSends.some((p) => p.sentScopeId === d.sentScopeId)) {
      previousSends = [
        ...previousSends,
        { sentScopeId: d.sentScopeId, sentQuestionIds: d.sentQuestionIds, sentOptions: d.sentOptions, sentQuestions: prevRows },
      ];
    }
  }
  return {
    ...d,
    ...snapshot,
    ...(previousSends.length ? { previousSends } : { previousSends: undefined }),
  };
}

/** Round 3: moves a checklist item between the launch scope and Later (phase 2). Re-checks keep the move. */
export function moveChecklistItem(d: Draft, id: string, to: ScopeGroup): Draft {
  const checklist = checklistWithRow(d, id);
  const item = checklist.find(c => c.id === id);
  if (!item || scopeOf(item) === to) return d;
  const key = item.kind === 'page' ? 'pages' : item.kind === 'feature' ? 'features'
    : item.kind === 'integration' ? 'integrations' : item.kind === 'deliverable' ? 'deliverable' : undefined;
  const prevField = key ? d.fields.find((f) => f.key === key) : undefined;
  const hadLaunch = Boolean(prevField && launchFieldValue(d, prevField));

  const next: Draft = {
    ...d,
    checklist: checklist.map((c) => (c.id === id ? { ...c, phase: to, movedByPerson: true } : c)),
  };
  const field = key ? next.fields.find(f => f.key === key) : undefined;
  if (!field || !item.text.trim()) return syncTitle(next);
  const hasLaunch = Boolean(launchFieldValue(next, field));
  if (to === 'launch' && !hadLaunch && hasLaunch) {
    // A promoted item settles a missing field. Do not silence a conflict or an authored question.
    return syncTitle(topUpQuestions({
      ...next,
      questions: next.questions.map((q) => {
        if (q.id !== 'q-' + key || q.edited || q.added) return q;
        return q.included ? { ...q, included: false, hiddenByPromotion: true } : q;
      }),
    }));
  }
  if (to === 'later' && hadLaunch && !hasLaunch) {
    // Moving the sole launch item to Later leaves the launch decision open again.
    return syncTitle({
      ...next,
      questions: next.questions.map((q) => {
        if (q.added) return q;
        if (q.id === 'q-' + key && (q.hiddenByPromotion || (!q.edited && !q.included))) {
          return { ...q, included: true, hiddenByPromotion: false };
        }
        if (field.answeredQuestionId && q.id === field.answeredQuestionId && !q.included) {
          return { ...q, included: true, hiddenByPromotion: false };
        }
        return q;
      }),
    });
  }
  return syncTitle(next);
}
