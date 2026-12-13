// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyze,
  analyzeReply,
  createDraft,
  editChecklistItem,
  recordSentQuestions,
  type ReplyAnalysis,
} from '../engine';
import {
  clearDraftRecovery,
  loadDraftRecovery,
  saveDraftRecovery,
  type StoredSession,
} from '../utils/storage';
import { App } from './App';
import { BriefPanel } from './BriefPanel';
import {
  buildClientSharePayload,
  decodeClientShareHash,
  encodeClientShareHash,
  type ClientSharePayload,
} from './clientLink';
import { ReplyReview } from './ReplyReview';
import { AskPage } from './ReviewSteps';
import { serializeBackup, upsertSavedBrief } from './savedBriefs';
import { appReducer, deriveReview, INITIAL_STATE } from './state';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearDraftRecovery();
});

describe('Phase 8B — Hostile UI state, scope parity, and client-link P1/P2 gates', () => {
  it('B-P1-1: BriefPanel follows projectScope/settledLaunchCount on Move to launch, Move to later, TBD, and AI picks', () => {
    const req1 = 'I need a bakery website. No login. Add a blog in phase 2.';
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: req1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));

    expect(screen.getByRole('button', { name: /Move to launch.*"Blog"/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Move to launch.*"Blog"/i }));

    // Core features stays in active Scoping decisions (NOT collapsed into Still open),
    // and BriefPanel's settled counter agrees with ResultsTabs' 3 of 12.
    expect(screen.getByLabelText('Core features')).toHaveProperty('value', 'Blog');
    expect(screen.getByRole('tab', { name: /Brief, 3 of 12 settled/i })).toBeTruthy();
    const briefSection = document.getElementById('brief-section')!;
    expect(briefSection.querySelector('.step-head__meta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('3 of 12 settled');

    // Moving the only launch feature to Later removes it from the active launch textarea and drops settled count.
    cleanup();
    window.sessionStorage.clear();
    clearDraftRecovery();
    const req2 = 'Build a bakery website with a contact form. No login.';
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: req2 } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));

    fireEvent.click(screen.getByRole('button', { name: /Options\s+and custom wording for Core features/i }));
    fireEvent.click(screen.getByRole('button', { name: /Move to later · "Contact form"/i }));
    expect(screen.getByLabelText('Core features')).toHaveProperty('value', '');
    expect(document.getElementById('brief-section')?.querySelector('.step-head__meta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('2 of 12 settled');

    // Non-committing "TBD" and AI-only assumptions must not count as settled in BriefPanel.
    const r3 = analyze('Build a bakery website.');
    const d3 = createDraft(r3);
    d3.fields = d3.fields.map((f) =>
      f.key === 'budget'
        ? { ...f, value: 'TBD', edited: true }
        : f.key === 'deadline'
          ? { ...f, value: 'Within 2 weeks', decidedByAi: true, decidedBy: 'Gemini', reviewAnswer: 'Within 2 weeks' }
          : f,
    );
    cleanup();
    render(
      <BriefPanel
        draft={d3}
        review={r3}
        onEditField={vi.fn()}
        onResetField={vi.fn()}
      />,
    );
    expect(document.getElementById('brief-section')?.querySelector('.step-head__meta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('1 of 12 settled');
  });

  it('B-P1-2: App checklist tab count tracks scopeOf(c) === later accurately when moving Blog to launch', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), {
      target: { value: 'I need a bakery website. No login. Add a blog in phase 2.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));

    const tabBefore = document.getElementById('tab-checklist')!;
    expect(tabBefore.textContent).toContain('3');

    fireEvent.click(screen.getByRole('button', { name: /Move to launch.*"Blog"/i }));
    expect(document.getElementById('tab-checklist')?.textContent).toContain('3');
  });

  it('B-P1-3: exiting a #client= standalone link opens a blank composer while preserving draft recovery privately', () => {
    const req = 'Build a bakery website for our Jaipur store.';
    const rev = analyze(req);
    const dr = createDraft(rev);
    const session: StoredSession = {
      v: 1,
      request: req,
      draft: dr,
      savedAt: new Date().toISOString(),
      findingChanges: [],
    };
    saveDraftRecovery({ composerText: 'Private unsent brief text for Jaipur client', session });

    const hash = encodeClientShareHash(buildClientSharePayload(dr, rev));
    window.history.replaceState(null, '', hash);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Open BriefReady workspace/i }));

    expect((screen.getByLabelText('Client request') as HTMLTextAreaElement).value).toBe('');
    expect(document.body.textContent).not.toContain('Private unsent brief text for Jaipur client');
    expect(loadDraftRecovery()?.composerText).toBe('Private unsent brief text for Jaipur client');
    expect(screen.getByRole('button', { name: 'Resume draft' })).toBeTruthy();
  });

  it('B-P1-4: clearing a checklist/exclusion row produces a valid decodable client link and encodeClientShareHash rejects invalid payloads', () => {
    const rev = analyze('Build a bakery website. Contact form. No login.');
    let dr = createDraft(rev);
    const contact = dr.checklist.find((c) => !c.open && c.kind === 'feature')!;
    dr = editChecklistItem(dr, contact.id, '');
    const payload = buildClientSharePayload(dr, rev);
    expect(payload.launch.every((item) => item.trim().length > 0)).toBe(true);

    const hash = encodeClientShareHash(payload);
    expect(hash.startsWith('#client=')).toBe(true);
    expect(decodeClientShareHash(hash)).not.toBeNull();

    const invalidPayload: ClientSharePayload = {
      ...payload,
      launch: [''],
    };
    expect(encodeClientShareHash(invalidPayload)).toBe('');
  });

  it('B-P1-5: RESTORE_SESSION preserves Confirm/Dismiss verdicts on findings introduced by merged replies', () => {
    const req = 'Build a bakery website. Need a contact form.';
    let state = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: req });
    state = appReducer(state, { type: 'REVIEW_REQUEST' });
    const baseReview = deriveReview(state.reviewed)!;
    const analysis = analyzeReply(
      state.conversation!,
      baseReview,
      state.draft!,
      'Maybe add a blog later.',
    );
    expect(analysis.changes.some((c) => c.kind === 'unclear')).toBe(true);
    state = appReducer(state, {
      type: 'APPLY_REPLY',
      analysis,
      acceptedIds: analysis.changes.map((c) => c.id),
      choices: {},
    });

    const afterReply = deriveReview(state.reviewed)!;
    const replyFinding = afterReply.findings.find(
      (f) => f.spans.some((s) => s.doc === 'reply-1') && f.label === 'unclear',
    )!;
    expect(replyFinding).toBeDefined();

    state = appReducer(state, { type: 'CONFIRM_FINDING', id: replyFinding.id });
    expect(deriveReview(state.reviewed)!.findings.find((f) => f.id === replyFinding.id)?.userConfirmed).toBe(true);

    const serialized: StoredSession = {
      v: 1,
      projectId: state.projectId,
      savedAt: new Date().toISOString(),
      request: state.reviewed!.text,
      draft: state.draft!,
      findingChanges: state.reviewed!.findingChanges,
      view: state.view === 'guide' ? 'review' : state.view,
      conversation: state.conversation ?? undefined,
      appliedReplies: state.appliedReplies,
      replyChangedDecisions: state.replyChangedDecisions,
    };
    const restored = appReducer(INITIAL_STATE, { type: 'RESTORE_SESSION', session: serialized });
    expect(deriveReview(restored.reviewed)!.findings.find((f) => f.id === replyFinding.id)?.userConfirmed).toBe(true);
  });

  it('C-P1-1 (UI): sentStatusRows keeps exact sent wording and Answered status without marking new unsent rewritten questions Answered', () => {
    const req = 'Build a bakery website with a contact form.';
    const rev = analyze(req);
    const dr = createDraft(rev);
    // Simulate q-features having been sent with old wording, answered, and later rewritten in draft.questions with same id.
    const oldSentText = 'You wrote "Phase 2 maybe". Is this needed at launch, later, or not at all?';
    const newUnsentText = 'What should visitors be able to do on it, for example contact you, book, pay or log in?';
    const updatedDraft = {
      ...dr,
      sentQuestionIds: ['q-features'],
      questions: dr.questions.map((q) => (q.id === 'q-features' ? { ...q, text: newUnsentText, included: true } : q)),
    };
    render(
      <AskPage
        draft={updatedDraft}
        review={rev}
        dispatch={vi.fn()}
        hasAppliedReplies
        answeredQuestionIds={['q-features']}
        answeredQuestions={[{ id: 'q-features', text: oldSentText, decision: 'features' }]}
      />,
    );

    const statusSection = screen.getByRole('region', { name: 'Sent question status' });
    expect(within(statusSection).getByText(oldSentText)).toBeTruthy();
    expect(within(statusSection).queryByText(newUnsentText)).toBeNull();
  });

  it('C-P1-2: GuidedReview header decided/open count matches settledLaunchCount and callout banner count', () => {
    const req =
      '[12/12/26, 9:41 pm] Rohan: Bhai website banana hai for our fitness gym in Hubli. Launch 20 Jan 2027, budget 45k. No online payments. Wait, flyer says launch 28 Jan 2027.';
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: req } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));

    const sub = document.querySelector('.brief-page__sub')?.textContent ?? '';
    const match = /(\d+)\s+decided\s*·\s*(\d+)\s+still open/i.exec(sub);
    expect(match).not.toBeNull();
    const headerDecided = Number(match![1]);
    const headerOpen = Number(match![2]);
    expect(headerDecided + headerOpen).toBeLessThanOrEqual(12);

    const callout = document.querySelector('.brief-callout__text')?.textContent ?? '';
    const calloutMatch = /(\d+)\s+thing(?:s)?\s+(?:is|are)\s+still open/i.exec(callout);
    expect(calloutMatch).not.toBeNull();
    // Reproduce decided + open > 12 contradiction: 7 confirmed decisions + 5 missing + 1 Phase 2 unassigned = 6 open questions.
    const req2 =
      'Build a website. Home and About pages. Contact form. No online payments. Hosting on Vercel. We will write all copy. Budget 50k. Phase 2 mein trainer booking app maybe.';
    cleanup();
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: req2 } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    const sub2 = document.querySelector('.brief-page__sub')?.textContent ?? '';
    const match2 = /(\d+)\s+decided\s*·\s*(\d+)\s+still open/i.exec(sub2);
    expect(match2).not.toBeNull();
    const callout2 = document.querySelector('.brief-callout__text')?.textContent ?? '';
    const calloutMatch2 = /(\d+)\s+thing(?:s)?\s+(?:is|are)\s+still open/i.exec(callout2);
    expect(calloutMatch2).not.toBeNull();
    expect(Number(calloutMatch2![1])).toBe(Number(match2![2]));
    expect(Number(match2![1]) + Number(match2![2])).toBeLessThanOrEqual(12);
  });

  it('B-P2-7: SavedBriefsDrawer surfaces accurate skippedCount from App backup import', () => {
    const req = 'Build a bakery website.';
    const rev = analyze(req);
    const dr = createDraft(rev);
    const older: StoredSession = {
      v: 1,
      projectId: 'proj-dup-skip',
      savedAt: '2026-10-01T10:00:00Z',
      request: req,
      draft: dr,
      findingChanges: [],
    };
    const newer: StoredSession = {
      ...older,
      savedAt: '2026-10-05T10:00:00Z',
    };
    const { saved } = upsertSavedBrief(newer);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Saved briefs \(1\)/i }));
    const olderPayload = serializeBackup([{ ...saved, savedAt: older.savedAt }]);
    const file = new File([olderPayload], 'backup.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', { value: async () => olderPayload });
    const input = document.querySelector('input[type="file"][accept=".json,application/json"]') as HTMLInputElement;
    // Wait until async file.text() resolves and banner updates
    fireEvent.change(input, { target: { files: [file] } });
    return screen.findByText(/1 skipped/i).then((el) => {
      expect(el).toBeTruthy();
    });
  });

  it('B-P2-8, B-P3-10, C-P2-5: duplicate ReplyReview omits Record confirmation, AskPage Ctrl+Z works on Ready to send, and clientLink uses edited deliverable title', () => {
    const req = 'Build a bakery website. Contact form.';
    const rev = analyze(req);
    let dr = recordSentQuestions(createDraft(rev));
    dr = {
      ...dr,
      fields: dr.fields.map((f) => (f.key === 'deliverable' ? { ...f, value: 'Gym marketing website (Hubli)', edited: true } : f)),
    };

    // C-P2-5: edited deliverable updates client link title
    const payload = buildClientSharePayload(dr, rev);
    expect(payload.title).toContain('Gym marketing website (Hubli)');

    // B-P2-8: duplicate scopeConfirmation hides Record confirmation
    const dupAnalysis: ReplyAnalysis = {
      replyIndex: 1,
      text: '[Scope #ABCD]\nScope confirmed.',
      scopeConfirmation: '#ABCD',
      changes: [],
      unmatched: [],
      stillOpenQuestionIds: [],
      duplicateOf: 1,
    };
    render(
      <ReplyReview
        requestText={req}
        draft={dr}
        analysis={dupAnalysis}
        appliedReplies={[]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Record confirmation' })).toBeNull();
    cleanup();

    // B-P3-10: Ctrl+Z works after last card ("Ready to send")
    const oneQDraft = {
      ...dr,
      questions: dr.questions.slice(0, 1).map((q) => ({ ...q, included: true })),
    };
    render(<AskPage draft={oneQDraft} review={rev} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ask the client/i }));
    // Immediate reduced motion or timer advance
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
        expect(screen.getByText(/Question 1 of 1/i)).toBeTruthy();
        resolve();
      }, 280);
    });
  });

  it('C-P1-2 (ReadinessStrip): Review details shows live settledLaunchCount matching Brief tab and Scoping decisions', () => {
    const req =
      '[12/12/26, 9:41 pm] Rohan: Bhai website banana hai for our fitness gym in Hubli. Launch 20 Jan 2027, budget 45k. No online payments. Phase 2 mein trainer booking app maybe. Wait, flyer says launch 28 Jan 2027.';
    render(<App />);
    fireEvent.change(screen.getByLabelText('Client request'), { target: { value: req } });
    fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
    fireEvent.click(screen.getByRole('button', { name: /Edit\s*Deliverable/i }));
    fireEvent.change(screen.getByLabelText('Deliverable'), { target: { value: 'Gym marketing website (Hubli)' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Open full editor' }));

    const reviewDetailsText = document.getElementById('review-details')?.querySelector('.disclosure__meta')?.textContent ?? '';
    expect(reviewDetailsText).toMatch(/3\s+of 12 decisions settled/i);
    expect(reviewDetailsText).not.toMatch(/2\s+of 12 decisions settled/i);
  });
});
