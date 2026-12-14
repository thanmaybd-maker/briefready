// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { analyze, briefMarkdown, createDraft } from '../engine';
import { resetCloudPreferenceMemory, reduceAiEdits, suggestEdits } from './aiEdits';
import { BriefPanel } from './BriefPanel';
import { fieldPresets, localSuggestions } from './guide';
import { GuidedReview } from './GuidedReview';
import { liveSnapshot } from './liveMerge';
import { LiveInbox } from './LiveInbox';
import { appReducer, INITIAL_STATE, type AppState } from './state';
import { explainDecisionChoice } from './whyChosen';
import type { LiveReply } from './liveApi';

const INPUT_A = 'Build a website for my bakery. Budget is ₹25,000. Actually, make that ₹40,000.';
const INPUT_A_ALT = 'Build a website for my bakery. Budget is ₹25,000. Actually, make the budget ₹40,000.';
const INPUT_B =
  'Hi, we need a website for Clay Room, a pottery studio in Pune. We need Home, Classes, Gallery and Contact pages. Visitors should book a wheel for two hours and pay a deposit. Use Razorpay. No online store. We will supply photos and copy. Budget ₹25,000. Launch by 19 March 2027. Priya signs off. Two rounds of revisions are included.';
const INPUT_C =
  'We need a WordPress website for a wedding photographer. Show a gallery of 70 photos and a contact form. No e-commerce. We already have the domain and hosting. We can pay 50% upfront and 50% on delivery. The total fee is ₹50,000. Include two rounds of revisions.';
const INPUT_D1 = 'Build a booking app for Android. No iOS app.';
const INPUT_D2 = 'Build a booking app for Android. No iOS support is needed.';
const INPUT_E = 'Build a website for a yoga instructor.';

