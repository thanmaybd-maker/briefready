/**
 * Owner's acceptance change (handoff 8 Dec 2026): every brief field has a separate custom-wording entry beside
 * the preset choices. The person's own wording is kept apart from the client's quoted value and from AI picks,
 * survives a re-check of the request, and is exported, labelled as theirs.
 */
import { describe, expect, it } from 'vitest';
import { analyze, briefMarkdown, briefPlainText, briefPrompt, createDraft, DECISIONS, rebaseDraft, setCustomWording } from '../index';
import { loadSession, saveSession } from '../../utils/storage';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const request = 'We need a website for our bakery with online ordering, launch by 20 March. Budget 50k.';
const review = analyze(request, { now: NOW });
const base = createDraft(review);
const field = (d: typeof base, key: string) => d.fields.find((f) => f.key === key)!;

describe('custom wording for each brief field', () => {
  it('every one of the 12 field keys takes its own wording without touching the value or its source', () => {
    expect(DECISIONS).toHaveLength(12);
    let d = base;
    for (const dec of DECISIONS) d = setCustomWording(d, dec.key, `My note for ${dec.key}`);
    for (const dec of DECISIONS) {
      const f = field(d, dec.key);
      expect(f.custom).toBe(`My note for ${dec.key}`);
      expect(f.value).toBe(field(base, dec.key).value);
      expect(f.decidedByAi ?? false).toBe(field(base, dec.key).decidedByAi ?? false);
    }
  });

  it('blank wording removes it', () => {
    const d = setCustomWording(setCustomWording(base, 'deadline', 'Soft launch first'), 'deadline', '   ');
    expect(field(d, 'deadline').custom).toBeUndefined();
  });

  it('survives a re-check of the request', () => {
    const d = setCustomWording(base, 'budget', 'Split into two milestones');
    const again = rebaseDraft(d, analyze(`${request} Photos ready.`, { now: NOW }));
    expect(field(again, 'budget').custom).toBe('Split into two milestones');
  });

  it('is exported, labelled as the person\'s own wording, in the brief, the plain text and the AI prompt', () => {
    const d = setCustomWording(base, 'deadline', 'Soft launch for regulars a week earlier');
    expect(briefMarkdown(d, review)).toContain('  - _Your wording:_ Soft launch for regulars a week earlier');
    expect(briefPlainText(d, review)).toContain('  Your wording: Soft launch for regulars a week earlier');
    expect(briefPrompt(d, review)).toContain('Soft launch for regulars a week earlier');
  });

  it('is kept in the saved session', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage;
    const d = setCustomWording(base, 'content', 'Bilingual menu text');
    expect(saveSession({ request, draft: d, findingChanges: [] }, storage)).toBe(true);
    expect(field(loadSession(storage).data!.draft, 'content').custom).toBe('Bilingual menu text');
  });
});
