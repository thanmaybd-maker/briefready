import { useEffect } from 'react';
import { DISPLAY_ORDER, type DecisionKey, type Finding, type Label, type Review } from '../engine';
import { FindingItem } from './FindingItem';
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
  onEditInBrief: (decision: DecisionKey) => void;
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
  onEditInBrief,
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
              {groupFindings.map((f) => (
                <FindingItem
                  key={f.id}
                  finding={f}
                  isSelected={selectedFindingId === f.id}
                  openQuestionText={openQuestion?.text}
                  onSelectQuote={onSelectQuote}
                  onConfirmFinding={onConfirmFinding}
                  onDismissFinding={onDismissFinding}
                  onUndoFinding={onUndoFinding}
                  onEditInBrief={onEditInBrief}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
