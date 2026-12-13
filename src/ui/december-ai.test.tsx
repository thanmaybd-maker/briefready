// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  warmup: vi.fn(),
  dispose: vi.fn(),
  cloud: vi.fn(),
  onProgress: vi.fn(),
}));

vi.mock('../ai/localClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/localClient')>()),
  localClient: () => mocks,
}));
vi.mock('../ai/cloud', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/cloud')>()),
  checkCloudReadiness: mocks.cloud,
}));
vi.mock('../ai/browserAi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/browserAi')>()),
  browserAiReady: async () => false,
}));

import { analyze, createDraft, editField, projectScope, saveReviewAnswer, scopeOf } from '../engine';
import { CANARY_REQUEST } from '../engine/policy';
import type { CloudAddition } from '../ai/cloud';
import { AiStatus } from './AiStatus';
import { BriefPanel } from './BriefPanel';
import { ChecklistPanel } from './ChecklistPanel';
import { CloudControl, IntelligentEdits } from './IntelligentEdits';
import { readCloudPreference, reduceAiEdits, saveCloudPreference, suggestEdits } from './aiEdits';
import { decidable, decideOpenPoints } from './decide';
import type { LiveReply } from './liveApi';
import { liveSnapshot } from './liveMerge';
import { cloudCount, localCount, needsCloudCheck, readinessProof } from './readinessProof';
import { appReducer, INITIAL_STATE } from './state';
import { READINESS_DELAY_MS, RETRY_MS, useReadiness, type Readiness } from './useReadiness';
import { explainDecisionChoice } from './whyChosen';

const warmLocal = {
  totalMs: 45,
  profile: 'warm' as const,
  checks: [
    { stage: 'router' as const, model: 'MiniLM', state: 'ready' as const, detail: 'ok', ms: 10 },
    { stage: 'nli' as const, model: 'DeBERTa', state: 'ready' as const, detail: 'ok', ms: 15 },
    { stage: 'qa' as const, model: 'RoBERTa', state: 'ready' as const, detail: 'ok', ms: 20 },
  ],
};

const compactUnloadedLocal = {
  totalMs: 60,
  profile: 'compact' as const,
  checks: [
    { stage: 'router' as const, model: 'MiniLM', state: 'ready' as const, detail: 'ok', ms: 12 },
    { stage: 'nli' as const, model: 'DeBERTa', state: 'ready' as const, detail: 'ok', ms: 18 },
    { stage: 'qa' as const, model: 'RoBERTa', state: 'verified-unloaded' as const, detail: 'released', ms: 30 },
  ],
};

const twoLocal = {
  totalMs: 30,
  profile: 'warm' as const,
  checks: [
    { stage: 'router' as const, model: 'MiniLM', state: 'ready' as const, detail: 'ok', ms: 10 },
    { stage: 'nli' as const, model: 'DeBERTa', state: 'ready' as const, detail: 'ok', ms: 10 },
    { stage: 'qa' as const, model: 'RoBERTa', state: 'failed' as const, detail: 'load error', ms: 10 },
  ],
};

const fiveRoutes = (failing: string[] = []) =>
  (['gemini', 'gemini-fallback', 'groq', 'cloudflare', 'openrouter'] as const).map((name) => ({
    name,
    state: failing.includes(name) ? ('error' as const) : ('ready' as const),
  }));

