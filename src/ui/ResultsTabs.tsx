import { useRef, type KeyboardEvent } from 'react';
import type { ResultsTab } from './state';

interface ResultsTabsProps {
  activeTab: ResultsTab;
  /** Decisions settled out of 12, shown on the Brief tab. */
  settledDecisionsCount?: number;
  checklistCount?: number;
  includedQuestionsCount: number;
  activeFindingsCount: number;
  onSelectTab: (tab: ResultsTab) => void;
}

export const TAB_ORDER: ResultsTab[] = ['brief', 'checklist', 'questions', 'findings'];

/** The full label is the accessible name; a narrow tab row shows the short one so all four steps fit. */
const LABELS: Record<ResultsTab, { full: string; short: string }> = {
  brief: { full: 'Brief', short: 'Brief' },
  checklist: { full: 'Checklist', short: 'Checklist' },
  questions: { full: 'Client questions', short: 'Questions' },
  findings: { full: 'Findings', short: 'Findings' },
};

export function ResultsTabs({
  activeTab,
  settledDecisionsCount,
  checklistCount,
  includedQuestionsCount,
  activeFindingsCount,
  onSelectTab,
}: ResultsTabsProps) {
  const tabRefs = useRef<Partial<Record<ResultsTab, HTMLButtonElement | null>>>({});

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: ResultsTab) => {
    const idx = TAB_ORDER.indexOf(current);
    let nextTab: ResultsTab | null = null;
    if (e.key === 'ArrowRight') nextTab = TAB_ORDER[(idx + 1) % TAB_ORDER.length]!;
    else if (e.key === 'ArrowLeft') nextTab = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length]!;
    else if (e.key === 'Home') nextTab = TAB_ORDER[0]!;
    else if (e.key === 'End') nextTab = TAB_ORDER[TAB_ORDER.length - 1]!;

    if (nextTab) {
      e.preventDefault();
      onSelectTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  // What a sighted person sees as a small count, a screen reader hears in words after the label: each tab's
  // name is set whole ("Brief, 5 of 12 settled") so no stray spaces come from the visual pieces.
  const counts: Record<ResultsTab, { shown: string; said: string } | null> = {
    brief: typeof settledDecisionsCount === 'number' ? { shown: `${settledDecisionsCount}/12`, said: `${settledDecisionsCount} of 12 settled` } : null,
    checklist: typeof checklistCount === 'number' ? { shown: String(checklistCount), said: `${checklistCount} ${checklistCount === 1 ? 'item' : 'items'}` } : null,
    questions: { shown: String(includedQuestionsCount), said: `${includedQuestionsCount} to send` },
    findings: { shown: String(activeFindingsCount), said: `${activeFindingsCount} ${activeFindingsCount === 1 ? 'finding' : 'findings'}` },
  };

  return (
    <div className="results-tabs-wrap">
    <div className="results-tablist" role="tablist" aria-label="Review sections">
      {TAB_ORDER.map((tab, i) => (
        <button
          key={tab}
          ref={(el) => {
            tabRefs.current[tab] = el;
          }}
          id={`tab-${tab}`}
          type="button"
          role="tab"
          className="results-tab"
          aria-selected={activeTab === tab}
          aria-controls={`panel-${tab}`}
          tabIndex={activeTab === tab ? 0 : -1}
          onClick={() => onSelectTab(tab)}
          onKeyDown={(e) => handleTabKeyDown(e, tab)}
        >
          <span className="visually-hidden">
            {counts[tab] ? `${LABELS[tab].full}, ${counts[tab]!.said}` : LABELS[tab].full}
          </span>
          <span className="results-tab__step" aria-hidden="true">{i + 1}</span>
          <span className="tab-label-full" aria-hidden="true">{LABELS[tab].full}</span>
          <span className="tab-label-short" aria-hidden="true">{LABELS[tab].short}</span>
          {counts[tab] ? (
            <span className="agate results-tab__count" aria-hidden="true">{counts[tab]!.shown}</span>
          ) : null}
        </button>
      ))}
    </div>
    </div>
  );
}
