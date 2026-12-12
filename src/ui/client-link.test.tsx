// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, analyzeReply, createDraft, recordSentQuestions, SAMPLES } from '../engine';
import { clientOptions } from './changes';
import {
  buildClientReplyText,
  buildClientSharePayload,
  buildScopePushbackMessage,
  computeScopeId,
  decodeClientShareHash,
  encodeClientShareHash,
} from './clientLink';
import { ClientCheckView } from './ClientCheckView';
import { ChangesPage } from './ReviewSteps';

afterEach(() => {
  cleanup();
});

describe('Unified Round 3 Client Scope-Check Link & Scope Boundary Pushback', () => {
  it('encodes/decodes #client=... hashes with Unicode ₹ intact and rejects corrupt hashes safely', () => {
    const req = 'Need a bakery website in Pune. Budget ₹45,000. Phase 2: blog and loyalty program. No user login.';
    const review = analyze(req);
    const draft = createDraft(review);
    const payload = buildClientSharePayload(draft, review);

    expect(payload.scopeId).toMatch(/^#[0-9A-F]{4}$/);
    expect(payload.later.length).toBeGreaterThan(0);
    expect(payload.excluded.length).toBeGreaterThan(0);

    const hash = encodeClientShareHash(payload);
    expect(hash.startsWith('#client=')).toBe(true);

    const decoded = decodeClientShareHash(hash);
    expect(decoded).toEqual(payload);
    expect(decodeClientShareHash('')).toBeNull();
    expect(decodeClientShareHash('#client=not_valid_base64!!!')).toBeNull();
  });

  it('formats tapped client answers cleanly so real analyzeReply resolves every picked question', () => {
    const req = SAMPLES.find((s) => s.id === 'chat')!.text;
    const review = analyze(req);
    const initialDraft = createDraft(review);
    const recordedDraft = recordSentQuestions(initialDraft, (q) => clientOptions(q, initialDraft));
    const payload = buildClientSharePayload(recordedDraft, review);

    const answers: Record<string, string> = {};
    for (const q of payload.questions) {
      if (q.options[0]) answers[q.id] = q.options[0];
    }
    const replyText = buildClientReplyText(payload, answers);
    expect(replyText).toContain('1A');

    const analysis = analyzeReply({ request: req, replies: [] }, review, recordedDraft, replyText);
    expect(analysis.unmatched).toHaveLength(0);
    expect(analysis.changes.some((c) => c.kind === 'answers' || c.kind === 'resolves')).toBe(true);
  });

  it('ClientCheckView lets client tap answers and forwards merged reply in preview mode', async () => {
    const user = userEvent.setup();
    const req = SAMPLES.find((s) => s.id === 'chat')!.text;
    const review = analyze(req);
    const draft = createDraft(review);
    const payload = buildClientSharePayload(draft, review);
    const onUseReplyInApp = vi.fn();

    render(
      <ClientCheckView
        mode="preview"
        payload={payload}
        onUseReplyInApp={onUseReplyInApp}
      />,
    );

    expect(screen.getByText(new RegExp(`Scope ${payload.scopeId}`))).toBeTruthy();
    const firstOpt = screen.getAllByRole('button', { pressed: false }).find((btn) =>
      btn.classList.contains('client-check__opt'),
    )!;
    await user.click(firstOpt);
    expect(firstOpt.getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: /Review & merge reply in BriefReady/i }));
    expect(onUseReplyInApp).toHaveBeenCalledTimes(1);
    expect(onUseReplyInApp.mock.calls[0]![0]).toMatch(/^1A/m);
  });

  it('buildScopePushbackMessage summarizes Launch, Later, Not included and offers Option A vs B', () => {
    const req = 'Need a bakery website with menu and UPI payments. Budget ₹45,000. Phase 2: blog and loyalty program. No user login.';
    const review = analyze(req);
    const draft = createDraft(review);
    const scopeId = computeScopeId(draft, review);
    const msg = buildScopePushbackMessage(draft, review, scopeId, []);

    expect(msg).toContain(scopeId);
    expect(msg).toContain('Launch scope');
    expect(msg).toContain('Parked for Phase 2');
    expect(msg).toContain('Not included');
    expect(msg).toContain('A)');
    expect(msg).toContain('B)');
  });

  it('ChangesPage displays 3-column Launch/Later/Not included summary and pushback button', () => {
    const req = 'Need a bakery website with menu. Phase 2: blog and loyalty program. No user login.';
    const review = analyze(req);
    const draft = createDraft(review);

    render(<ChangesPage draft={draft} review={review} dispatch={vi.fn()} />);

    expect(screen.getByRole('heading', { name: /Launch, Later & Not Included/i })).toBeTruthy();
    expect(screen.getByText(/Later · Phase 2/i)).toBeTruthy();
    expect(screen.getByText(/Client asking for extra features mid-project\?/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy scope reminder/i })).toBeTruthy();
  });
});
