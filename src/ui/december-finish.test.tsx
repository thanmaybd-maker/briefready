// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addCloudItem, addQuestion, analyze, briefMarkdown, briefPlainText, briefPrompt, checklistMarkdown,
  checklistPlainText, createDraft, editField, moveChecklistItem, rebaseDraft, reviewPackMarkdown,
  saveReviewAnswer, toggleChecklistItem, undoDecision, type Draft,
} from '../engine';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import * as clipboard from '../utils/clipboard';
import * as handoff from '../utils/handoff';
import * as download from '../utils/download';
import { updatedRequestText } from './changes';
import { AiHandoffMenu } from './AiHandoffMenu';
import { ExportBar } from './ExportBar';
import { PrintScopeSheet } from './PrintScopeSheet';
import { IssueSummary, agreementChanges, agreementKey, canConfirmWording, unresolvedIssues } from './reviewCompletion';

const heading = 'These issues are not resolved';
const review = analyze('Build a website with a contact form and HubSpot. Budget ₹25,000. Launch by 19 March. Four pages.', {
  now: new Date('2026-12-14T12:00:00+05:30'),
});
const initial = createDraft(review);
const key = (d: Draft) => agreementKey(d, review);
const hubspot = initial.checklist.find(item => /hubspot/i.test(item.text))!;
const settled = initial.fields.reduce((d, f) =>
  f.value ? d : editField(d, f.key, 'Agreed ' + f.title), initial);
