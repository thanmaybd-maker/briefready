/**
 * Owner's first priority (handoff 8 Dec, 21:30): an explicit client exclusion holds in every path, including
 * the rules fallback. "No blog" must never become a Blog page or a Blog item, wherever the answer comes from:
 * the rules, the draft, the guided picks, "Let AI decide" (cloud, Chrome AI or rules), a cloud addition the
 * person accepts, the options offered to the client, or an export.
 */
import { describe, expect, it } from 'vitest';
import { analyze, briefMarkdown, briefPlainText, createDraft, questionsMessage } from '../engine';
import type { DraftQuestion } from '../engine';
import { clientMessage, clientOptions } from './changes';
import { decideOpenPoints, excludedText, respectsExclusions } from './decide';
import { fitsClient, localSuggestions, safeRuleAnswer } from './guide';
import { appReducer, INITIAL_STATE } from './state';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const REQUEST = 'We need a big website for our bakery in Mysuru, launch by 20 March. No blog.';
const review = analyze(REQUEST, { now: NOW });
const excluded = excludedText(review);
const mentionsBlog = (s: string) => /\bblog/i.test(s);

describe('"No blog" holds in every path', () => {
  it('the rules read it as an exclusion, never as a Blog page or feature', () => {
    expect(excluded).toMatch(/blog/i);
    const blogItems = review.findings.filter((f) => !f.dismissed && f.kind !== 'exclusion' && f.label === 'confirmed' && mentionsBlog(f.value));
    expect(blogItems).toEqual([]);
  });

  it('the draft, the brief and the exports never list a Blog page', () => {
    const draft = createDraft(review);
    for (const f of draft.fields.filter((x) => x.key !== 'exclusions')) expect(mentionsBlog(f.value ?? '')).toBe(false);
    const pages = briefMarkdown(draft, review).split('\n').find((l) => /\*\*Pages/i.test(l)) ?? '';
    expect(mentionsBlog(pages)).toBe(false);
    expect(briefPlainText(draft, review).split('\n').filter((l) => /^Pages/i.test(l)).some(mentionsBlog)).toBe(false);
  });

  it('every guided pick for pages or features that names a blog is filtered out', () => {
    for (const key of ['pages', 'features'] as const) {
      const picks = localSuggestions(key, REQUEST).map((o) => fitsClient(o, REQUEST, excluded, key)).filter((o): o is string => Boolean(o));
      expect(picks.some(mentionsBlog)).toBe(false);
    }
  });

  it('the rules fallback answer for pages and features never proposes a blog, even for a "big" site', () => {
    for (const key of ['pages', 'features'] as const) expect(mentionsBlog(safeRuleAnswer(key, REQUEST, excluded))).toBe(false);
  });

  it('"Let AI decide": a cloud answer that adds a Blog page is refused and the next tier answers', async () => {
    const q: DraftQuestion = { id: 'q-pages', decision: 'pages', text: 'Which pages does the site need?', included: true } as DraftQuestion;
    const [item] = await decideOpenPoints(review, [q], {
      cloud: true,
      batch: async () => ({ answers: [{ id: 'q-pages', answer: 'Home, About, Menu, Blog, Contact' }], provider: 'Gemini' }),
      browser: async () => null,
    });
    expect(item).toBeDefined();
    expect(mentionsBlog(item!.answer)).toBe(false);
    expect(item!.source).not.toBe('Gemini');
  });

  it('a cloud addition that names something the client ruled out is never offered or added', () => {
    expect(respectsExclusions('Blog with weekly baking tips', review)).toBe(false);
    expect(respectsExclusions('Online ordering for cakes', review)).toBe(true);
    const state = appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: REQUEST }), { type: 'REVIEW_REQUEST' });
    expect(state.draft).toBeTruthy();
    const before = state.draft?.fields.find((f) => f.key === 'features')?.value ?? '';
    const after = appReducer(state, { type: 'ADD_CLOUD_ITEM', key: 'features', item: 'A blog for baking tips', source: 'Gemini' });
    expect(after.draft?.fields.find((f) => f.key === 'features')?.value ?? '').toBe(before);
  });

  it('options offered to the client never include something they ruled out', () => {
    const noPay = analyze('Need a website for our tailoring shop. No online payments, customers pay in cash.', { now: NOW });
    const draft = createDraft(noPay);
    for (const decision of ['features', 'integrations'] as const) {
      const q = { id: `q-${decision}`, decision, text: 'What should it include?', included: true } as DraftQuestion;
      expect(clientOptions(q, draft).some((o) => /payment/i.test(o))).toBe(false);
    }
    expect(clientMessage({ ...draft, questions: [{ id: 'q-f', decision: 'features', text: 'Which features?', included: true } as DraftQuestion] })).not.toMatch(/payments/i);
    expect(questionsMessage(draft)).not.toMatch(/online payments/i);
  });
});
