// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, SAMPLES } from '../engine';
import { copyText } from './clipboard';
import { hasManualChanges, splitInferredDate } from './formatters';
import { buildLedgerRuns } from './ledgerRuns';
import { clearSession, loadSession, saveSession, STORAGE_KEY } from './storage';

describe('clipboard utility', () => {
  it('returns copied when navigator.clipboard.writeText resolves in a secure context', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const res = await copyText('Edited brief');
    expect(res).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Edited brief');
  });

  it('returns manual when navigator.clipboard.writeText rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const res = await copyText('Edited brief');
    expect(res).toBe('manual');
  });

  it('returns manual when clipboard API is absent or context is insecure', async () => {
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });

    const res = await copyText('Edited brief');
    expect(res).toBe('manual');
  });
});

describe('storage utility', () => {
  function makeMockStorage(): Storage {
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
        map.set(k, v);
      },
    };
  }

  it('saves, loads, and clears a valid v1 session payload', () => {
    const store = makeMockStorage();
    const text = 'Build a modern website quickly';
    const draft = createDraft(analyze(text));

    expect(saveSession({ request: text, draft, findingChanges: [] }, store)).toBe(true);
    const loaded = loadSession(store);
    expect(loaded.ok).toBe(true);
    expect(loaded.data?.request).toBe(text);
    expect(loaded.data?.draft.title).toBe(draft.title);

    expect(clearSession(store)).toBe(true);
    expect(loadSession(store).data).toBeNull();
  });

  it('keeps the step the person was on, and ignores an unknown step', () => {
    const store = makeMockStorage();
    const text = 'Build a modern website quickly';
    const draft = createDraft(analyze(text));
    saveSession({ request: text, draft, findingChanges: [], view: 'changes' }, store);
    expect(loadSession(store).data?.view).toBe('changes');
    const raw = JSON.parse(store.getItem(STORAGE_KEY)!) as Record<string, unknown>;
    store.setItem(STORAGE_KEY, JSON.stringify({ ...raw, view: 'somewhere' }));
    expect(loadSession(store).data?.view).toBeUndefined();
    expect(loadSession(store).data?.request).toBe(text);
  });

  it('discards version-mismatched, element-corrupted ([null]), or malformed payloads without throwing', () => {
    const store = makeMockStorage();
    store.setItem(STORAGE_KEY, JSON.stringify({ v: 99, request: 'old' }));
    expect(loadSession(store)).toEqual({ data: null, ok: true });

    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: 1,
        request: 'Build a website',
        draft: { title: 't', fields: [null], checklist: [], questions: [] },
        findingChanges: [],
        savedAt: '2026-12-05T12:00:00Z',
      }),
    );
    expect(loadSession(store)).toEqual({ data: null, ok: true });

    store.setItem(STORAGE_KEY, '{not-valid-json');
    expect(loadSession(store)).toEqual({ data: null, ok: false });
  });

  it('returns ok: false gracefully when storage throws', () => {
    const throwingStore: Storage = {
      length: 0,
      clear: () => {
        throw new Error('QuotaExceededError');
      },
      getItem: () => {
        throw new Error('SecurityError');
      },
      key: () => null,
      removeItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    const draft = createDraft(analyze('Build a website'));
    expect(saveSession({ request: 'Build a website', draft, findingChanges: [] }, throwingStore)).toBe(false);
    expect(loadSession(throwingStore)).toEqual({ data: null, ok: false });
    expect(clearSession(throwingStore)).toBe(false);
  });
});

describe('ledgerRuns and formatters', () => {
  it('preserves exact text reconstruction including chat speaker prefixes and emoji', () => {
    const chat = SAMPLES[1]!.text;
    const review = analyze(chat);
    const runs = buildLedgerRuns(review.request, review.findings, review.speakers);

    expect(runs.map((r) => r.text).join('')).toBe(chat);
    expect(runs.some((r) => r.isSpeaker && r.text.includes('Priya:'))).toBe(true);

    const emojiInput = '🎉 Need a website\nLaunch by 12 March';
    const emojiReview = analyze(emojiInput);
    const emojiRuns = buildLedgerRuns(emojiReview.request, emojiReview.findings, emojiReview.speakers);
    expect(emojiRuns.map((r) => r.text).join('')).toBe(emojiInput);
  });

  it('splits inferred ISO year from client date phrase', () => {
    expect(splitInferredDate('12 March (2027-03-12)')).toEqual({
      primary: '12 March',
      inferredIso: '2027-03-12',
    });
    expect(splitInferredDate('20 December 2026')).toEqual({
      primary: '20 December 2026',
      inferredIso: null,
    });
  });

  it('detects manual edits accurately', () => {
    const draft = createDraft(analyze('Build a website'));
    expect(hasManualChanges(draft, [])).toBe(false);
    expect(hasManualChanges(draft, [{ id: 'x', userConfirmed: true }])).toBe(true);
  });
});
