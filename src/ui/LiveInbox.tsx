import { useState, type Dispatch, type ReactNode } from 'react';
import type { Draft } from '../engine';
import type { AppAction } from './state';
import type { Received } from './liveMerge';
import type { LiveSession } from './useLiveOwner';

interface Props {
  draft: Draft;
  live?: LiveSession;
  liveReplySeq?: number;
  dispatch: Dispatch<AppAction>;
  onGoToQuestions?: () => void;
}

function Answer({ row, draft, dispatch }: { row: Received; draft: Draft; dispatch: Dispatch<AppAction> }) {
  const [text, setText] = useState(row.answer);
  const isPending = row.status === 'pending';
  const eligible = draft.questions.some((q) => q.id === row.questionId && q.decision === row.decision);
  const act = (operation: 'accept' | 'keep' | 'undo') =>
    dispatch({ type: 'RESOLVE_LIVE', id: row.id, operation, value: text });
  return (
    <li className="reply-entry">
      <div>
        <strong>{row.text}</strong>{' '}
        <span className="live-state">{isPending ? 'Review required' : row.status}</span>
      </div>
      <q>{row.answer}</q>
      {row.reason ? <p>{row.reason}</p> : null}
      {isPending ? (
        <div className="live-actions">
          {eligible ? (
            <>
              <input
                aria-label={'Answer for ' + row.text}
                className="field-input"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              <button
                type="button"
                className="btn btn--secondary"
                disabled={!text.trim()}
                onClick={() => act('accept')}
              >
                Apply answer
              </button>
            </>
          ) : null}
          <button type="button" className="btn btn--quiet" onClick={() => act('keep')}>
            {eligible ? 'Keep my answer' : 'Dismiss'}
          </button>
        </div>
      ) : null}
      {row.status === 'applied' ? (
        <button type="button" className="btn btn--link" onClick={() => act('undo')}>
          Undo answer
        </button>
      ) : null}
    </li>
  );
}

export function LiveInbox({ draft, live, liveReplySeq = 0, dispatch, onGoToQuestions }: Props) {
  const rows = draft.liveHistory ?? [];
  const versionKeys = Object.keys(live?.versions ?? {})
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  const currentVersion = live?.version ?? 1;
  const shouldRender =
    rows.length > 0 ||
    Boolean(live && versionKeys.length >= 1 && live.url && currentVersion >= 2);
  if (!shouldRender) return null;

  const appliedCount = rows.filter((r) => r.status === 'applied').length;
  const pendingCount = rows.filter((r) => r.status === 'pending').length;
  const versions = Array.from(
    new Set<number>([...versionKeys, ...rows.map((r) => r.version ?? 1)]),
  ).sort((a, b) => a - b);

  const waitingForCurrentVersion = Boolean(
    live?.url &&
    currentVersion >= 2 &&
    !rows.some((r) => (r.version ?? 1) === currentVersion) &&
    (live.published?.questions.length ?? 0) > 0,
  );

  return (
    <section
      id="live-reply-review"
      className="live-inbox"
      aria-labelledby="live-inbox-heading"
      data-reply-seq={liveReplySeq || undefined}
    >
      <div className="live-inbox__head">
        <h2 id="live-inbox-heading" tabIndex={-1}>
          Client replies · {appliedCount} applied · {pendingCount} to review
        </h2>
      </div>

      {waitingForCurrentVersion ? (
        <div className="live-version-waiting" role="status">
          <div>
            <strong>Waiting for Version {currentVersion}</strong>
            <p>Scroll down to fill or re-send the updated link (updated automatically based on new requirements).</p>
          </div>
          {onGoToQuestions ? (
            <button type="button" className="btn btn--secondary btn--small" onClick={onGoToQuestions}>
              Go to questions &amp; share
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="live-version-list">
        {versions.map((v) => {
          const vRows = rows.filter((r) => (r.version ?? 1) === v);
          const vPending = vRows.filter((r) => r.status === 'pending').length;
          const vApplied = vRows.filter((r) => r.status === 'applied').length;
          const vQuestions = live?.versions[v]?.payload.questions ?? [];
          const statusBadge =
            vPending > 0
              ? `${vPending} to review`
              : vApplied > 0
                ? `${vApplied} applied`
                : vRows.length > 0
                  ? `${vRows.length} ${vRows.length === 1 ? 'reply' : 'replies'}`
                  : 'Awaiting reply';

          const matchedRowIds = new Set<string>();
          const items: ReactNode[] = [];
          for (const q of vQuestions) {
            const matches = vRows.filter((r) => r.questionId === q.id);
            if (matches.length > 0) {
              for (const row of matches) {
                matchedRowIds.add(row.id);
                items.push(<Answer row={row} draft={draft} dispatch={dispatch} key={row.id} />);
              }
            } else {
              items.push(
                <li key={`wait-${v}-${q.id}`} className="reply-entry--waiting">
                  <div>
                    <strong>{q.text}</strong> <span className="live-state">Awaiting answer</span>
                  </div>
                </li>,
              );
            }
          }
          for (const row of vRows) {
            if (!matchedRowIds.has(row.id)) {
              items.push(<Answer row={row} draft={draft} dispatch={dispatch} key={row.id} />);
            }
          }
          if (items.length === 0) {
            items.push(
              <li key={`wait-${v}-confirm`} className="reply-entry--waiting">
                <div>
                  <strong>Scope confirmation</strong> <span className="live-state">Awaiting confirmation</span>
                </div>
              </li>,
            );
          }

          return (
            <div key={v} className="live-version-group">
              <div className="live-version-group__head">
                <div>
                  <strong>Version {v}</strong>{' '}
                  <span className="tag tag--you">
                    {v === 1 ? 'Initial questions' : 'Based on updated requirements'}
                  </span>
                </div>
                <span className="live-state">{statusBadge}</span>
              </div>
              <ul className="live-version-rows">{items}</ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