beforeEach(() => {
  mocks.warmup.mockReset();
  mocks.dispose.mockReset();
  mocks.cloud.mockReset();
  mocks.onProgress.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Checks 14-15: Readiness matrix, compact verified-unloaded, and 8th-fail/9th-recovery timers', () => {
  it('enforces the 4-row readiness matrix and compact <=4GB verified-unloaded rule (Q12)', () => {
    // Row 1a: 3/3 local + 4/5 cloud (5th route failed) -> green, stop loop, failed route visible
    const row1: Readiness = {
      local: { state: 'done', report: warmLocal },
      cloud: { state: 'done', retrying: false, result: { gateway: true, unverified: false, providers: fiveRoutes(['cloudflare']) } },
      chrome: true,
    };
    expect(readinessProof(row1)).toEqual({ localReady: 3, cloudReady: 4, ready: true });
    expect(needsCloudCheck(row1.cloud.result!)).toBe(false);
    render(<AiStatus readiness={row1} />);
    expect(screen.getByText('AI ready')).toBeTruthy();
    expect(screen.getByText('3/3 local · 4/5 cloud')).toBeTruthy();
    expect(screen.getByText('Cloudflare AI').closest('li')?.textContent).toContain('Unreachable');
    cleanup();

    // Row 1b: <=4GB compact phone where RoBERTa passed and released memory -> 3/3 green
    const compactPhone: Readiness = {
      local: { state: 'done', report: compactUnloadedLocal },
      cloud: { state: 'done', retrying: false, result: { gateway: true, unverified: false, providers: fiveRoutes(['openrouter']) } },
      chrome: false,
    };
    expect(localCount(compactUnloadedLocal)).toBe(3);
    expect(localCount({ ...compactUnloadedLocal, profile: 'warm' })).toBe(2);
    expect(readinessProof(compactPhone)).toEqual({ localReady: 3, cloudReady: 4, ready: true });
    render(<AiStatus readiness={compactPhone} />);
    expect(screen.getByText('AI ready')).toBeTruthy();
    expect(screen.getByText('Verified, released to save memory')).toBeTruthy();
    cleanup();

    // Row 2: 3/3 local + 3/5 cloud -> below target, cloud retries
    const row2: Readiness = {
      local: { state: 'done', report: warmLocal },
      cloud: { state: 'done', retrying: true, result: { gateway: true, unverified: false, providers: fiveRoutes(['cloudflare', 'openrouter']) } },
      chrome: true,
    };
    expect(readinessProof(row2)).toEqual({ localReady: 3, cloudReady: 3, ready: false });
    expect(needsCloudCheck(row2.cloud.result!)).toBe(true);
    render(<AiStatus readiness={row2} />);
    expect(screen.getByText('AI: check status')).toBeTruthy();
    expect(screen.getByText('3/3 local · 3/5 cloud')).toBeTruthy();
    cleanup();

    // Row 3: 2/3 local + 5/5 cloud -> below target (even though total=7), local retries
    const row3: Readiness = {
      local: { state: 'failed', report: twoLocal, retrying: true },
      cloud: { state: 'done', retrying: false, result: { gateway: true, unverified: false, providers: fiveRoutes() } },
      chrome: true,
    };
    expect(readinessProof(row3)).toEqual({ localReady: 2, cloudReady: 5, ready: false });
    render(<AiStatus readiness={row3} />);
    expect(screen.getByText('AI: check status')).toBeTruthy();
    expect(screen.getByText('2/3 local · 5/5 cloud')).toBeTruthy();
    cleanup();

    // Row 4: 3/3 local + no configured gateway -> local readiness only, no impossible retries
    const row4: Readiness = {
      local: { state: 'done', report: warmLocal },
      cloud: { state: 'done', retrying: false, result: { gateway: false, unverified: false, providers: [] } },
      chrome: false,
    };
    expect(readinessProof(row4)).toEqual({ localReady: 3, cloudReady: 0, ready: false });
    expect(needsCloudCheck(row4.cloud.result!)).toBe(false);
    render(<AiStatus readiness={row4} />);
    expect(screen.getByText('Local AI ready')).toBeTruthy();
    expect(screen.getByText('3/3 local · No cloud gateway')).toBeTruthy();
    expect(screen.getByText('Not set up for this site')).toBeTruthy();
    cleanup();

    // Backup keys / non-standard routes and Chrome AI never inflate cloudReady
    expect(cloudCount({
      gateway: true,
      unverified: false,
      providers: [
        ...fiveRoutes(['cloudflare', 'openrouter']),
        { name: 'gemini-backup', state: 'ready' },
        { name: 'chrome-ai', state: 'ready' },
      ],
    })).toBe(3);
  });

  it('continues 10s retries past attempt 6 (8th failure -> 9th recovery), single timer per failing system, synthetic canary only', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', class {});

    for (let i = 0; i < 8; i++) {
      mocks.warmup.mockResolvedValueOnce(twoLocal);
      mocks.cloud.mockResolvedValueOnce({
        gateway: true,
        unverified: false,
        providers: fiveRoutes(['cloudflare', 'openrouter']),
      });
    }
    mocks.warmup.mockResolvedValue(warmLocal);
    mocks.cloud.mockResolvedValue({
      gateway: true,
      unverified: false,
      providers: fiveRoutes(['openrouter']),
    });

    const { result } = renderHook(() => useReadiness());

    // Initial check (attempt 1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(READINESS_DELAY_MS + 10);
    });
    expect(mocks.warmup).toHaveBeenCalledTimes(1);
    expect(mocks.cloud).toHaveBeenCalledTimes(1);
    expect(mocks.warmup.mock.calls[0]?.[0]?.request).toBe(CANARY_REQUEST);

    // Failures 2 through 8 every 10s (past the old 6-attempt cap), strictly 1 call per timer tick
    for (let attempt = 2; attempt <= 8; attempt++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RETRY_MS);
      });
      expect(mocks.warmup).toHaveBeenCalledTimes(attempt);
      expect(mocks.cloud).toHaveBeenCalledTimes(attempt);
      expect(result.current.local.state).toBe('failed');
      expect(result.current.local.retrying).toBe(true);
      expect(result.current.cloud.retrying).toBe(true);
    }

    // Attempt 9 recovers both local (3/3) and cloud (4/5) and stops retrying
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    });
    expect(mocks.warmup).toHaveBeenCalledTimes(9);
    expect(mocks.cloud).toHaveBeenCalledTimes(9);
    expect(result.current.local.state).toBe('done');
    expect(result.current.local.retrying).toBe(false);
    expect(result.current.cloud.retrying).toBe(false);
    expect(readinessProof(result.current)).toEqual({ localReady: 3, cloudReady: 4, ready: true });

    // No further polling once green
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
    });
    expect(mocks.warmup).toHaveBeenCalledTimes(9);
    expect(mocks.cloud).toHaveBeenCalledTimes(9);
  });
});