const portal = 'What must clients see in the portal?';
const withPortal = addQuestion(settled, portal);
const portalId = withPortal.questions.find(q => q.added)!.id;
const open = editField(withPortal, 'deadline', '');
const outputs = (draft: Draft) => [
  briefPlainText, briefMarkdown, checklistPlainText, checklistMarkdown, reviewPackMarkdown,
  updatedRequestText, briefPrompt, buildAgentSpecMarkdown,
].map(format => format(draft, review));
const exportProps = {
  draft: open, review, isStale: false, onCopyFeedback: vi.fn(), onDismissFeedback: vi.fn(),
  copyFeedback: { kind: 'idle' as const, targetLabel: '', manualText: '' },
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('23 · Final controls are available only after explicit completion', () => {
  it('keeps questions available and never leaks an earlier manual copy into a reopened review', () => {
    const { rerender } = render(<ExportBar {...exportProps} />);
    expect(screen.getByRole('button', { name: 'Copy questions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy brief' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open in AI' })).toBeNull();
    rerender(<ExportBar {...exportProps} finished />);
    expect(screen.getByRole('button', { name: 'Copy as AI prompt' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open in AI' }));
    const oldChoice = screen.getByRole('button', { name: /Open in ChatGPT/ });
    const launch = vi.spyOn(handoff, 'openExternalHandoff').mockReturnValue(true);
    rerender(<ExportBar {...exportProps} copyFeedback={{ kind: 'manual', targetLabel: 'AI prompt', manualText: 'Old brief' }} />);
    fireEvent.click(oldChoice);
    expect(launch).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue('Old brief')).toBeNull();
    expect(screen.queryByRole('button', { name: /Open in ChatGPT/ })).toBeNull();
  });

  it('withdraws a previous AI menu on disable and discards a delayed clipboard failure after reopening', async () => {
    let resolveCopy!: (value: 'manual') => void;
    vi.spyOn(clipboard, 'copyText').mockImplementation(() => new Promise(resolve => { resolveCopy = resolve; }));
    vi.spyOn(handoff, 'openExternalHandoff').mockReturnValue(true);
    const manual = vi.fn();
    const props = { draft: open, review, onManualCopy: manual, finished: true };
    const { rerender } = render(<AiHandoffMenu {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in AI' }));
    fireEvent.click(screen.getByRole('button', { name: /Open in ChatGPT/ }));
    rerender(<AiHandoffMenu {...props} disabled />);
    expect(screen.queryByRole('region', { name: 'Choose an AI assistant' })).toBeNull();
    rerender(<AiHandoffMenu {...props} finished={false} />);
    await act(async () => resolveCopy('manual'));
    expect(manual).not.toHaveBeenCalled();
  });

  it('offers a manual copy with every issue after a failed AI handoff and includes them in downloads', async () => {
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue('manual');
    vi.spyOn(handoff, 'openExternalHandoff').mockReturnValue(true);
    const file = vi.spyOn(download, 'downloadTextFile').mockReturnValue(true);
    render(<ExportBar {...exportProps} finished />);
    fireEvent.click(screen.getByRole('button', { name: 'Download .md' }));
    expect(file).toHaveBeenCalledWith(expect.any(String), reviewPackMarkdown(open, review));
    for (const spec of [false, true]) {
      fireEvent.click(screen.getByRole('button', { name: 'Open in AI' }));
      if (spec) fireEvent.click(screen.getByRole('button', { name: 'Coding-agent SPEC.md' }));
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /Open in ChatGPT/ })));
      const payload = spec ? buildAgentSpecMarkdown(open, review) : briefPrompt(open, review);
      expect(copy).toHaveBeenLastCalledWith(payload);
      expect(exportProps.onCopyFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'manual', manualText: payload }));
    }
  });

  it('prints a marked draft without the final sign-off, then includes the source quote and signature lines', () => {
    const props = { draft: open, review, appliedReplies: [] };
    const { rerender } = render(<PrintScopeSheet {...props} />);
    expect(screen.getByText('Working draft')).toBeTruthy();
    expect(screen.queryByText('Client approval & date')).toBeNull();
    expect(screen.queryByLabelText('Printable scope sign-off sheet')).toBeNull();
    rerender(<PrintScopeSheet {...props} finished />);
    expect(screen.getByText('Client approval & date')).toBeTruthy();
    expect(screen.getByText(review.request)).toBeTruthy();
    expect(screen.queryByText('Working draft')).toBeNull();
  });
});

describe('24 · One issue list in all outputs', () => {
  it('matches the reopened deadline and portal in both AI formats, both checklists, text, Markdown, updated request and print', () => {
    const names = unresolvedIssues(open, review);
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('Deadline');
    expect(names[1]).toBe(portal);
    for (const text of outputs(open)) {
      expect(text.split(heading)).toHaveLength(2);
      expect(text).toContain(heading + ' (2)');
      names.forEach(name => expect(text).toContain('- ' + name));
    }
    for (const text of [briefPrompt(open, review), buildAgentSpecMarkdown(open, review)]) {
      expect(text).toContain('Ask me about each unresolved issue');
      expect(text).not.toMatch(/choose the simplest|my best guess/i);
    }
    render(<PrintScopeSheet draft={open} review={review} finished appliedReplies={[]} />);
    const section = screen.getByRole('heading', { name: heading + ' (2)' }).closest('section')!;
    expect(within(section).getAllByRole('listitem').map(item => item.textContent)).toEqual(names);
  });

  it('offers a path back to each field and removes the warning when all issues are settled despite unchecked tasks', () => {
    const jump = vi.fn();
    const { rerender } = render(<IssueSummary draft={open} review={review} onJump={jump} />);
    fireEvent.click(screen.getByRole('button', { name: /Review Deadline/ }));
    expect(jump).toHaveBeenCalledWith('deadline', undefined);
    fireEvent.click(screen.getByRole('button', { name: /Review What must clients see/ }));
    expect(jump).toHaveBeenCalledWith(null, portalId);
    const resolved = saveReviewAnswer(withPortal, 'features', 'Order history', portalId);
    expect(resolved.checklist.some(item => !item.done)).toBe(true);
    rerender(<IssueSummary draft={resolved} review={review} onJump={jump} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(unresolvedIssues(resolved, review)).toEqual([]);
    outputs(resolved).forEach(text => expect(text).not.toContain(heading));
    rerender(<PrintScopeSheet draft={resolved} review={review} appliedReplies={[]} finished />);
    expect(screen.queryByText(new RegExp(heading))).toBeNull();
  });

  it('includes all open questions, ambiguity, conflict, and any overflow reserve details', () => {
    const r = analyze('Build a website. Maybe add a portal. We need to see past orders. No user login or accounts.');
    const draft = createDraft(r);
    const issues = unresolvedIssues(draft, r);
    expect(draft.questions.length).toBeGreaterThan(7);
    expect(issues.length).toBeGreaterThanOrEqual(draft.questions.length);
    expect(issues.join(' ')).toMatch(/portal/);
    // Also verify overflow reserve questions (when > MAX_QUESTIONS) are still surfaced in unresolvedIssues.
    const movedOut = draft.questions.at(-1)!;
    const withReserve: Draft = {
      ...draft,
      questions: draft.questions.slice(0, -1),
      reserve: [movedOut],
    };
    expect(unresolvedIssues(withReserve, r).join(' ')).toContain(movedOut.text);
    const conflict = analyze('Need a website where customers see their past orders. No user login or accounts.');
    const d = createDraft(conflict);
    expect(unresolvedIssues(d, conflict).filter(s => /reconcile/.test(s))).toHaveLength(1);
    expect(unresolvedIssues(editField(d, 'features', 'Order tracking by email'), conflict).join(' ')).not.toMatch(/reconcile/);
  });

  it('combines pending reply conflicts with their decision or question and keeps assumptions out of requirements', () => {
    const draft: Draft = {
      ...addCloudItem(open, 'features', 'SMS receipts', 'Rules'),
      pendingReplyConflicts: [
        { decision: 'deadline', text: 'Old date 19 March' },
        { decision: null, questionId: portalId, text: 'Maybe invoices' },
      ],
    };
    const issues = unresolvedIssues(draft, review);
    expect(issues).toHaveLength(3);
    expect(issues.find(s => s.startsWith('Deadline'))).toContain('Old date 19 March');
    expect(issues.find(s => s.includes(portal))).toContain('Maybe invoices');
    expect(issues.find(s => s.includes('SMS receipts'))).toMatch(/assumption/);
    expect(briefPrompt(draft, review).split(heading)[0]).not.toContain('SMS receipts');
    const asked = saveReviewAnswer(withPortal, 'features', 'Payment history', portalId, 'ai');
    expect(unresolvedIssues(asked, review)).toEqual([expect.stringContaining('Payment history')]);
    expect(unresolvedIssues(undoDecision(asked, 'features', portalId), review)).toEqual([portal]);
  });

  it('ties sign-off to its original version and escapes user-entered Markdown', () => {
    const draft = addQuestion({ ...settled, confirmedScope: { scopeId: 'ABC123', replyIndex: 2 } }, 'Details?\n# <img> *markup*');
    const changed = editField(draft, 'budget', '₹30,000');
    for (const text of [briefMarkdown(changed, review), buildAgentSpecMarkdown(changed, review)]) {
      expect(text).toContain('ABC123 in Reply 2. Approval applies only to that version.');
      expect(text).not.toContain('<img>');
      expect(text).not.toContain('\n# <img>');
    }
  });
});

describe('25 · The current agreement compared with the last finished version', () => {
  it('allows cosmetic edits, equivalent date and currency forms, and task progress without losing the new wording', () => {
    const previous = key(initial);
    const draft = editField(editField(initial, 'budget', '₹25K'), 'deadline', 'March 19');
    expect(key(draft)).toBe(previous);
    expect(briefPlainText(draft, review)).toContain('₹25K');
    expect(key(toggleChecklistItem(draft, hubspot.id))).toBe(previous);
    expect(key(editField(initial, 'pages', '4 pages'))).toBe(previous);
    expect(key(editField(initial, 'deliverable', 'A webiste.'))).toBe(previous);
    expect(key({ ...initial, title: 'Spelling corrected' })).toBe(previous);
    expect(agreementChanges(previous, draft, review)).toEqual([]);
  });

  it.each([
    ['budget', '₹25,001'], ['budget', '$25K'], ['deadline', '20 March'], ['deadline', '19 March 2028'],
    ['pages', '5 pages'], ['deliverable', 'Web app'],
  ] as const)('reopens for a significant %s change to %s', (decision, value) => {
    const next = editField(initial, decision, value);
    expect(key(next)).not.toBe(key(initial));
    expect(agreementChanges(key(initial), next, review).length).toBeGreaterThan(0);
    expect(canConfirmWording(key(initial), next, review)).toBe(false);
  });

  it('reopens for scope moves and applied AI suggestions, and recognizes a restored or rebased finished draft', () => {
    const finished = { ...initial, finishedAgreement: key(initial) };
    const moved = moveChecklistItem(finished, hubspot.id, 'later');
    expect(agreementChanges(key(initial), moved, review).join(' ')).toMatch(/Later.*hubspot/);
    expect(canConfirmWording(key(initial), moved, review)).toBe(false);
    expect(key(moveChecklistItem(moved, hubspot.id, 'launch'))).toBe(key(initial));
    expect(key(addCloudItem(finished, 'features', 'SMS receipts', 'Groq'))).not.toBe(key(initial));
    const restored = rebaseDraft(JSON.parse(JSON.stringify(finished)), review);
    expect(restored.finishedAgreement).toBe(key(restored));
  });
});
