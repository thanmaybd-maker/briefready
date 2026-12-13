// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft } from '../engine';
import type { StoredSession } from '../utils/storage';
import { SavedBriefsDrawer } from './SavedBriefsDrawer';
import {
  deleteSavedBrief,
  loadSavedBriefs,
  MAX_SAVED_BRIEFS,
  parseBackupJson,
  SAVED_BRIEFS_KEY,
  serializeBackup,
  upsertSavedBrief,
  type SavedBriefEntry,
} from './savedBriefs';

function makeSession(request: string): StoredSession {
  const review = analyze(request);
  const draft = createDraft(review);
  return {
    v: 1,
    request,
    draft,
    findingChanges: [],
    savedAt: '2026-12-12T01:45:00.000Z',
    view: 'review',
    conversation: { request, replies: [] },
    appliedReplies: [],
    replyChangedDecisions: [],
    activeLedgerDoc: 'request',
  };
}

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe('Optional B13 — Saved Briefs storage & JSON backup helpers', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = makeMemoryStorage();
  });

  it('saves, deduplicates exact request, caps at MAX_SAVED_BRIEFS, deletes, and handles corrupt storage', () => {
    storage.setItem(SAVED_BRIEFS_KEY, '{corrupt json');
    expect(loadSavedBriefs(storage)).toEqual([]);

    const s1 = makeSession('Build a bakery website with menu and contact form.');
    const r1 = upsertSavedBrief(s1, storage);
    expect(r1.ok).toBe(true);
    expect(r1.entries).toHaveLength(1);

    // Updating same request replaces instead of duplicating
    const r1Again = upsertSavedBrief({ ...s1, savedAt: '2026-12-12T01:46:00.000Z' }, storage);
    expect(r1Again.entries).toHaveLength(1);

    // Adding more than MAX_SAVED_BRIEFS caps cleanly
    for (let i = 0; i < MAX_SAVED_BRIEFS + 2; i++) {
      upsertSavedBrief(makeSession(`Build project #${i} website with contact form.`), storage);
    }
    const all = loadSavedBriefs(storage);
    expect(all).toHaveLength(MAX_SAVED_BRIEFS);

    const removed = deleteSavedBrief(all[0]!.id, storage);
    expect(removed).toHaveLength(MAX_SAVED_BRIEFS - 1);
  });

  it('round-trips serializeBackup -> parseBackupJson and rejects malformed JSON safely', () => {
    const entry: SavedBriefEntry = {
      id: 'sb-1',
      title: 'Project brief: Website',
      savedAt: '2026-12-12T01:45:00.000Z',
      confirmedCount: 2,
      openCount: 5,
      replyCount: 1,
      session: makeSession('Build a website with a contact form.'),
    };
    const json = serializeBackup([entry]);
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entries).toHaveLength(1);
      expect(parsed.entries[0]!.session.request).toBe(entry.session.request);
    }

    const bad = parseBackupJson('{"not": "valid-backup"}');
    expect(bad.ok).toBe(false);
    const broken = parseBackupJson('{oops');
    expect(broken.ok).toBe(false);
  });
});

