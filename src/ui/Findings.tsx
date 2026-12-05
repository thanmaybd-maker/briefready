import { useEffect } from 'react';
import { DISPLAY_ORDER, type DecisionKey, type Finding, type Label, type Review } from '../engine';
import { splitInferredDate } from '../utils/formatters';
import { StatusIcon } from './Icons';

interface FindingsProps {
  review: Review;
  activeFilter: 'all' | Label;
  selectedFindingId: string | null;
  focusFindingSeq: number;
  focusDecision: { key: DecisionKey; seq: number } | null;
  isActiveTab: boolean;
  onSetFilter: (filter: 'all' | Label) => void;
  onSelectQuote: (findingId: string) => void;
  onConfirmFinding: (findingId: string) => void;
  onDismissFinding: (findingId: string) => void;
  onUndoFinding: (findingId: string) => void;
}

const LABEL_WORD: Record<Label, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
};

function effectiveLabel(f: Finding): Label {
  return f.userConfirmed ? 'confirmed' : f.label;
}

export function Findings({
  review,
  activeFilter,
  selectedFindingId,
  focusFindingSeq,
  focusDecision,
  isActiveTab,
  onSetFilter,
  onSelectQuote,
  onConfirmFinding,
  onDismissFinding,
  onUndoFinding,
}: FindingsProps) {
  useEffect(() => {
    if (!isActiveTab || focusFindingSeq === 0 || !selectedFindingId) return;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(`finding-${selectedFindingId}`);
      if (el) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        el.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isActiveTab, focusFindingSeq, selectedFindingId]);

  useEffect(() => {
    if (!isActiveTab || !focusDecision) return;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.getElementById(`decision-heading-${focusDecision.key}`);
      if (heading) {
        if (typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        heading.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isActiveTab, focusDecision]);

  const activeCounts = {
    all: review.findings.filter((f) => !f.dismissed).length,
    confirmed: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'confirmed').length,
    unclear: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'unclear').length,
    missing: review.findings.filter((f) => !f.dismissed && effectiveLabel(f) === 'missing').length,
  };

  const questionsByDecision = new Map(review.questions.map((q) => [q.decision, q]));
  const decisionsByKey = new Map(review.decisions.map((d) => [d.key, d]));

  return (
    <section id="findings-section" className="result-section" aria-labelledby="findings-heading">
      <div className="pane-head">
        <h2 id="findings-heading">Findings and evidence</h2>
        <span className="pane-head__meta">Select any quote to highlight it in the original request</span>
      </div>

      <div className="filter-bar" role="group" aria-label="Filter findings by status">
        {(
          [
            ['all', 'All', activeCounts.all],
            ['confirmed', 'Confirmed', activeCounts.confirmed],
            ['unclear', 'Unclear', activeCounts.unclear],
            ['missing', 'Missing', activeCounts.missing],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            className="filter-btn"
            aria-pressed={activeFilter === key}
            onClick={() => onSetFilter(key)}
          >
            {label} (<span className="agate">{count}</span>)
          </button>
        ))}
      </div>

      {DISPLAY_ORDER.map((key) => {
        const decision = decisionsByKey.get(key);
        if (!decision) return null;

        const groupFindings = review.findings.filter((f) => {
          if (f.decision !== key) return false;
          if (f.dismissed) return true;
          return activeFilter === 'all' || effectiveLabel(f) === activeFilter;
        });

        if (groupFindings.length === 0) return null;

        const openQuestion = questionsByDecision.get(key);

        return (
          <div key={key} id={`decision-${key}`} className="decision-group">
            <div className="decision-group__head">
              <h3 id={`decision-heading-${key}`} tabIndex={-1} className="decision-group__title">
                {decision.title}
              </h3>
              <span className={`status-badge status-badge--${decision.label}`}>
                <StatusIcon label={decision.label} />
                <span>{LABEL_WORD[decision.label]}</span>
              </span>
            </div>

            <ul className="finding-list">
              {groupFindings.map((f) => {
                const eff = effectiveLabel(f);
                const isSelected = selectedFindingId === f.id;
                const dateMeta = f.decision === 'deadline' ? splitInferredDate(f.value) : null;
                const primaryValue = dateMeta ? dateMeta.primary : f.value;

                if (f.dismissed) {
                  return (
                    <li key={f.id} id={`finding-${f.id}`} tabIndex={-1} className="finding-row">
                      <div className="finding-row__badges">
                        <span className="tag-inline">Dismissed: {primaryValue}</span>
                        <button
                          type="button"
                          className="btn btn--quiet"
                          onClick={() => onUndoFinding(f.id)}
                        >
                          Undo
                        </button>
                      </div>
                    </li>
                  );
                }

                return (
                  <li
                    key={f.id}
                    id={`finding-${f.id}`}
                    tabIndex={-1}
                    className={`finding-row finding-row--${eff}${
                      isSelected ? ' finding-row--selected' : ''
                    }`}
                  >
                    <div className="finding-row__badges">
                      <span className={`status-badge status-badge--${eff}`}>
                        <StatusIcon label={eff} />
                        <span>{LABEL_WORD[eff]}</span>
                      </span>
                      {f.userConfirmed ? (
                        <span className="tag-inline tag-inline--edited">Confirmed by you</span>
                      ) : null}
                      {f.isExclusion ? <span className="tag-inline">Exclusion</span> : null}
                    </div>

                    <p className="finding-row__value">{primaryValue}</p>
                    {dateMeta?.inferredIso ? (
                      <p className="inferred-date-note">
                        Inferred calendar date: <span className="agate">{dateMeta.inferredIso}</span>
                      </p>
                    ) : null}

                    <p className="finding-row__reason">
                      {f.kind === 'missing'
                        ? `No quote: ${f.reason}`
                        : f.reason}
                    </p>

                    {f.kind === 'missing' && openQuestion ? (
                      <p className="finding-row__reason">Suggested question: {openQuestion.text}</p>
                    ) : null}

                    {!f.userConfirmed && f.spans.length > 0 ? (
                      <div className="finding-quotes">
                        {f.spans.map((span, idx) => (
                          <button
                            key={`${f.id}-sp-${idx}`}
                            type="button"
                            className="quote-pill-btn"
                            onClick={() => onSelectQuote(f.id)}
                          >
                            &ldquo;{span.text}&rdquo;
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {f.kind !== 'missing' ? (
                      <div className="finding-row__actions">
                        {f.label === 'unclear' && !f.userConfirmed ? (
                          <button
                            type="button"
                            className="btn btn--quiet"
                            onClick={() => onConfirmFinding(f.id)}
                          >
                            Confirm
                          </button>
                        ) : null}

                        {f.userConfirmed ? (
                          <button
                            type="button"
                            className="btn btn--quiet"
                            onClick={() => onUndoFinding(f.id)}
                          >
                            Undo confirm
                          </button>
                        ) : null}

                        <button
                          type="button"
                          className="btn btn--quiet"
                          onClick={() => onDismissFinding(f.id)}
                        >
                          Dismiss
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