describe('Browser Walkthrough 10-Finding Regression Suite (14 Dec 2026)', () => {
  afterEach(() => {
    cleanup();
    resetCloudPreferenceMemory();
  });

  it('Finding 01: budget correction ("Actually, make that ₹40,000." / "make the budget ₹40,000") supersedes ₹25,000 cleanly', () => {
    for (const req of [INPUT_A, INPUT_A_ALT]) {
      const review = analyze(req);
      const draft = createDraft(review);
      expect(draft.fields.find((f) => f.key === 'budget')?.value).toBe('₹40,000');
      expect(review.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
      expect(review.findings.some((f) => f.decision === 'features' && f.kind === 'review')).toBe(false);
      const md = briefMarkdown(draft, review);
      expect(md).toContain('₹40,000');
      // Structured Brief section must confirm ₹40,000 and must NOT retain ₹25,000.
      const structuredBrief = md.split('## Brief')[1] ?? '';
      expect(structuredBrief).toContain('₹40,000');
      expect(structuredBrief).not.toContain('₹25,000');
    }

    // Uncertain budget change keeps budget open and quotes both figures
    const uncertainReq = 'Build a website for my bakery. Budget is ₹25,000. Actually, could it be ₹40,000?';
    const uncertainRev = analyze(uncertainReq);
    const uncertainDraft = createDraft(uncertainRev);
    expect(uncertainDraft.fields.find((f) => f.key === 'budget')?.value).toBeNull();
    expect(uncertainRev.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(true);
  });

  it('Finding 02: visitor booking deposit stays in Core features, never suggested as a project Budget fee term', () => {
    const review = analyze(INPUT_B);
    const draft = createDraft(review);
    const edits = suggestEdits(review, draft);

    expect(edits.find((e) => e.id === 'payment:terms')).toBeUndefined();
    expect(edits.find((e) => e.id === 'ask:deposit')).toBeUndefined();
    expect(draft.fields.find((f) => f.key === 'budget')?.value).toBe('₹25,000');
    const features = draft.fields.find((f) => f.key === 'features')?.value ?? '';
    expect(features).toContain('Visitors can book a wheel for two hours');
    expect(features).toContain('Visitors can pay a deposit');
  });

  it('Finding 03: payment schedule ("50% upfront and 50% on delivery") surfaces in Also spotted and exports under Budget', () => {
    const review = analyze(INPUT_C);
    const draft = createDraft(review);
    const edits = suggestEdits(review, draft);

    expect(edits.find((e) => e.id === 'ask:deposit')).toBeUndefined();
    const payTerm = edits.find((e) => e.id === 'payment:terms');
    expect(payTerm).toBeDefined();
    expect(payTerm!.proposed).toBe('We can pay 50% upfront and 50% on delivery.');

    const base: AppState = {
      ...INITIAL_STATE,
      composerText: INPUT_C,
      reviewed: { text: INPUT_C, findingChanges: [] },
      draft,
      reviewSeq: 1,
    };
    const next = reduceAiEdits(base, { type: 'APPLY_AI_EDITS', selected: [payTerm!], seq: 1 }, review);
    expect(next.draft!.fields.find((f) => f.key === 'budget')?.value).toContain('₹50,000');
    expect(next.draft!.fields.find((f) => f.key === 'budget')?.value).toContain('We can pay 50% upfront and 50% on delivery.');
    expect(briefMarkdown(next.draft!, review)).toContain('We can pay 50% upfront and 50% on delivery.');
  });

  it('Finding 04: revision limit goes to Acceptance & sign-off in B and C, never Core features, and asks only what is missing', () => {
    const revB = analyze(INPUT_B);
    const draftB = createDraft(revB);
    const accB = draftB.fields.find((f) => f.key === 'acceptance')?.value ?? '';
    expect(accB).toContain('Priya signs off');
    expect(accB).toContain('Two rounds of revisions are included');
    expect(draftB.questions.some((q) => q.decision === 'acceptance')).toBe(false);

    const revC = analyze(INPUT_C);
    const draftC = createDraft(revC);
    expect(draftC.fields.find((f) => f.key === 'acceptance')?.value).toContain('Include two rounds of revisions');
    expect(draftC.fields.find((f) => f.key === 'features')?.value ?? '').not.toMatch(/revision/i);
    expect(draftC.checklist.some((c) => /revision/i.test(c.text))).toBe(false);
    const accQ = draftC.questions.find((q) => q.decision === 'acceptance');
    expect(accQ).toBeDefined();
    expect(accQ!.text).not.toMatch(/how many rounds/i);
    expect(accQ!.text).toMatch(/who signs it off/i);
  });

  it('Finding 05 & Finding 09: Undo on Budget syncs liveHistory to undone, client replies show From client reply (not Your answer), and edits preserve client quote', () => {
    const baseRev = analyze(INPUT_E);
    const baseDraft = createDraft(baseRev);
    const snap = liveSnapshot(baseDraft, baseRev);
    const deadlineQ = snap.payload.questions.find((q) => q.decision === 'deadline')!;
    const budgetQ = snap.payload.questions.find((q) => q.decision === 'budget')!;
    const platformQ = snap.payload.questions.find((q) => q.decision === 'platform')!;

    let state: AppState = {
      ...INITIAL_STATE,
      composerText: INPUT_E,
      reviewed: { text: INPUT_E, findingChanges: [] },
      draft: baseDraft,
      reviewSeq: 1,
    };
    const reply: LiveReply = {
      id: 'reply-e-1',
      seq: 1,
      version: 1,
      answers: [
        { questionId: deadlineQ.id, kind: 'text', text: '19 March 2027' },
        { questionId: budgetQ.id, kind: 'text', text: '₹35,000' },
        { questionId: platformQ.id, kind: 'text', text: 'WordPress' },
      ],
    };
    state = appReducer(state, { type: 'LIVE_REPLY', project: state.projectId, snapshot: snap, reply });
    expect(state.draft!.liveHistory?.filter((h) => h.status === 'applied')).toHaveLength(3);

    // Render GuidedReview: Budget/Deadline/Platform show "From client reply" and NOT "Your answer"
    const guidedView = render(
      <GuidedReview
        view="review"
        review={baseRev}
        draft={state.draft!}
        reviewSeq={1}
        replyChangedDecisions={state.replyChangedDecisions}
        guide={null}
        localAi={{ phase: 'unavailable', progress: null, settledFor: null }}
        settled
        dispatch={() => {}}
        onPrintScope={() => {}}
        onPreviewClientReply={() => {}}
        onFinishReview={() => {}}
        onEditRequest={() => {}}
      />,
    );
    expect(screen.getAllByText('From client reply')).toHaveLength(3);
    expect(screen.queryByText('Your answer')).toBeNull();
    guidedView.unmount();

    // Render BriefPanel: shows "From client reply" tags and preserves quote in explainDecisionChoice after owner edit
    const editedState = appReducer(state, { type: 'EDIT_FIELD', key: 'budget', value: '₹38,000' });
    const editedBudget = editedState.draft!.fields.find((f) => f.key === 'budget')!;
    expect(editedBudget.clientAnswer?.quote).toBe('₹35,000');
    expect(explainDecisionChoice('budget', editedBudget, baseRev)).toContain('₹35,000');
    expect(explainDecisionChoice('budget', editedBudget, baseRev)).toMatch(/^Your answer:/);

    const briefView = render(
      <BriefPanel
        review={baseRev}
        draft={state.draft!}
        replyChangedDecisions={state.replyChangedDecisions}
        focusFieldDecision={null}
        onEditField={() => {}}
        onAddCustomWording={() => {}}
        onResetField={() => {}}
        onUndoDecision={() => {}}
      />,
    );
    expect(within(briefView.container).getAllByText('From client reply')).toHaveLength(3);
    briefView.unmount();

    // Finding 05: Owner UNDO_DECISION on Budget row updates liveHistory to undone & keeps date + WordPress applied
    const afterUndo = appReducer(state, { type: 'UNDO_DECISION', key: 'budget' });
    expect(afterUndo.draft!.fields.find((f) => f.key === 'budget')?.value).toBeNull();
    expect(afterUndo.draft!.fields.find((f) => f.key === 'deadline')?.value).toBe('19 March 2027');
    expect(afterUndo.draft!.fields.find((f) => f.key === 'platform')?.value).toBe('WordPress');
    const hist = afterUndo.draft!.liveHistory ?? [];
    expect(hist.filter((h) => h.status === 'applied')).toHaveLength(2);
    expect(hist.find((h) => h.decision === 'budget')?.status).toBe('undone');

    // Render LiveInbox and confirm UI reads "2 applied" and has only 2 "Undo answer" buttons
    render(<LiveInbox draft={afterUndo.draft!} dispatch={(a) => appReducer(afterUndo, a)} />);
    fireEvent.click(screen.getByText(/Client replies/i));
    expect(screen.getAllByText(/2 applied/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Undo answer' })).toHaveLength(2);
  });

  it('Finding 06: "No iOS app" and "No iOS support is needed" both keep Android Mobile app in scope and exclude iOS only', () => {
    for (const req of [INPUT_D1, INPUT_D2]) {
      const rev = analyze(req);
      const d = createDraft(rev);
      expect(d.fields.find((f) => f.key === 'deliverable')?.value).toBe('Mobile app');
      expect(d.fields.find((f) => f.key === 'platform')?.value).toBe('Android');
      expect(d.fields.find((f) => f.key === 'exclusions')?.value).toMatch(/iOS/i);
      expect(rev.findings.some((f) => f.kind === 'conflict')).toBe(false);
    }

    // Same-OS contradiction still raises a conflict
    const conflictRev = analyze('Build a booking app for iOS. No iOS app.');
    expect(conflictRev.findings.some((f) => f.kind === 'conflict')).toBe(true);
  });

  it('Finding 07: business description apposition ("Pottery studio in Pune") stays context while explicit location map is kept', () => {
    const revB = analyze(INPUT_B);
    const dB = createDraft(revB);
    expect(dB.fields.find((f) => f.key === 'features')?.value ?? '').not.toMatch(/pottery studio in pune/i);
    expect(dB.checklist.some((c) => /pottery studio in pune/i.test(c.text))).toBe(false);

    const mapReq = 'Hi, we need a website for Clay Room, a pottery studio in Pune, with a location map and contact form.';
    const revMap = analyze(mapReq);
    const dMap = createDraft(revMap);
    expect(dMap.fields.find((f) => f.key === 'features')?.value ?? '').toMatch(/map/i);
  });

  it('Finding 08: responsive design ("works well on phones and desktops") is never offered as a Platform choice', () => {
    const rev = analyze(INPUT_B);
    const q = rev.questions.find((x) => x.decision === 'platform')?.text ?? '';
    const sug = localSuggestions('platform', INPUT_B, q);
    const pre = fieldPresets('platform', INPUT_B, '');
    expect(sug.join(' ')).not.toMatch(/works well on phones and desktops/i);
    expect(pre.join(' ')).not.toMatch(/works well on phones and desktops/i);
    expect(sug.some((s) => /WordPress or Webflow|Recommend the platform/i.test(s))).toBe(true);
  });

  it('Finding 10: mobile layout CSS places Your brief title (order: 1) before Also spotted (order: 5)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const mobileBlock = css.slice(css.indexOf('@media (max-width: 47.5rem)'));
    expect(mobileBlock).toContain('.brief-page__title-group { order: 1;');
    expect(mobileBlock).toContain('.brief-page > .intelligent-edits { order: 5;');
  });
});