describe('Optional B13 — SavedBriefsDrawer component', () => {
  it('renders empty state, triggers save/open/delete, and validates imported backup files', async () => {
    const user = userEvent.setup();
    const onSaveCurrent = vi.fn();
    const onLoadEntry = vi.fn();
    const onDeleteEntry = vi.fn();
    const onImportEntries = vi.fn();
    const onClose = vi.fn();

    const entry: SavedBriefEntry = {
      id: 'sb-bakery',
      title: 'Pune Bakery Site',
      savedAt: '2026-12-12T01:45:00.000Z',
      confirmedCount: 3,
      openCount: 4,
      replyCount: 1,
      session: makeSession('Build a bakery website with menu and online orders.'),
    };

    const { rerender } = render(
      <SavedBriefsDrawer
        open
        entries={[]}
        canSaveCurrent
        onSaveCurrent={onSaveCurrent}
        onLoadEntry={onLoadEntry}
        onDeleteEntry={onDeleteEntry}
        onImportEntries={onImportEntries}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('heading', { name: /Saved briefs/i })).toBeTruthy();
    expect(screen.getByText(/No saved briefs yet/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Save current brief' }));
    expect(onSaveCurrent).toHaveBeenCalledTimes(1);

    rerender(
      <SavedBriefsDrawer
        open
        entries={[entry]}
        canSaveCurrent
        onSaveCurrent={onSaveCurrent}
        onLoadEntry={onLoadEntry}
        onDeleteEntry={onDeleteEntry}
        onImportEntries={onImportEntries}
        onClose={onClose}
      />,
    );

    const card = screen.getByText('Pune Bakery Site', { selector: 'strong' }).closest('li')!;
    expect(card.textContent).toContain('3/12 confirmed');
    await user.click(within(card).getByRole('button', { name: /^Open\b/i }));
    expect(onLoadEntry).toHaveBeenCalledWith(entry);

    await user.click(within(card).getByRole('button', { name: /^Delete\b/i }));
    expect(onDeleteEntry).toHaveBeenCalledWith('sb-bakery');

    // Reject corrupt JSON import
    const fileInput = screen.getByLabelText(/Import saved briefs JSON/i) as HTMLInputElement;
    const badFile = new File(['{bad'], 'broken.json', { type: 'application/json' });
    await user.upload(fileInput, badFile);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onImportEntries).not.toHaveBeenCalled();

    // Accept valid backup JSON
    const validFile = new File([serializeBackup([entry])], 'backup.json', { type: 'application/json' });
    await user.upload(fileInput, validFile);
    expect(onImportEntries).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized exports before download, reports invalid/skipped entries, and keeps storage intact on quota failure', async () => {
    const user = userEvent.setup();
    const { mergeSavedBriefs, MAX_BACKUP_BYTES } = await import('./savedBriefs');
    const oversizedReq = 'Build a site. ' + 'अ'.repeat(6_000_000);
    const bigEntry: SavedBriefEntry = {
      id: 'sb-big',
      title: 'Oversized Project',
      savedAt: '2026-12-12T02:00:00.000Z',
      confirmedCount: 1,
      openCount: 0,
      replyCount: 0,
      session: {
        v: 1,
        request: oversizedReq,
        draft: createDraft(analyze('Build a site.')),
        findingChanges: [],
        savedAt: '2026-12-12T02:00:00.000Z',
      },
    };
    const createObjUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    render(
      <SavedBriefsDrawer
        open
        entries={[bigEntry]}
        canSaveCurrent={false}
        onSaveCurrent={vi.fn()}
        onLoadEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
        onImportEntries={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Export backup (.json)' }));
    expect(createObjUrl).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toBeTruthy();
    createObjUrl.mockRestore();

    const okEntry: SavedBriefEntry = {
      id: 'sb-ok',
      title: 'OK Project',
      savedAt: '2026-12-12T02:00:00.000Z',
      confirmedCount: 1,
      openCount: 1,
      replyCount: 0,
      session: makeSession('Build a clinic site.'),
    };
    const mixedParsed = parseBackupJson(JSON.stringify({
      format: 'briefready-backup',
      version: 1,
      exportedAt: '2026-12-12T02:00:00.000Z',
      entries: [okEntry, { invalid: true }],
    }));
    expect(mixedParsed.ok).toBe(true);
    if (mixedParsed.ok) {
      expect(mixedParsed.invalidCount).toBe(1);
    }

    const baseStore = makeMemoryStorage();
    upsertSavedBrief(okEntry.session, baseStore);
    const quotaStore: Storage = {
      get length() { return baseStore.length; },
      clear: () => baseStore.clear(),
      getItem: (k) => baseStore.getItem(k),
      key: (i) => baseStore.key(i),
      removeItem: (k) => baseStore.removeItem(k),
      setItem: () => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); },
    };
    const secondEntry: SavedBriefEntry = {
      ...okEntry,
      id: 'sb-second',
      title: 'Second Project',
      session: makeSession('Second site.'),
    };
    const res = mergeSavedBriefs([secondEntry], quotaStore);
    expect(res.ok).toBe(false);
    expect(loadSavedBriefs(baseStore)).toHaveLength(1);
    expect(MAX_BACKUP_BYTES).toBe(16 * 1024 * 1024);
  });
});
