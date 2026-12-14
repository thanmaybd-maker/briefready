// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyze,
  createDraft,
  editField,
  reviewPackMarkdown,
} from '../engine';
import type { StoredSession } from '../utils/storage';
import { App } from './App';
import { agreementKey, canConfirmWording } from './reviewCompletion';
import { MAX_SAVED_BRIEFS, SAVED_BRIEFS_KEY, upsertSavedBrief } from './savedBriefs';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k);
    },
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

function makeSession(request: string, projectId = 'proj-1', savedAt = '2026-12-14T10:00:00.000Z'): StoredSession {
  const review = analyze(request);
  const draft = createDraft(review);
  return {
    v: 1,
    projectId,
    savedAt,
    request,
    draft,
    findingChanges: [],
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('Rigorous QA Engine Fixes (R01, R02, R07-R11) & Negative Controls', () => {
  it('R01: excludes "cannot pay online" from launch while confirming "can pay online"', () => {
    const revNeg = analyze(
      'Build an online store with a catalogue. Customers can browse products but cannot pay online. They will pay at pickup.',
    );
    const mdNeg = reviewPackMarkdown(createDraft(revNeg), revNeg);
    expect(mdNeg).not.toContain('[ ] Online payments');
    expect(mdNeg).toMatch(/Out of scope:.*Online payments/i);

    // Opposite control
    const revPos = analyze('Build an online store. Customers can pay online with Razorpay.');
    const mdPos = reviewPackMarkdown(createDraft(revPos), revPos);
    expect(mdPos).toContain('[ ] Online payments');
    expect(mdPos).not.toMatch(/Out of scope:.*Online payments/i);
  });

  it('R02a/b: distinguishes missing client asset/hosting from Out of scope, while true exclusions still exclude', () => {
    const logoReq = analyze('I need a new portfolio site. We have no logo. Please design a logo for us.');
    const logoMd = reviewPackMarkdown(createDraft(logoReq), logoReq);
    expect(logoMd).toContain('[ ] Logo design');
    expect(logoMd).not.toMatch(/Out of scope:.*Logo/i);

    const logoExcl = analyze('Build a portfolio site. Do not design a logo.');
    expect(reviewPackMarkdown(createDraft(logoExcl), logoExcl)).toMatch(/Out of scope:.*Logo/i);

    const hostReq = analyze('Build a website. I have a domain but no hosting. You will set up hosting.');
    const hostMd = reviewPackMarkdown(createDraft(hostReq), hostReq);
    expect(hostMd).toContain('Hosting and domain:');
    expect(hostMd).not.toMatch(/Out of scope:.*Hosting/i);

    const hostExcl = analyze('Build a website. Hosting is outside this project.');
    expect(reviewPackMarkdown(createDraft(hostExcl), hostExcl)).toMatch(/Out of scope:.*Hosting/i);
  });

  it('R07: treats between/from/hyphenated budget ranges as a single range finding, while contradictory quotes conflict', () => {
    for (const phrase of [
      'Need a website. Our budget is between ₹30,000 and ₹40,000.',
      'Need a website. Our budget is from ₹30,000 to ₹40,000.',
      'Need a website. Our budget is ₹30,000–₹40,000.',
    ]) {
      const rev = analyze(phrase);
      const conflicts = rev.findings.filter((f) => f.decision === 'budget' && !f.dismissed && f.kind === 'conflict');
      const money = rev.findings.filter((f) => f.decision === 'budget' && !f.dismissed && f.kind !== 'missing' && f.kind !== 'conflict');
      expect(conflicts).toHaveLength(0);
      expect(money).toHaveLength(1);
      expect(money[0]?.label).toBe('unclear');
      const md = reviewPackMarkdown(createDraft(rev), rev);
      expect(md).not.toMatch(/reconcile/i);
    }

    // Negative control: rival quotes remain conflict
    const rival = analyze('Need a website. Budget ₹30,000. Wait, is it ₹50,000?');
    expect(rival.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(true);
  });

  it('R08a/b: reconciles matching milestones and exact tax totals, while flagging arithmetic mismatches', () => {
    const depOk = analyze('Build a website. Our budget is ₹60,000, payable as ₹20,000 on signing and ₹40,000 at launch.');
    expect(depOk.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
    const depMd = reviewPackMarkdown(createDraft(depOk), depOk);
    expect(depMd).toContain('₹60,000');
    expect(depMd).toContain('₹20,000 on signing');
    expect(depMd).toContain('₹40,000 at launch');
    expect(depMd).not.toMatch(/reconcile/i);

    const depBad = analyze('Build a website. Our budget is ₹60,000, payable as ₹20,000 on signing and ₹50,000 at launch.');
    expect(depBad.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(true);

    const taxOk = analyze('Build an app. Budget ₹80,000 plus 18% GST. The total including tax is ₹94,400.');
    expect(taxOk.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
    const taxMd = reviewPackMarkdown(createDraft(taxOk), taxOk);
    expect(taxMd).toContain('₹94,400');
    expect(taxMd).toContain('₹80,000');
    expect(taxMd).not.toMatch(/reconcile/i);

    const taxBad = analyze('Build an app. Budget ₹80,000 plus 18% GST. The total including tax is ₹90,000.');
    expect(taxBad.findings.some((f) => f.decision === 'budget' && f.kind === 'conflict')).toBe(true);
  });

  it('R09: files offered hourly rate under Budget without polluting Acceptance criteria', () => {
    const rev = analyze('Build a website. I can pay ₹1,500 per hour for up to 20 hours.');
    const draft = createDraft(rev);
    const md = reviewPackMarkdown(draft, rev);
    expect(draft.fields.find((f) => f.key === 'budget')?.value).toMatch(/₹1,500/);
    expect(draft.fields.find((f) => f.key === 'budget')?.value).toMatch(/20 hours/i);
    expect(md).not.toContain('**Acceptance and sign-off:** I can pay');

    // Negative control: fixed project fee + hourly maintenance keeps fixed fee primary
    const fixedRev = analyze('Build a website. Fixed project fee ₹50,000. Post-launch maintenance costs ₹1,500 per hour.');
    const fixedDraft = createDraft(fixedRev);
    expect(fixedDraft.fields.find((f) => f.key === 'budget')?.value).toContain('₹50,000');
    expect(reviewPackMarkdown(fixedDraft, fixedRev)).not.toContain('**Acceptance and sign-off:** Post-launch');
  });

  it('R10: preserves budget ceiling ("up to") and deadline qualifier ("by") and detects qualifier removal', () => {
    const rev = analyze('Build a landing page. Do not spend more than ₹25,000. Launch no later than 20 April 2027.');
    const draft = createDraft(rev);
    const md = reviewPackMarkdown(draft, rev);
    expect(md).toContain('**Budget:** up to ₹25,000');
    expect(md).toContain('**Deadline:** by 20 April 2027 (2027-04-20)');

    // Negative control: removing "up to" is substantive, not wording-only
    const afterFinish = editField(draft, 'budget', '₹25,000');
    expect(canConfirmWording(agreementKey(draft, rev), afterFinish, rev)).toBe(false);
  });

  it('R11: keeps "You must supply the photos" in Content/assets rather than Core features', () => {
    const rev = analyze('Build a website for our shop. We will write the copy. You must supply the photos.');
    const md = reviewPackMarkdown(createDraft(rev), rev);
    expect(md).not.toMatch(/\*\*Core features:\*\*.*You must supply the photos/i);
    expect(md).toContain('**Visual assets and brand:** You must supply the photos');

    // Opposite control: actual requested feature stays in Core features
    const galleryRev = analyze('Build a website for our shop. Include a photo gallery.');
    const galleryMd = reviewPackMarkdown(createDraft(galleryRev), galleryRev);
    expect(galleryMd).toMatch(/Core features:.*Photo gallery/i);
  });
});

describe('Rigorous QA Storage & Editor Guards (R03, R04, R05)', () => {
  it('R03: 3-way merges disjoint multi-tab edits and flags same-field conflicts explicitly', () => {
    const storage = memoryStorage();
    const base = makeSession(
      'Build a website for the theatre. Budget ₹25,000. Launch by 19 March 2027. Add a contact form.',
      'theatre-1',
      '2026-12-14T10:00:00.000Z',
    );
    const save1 = upsertSavedBrief(base, storage);
    expect(save1.ok).toBe(true);
    const baseRev = save1.saved.revision ?? 1;

    // Tab P edits budget -> ₹42,000 and saves
    const tabP: StoredSession = {
      ...base,
      savedAt: '2026-12-14T10:01:00.000Z',
      draft: editField(base.draft, 'budget', '₹42,000'),
    };
    const saveP = upsertSavedBrief(tabP, storage, undefined, { baseSession: base, baseRevision: baseRev });
    expect(saveP.ok).toBe(true);

    // Tab Q started from `base` (revision 1), edits deadline -> 28 March 2027
    const tabQ: StoredSession = {
      ...base,
      savedAt: '2026-12-14T10:02:00.000Z',
      draft: editField(base.draft, 'deadline', '28 March 2027'),
    };
    const saveQ = upsertSavedBrief(tabQ, storage, undefined, { baseSession: base, baseRevision: baseRev });
    expect(saveQ.ok).toBe(true);
    expect(saveQ.merged).toBe(true);
    expect(saveQ.mergedSession?.draft.fields.find((f) => f.key === 'budget')?.value).toBe('₹42,000');
    expect(saveQ.mergedSession?.draft.fields.find((f) => f.key === 'deadline')?.value).toBe('28 March 2027');

    // Now Tab Q2 edits budget concurrently against the same base -> returns explicit conflict
    const tabConflict: StoredSession = {
      ...base,
      savedAt: '2026-12-14T10:03:00.000Z',
      draft: editField(base.draft, 'budget', '₹55,000'),
    };
    const resConflict = upsertSavedBrief(tabConflict, storage, undefined, { baseSession: base, baseRevision: baseRev });
    expect(resConflict.ok).toBe(false);
    expect(resConflict.reason).toBe('conflict');
    expect(resConflict.conflictingFields?.some((c) => c.key === 'budget')).toBe(true);

    // Resolving as copy preserves both entries
    const resCopy = upsertSavedBrief(tabConflict, storage, undefined, { conflictStrategy: 'copy' });
    expect(resCopy.ok).toBe(true);
    expect(JSON.parse(storage.getItem(SAVED_BRIEFS_KEY)!)).toHaveLength(2);
  });

  it('R04: refuses to silently evict the 1st brief when saving the 13th and supports explicit replacement', () => {
    const storage = memoryStorage();
    for (let i = 1; i <= MAX_SAVED_BRIEFS; i++) {
      const res = upsertSavedBrief(
        makeSession(`Build a website for Studio ${i}. Budget ₹${20 + i},000.`, `proj-${i}`, `2026-12-14T10:${String(i).padStart(2, '0')}:00.000Z`),
        storage,
      );
      expect(res.ok).toBe(true);
    }

    const s13 = makeSession('Build a website for Studio 13. Budget ₹33,000.', 'proj-13', '2026-12-14T10:20:00.000Z');
    const capRes = upsertSavedBrief(s13, storage);
    expect(capRes.ok).toBe(false);
    expect(capRes.reason).toBe('capacity');
    expect(capRes.entries).toHaveLength(MAX_SAVED_BRIEFS);
    expect(capRes.entries.some((e) => e.session.request.includes('Studio 1.'))).toBe(true);
    expect(capRes.entries.some((e) => e.session.request.includes('Studio 13.'))).toBe(false);

    // Replacing a chosen entry swaps only that slot
    const victimId = capRes.entries.find((e) => e.session.request.includes('Studio 2.'))!.id;
    const replaced = upsertSavedBrief(s13, storage, undefined, { replaceId: victimId });
    expect(replaced.ok).toBe(true);
    expect(replaced.entries).toHaveLength(MAX_SAVED_BRIEFS);
    expect(replaced.entries.some((e) => e.session.request.includes('Studio 1.'))).toBe(true);
    expect(replaced.entries.some((e) => e.session.request.includes('Studio 13.'))).toBe(true);
    expect(replaced.entries.some((e) => e.session.request.includes('Studio 2.'))).toBe(false);
  });

  it('R05: prompts Save / Discard / Return when Finish review or Ask client is clicked with an open dirty edit', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByLabelText('Client request'));
    await user.paste('Build a website for the theatre. Budget ₹25,000. Launch by 19 March 2027. Add a contact form.');
    await user.click(screen.getByRole('button', { name: 'Review request' }));
    await screen.findByRole('heading', { name: /^Your brief$/i });

    await user.click(screen.getByRole('button', { name: /Edit\s*Budget/i }));
    const budgetInput = screen.getByLabelText('Budget', { exact: true }) as HTMLTextAreaElement;
    await user.clear(budgetInput);
    await user.type(budgetInput, '₹59,000');

    // Return to editing restores focus to #edit-budget
    await user.click(screen.getByRole('button', { name: /^Finish review$/i }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Budget/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Return to editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByLabelText('Budget', { exact: true })).toBeTruthy();

    // Save changes & continue commits ₹59,000 and finishes review with ₹59,000 visible (not ₹25,000)
    await user.click(screen.getByRole('button', { name: /^Finish review$/i }));
    const dialog2 = screen.getByRole('alertdialog');
    await user.click(within(dialog2).getByRole('button', { name: 'Save changes & continue' }));
    await screen.findByRole('heading', { name: /Review finished/i });
    const budgetRow = document.querySelector('.bp-row')!;
    expect(budgetRow).toBeTruthy();
    expect(screen.getByText('₹59,000')).toBeTruthy();
    expect(screen.queryByText('₹25,000')).toBeNull();
  }, 15_000);
});
