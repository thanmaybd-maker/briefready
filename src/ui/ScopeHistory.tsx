import { META, scopeOf, TO_BE_CONFIRMED, type Draft } from '../engine';
import type { StoredAppliedReply } from '../utils/storage';

interface ScopeHistoryProps {
  appliedReplies: StoredAppliedReply[];
  draft: Draft;
}

export function ScopeHistory({ appliedReplies, draft }: ScopeHistoryProps) {
  const movedItems = draft.checklist.filter((c) => c.movedByPerson && !c.open && c.kind !== 'exclusion');
  const hasConfirmedOnly = Boolean(draft.confirmedScope) && appliedReplies.length === 0;
  const totalEvents =
    appliedReplies.reduce((sum, r) => sum + Math.max(1, r.summaries.length), 0) +
    movedItems.length +
    (hasConfirmedOnly ? 1 : 0);

  if (appliedReplies.length === 0 && movedItems.length === 0 && !draft.confirmedScope) return null;

  return (
    <details className="scope-history">
      <summary className="scope-history__summary">
        <span>Scope change history</span>
        <span className="agate scope-history__count">
          {totalEvents} {totalEvents === 1 ? 'change' : 'changes'}
        </span>
      </summary>
      <div className="scope-history__body">
        <ul className="scope-history__list">
          {appliedReplies.map((reply) => (
            <li key={`reply-${reply.replyIndex}`} className="scope-history__group">
              <strong className="scope-history__label">Reply {reply.replyIndex} merged</strong>
              {reply.summaries.length === 0 ? (
                <p className="scope-history__item">
                  {reply.analysis.scopeConfirmation
                    ? `Client confirmed scope ${reply.analysis.scopeConfirmation}.`
                    : 'Checked reply with no brief value changes.'}
                </p>
              ) : (
                <ul className="scope-history__sublist">
                  {reply.summaries.map((s) => (
                    <li key={s.id} className="scope-history__item">
                      <strong>{META[s.decision].title}:</strong>{' '}
                      {s.kind === 'defers' ? (
                        <span>Moved &ldquo;{s.afterValue ?? TO_BE_CONFIRMED}&rdquo; to Later (phase 2)</span>
                      ) : s.kind === 'removes' ? (
                        <span>Removed &ldquo;{s.afterValue ?? s.beforeValue ?? TO_BE_CONFIRMED}&rdquo;</span>
                      ) : s.kind === 'adds' ? (
                        <span>Added &ldquo;{s.afterValue ?? TO_BE_CONFIRMED}&rdquo;</span>
                      ) : (
                        <>
                          <span>{s.beforeValue ?? TO_BE_CONFIRMED}</span>
                          {' → '}
                          <span>{s.afterValue ?? TO_BE_CONFIRMED}</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {hasConfirmedOnly && draft.confirmedScope ? (
            <li className="scope-history__item">
              <strong>Scope confirmed:</strong> Client confirmed scope {draft.confirmedScope.scopeId} (Reply {draft.confirmedScope.replyIndex})
            </li>
          ) : null}
          {movedItems.map((item) => (
            <li key={`move-${item.id}`} className="scope-history__item">
              <strong>Checklist phase:</strong> Moved &ldquo;{item.text}&rdquo; to{' '}
              {scopeOf(item) === 'later' ? 'Later (phase 2)' : 'Launch scope'}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
