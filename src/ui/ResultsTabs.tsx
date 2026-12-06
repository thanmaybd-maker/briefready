import { useRef, type KeyboardEvent } from 'react';
import type { ResultsTab } from './state';

interface ResultsTabsProps {
  activeTab: ResultsTab;
  includedQuestionsCount: number;
  activeFindingsCount: number;
  onSelectTab: (tab: ResultsTab) => void;
}

const TAB_ORDER: ResultsTab[] = ['brief', 'questions', 'findings'];

export function ResultsTabs({
  activeTab,
  includedQuestionsCount,
  activeFindingsCount,
  onSelectTab,
}: ResultsTabsProps) {
  const tabRefs = useRef<Record<ResultsTab, HTMLButtonElement | null>>({
    brief: null,
    questions: null,
    findings: null,
  });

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

  return (
    <div className="results-tablist" role="tablist" aria-label="Review sections">
      <button
        ref={(el) => {
          tabRefs.current.brief = el;
        }}
        id="tab-brief"
        type="button"
        role="tab"
        className="results-tab"
        aria-selected={activeTab === 'brief'}
        aria-controls="panel-brief"
        tabIndex={activeTab === 'brief' ? 0 : -1}
        onClick={() => onSelectTab('brief')}
        onKeyDown={(e) => handleTabKeyDown(e, 'brief')}
      >
        <span className="tab-label-full">Brief and checklist</span>
        <span className="tab-label-short" aria-hidden="true">Brief</span>
      </button>

      <button
        ref={(el) => {
          tabRefs.current.questions = el;
        }}
        id="tab-questions"
        type="button"
        role="tab"
        className="results-tab"
        aria-selected={activeTab === 'questions'}
        aria-controls="panel-questions"
        tabIndex={activeTab === 'questions' ? 0 : -1}
        onClick={() => onSelectTab('questions')}
        onKeyDown={(e) => handleTabKeyDown(e, 'questions')}
      >
        <span className="tab-label-full">Client questions</span>
        <span className="tab-label-short" aria-hidden="true">Questions</span>
        <span className="agate">{includedQuestionsCount}</span>
      </button>

      <button
        ref={(el) => {
          tabRefs.current.findings = el;
        }}
        id="tab-findings"
        type="button"
        role="tab"
        className="results-tab"
        aria-selected={activeTab === 'findings'}
        aria-controls="panel-findings"
        tabIndex={activeTab === 'findings' ? 0 : -1}
        onClick={() => onSelectTab('findings')}
        onKeyDown={(e) => handleTabKeyDown(e, 'findings')}
      >
        <span>Findings</span>
        <span className="agate">{activeFindingsCount}</span>
      </button>
    </div>
  );
}
