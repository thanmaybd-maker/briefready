import {
  isSettledLaunchField,
  NON_COMMITTING_ANSWER_RE,
  projectScope,
  scopeOf,
  TO_BE_CONFIRMED,
  type DecisionKey,
  type Draft,
  type Review,
  META,
} from '../engine';
import type { StoredAnsweredQuestion, StoredAppliedReply } from '../utils/storage';
import { computeScopeId } from './clientLink';

interface PrintScopeSheetProps {
  draft: Draft;
  review: Review;
  appliedReplies: StoredAppliedReply[];
  answeredQuestions?: StoredAnsweredQuestion[];
}

export function PrintScopeSheet({
  draft,
  review,
  appliedReplies,
  answeredQuestions = [],
}: PrintScopeSheetProps) {
  const scope = projectScope(draft, review);
  const splits = scope.fields;
  const confirmedFields = splits.filter((s) => s.settled);
  const assumedFields = splits.filter((s) => s.assumed.length > 0);
  const extraPersonal = Object.entries(draft.questionAnswers ?? {}).filter(
    ([, qa]) => qa.by !== 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  const extraAi = Object.entries(draft.questionAnswers ?? {}).filter(
    ([, qa]) => qa.by === 'ai' && qa.answer.trim() && !NON_COMMITTING_ANSWER_RE.test(qa.answer.trim()),
  );
  const later = scope.later;
  const laterByKey = new Map<DecisionKey, string[]>();
  for (const entry of later) {
    const existing = laterByKey.get(entry.key) ?? [];
    existing.push(entry.value);
    laterByKey.set(entry.key, existing);
  }
  const openFields = splits.filter((s) => !s.settled).map((s) => s.field);
  const launchItems = scope.launch;
  const excludedItems = scope.exclusions;
  const responsibilityItems = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility' && c.text.trim());
  const constraintItems = draft.checklist.filter((c) => !c.open && c.kind === 'constraint' && c.text.trim());
  const movedItems = draft.checklist.filter((c) => c.movedByPerson && !c.open && c.kind !== 'exclusion');
  const openQuestions = draft.questions.filter((q) => q.included && q.text.trim());
  const scopeId = computeScopeId(draft, review);
  const conflicts = review.findings.filter((f) => {
    if (
      f.dismissed ||
      f.userConfirmed ||
      f.supersededBy ||
      f.label !== 'unclear' ||
      (f.kind !== 'tension' && f.kind !== 'conflict')
    ) {
      return false;
    }
    const field = draft.fields.find((x) => x.key === f.decision);
    if (
      field &&
      (field.edited || field.answeredInReview || Boolean(field.customWording)) &&
      isSettledLaunchField(draft, field, review)
    ) {
      return false;
    }
    return true;
  });

  return (
    <section className="print-sheet" aria-label="Printable scope sign-off sheet">
      <header className="print-sheet__head">
        <div>
          <p className="print-sheet__kicker">BRIEFREADY · EVIDENCE-FIRST SCOPE SIGN-OFF</p>
          <h1 className="print-sheet__title">{draft.title || 'Project brief'}</h1>
        </div>
        <div className="print-sheet__meta">
          <span>Scope ID: {scopeId}</span>
          <span>Readiness: {confirmedFields.length} / 12 confirmed</span>
          <span>Still open: {openFields.length}</span>
          {draft.confirmedScope ? (
            <span>
              Client confirmed {draft.confirmedScope.scopeId} (Reply {draft.confirmedScope.replyIndex})
            </span>
          ) : null}
        </div>
      </header>

      <div className="print-sheet__grid">
        <section className="print-sheet__section">
          <h2>Confirmed Launch Scope</h2>
          {confirmedFields.length === 0 && extraPersonal.length === 0 ? (
            <p className="print-sheet__empty">No decisions settled yet — confirm before starting work.</p>
          ) : (
            <dl className="print-sheet__dl">
              {confirmedFields.map((s) => (
                <div key={s.field.key} className="print-sheet__row">
                  <dt>{s.field.title}</dt>
                  <dd>
                    <span>{s.confirmed}</span>
                  </dd>
                </div>
              ))}
              {extraPersonal.map(([id, qa]) => (
                <div key={id} className="print-sheet__row">
                  <dt>{qa.text}</dt>
                  <dd>
                    <span>{qa.answer}</span>
                    {qa.by === 'client' ? <span> (from client reply)</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        <section className="print-sheet__section">
          <h2>Deliverables &amp; Boundaries</h2>
          <p className="print-sheet__subhead">Launch scope ({launchItems.length})</p>
          <ul className="print-sheet__list">
            {launchItems.length === 0 ? <li>{TO_BE_CONFIRMED}</li> : launchItems.map((c) => <li key={c.id}>{c.text}</li>)}
          </ul>
          {later.length > 0 ? (
            <>
              <p className="print-sheet__subhead">Later · Phase 2 ({later.length})</p>
              <ul className="print-sheet__list">
                {later.map((entry, idx) => <li key={`${entry.key}-${idx}`}>{entry.value}</li>)}
              </ul>
            </>
          ) : null}
          {excludedItems.length > 0 ? (
            <>
              <p className="print-sheet__subhead">Not included ({excludedItems.length})</p>
              <ul className="print-sheet__list">
                {excludedItems.map((c) => <li key={c.id}>{c.text.replace(/^Not included:\s*/i, '')}</li>)}
              </ul>
            </>
          ) : null}
          {responsibilityItems.length > 0 ? (
            <>
              <p className="print-sheet__subhead">Responsibilities ({responsibilityItems.length})</p>
              <ul className="print-sheet__list">
                {responsibilityItems.map((c) => <li key={c.id}>{c.text}</li>)}
              </ul>
            </>
          ) : null}
          {constraintItems.length > 0 ? (
            <>
              <p className="print-sheet__subhead">Limits and checks ({constraintItems.length})</p>
              <ul className="print-sheet__list">
                {constraintItems.map((c) => <li key={c.id}>{c.text}</li>)}
              </ul>
            </>
          ) : null}
        </section>
      </div>

      {assumedFields.length > 0 || extraAi.length > 0 ? (
        <section className="print-sheet__section">
          <h2>Assumptions to confirm</h2>
          <dl className="print-sheet__dl">
            {assumedFields.map((s) => (
              <div key={s.field.key} className="print-sheet__row">
                <dt>{s.field.title}</dt>
                <dd>
                  <span>{s.assumed}</span>
                  <span> ({s.field.decidedBy?.trim() || 'AI'} guess — verify with client)</span>
                </dd>
              </div>
            ))}
            {extraAi.map(([id, qa]) => (
              <div key={id} className="print-sheet__row">
                <dt>{qa.text}</dt>
                <dd>
                  <span>{qa.answer}</span>
                  <span> (AI guess — verify with client)</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {conflicts.length > 0 ? (
        <section className="print-sheet__section print-sheet__conflicts">
          <h2>Unresolved Conflicts ({conflicts.length})</h2>
          <ul className="print-sheet__list">
            {conflicts.map((f) => (
              <li key={f.id}>
                <strong>{META[f.decision].title}:</strong> {f.value}
                {f.spans.length > 0 ? ` (${f.spans.map((sp) => `“${sp.text}”`).join(' vs ')})` : ''}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {answeredQuestions.length > 0 ? (
        <section className="print-sheet__section">
          <h2>Answered Client Questions ({answeredQuestions.length})</h2>
          <ul className="print-sheet__list">
            {answeredQuestions.map((q) => (
              <li key={q.id}>
                {q.decision ? <strong>{META[q.decision].title}: </strong> : null}
                {q.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {openQuestions.length > 0 ? (
        <section className="print-sheet__section">
          <h2>Open Questions Before Approval ({openQuestions.length})</h2>
          <ol className="print-sheet__list">
            {openQuestions.map((q) => <li key={q.id}>{q.text}</li>)}
          </ol>
        </section>
      ) : null}

      {appliedReplies.length > 0 || movedItems.length > 0 || Boolean(draft.confirmedScope) ? (
        <section className="print-sheet__section">
          <h2>Scope Change Trail</h2>
          <ul className="print-sheet__list">
            {appliedReplies.map((r) => (
              <li key={r.replyIndex}>
                Reply {r.replyIndex}:{' '}
                {r.summaries.length === 0
                  ? r.analysis.scopeConfirmation
                    ? `Client confirmed scope ${r.analysis.scopeConfirmation}`
                    : 'checked reply with no brief value changes'
                  : r.summaries
                      .map((s) => {
                        const label = META[s.decision].title;
                        if (s.kind === 'defers') {
                          return `${label}: Moved “${s.afterValue ?? TO_BE_CONFIRMED}” to Later (phase 2)`;
                        }
                        if (s.kind === 'removes') {
                          return `${label}: Removed “${s.afterValue ?? s.beforeValue ?? TO_BE_CONFIRMED}”`;
                        }
                        if (s.kind === 'adds') {
                          return `${label}: Added “${s.afterValue ?? TO_BE_CONFIRMED}”`;
                        }
                        return `${label}: ${s.beforeValue ?? TO_BE_CONFIRMED} → ${s.afterValue ?? TO_BE_CONFIRMED}`;
                      })
                      .join('; ')}
              </li>
            ))}
            {movedItems.map((c) => (
              <li key={c.id}>
                Moved &ldquo;{c.text}&rdquo; to {scopeOf(c) === 'later' ? 'Later (phase 2)' : 'Launch scope'}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="print-sheet__signoff">
        <div className="print-sheet__sigline">Client approval &amp; date</div>
        <div className="print-sheet__sigline">Builder sign-off &amp; date</div>
      </footer>
    </section>
  );
}