describe('Check 16: Default cloud refinement ON, Q11 local defaults for restored drafts & replies, rules fallback', () => {
  it('defaults cloud refinement ON, renders "Cloud refinement on" + "What gets shared", keeps restored drafts & replies local', async () => {
    expect(readCloudPreference()).toBe(true);
    expect(INITIAL_STATE.cloudAllowed).toBe(true);

    const request = 'Build a modern website quickly.';
    const reviewed = appReducer(
      appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: request }),
      { type: 'REVIEW_REQUEST' },
    );
    expect(reviewed.cloudAllowed).toBe(true);

    render(<CloudControl enabled={reviewed.cloudAllowed} onChange={saveCloudPreference} />);
    expect(screen.getByLabelText('Cloud refinement')).toHaveProperty('checked', true);
    expect(screen.getByText('Cloud refinement on')).toBeTruthy();
    expect(screen.getByText('What gets shared')).toBeTruthy();
    cleanup();

    // Restored drafts stay local (Q11)
    const restored = appReducer(reviewed, {
      type: 'RESTORE_SESSION',
      session: {
        v: 1,
        request,
        draft: reviewed.draft!,
        conversation: { request, replies: [] },
        savedAt: new Date().toISOString(),
        findingChanges: [],
      },
    });
    expect(restored.cloudAllowed).toBe(false);

    // Incoming live reply stays local (Q11)
    const snap = liveSnapshot(reviewed.draft!, analyze(request));
    const q = snap.payload.questions[0]!;
    const reply: LiveReply = {
      id: 'r-q11',
      seq: 1,
      version: 1,
      answers: [{ questionId: q.id, kind: 'text', text: '25 March' }],
    };
    const afterLive = appReducer(reviewed, { type: 'LIVE_REPLY', project: reviewed.projectId, reply, snapshot: snap });
    expect(afterLive.cloudAllowed).toBe(false);

    // Rules fallback works when both cloud and local fail
    const openQs = decidable(reviewed.draft!.questions);
    const rulesOnly = await decideOpenPoints(analyze(request), openQs, {
      cloud: true,
      batch: async () => { throw new Error('gateway down'); },
      local: async () => null,
      browser: async () => null,
    });
    expect(rulesOnly).toHaveLength(openQs.length);
    expect(rulesOnly.every((item) => item.source === 'Rules')).toBe(true);
  });
});

