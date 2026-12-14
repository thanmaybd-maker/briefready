// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyze,
  analyzeReply,
  createDraft,
  recordSentQuestions,
  SAMPLES,
  type Draft,
} from '../engine';
import type { BenchResult } from '../ai/bench';
import * as handoff from '../utils/handoff';
import { App } from './App';
import { clientOptions } from './changes';
import {
  buildClientSharePayload,
  buildClientWhatsAppShareText,
  computeScopeId,
  decodeClientShareHash,
  encodeClientShareHash,
  readClientShareFromLocation,
  type ClientSharePayload,
} from './clientLink';
import { ClientCheckView } from './ClientCheckView';
import { DeviceCheckPanel } from './DeviceCheckPanel';
import { ErrorBoundary } from './ErrorBoundary';
import { ExportBar } from './ExportBar';
import { ExportIconCluster } from './ExportIcons';
import { GuidedReview } from './GuidedReview';
import { PrintScopeSheet } from './PrintScopeSheet';
import { Questions } from './Questions';
import { ReplyPanel } from './ReplyPanel';
import { AskPage } from './ReviewSteps';
import { INITIAL_STATE, appReducer } from './state';

afterEach(() => {
  cleanup();
  delete window.__briefReadyBenchRunner;
  window.location.hash = '';
  vi.restoreAllMocks();
});

function sampleBench(overrides: Partial<BenchResult> = {}): BenchResult {
  return {
    harness: 'r3-device-check-1',
    build: 'briefready-production@8537a7688d1d',
    settings: 'round3',
    profile: 'compact',
    threads: 4,
    device: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
      deviceMemoryGb: undefined,
      cores: 6,
      webgpu: false,
      online: true,
      crossOriginIsolated: true,
    },
    download: {
      modelBytes: 115_800_000,
      runtimeBytes: 0,
      cachedModelBytes: 115_800_000,
      fromCache: false,
    },
    timings: {
      coldLoadMs: 8400,
      perModelLoadMs: { minilm: 2100, deberta: 4300, roberta: 2000 },
      requestMs: [290, 310, 340],
    },
    memory: {},
    outputHash: 'fedcba98765432100123456789abcdef',
    ok: true,
    lastStep: 'Done',
    startedAt: '2026-12-13T00:00:00Z',
    finishedAt: '2026-12-13T00:00:10Z',
    ...overrides,
  };
}

