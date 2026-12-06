/**
 * The editable draft. The UI edits this copy; the Review and its evidence
 * spans are never changed by an edit.
 */
import type { Draft, DraftChecklistItem, DraftField, DraftQuestion, Review } from './types';

export function createDraft(review: Review): Draft {
  const deliverable = review.brief.find((b) => b.key === 'deliverable')?.value;
  return {
    title: deliverable ? `Project brief: ${deliverable}` : 'Project brief',
    fields: review.brief.map<DraftField>((b) => ({ key: b.key, title: b.title, value: b.value, original: b.value, edited: false })),
    checklist: review.checklist.map<DraftChecklistItem>((c) => ({
      id: c.id, kind: c.kind, text: c.text, original: c.text, open: c.open, done: false, edited: false, added: false,
    })),
    questions: review.questions.map<DraftQuestion>((q) => ({
      id: q.id, decision: q.decision, tier: q.tier, text: q.text, original: q.text, included: true, edited: false, added: false,
    })),
  };
}

/** Sets a brief field. An empty string returns it to "To be confirmed". */
export function editField(d: Draft, key: DraftField['key'], value: string): Draft {
  return {
    ...d,
    fields: d.fields.map((f) => {
      if (f.key !== key) return f;
      const v = value.trim() ? value : null;
      return { ...f, value: v, edited: v !== f.original };
    }),
  };
}

export function resetField(d: Draft, key: DraftField['key']): Draft {
  return { ...d, fields: d.fields.map((f) => (f.key === key ? { ...f, value: f.original, edited: false, answeredInReview: false } : f)) };
}

/**
 * Saves a guided-review answer into one field and marks the question that asked for it as answered.
 * The answer replaces the field value (the person chose it), the field remembers it came from review,
 * and the question leaves the client list. Saving the same answer twice changes nothing.
 */
export function saveReviewAnswer(d: Draft, key: DraftField['key'], answer: string, questionId: string): Draft {
  const v = answer.trim();
  if (!v) return d;
  return {
    ...d,
    fields: d.fields.map((f) => (f.key === key ? { ...f, value: v, edited: v !== f.original, answeredInReview: true } : f)),
    // The question is settled only when the answer was saved under the field it asks about. An answer
    // filed elsewhere (a 3D animation given for the assets question) leaves that question for the client.
    questions: d.questions.map((q) => (q.id === questionId && (!q.decision || q.decision === key) ? { ...q, included: false } : q)),
  };
}

export function editChecklistItem(d: Draft, id: string, text: string): Draft {
  return { ...d, checklist: d.checklist.map((c) => (c.id === id ? { ...c, text, edited: c.added ? false : text !== c.original } : c)) };
}

export function toggleChecklistItem(d: Draft, id: string): Draft {
  return { ...d, checklist: d.checklist.map((c) => (c.id === id ? { ...c, done: !c.done } : c)) };
}

let added = 0;
export function addChecklistItem(d: Draft, text: string): Draft {
  added++;
  const item: DraftChecklistItem = { id: `check-user-${Date.now()}-${added}`, kind: 'feature', text, original: text, open: false, done: false, edited: false, added: true };
  return { ...d, checklist: [...d.checklist, item] };
}

export function removeChecklistItem(d: Draft, id: string): Draft {
  return { ...d, checklist: d.checklist.filter((c) => c.id !== id) };
}

export function editQuestion(d: Draft, id: string, text: string): Draft {
  return { ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, text, edited: q.added ? false : text !== q.original } : q)) };
}

export function toggleQuestion(d: Draft, id: string): Draft {
  return { ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, included: !q.included } : q)) };
}

export function addQuestion(d: Draft, text: string): Draft {
  added++;
  const q: DraftQuestion = { id: `q-user-${Date.now()}-${added}`, decision: null, tier: null, text, original: text, included: true, edited: false, added: true };
  return { ...d, questions: [...d.questions, q] };
}

export function removeQuestion(d: Draft, id: string): Draft {
  return { ...d, questions: d.questions.filter((q) => q.id !== id) };
}

export function moveQuestion(d: Draft, id: string, delta: -1 | 1): Draft {
  const i = d.questions.findIndex((q) => q.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= d.questions.length) return d;
  const qs = [...d.questions];
  [qs[i], qs[j]] = [qs[j]!, qs[i]!];
  return { ...d, questions: qs };
}

/**
 * Re-derives the draft from a changed Review (after confirm or dismiss) and keeps
 * everything the user did: edited fields, edited/added/ticked checklist items,
 * edited/added/excluded questions and question order. Matching is by key or id.
 */
export function rebaseDraft(prev: Draft, review: Review): Draft {
  const next = createDraft(review);
  const fields = next.fields.map((f) => {
    const old = prev.fields.find((o) => o.key === f.key);
    return old?.edited ? { ...f, value: old.value, edited: old.value !== f.original } : f;
  });
  // Ids carry character offsets, so after the request is edited a different item can reuse an id.
  // An edit follows the engine wording it was made on: same id and same original text, or, failing
  // that, the one unclaimed item of the same kind whose original text is identical.
  const claimed = new Set<DraftChecklistItem>();
  const checklist: DraftChecklistItem[] = next.checklist.map((c) => {
    const old = prev.checklist.find((o) => !o.added && !claimed.has(o) && o.id === c.id && o.original === c.original)
      ?? prev.checklist.find((o) => !o.added && !claimed.has(o) && o.kind === c.kind && o.original === c.original);
    if (!old) return c;
    claimed.add(old);
    return { ...c, done: old.done, text: old.edited ? old.text : c.text, edited: old.edited && old.text !== c.original };
  });
  for (const old of prev.checklist) if (old.added) checklist.push(old);
  const nextIds = new Set(next.questions.map((q) => q.id));
  const kept: DraftQuestion[] = [];
  for (const old of prev.questions) {
    if (old.added) { kept.push(old); continue; }
    const fresh = next.questions.find((q) => q.id === old.id);
    if (!fresh) continue; // the decision is now settled, so its question goes
    kept.push({ ...fresh, included: old.included, text: old.edited ? old.text : fresh.text, edited: old.edited && old.text !== fresh.original });
  }
  for (const q of next.questions) if (!prev.questions.some((o) => o.id === q.id) && nextIds.has(q.id)) kept.push(q);
  return { ...next, title: next.title, fields, checklist, questions: kept };
}