describe('Check 17: Honest Why chosen attribution (6 manual + AI local/cloud fallback + manual edit)', () => {
  it('explains 6 manual/rules/client cases and AI cases accurately without crediting unused models', () => {
    const req = 'Build a website for our studio. Launch on 19 March. No blog.';
    const review = analyze(req);
    const draft = createDraft(review);

    // 1. Rules verbatim confirmation (never credits MiniLM/DeBERTa/RoBERTa when readiness is merely green)
    const deliv = draft.fields.find((f) => f.key === 'deliverable')!;
    const why1 = explainDecisionChoice('deliverable', deliv, review);
    expect(why1).toContain('website');
    expect(why1).toMatch(/chars \d+–\d+/);
    expect(why1).not.toContain('MiniLM');
    expect(why1).not.toContain('DeBERTa-v3');
    expect(why1).not.toContain('RoBERTa-SQuAD2');

    // 2. Owner answered directly in guided review ("Your answer")
    const answered = saveReviewAnswer(draft, 'budget', '₹25,000 fixed', 'q-budget', 'person');
    const why2 = explainDecisionChoice('budget', answered.fields.find((f) => f.key === 'budget')!, review);
    expect(why2).toContain('Your answer');
    expect(why2).not.toContain('MiniLM');

    // 3. Owner manual field edit ("Your answer")
    const edited = editField(draft, 'pages', 'Home, About, Services, Contact');
    const why3 = explainDecisionChoice('pages', edited.fields.find((f) => f.key === 'pages')!, review);
    expect(why3).toContain('Your answer');

    // 4. Owner custom wording ("Your answer")
    const custom = {
      ...draft,
      fields: draft.fields.map((f) => (f.key === 'hosting' ? { ...f, value: 'Cloudflare Pages', customWording: 'Cloudflare Pages' } : f)),
    };
    const why4 = explainDecisionChoice('hosting', custom.fields.find((f) => f.key === 'hosting')!, review);
    expect(why4).toContain('Your answer');

    // 5. From client reply
    const clientReplied = {
      ...draft,
      fields: draft.fields.map((f) =>
        f.key === 'acceptance'
          ? { ...f, value: 'Priya', answeredInReview: true, reviewAnswer: 'Priya', clientAnswer: { value: 'Priya', quote: 'Priya signs off' } }
          : f,
      ),
    };
    const why5 = explainDecisionChoice('acceptance', clientReplied.fields.find((f) => f.key === 'acceptance')!, review);
    expect(why5).toContain('From client reply');
    expect(why5).toContain('Priya signs off');

    // 6. Later manual edit replacing an AI decision clears AI attribution
    const aiPicked = saveReviewAnswer(draft, 'hosting', 'Vercel or Netlify', 'q-hosting', 'ai', 'gemini-fallback');
    const manuallyOverridden = editField(aiPicked, 'hosting', 'Client owns AWS account');
    const why6 = explainDecisionChoice('hosting', manuallyOverridden.fields.find((f) => f.key === 'hosting')!, review);
    expect(why6).toContain('Your answer');
    expect(why6).not.toContain('gemini-fallback');

    // 7. AI case A: Cloud fallback route distinction (gemini vs gemini-fallback vs groq/cloudflare/openrouter)
    const fallbackWhy = explainDecisionChoice('hosting', aiPicked.fields.find((f) => f.key === 'hosting')!, review);
    expect(fallbackWhy).toContain('gemini-fallback');
    expect(fallbackWhy).toContain('Gemini, second model');

    const primaryPicked = saveReviewAnswer(draft, 'hosting', 'Managed Vercel hosting', 'q-hosting', 'ai', 'gemini');
    const primaryWhy = explainDecisionChoice('hosting', primaryPicked.fields.find((f) => f.key === 'hosting')!, review);
    expect(primaryWhy).toContain('Gemini (gemini)');
    expect(primaryWhy).not.toContain('gemini-fallback');

    const cfPicked = saveReviewAnswer(draft, 'hosting', 'Cloudflare Pages', 'q-hosting', 'ai', 'cloudflare');
    expect(explainDecisionChoice('hosting', cfPicked.fields.find((f) => f.key === 'hosting')!, review)).toContain('cloudflare');

    // 8. AI case B: Local 2-model pick vs generic On-device AI without model list
    const twoModelPicked = saveReviewAnswer(draft, 'platform', 'Static HTML/CSS/JS', 'q-platform', 'ai', 'On-device AI (MiniLM, DeBERTa-v3)');
    const twoModelWhy = explainDecisionChoice('platform', twoModelPicked.fields.find((f) => f.key === 'platform')!, review);
    expect(twoModelWhy).toContain('MiniLM, DeBERTa-v3');
    expect(twoModelWhy).not.toContain('RoBERTa');

    const bareLocalPicked = saveReviewAnswer(draft, 'platform', 'Static HTML/CSS/JS', 'q-platform', 'ai', 'On-device AI');
    const bareLocalWhy = explainDecisionChoice('platform', bareLocalPicked.fields.find((f) => f.key === 'platform')!, review);
    expect(bareLocalWhy).not.toContain('MiniLM');
    expect(bareLocalWhy).not.toContain('DeBERTa-v3');
    expect(bareLocalWhy).not.toContain('RoBERTa-SQuAD2');
  });
});