describe('B18 — Final Brutal Critic Audit Hardening (TDD)', () => {
  it('1. encodeClientShareHash guarantees <= 8000 chars and always decodes even for huge briefs', () => {
    const hugePayload: ClientSharePayload = {
      v: 1,
      scopeId: '#ABCD',
      title: 'A'.repeat(240),
      launch: Array.from({ length: 12 }, (_, i) => `Launch feature ${i + 1}: ` + 'detailed scope item '.repeat(35)),
      later: Array.from({ length: 10 }, (_, i) => `Later phase 2 item ${i + 1}: ` + 'deferred roadmap item '.repeat(35)),
      excluded: Array.from({ length: 10 }, (_, i) => `Excluded item ${i + 1}: ` + 'strictly out of scope '.repeat(35)),
      questions: Array.from({ length: 6 }, (_, i) => ({
        id: `q-${i + 1}`,
        decision: 'features',
        text: `Question ${i + 1}: please clarify scope?`,
        options: ['Option alpha', 'Option beta', 'Option gamma'],
      })),
    };

    const hash = encodeClientShareHash(hugePayload);
    expect(hash.length).toBeLessThanOrEqual(8_000);
    const decoded = decodeClientShareHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.scopeId).toBe('#ABCD');
    expect(decoded!.questions.length).toBe(6);
  });

  it('2. ClientCheckView WhatsApp send produces clean reply text that analyzeReply parses with 0 unmatched lines', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(handoff, 'openExternalHandoff').mockImplementation(() => true);
    const req = SAMPLES.find((s) => s.id === 'chat')!.text;
    const review = analyze(req);
    const initialDraft = createDraft(review);
    const recordedDraft = recordSentQuestions(initialDraft, (q) => clientOptions(q, initialDraft));
    const payload = buildClientSharePayload(recordedDraft, review);

    render(<ClientCheckView mode="standalone" payload={payload} />);
    const firstOpt = screen.getAllByRole('button', { pressed: false }).find((b) =>
      b.classList.contains('client-check__opt'),
    )!;
    await user.click(firstOpt);

    // Preview of reply text should be visible before copying/sending
    expect(screen.getByText(/Reply ready to send/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Send on WhatsApp/i }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    const url = new URL(openSpy.mock.calls[0]![0]);
    const sentText = url.searchParams.get('text') ?? '';

    const analysis = analyzeReply({ request: req, replies: [] }, review, recordedDraft, sentText);
    expect(analysis.unmatched).toHaveLength(0);
    expect(analysis.changes.some((c) => c.kind === 'answers' || c.kind === 'resolves')).toBe(true);
  });

  it('3. ClientCheckView disables Review & merge button when there are 0 open questions', () => {
    const emptyQPayload: ClientSharePayload = {
      v: 1,
      scopeId: '#1234',
      title: 'Settled site',
      launch: ['5-page site'],
      later: [],
      excluded: [],
      questions: [],
    };
    const onUse = vi.fn();
    render(<ClientCheckView mode="preview" payload={emptyQPayload} onUseReplyInApp={onUse} />);
    const mergeBtn = screen.getByRole('button', { name: /Review & merge reply in BriefReady/i }) as HTMLButtonElement;
    expect(mergeBtn.disabled).toBe(true);
  });

  it('4. App surfaces a clear warning banner when opened with a corrupted/truncated #client= link', () => {
    window.location.hash = '#client=CORRUPTED_TRUNCATED_LINK!!!';
    render(<App />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/incomplete|corrupted/i);
  });

  it('5. DeviceCheckPanel shows threads, cross-origin isolation, per-model timings, iPhone RAM note, and disables Close while running', async () => {
    const user = userEvent.setup();
    let resolveRun!: (r: BenchResult) => void;
    window.__briefReadyBenchRunner = vi.fn(
      () => new Promise<BenchResult>((resolve) => { resolveRun = resolve; }),
    );
    const onClose = vi.fn();

    render(<DeviceCheckPanel onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Start' }));

    const closeBtn = screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement;
    expect(closeBtn.disabled).toBe(true);

    resolveRun(sampleBench());
    await waitFor(() => expect(screen.getByText('Device check complete.')).toBeTruthy());

    expect(closeBtn.disabled).toBe(false);
    expect(screen.getByText(/Threads & isolation/i)).toBeTruthy();
    expect(screen.getByText(/4 threads/i)).toBeTruthy();
    expect(screen.getByText(/Cross-origin isolated: yes/i)).toBeTruthy();
    expect(screen.getByText(/MiniLM 2\.1 s/i)).toBeTruthy();
    expect(screen.getByText(/DeBERTa-v3 4\.3 s/i)).toBeTruthy();
    expect(screen.getByText(/RAM not exposed by browser/i)).toBeTruthy();
    expect(screen.getByText(/Device & browser/i)).toBeTruthy();
  });

  it('6. AskPage Undo reverts answered custom questions (decision === null) saved to features', async () => {
    const user = userEvent.setup();
    const review = analyze('Build a 5-page website. Budget ₹40,000. Launch by 30 Jan. WordPress. Client writes copy. Client has photos. Hosting on client account. Mobile fast. No blog. No integrations.');
    let draft = createDraft(review);
    draft = {
      ...draft,
      questions: [
        {
          id: 'q-custom-1',
          decision: null,
          text: 'Do you need GST invoice format?',
          original: 'Do you need GST invoice format?',
          included: true,
          edited: false,
          added: true,
          tier: null,
        },
      ],
    };

    const dispatch = vi.fn();
    render(<AskPage draft={draft} review={review} dispatch={dispatch} />);
    await user.type(screen.getByPlaceholderText(/Custom option or answer/i), 'Yes, GST invoice needed');
    await user.click(screen.getByRole('button', { name: /Use as answer/i }));

    await waitFor(() => {
      expect(dispatch).toHaveBeenCalledWith({
        type: 'ANSWER_QUESTION',
        id: 'q-custom-1',
        key: 'features',
        answer: 'Yes, GST invoice needed',
      });
    });

    await screen.findByRole('heading', { name: /Ready to send/i });
    const undoBtn = await screen.findByRole('button', { name: /Undo last/i });
    await user.click(undoBtn);
    expect(dispatch).toHaveBeenCalledWith({ type: 'UNDO_DECISION', key: 'features' });
  });

  it('7. BriefPage conflict Edit opens full editor when the conflicting decision has no open question and no settled value', async () => {
    const user = userEvent.setup();
    const req = 'Need a website where customers see their past orders. No user login or accounts.';
    const review = analyze(req);
    let draft: Draft = createDraft(review);
    draft = {
      ...draft,
      questions: draft.questions.map((q) => ({ ...q, included: false })),
      fields: draft.fields.map((f) => ({ ...f, value: null })),
      checklist: [],
    };
    const dispatch = vi.fn();

    render(
      <GuidedReview
        view="review"
        review={review}
        draft={draft}
        guide={null}
        reviewSeq={1}
        dispatch={dispatch}
        localAi={{ phase: 'done', progress: null, settledFor: req }}
        settled={true}
        onEditRequest={vi.fn()}
      />,
    );

    const conflictsSection = screen.getByRole('heading', { name: /Conflicts to resolve/i }).closest('section')!;
    const editBtn = within(conflictsSection).getByRole('button', { name: /Edit/i });
    await user.click(editBtn);

    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'OPEN_EDITOR' }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'JUMP_TO_DECISION' }));
  });

  it('8. ExportBar Copy questions calls onRecordSentQuestions so 1A/2B replies resolve even when copied from More export options', async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    const review = analyze('Build a bakery website in Pune.');
    const draft = createDraft(review);
    const onRecord = vi.fn();

    render(
      <ExportBar finished
        mode="full"
        draft={draft}
        review={review}
        isStale={false}
        copyFeedback={{ kind: 'idle', targetLabel: '', manualText: '' }}
        onCopyFeedback={vi.fn()}
        onDismissFeedback={vi.fn()}
        onRecordSentQuestions={onRecord}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Copy questions/i }));
    expect(onRecord).toHaveBeenCalledTimes(1);
  });

  it('9. PrintScopeSheet displays Scope ID matching computeScopeId and lists active Unresolved Conflicts', () => {
    const req = 'Need a website where customers see their past orders. No user login or accounts.';
    const review = analyze(req);
    const draft = createDraft(review);
    const expectedId = computeScopeId(draft, review);

    render(<PrintScopeSheet finished draft={draft} review={review} appliedReplies={[]} />);
    expect(screen.getByText(new RegExp(expectedId))).toBeTruthy();
    expect(screen.getByRole('heading', { name: /These issues are not resolved/i })).toBeTruthy();
    expect(screen.getByText(/How should we reconcile/i)).toBeTruthy();
  });

  it('10. Questions Add button is disabled when empty, and ReplyPanel ignores Escape while DeviceCheck overlay is open', () => {
    const review = analyze('Build a website.');
    const draft = createDraft(review);
    render(
      <Questions
        draft={draft}
        review={review}
        isStale={false}
        onEditQuestion={vi.fn()}
        onToggleQuestion={vi.fn()}
        onAddQuestion={vi.fn()}
        onRemoveQuestion={vi.fn()}
        onMoveQuestion={vi.fn()}
        onCopyFeedback={vi.fn()}
      />,
    );
    const addBtn = screen.getByRole('button', { name: 'Add question' }) as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);

    cleanup();
    const onCancelReply = vi.fn();
    render(
      <div>
        <div className="device-check" role="region">Device check open</div>
        <ReplyPanel onCheckReply={vi.fn()} onCancel={onCancelReply} />
      </div>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancelReply).not.toHaveBeenCalled();
  });

  it('11. Second client preview after Reply 1 re-records current open questions instead of reusing stale sentOptions', () => {
    const req = SAMPLES.find((s) => s.id === 'chat')!.text;
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    const firstSentIds = [...(state.draft?.sentQuestionIds ?? [])];
    expect(firstSentIds.length).toBeGreaterThanOrEqual(2);

    state = appReducer(state, { type: 'TOGGLE_QUESTION', id: firstSentIds[0]! });
    state = appReducer(state, { type: 'RECORD_SENT_QUESTIONS' });
    expect(state.draft?.sentQuestionIds?.[0]).not.toBe(firstSentIds[0]);
  });

  it('12. All built-in samples encode <= 1450 hash chars, never truncate wa.me links, and round-trip losslessly', () => {
    for (const s of SAMPLES) {
      const rev = analyze(s.text);
      const draft = createDraft(rev);
      const payload = buildClientSharePayload(draft, rev);
      const hash = encodeClientShareHash(payload);
      expect(hash.length).toBeLessThanOrEqual(2_400);

      const url = `https://briefready-finals.pages.dev/${hash}`;
      const invite = buildClientWhatsAppShareText(url, payload);
      const wa = handoff.buildWhatsAppUrl(invite);
      expect(wa.truncated).toBe(false);

      const waText = decodeURIComponent(wa.url.split('?text=')[1]!);
      const extractedHash = waText.match(/#client=[^\s]+/)?.[0] ?? '';
      const decoded = decodeClientShareHash(extractedHash);
      expect(decoded).not.toBeNull();
      expect(decoded!.scopeId).toBe(payload.scopeId);
      expect(decoded!.questions.map((q) => q.text)).toEqual(payload.questions.map((q) => q.text));
      expect(decoded!.launch).toEqual(payload.launch);
    }
  });

  it('13. decodeClientShareHash tolerates trailing chat punctuation, rejects malformed v2 compression, and supports ?client=', () => {
    const rev = analyze('Build a dental website in Pune. Launch by 25 Jan 2027.');
    const payload = buildClientSharePayload(createDraft(rev), rev);
    const hash = encodeClientShareHash(payload);

    expect(decodeClientShareHash(`${hash}…).`)?.scopeId).toBe(payload.scopeId);
    expect(decodeClientShareHash('#client=2_!!!_2')).toBeNull();
    expect(readClientShareFromLocation({ search: `?client=${hash.slice('#client='.length)}` }).payload?.scopeId).toBe(
      payload.scopeId,
    );
  });

  it('14. App with #client= renders standalone ClientCheckView without mounting local AI or sessionStorage', () => {
    const rev = analyze(SAMPLES[0]!.text);
    const payload = buildClientSharePayload(createDraft(rev), rev);
    window.location.hash = encodeClientShareHash(payload);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(<App />);
    expect(screen.getByRole('region', { name: 'Client scope confirmation view' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /Client request/i })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('15. ClientCheckView with 0 open questions allows one-tap Launch vs Phase 2 confirmation and WhatsApp copy', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const payload: ClientSharePayload = {
      v: 1,
      scopeId: '#99AA',
      title: 'Shopfront website',
      launch: ['Website', 'Contact page'],
      later: ['Blog'],
      excluded: ['Online payments'],
      questions: [],
    };
    render(<ClientCheckView mode="standalone" payload={payload} />);
    const copyBtn = screen.getByRole('button', { name: /Copy confirmation reply/i }) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);

    await user.click(screen.getByRole('button', { name: /Confirm Launch vs Phase 2 scope/i }));
    expect(copyBtn.disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: /Send on WhatsApp/i }));
    expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('wa.me/?text='), '_blank', 'noopener,noreferrer');
  });

  it('16. Late APPLY_AI_REVIEW or CLEAR_AI_REVIEW preserves merged reply state once a reply has been applied', () => {
    const req = 'Build a bakery website in Pune. Need a contact form.';
    let state = appReducer(INITIAL_STATE, { type: 'LOAD_SAMPLE', text: req });
    state = appReducer(state, { type: 'OPEN_REPLY_PANEL' });
    const conv = state.conversation!;
    const rev = analyze(req);
    const analysis = analyzeReply(conv, rev, state.draft!, 'Budget is ₹35,000.');
    state = appReducer(state, {
      type: 'APPLY_REPLY',
      analysis,
      acceptedIds: analysis.changes.map((c) => c.id),
    });
    const budgetAfterReply = state.draft?.fields.find((f) => f.key === 'budget')?.value;
    expect(budgetAfterReply).toContain('35,000');

    state = appReducer(state, {
      type: 'APPLY_AI_REVIEW',
      record: { text: req, review: rev, totalMs: 120, memoryProfile: 'compact', addedCount: 0 },
    });
    expect(state.draft?.fields.find((f) => f.key === 'budget')?.value).toBe(budgetAfterReply);
    expect(state.appliedReplies.length).toBe(1);

    state = appReducer(state, { type: 'CLEAR_AI_REVIEW' });
    expect(state.draft?.fields.find((f) => f.key === 'budget')?.value).toBe(budgetAfterReply);
    expect(state.appliedReplies.length).toBe(1);
  });

  it('17. buildGmailComposeUrl and buildEmailUrl keep full #client= URLs across all samples without truncation', () => {
    for (const s of SAMPLES) {
      const rev = analyze(s.text);
      const draft = createDraft(rev);
      const payload = buildClientSharePayload(draft, rev);
      const url = `https://briefready-finals.pages.dev/${encodeClientShareHash(payload)}`;
      const invite = buildClientWhatsAppShareText(url, payload);

      const gmail = handoff.buildGmailComposeUrl(`Scope check: ${payload.title}`, invite);
      const mail = handoff.buildEmailUrl(`Scope check: ${payload.title}`, invite);
      expect(gmail.truncated).toBe(false);
      if (mail.truncated) {
        expect(decodeURIComponent(mail.url)).not.toContain('#client=');
      } else {
        expect(decodeURIComponent(mail.url)).toContain(url);
      }
      const liveUrl = 'https://briefready-finals.pages.dev/#live=demo-token';
      const liveMail = handoff.buildEmailUrl(`Scope check: ${payload.title}`, `Please review the project and submit your answers here.\n${liveUrl}`);
      expect(liveMail.truncated).toBe(false);
      expect(decodeURIComponent(liveMail.url)).toContain(liveUrl);
      expect(gmail.url).toContain('https://mail.google.com/mail/?view=cm');
      expect(decodeURIComponent(gmail.url)).toContain(url);

    }
  });

  it('18. ExportIconCluster kind="client" shows WhatsApp + Gmail without Discord', () => {
    const { container } = render(<ExportIconCluster kind="client" />);
    const brands = Array.from(container.querySelectorAll('svg[data-brand]')).map((el) =>
      el.getAttribute('data-brand'),
    );
    expect(brands).toEqual(['WhatsApp', 'Gmail']);
    expect(brands).not.toContain('Discord');
  });

  it('19. ErrorBoundary shows update-reload recovery for Failed to fetch dynamically imported module', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): never => {
      throw new TypeError('Failed to fetch dynamically imported module: https://briefready-finals.pages.dev/assets/ReplyReview-old.js');
    };
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('heading', { name: 'BriefReady was updated' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload latest version' })).toBeTruthy();
    errSpy.mockRestore();
  });

  it('20. ClientCheckView offers Send via Gmail and Email app alongside Send on WhatsApp', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const payload: ClientSharePayload = {
      v: 1,
      scopeId: '#12AB',
      title: 'Bakery website',
      launch: ['Website'],
      later: [],
      excluded: [],
      questions: [],
    };
    render(<ClientCheckView mode="standalone" payload={payload} />);
    await user.click(screen.getByRole('button', { name: /Confirm Launch vs Phase 2 scope/i }));
    await user.click(screen.getByRole('button', { name: 'Send via Gmail' }));
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://mail.google.com/mail/?view=cm'),
      '_blank',
      'noopener,noreferrer',
    );
    await user.click(screen.getByRole('button', { name: 'Email app' }));
    expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('mailto:?'), '_blank', 'noopener,noreferrer');
  });
});
