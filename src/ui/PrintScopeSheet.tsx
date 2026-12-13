import {
  NON_COMMITTING_ANSWER_RE,
  projectScope,
  scopeOf,
  TO_BE_CONFIRMED,
  type Draft,
  type Review,
  META,
} from '../engine';
import { approvalHistory } from '../engine/export';
import { ISSUE_HEADING, unresolvedIssues } from '../engine/reviewIssues';
import type { StoredAnsweredQuestion, StoredAppliedReply } from '../utils/storage';
import { computeScopeId } from './clientLink';
import './reviewCompletion.css';

interface PrintScopeSheetProps {
  draft: Draft;
  review: Review;
  finished?: boolean;
  appliedReplies: StoredAppliedReply[];
  answeredQuestions?: StoredAnsweredQuestion[];
}

export function PrintScopeSheet({
  draft,
  review,
  finished = false,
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
  const issues = unresolvedIssues(draft, review);
  const launchItems = scope.launch;
  const excludedItems = scope.exclusions;
  const responsibilityItems = draft.checklist.filter((c) => !c.open && c.kind === 'responsibility' && c.text.trim());
  const constraintItems = draft.checklist.filter((c) => !c.open && c.kind === 'constraint' && c.text.trim());
  const movedItems = draft.checklist.filter((c) => c.movedByPerson && !c.open && c.kind !== 'exclusion');
  const scopeId = computeScopeId(draft, review);

  return (
    <section className="print-sheet" aria-label={finished ? 'Printable scope sign-off sheet' : 'Printable working draft'}>
      {!finished && <p className="print-sheet__notice"><strong>Working draft</strong> · Review is still in progress. Finish review before requesting approval.</p>}
      <header className="print-sheet__head">
        <div>
          <p className="print-sheet__kicker">BRIEFREADY · {finished ? 'SCOPE SIGN-OFF' : 'DRAFT'}</p>
          <h1 className="print-sheet__title">{draft.title || 'Project brief'}</h1>
        </div>
        <div className="print-sheet__meta">
          <span>Scope ID: {scopeId}</span>
          <span>Readiness: {confirmedFields.length} / 12 confirmed</span>
          {issues.length > 0 && <span>Still open: {issues.length}</span>}
          {approvalHistory(draft).map(approval => <span key={approval}>{approval}</span>)}
        </div>
      </header>

      {issues.length > 0 && (
        <section className="print-sheet__section">
          <h2>{ISSUE_HEADING} ({issues.length})</h2>
          <ol className="print-sheet__list">
            {issues.map((text, index) => <li key={index}>{text}</li>)}
          </ol>
        </section>
      )}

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
                    {s.field.clientAnswer && s.field.clientAnswer.value === s.field.reviewAnswer &&
                      <span> (client reply “{s.field.clientAnswer.quote}”)</span>}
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

      {appliedReplies.length > 0 || movedItems.length > 0 ? (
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

      <section className="print-sheet__section">
        <h2>Original client request</h2>
        <p className="print-sheet__request">{review.request}</p>
      </section>

      {finished && (
        <footer className="print-sheet__signoff">
          <div className="print-sheet__sigline">Client approval &amp; date</div>
          <div className="print-sheet__sigline">Builder sign-off &amp; date</div>
        </footer>
      )}
    </section>
  );
}