describe('Checks 18-20: IntelligentEdits in Brief/Checklist/Also spotted, deposit question, multi-select apply, Undo, and mid-preview staleness', () => {
  const goldenRequest = [
    'Build a website for our studio.',
    'Budget is ₹25K and launch on 19 March.',
    'Needs 4 pages: Home, About, Services, Contact.',
    'HubSpot integration after launch.',
    'Deposit required before kickoff.',
    'No blog.',
  ].join(' ');

  function setupGoldenWithHubspotInLaunch() {
    let state = appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: goldenRequest });
    state = appReducer(state, { type: 'REVIEW_REQUEST' });
    const review = analyze(goldenRequest);
    const hubspot = state.draft!.checklist.find((c) => /hubspot/i.test(c.text))!;
    expect(scopeOf(hubspot)).toBe('later');
    // Deliberately move HubSpot into Launch in the working draft
    state = appReducer(state, { type: 'MOVE_CHECKLIST_PHASE', id: hubspot.id, to: 'launch' });
    return { state, review, hubspotId: hubspot.id };
  }

  it('rejects invented percentages on deposit clauses, duplicates, and exclusion contradictions', () => {
    const { state, review } = setupGoldenWithHubspotInLaunch();
    const badCloud: CloudAddition[] = [
      { quote: 'Deposit required before kickoff', decision: 'budget', item: '50% deposit required before kickoff', provider: 'Gemini' },
      { quote: 'No blog', decision: 'features', item: 'Blog section', provider: 'Gemini' },
      { quote: 'Needs 4 pages', decision: 'pages', item: '4 pages', provider: 'Gemini' },
    ];
    const items = suggestEdits(review, state.draft!, badCloud);
    const depositQ = items.find((i) => i.id === 'ask:deposit');
    expect(depositQ).toBeTruthy();
    expect(depositQ!.proposed).not.toMatch(/\d+\s*%/);
    expect(depositQ!.quote).toContain('Deposit required before kickoff');
    expect(items.some((i) => /50%/i.test(i.proposed))).toBe(false);
    expect(items.some((i) => /\bblog\b/i.test(i.proposed))).toBe(false);
    expect(items.some((i) => i.id.startsWith('extra:pages'))).toBe(false);
  });

  it('previews in Brief, Checklist, and Also spotted; applies HubSpot move + deposit question leaving deliverable untouched; grouped Undo keeps later edits; flags stale mid-preview reply', () => {
    const { state: initial, review, hubspotId } = setupGoldenWithHubspotInLaunch();

    // Renders in Brief, Checklist, and Also spotted with current, proposed, reason, quote, affects
    for (const area of ['brief', 'checklist', 'spotted'] as const) {
      render(<IntelligentEdits area={area} review={review} draft={initial.draft!} dispatch={() => {}} />);
      if (area !== 'spotted') fireEvent.click(screen.getByRole('button', { name: /Edit with AI/i }));
      expect(screen.getByText('HubSpot · Launch')).toBeTruthy();
      expect(screen.getAllByText('HubSpot · Later').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('HubSpot integration after launch')).toBeTruthy();
      expect(screen.getByText('The client places this work after launch.')).toBeTruthy();
      expect(screen.getByText('Brief, Checklist, Client questions')).toBeTruthy();
      expect(screen.getByText('Deposit amount missing')).toBeTruthy();
      expect(screen.getAllByText('What amount or percentage is due as a deposit?').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('The payment terms mention a deposit without an amount. Ask before quoting.')).toBeTruthy();
      expect(screen.getByText('Payment terms, Client questions')).toBeTruthy();
      expect(screen.getAllByText('Build a website').length).toBeGreaterThanOrEqual(1);
      cleanup();
    }

    // Interactive harness for Brief + Checklist + IntelligentEdits wired to appReducer
    const dispatches: Parameters<typeof appReducer>[1][] = [];
    let current = initial;
    const renderPanels = () => {
      cleanup();
      return render(
        <div>
          <IntelligentEdits
            area="spotted"
            review={review}
            draft={current.draft!}
            edits={current.aiEdits}
            dispatch={(action) => {
              dispatches.push(action);
              current = appReducer(current, action);
            }}
          />
          <BriefPanel
            draft={current.draft!}
            review={review}
            onEditField={(key, value) => { current = appReducer(current, { type: 'EDIT_FIELD', key, value }); }}
            onResetField={(key) => { current = appReducer(current, { type: 'RESET_FIELD', key }); }}
          />
          <ChecklistPanel
            draft={current.draft!}
            review={review}
            onToggleChecklist={(id) => { current = appReducer(current, { type: 'TOGGLE_CHECKLIST', id }); }}
            onEditChecklist={(id, text) => { current = appReducer(current, { type: 'EDIT_CHECKLIST', id, text }); }}
            onAddChecklist={(text) => { current = appReducer(current, { type: 'ADD_CHECKLIST', text }); }}
            onRemoveChecklist={(id) => { current = appReducer(current, { type: 'REMOVE_CHECKLIST', id }); }}
          />
        </div>,
      );
    };

    const view = renderPanels();
    const delivBefore = current.draft!.fields.find((f) => f.key === 'deliverable')!.value;

    // Select HubSpot move to Later + missing deposit question; leave deliverable rewrite unchecked
    const moveCheck = screen.getByLabelText(/Select .*HubSpot.*Later/i);
    const depositCheck = screen.getByLabelText('Select What amount or percentage is due as a deposit?');
    const rewriteCheck = screen.getByLabelText('Select Build a website');
    fireEvent.click(moveCheck);
    fireEvent.click(depositCheck);
    expect((rewriteCheck as HTMLInputElement).checked).toBe(false);

    // Apply selected once
    fireEvent.click(screen.getByRole('button', { name: 'Apply selected' }));

    // Re-render with updated state
    view.rerender(
      <div>
        <IntelligentEdits area="spotted" review={review} draft={current.draft!} edits={current.aiEdits} dispatch={(a) => { current = appReducer(current, a); }} />
        <BriefPanel draft={current.draft!} review={review} onEditField={(key, value) => { current = appReducer(current, { type: 'EDIT_FIELD', key, value }); }} onResetField={() => {}} />
        <ChecklistPanel draft={current.draft!} review={review} onToggleChecklist={() => {}} onEditChecklist={() => {}} onAddChecklist={() => {}} onRemoveChecklist={() => {}} />
      </div>,
    );

    // Brief and Checklist agree: HubSpot moved to Later; deposit question added without invented %; deliverable unchanged
    expect(scopeOf(current.draft!.checklist.find((c) => c.id === hubspotId)!)).toBe('later');
    expect(projectScope(current.draft!, review).launch.some((c) => c.id === hubspotId)).toBe(false);
    expect(current.draft!.questions.some((q) => q.text === 'What amount or percentage is due as a deposit?')).toBe(true);
    expect(current.draft!.fields.find((f) => f.key === 'deliverable')!.value).toBe(delivBefore);
    expect(within(document.getElementById('later-group')!).getByDisplayValue(/HubSpot/i)).toBeTruthy();

    // Make a later unrelated edit (budget wording) and then Undo selected edits
    current = appReducer(current, { type: 'EDIT_FIELD', key: 'budget', value: '₹25,000 fixed' });
    fireEvent.click(screen.getByRole('button', { name: 'Undo selected edits' }));

    expect(scopeOf(current.draft!.checklist.find((c) => c.id === hubspotId)!)).toBe('launch');
    expect(current.draft!.questions.some((q) => q.text === 'What amount or percentage is due as a deposit?')).toBe(false);
    expect(current.draft!.fields.find((f) => f.key === 'budget')!.value).toBe('₹25,000 fixed');

    // Dismiss hides suggestion without editing draft
    cleanup();
    const preDismiss = initial;
    render(<IntelligentEdits area="spotted" review={review} draft={preDismiss.draft!} dispatch={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Not needed\s*What amount or percentage is due as a deposit\?/i }));
    expect(screen.queryAllByText('What amount or percentage is due as a deposit?')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Show dismissed' }));
    expect(screen.getAllByText('What amount or percentage is due as a deposit?').length).toBeGreaterThanOrEqual(1);

    // Mid-preview client reply changes target -> flags stale suggestion, disables Apply selected, preserves reply
    cleanup();
    let midState = initial;
    const midView = render(
      <IntelligentEdits
        area="spotted"
        review={review}
        draft={midState.draft!}
        edits={midState.aiEdits}
        dispatch={(action) => { midState = appReducer(midState, action); }}
      />,
    );
    const staleSelect = suggestEdits(review, midState.draft!).filter((s) => s.id === 'ask:deposit');
    fireEvent.click(screen.getByLabelText('Select What amount or percentage is due as a deposit?'));

    // Client reply arrives changing budget (target of ask:deposit)
    const snap = liveSnapshot(midState.draft!, review);
    const budgetQ = snap.payload.questions.find((q) => q.decision === 'budget') ?? snap.payload.questions[0]!;
    const reply: LiveReply = {
      id: 'r-mid-preview',
      seq: 1,
      version: 1,
      answers: [{ questionId: budgetQ.id, kind: 'text', text: '₹25,000 with 20% deposit' }],
    };
    midState = appReducer(midState, { type: 'LIVE_REPLY', project: midState.projectId, reply, snapshot: snap });

    midView.rerender(
      <IntelligentEdits
        area="spotted"
        review={review}
        draft={midState.draft!}
        edits={midState.aiEdits}
        dispatch={(action) => { midState = appReducer(midState, action); }}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('The draft changed');
    expect(screen.getByRole('button', { name: 'Apply selected' })).toHaveProperty('disabled', true);
    expect(midState.draft!.liveHistory?.some((h) => h.answer === '₹25,000 with 20% deposit')).toBe(true);

    // Even direct reducer dispatch with stale suggestion refuses to apply and preserves client reply
    const blocked = reduceAiEdits(midState, { type: 'APPLY_AI_EDITS', selected: staleSelect }, review);
    expect(blocked.aiEdits?.message).toContain('draft changed');
    expect(blocked.draft!.questions.some((q) => q.text === 'What amount or percentage is due as a deposit?')).toBe(false);
  });
});
