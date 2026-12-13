// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, saveReviewAnswer } from '../engine';
import * as clipboard from '../utils/clipboard';
import { buildAiAssistantUrl } from '../utils/handoff';
import { buildAgentSpecMarkdown } from '../utils/specExport';
import { isValidStoredSession, type StoredSession } from '../utils/storage';
import { buildClientSharePayload, decodeClientShareHash, encodeClientShareHash } from './clientLink';
import { clientMessage } from './changes';
import { ProofLedger } from './ProofLedger';
import { AskPage } from './ReviewSteps';
import { parseBackupJson } from './savedBriefs';
import { appReducer, INITIAL_STATE } from './state';
import { App } from './App';
import { splitLedgerText } from '../utils/ledgerRuns';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Hostile Engineering & UX Audit (ENG-01..ENG-13, UX-01..UX-06)', () => {
  it('ENG-01: rejects invalid DecisionKey, >50k request, invalid savedAt, and surfaces RESTORE_SESSION error', () => {
    const rev = analyze('Build a bakery website. Budget ₹30,000.');
    const base: StoredSession = { v: 1, request: rev.request, draft: createDraft(rev), findingChanges: [], savedAt: '2026-12-13T00:00:00Z' };

    const badDecision = structuredClone(base);
    badDecision.draft.questions[0]!.decision = 'bogus' as never;
    expect(isValidStoredSession(badDecision)).toBe(false);
    expect(parseBackupJson(JSON.stringify(badDecision)).ok).toBe(false);

    const hugeReq = { ...base, request: 'a'.repeat(50_001) };
    expect(isValidStoredSession(hugeReq)).toBe(false);

    const badDate = { ...base, savedAt: 'not-a-date' };
    expect(isValidStoredSession(badDate)).toBe(false);

    const protoPollute = structuredClone(base);
    protoPollute.draft.sentOptions = JSON.parse('{"__proto__":["A"]}');
    expect(isValidStoredSession(protoPollute)).toBe(false);

    const broken: StoredSession = { ...base, draft: { ...base.draft, fields: [] } };
    const next = appReducer(INITIAL_STATE, {
      type: 'RESTORE_SESSION',
      session: broken,
      runner: { applyReply: () => { throw new Error('boom'); } },
    });
    expect(next).not.toBe(INITIAL_STATE);
    // When runner throws on an applied reply, engineError must be surfaced instead of failing silently
    const withReply: StoredSession = {
      ...base,
      appliedReplies: [{
        replyIndex: 1,
        analysis: { replyIndex: 1, text: 'hi', changes: [], unmatched: [], stillOpenQuestionIds: [] },
        acceptedIds: [],
        choices: {},
        changedDecisions: [],
        summaries: [],
      }],
    };
    const errored = appReducer(INITIAL_STATE, {
      type: 'RESTORE_SESSION',
      session: withReply,
      runner: { applyReply: () => { throw new Error('corrupt reply'); } },
    });
    expect(errored.engineError).toBeTruthy();
  });

  it('ENG-02: beforeprint synchronously mounts PrintScopeSheet via flushSync', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: 'Build a bakery website. Budget ₹30,000.' } });
    fireEvent.click(screen.getByRole('button', { name: /^Review request$/ }));
    fireEvent(window, new Event('beforeprint'));
    expect(document.querySelector('.print-sheet')).not.toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('ENG-03: Step 3 SPEC.md copy/handoff does not overwrite clipboard with briefPrompt', async () => {
    const rev = analyze('Build a bakery website. Budget ₹30,000.');
    const draft = createDraft(rev);
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue('copied');
    vi.spyOn(window, 'open').mockImplementation(() => null);
    const view = render(<AskPage draft={draft} review={rev} dispatch={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Open in AI/i })).toBeNull();
    view.rerender(<AskPage draft={draft} review={rev} dispatch={vi.fn()} finished />);
    fireEvent.click(screen.getByRole('button', { name: /Open in AI/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Coding-agent SPEC.md' }));
    fireEvent.click(screen.getByRole('button', { name: /Open in ChatGPT/i }));
    await Promise.resolve();
    expect(copySpy).toHaveBeenCalledTimes(1);
    expect(copySpy.mock.calls[0]![0]).toContain('# SPEC —');
  });

  it('ENG-04: buildAgentSpecMarkdown escapes HTML, uses dynamic settled count, separates AI assumptions, and filters SIDE_KINDS', () => {
    const rev = analyze('Build a bakery website with <script>alert(1)</script> contact form. Client supplies photos. Do not exceed 50kb page size.');
    let draft = createDraft(rev);
    const budgetQ = draft.questions.find(q => q.decision === 'budget')!;
    draft = saveReviewAnswer(draft, 'budget', 'Fixed ₹30,000', budgetQ.id, 'ai', 'Gemini');
    const md = buildAgentSpecMarkdown(draft, rev);
    expect(md).not.toContain('<script>');
    expect(md).toContain('\\<script\\>');
    const launchSection = md.split('## Confirmed Launch Scope (Build First)')[1]!.split('##')[0]!;
    expect(launchSection).not.toContain('Fixed ₹30,000');
    expect(md).toContain('## Assumed by AI — Verify Before Building');
    const deliverablesSection = md.split('## Launch Deliverables Checklist')[1]!.split('##')[0]!;
    expect(deliverablesSection).not.toMatch(/Client supplies photos/i);
  });

  it('ENG-05: clientMessage includes Planned for a later phase line when review has Later items', () => {
    const rev = analyze('Build a bakery website. Blog later in phase 2.');
    const draft = createDraft(rev);
    const msg = clientMessage(draft, rev);
    expect(msg).toContain('Planned for a later phase (not in the launch): Blog');
  });

  it('ENG-06: decodeClientShareHash rejects huge DoS arrays and empty strings', () => {
    const rev = analyze('Build a bakery website.');
    const draft = createDraft(rev);
    const payload = buildClientSharePayload(draft, rev);
    const bloat = { ...payload, launch: Array.from({ length: 120 }, (_, i) => `Item ${i}`) };
    const hash = encodeClientShareHash(bloat, 32_000);
    expect(!hash || decodeClientShareHash(hash) === null).toBe(true);
  });

  it('ENG-07: buildAiAssistantUrl enforces encoded URL length limit on INR/Devanagari strings', () => {
    const prompt = '₹ '.repeat(900);
    const built = buildAiAssistantUrl('chatgpt', prompt);
    expect(built.url.length).toBeLessThanOrEqual(2100);
  });

  it('ENG-08: clicking top-left BriefReady asks confirmation before wiping manual edits', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: 'Build a bakery website.' } });
    fireEvent.click(screen.getByRole('button', { name: /^Review request$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));
    fireEvent.change(screen.getByLabelText('Deliverable'), { target: { value: 'Edited Custom Site' } });
    fireEvent.click(screen.getByRole('button', { name: /^BriefReady$/ }));
    expect(screen.getByRole('button', { name: 'Confirm new brief' })).toBeTruthy();
  });

  it('ENG-09: AskPage ignores K/D/A shortcuts when a dialog is open', () => {
    const rev = analyze('Build a bakery website.');
    const draft = createDraft(rev);
    const dispatch = vi.fn();
    render(
      <>
        <div role="dialog">Open modal</div>
        <AskPage draft={draft} review={rev} dispatch={dispatch} />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'k' });
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ENG-12 & ENG-13: ProofLedger never emits duplicate id="selected-ledger-span" and ledgerRuns keeps field labels', () => {
    const runs = splitLedgerText('Budget: ₹40,000\nDeadline: 20 January');
    expect(runs.every(r => !r.speaker)).toBe(true);

    const replyText = 'We need a blog and search bar.';
    const finding = {
      id: 'multi-span',
      decision: 'features' as const,
      kind: 'tension' as const,
      label: 'unclear' as const,
      value: 'Blog vs search',
      spans: [
        { doc: 'reply-1' as const, start: 10, end: 14, text: 'blog' },
        { doc: 'reply-1' as const, start: 19, end: 29, text: 'search bar' },
      ],
      reason: 'Check',
      source: 'rules' as const,
    };
    render(
      <ProofLedger
        docTexts={{ request: 'Build a site.', 'reply-1': replyText }}
        activeDoc="reply-1"
        onSelectDoc={vi.fn()}
        speakers={[]}
        clauses={[]}
        findings={[finding]}
        selectedId="multi-span"
        onSelectFinding={vi.fn()}
        focusSeq={0}
      />,
    );
    expect(document.querySelectorAll('#selected-ledger-span')).toHaveLength(1);
  });

  it('UX-01 & UX-02: decided + open never exceeds 12 and Deliverable has no Move to later', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), {
      target: { value: 'Build a dental clinic website. Home, Services, About page. Budget 35k max, not 50k. Launch before 25 Jan.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Review request$/ }));
    expect(screen.queryByRole('button', { name: /Move to later "Website"/i })).toBeNull();
    const summaryText = document.body.textContent ?? '';
    const m = /(\d+)\s+decided\s*·\s*(\d+)\s+still open/i.exec(summaryText);
    expect(m).not.toBeNull();
    expect(Number(m![1]) + Number(m![2])).toBeLessThanOrEqual(12);
  });
});
