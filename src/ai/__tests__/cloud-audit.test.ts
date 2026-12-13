import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, createDraft, editField, moveChecklistItem } from '../../engine';
import { DecideUnsupported, fetchDecisions, fetchAdditions, fetchSuggestions } from '../cloud';
import { disposeLocalClient, localClient } from '../localClient';
import { decideOpenPoints } from '../../ui/decide';

const endpoint = '/api/refine';
const signal = new AbortController().signal;
const request = 'Build a website. No blog. No login. Loyalty points in phase 2. Show our opening hours.';
const review = analyze(request);
const draft = createDraft(review);
const scope = { review, draft };
const neutral = { neutral: 0.95, contradiction: 0.03, entailment: 0.02 };
const conflict = { neutral: 0.02, contradiction: 0.97, entailment: 0.01 };
const input = { request, questions: ['a', 'b', 'c', 'd'].map(id => ({ id, decision: 'features', question: 'What should we build?' })) };
const suggestions = { request, decision: 'features', question: 'What should we build?', currentValue: '' };
function gateway(data: object) {
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => data });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  disposeLocalClient();
});

describe('audit cloud answers against the current brief', () => {
  it('keeps the provider and safe answers, rejecting direct, mixed, deferred and unknown picks even with a cold worker', async () => {
    gateway({ provider: 'groq', answers: [
      { id: 'a', answer: 'WordPress with a blog' }, { id: 'b', answer: 'No blog, but include sign-in' },
      { id: 'c', answer: 'Ship loyalty points at launch' }, { id: 'd', answer: 'Opening hours' },
      { id: 'unknown', answer: 'More pages' },
    ] });
    expect(await fetchDecisions(input, signal, endpoint, scope)).toEqual({ provider: 'Groq', answers: [{ id: 'd', answer: 'Opening hours' }] });
  });

  it('checks paraphrases with the warm model and keeps the draft and private changes out of the gateway payload', async () => {
    const live = editField(draft, 'exclusions', 'Private export code J17');
    const spy = vi.spyOn(localClient(), 'verifyProposals').mockImplementation(async pairs =>
      pairs.map(p => p.premise.includes('J17') && p.hypothesis.includes('special backup') ? conflict : neutral));
    const fetch = gateway({ answers: [{ id: 'a', answer: 'Add a special backup' }, { id: 'b', answer: 'Directions map' }] });
    const result = await fetchDecisions(input, signal, endpoint, { review, draft: live });
    expect(result.answers).toEqual([{ id: 'b', answer: 'Directions map' }]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({ mode: 'decide', ...input });
  });

  it('verifies the proposed item separately from the real quote, after grounding checks', async () => {
    const spy = vi.spyOn(localClient(), 'verifyProposals').mockImplementation(async pairs =>
      pairs.map(p => p.premise.toLowerCase().includes('loyalty') && p.hypothesis.includes('reward credits') ? conflict : neutral));
    gateway({ additions: [
      { quote: 'opening hours', decision: 'features', item: 'Offer reward credits at launch' },
      { quote: 'website', decision: 'features', item: 'Add a blog' },
      { quote: 'unsupported text', decision: 'features', item: 'Invented item' },
      { quote: 'Show our opening hours', decision: 'content', item: 'Opening times' },
    ] });
    const items = await fetchAdditions(request, '', signal, endpoint, scope);
    expect(items.map(x => x.item)).toEqual(['Opening times']);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('Invented item');
  });

  it('protects single suggestions and accepts explicit negation and a correctly deferred option', async () => {
    gateway({ suggestions: ['No blog or login', 'Keep loyalty points in Phase 2', 'Start with a blog'] });
    expect(await fetchSuggestions(suggestions, signal, endpoint, scope)).toEqual(['No blog or login', 'Keep loyalty points in Phase 2']);
  });

  it('uses manual phase moves, not just the initial request', async () => {
    const r = analyze('Build a website. Include a blog.');
    const d = createDraft(r);
    const id = d.checklist.find(x => /blog/i.test(x.text))!.id;
    const later = moveChecklistItem(d, id, 'later');
    gateway({ suggestions: ['Add a blog'] });
    const ask = { ...suggestions, request: r.request };
    expect(await fetchSuggestions(ask, signal, endpoint, { review: r, draft: later })).toEqual([]);
    expect(await fetchSuggestions(ask, signal, endpoint, { review: r, draft: moveChecklistItem(later, id, 'launch') })).toEqual(['Add a blog']);
  });

  it('uses the request as a fallback when the caller has no review and rejects contradictory short affirmations', async () => {
    gateway({ suggestions: ['Add a blog', 'Yes', 'No'] });
    expect(await fetchSuggestions({ ...suggestions, question: 'Include a blog?' }, signal, endpoint)).toEqual(['No']);
  });

  it('ignores dismissed, superseded and tentative exclusions', async () => {
    const r = analyze('Build a website. No blog.');
    const spy = vi.spyOn(localClient(), 'verifyProposals');
    gateway({ suggestions: ['Add a blog'] });
    for (const change of [{ dismissed: true }, { supersededBy: 'new' }, { label: 'unclear' as const }]) {
      const revised = { ...r, findings: r.findings.map(f => f.decision === 'exclusions' ? { ...f, ...change } : f) };
      expect(await fetchSuggestions({ ...suggestions, request: r.request }, signal, endpoint, { review: revised })).toEqual(['Add a blog']);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('falls back to literal checks if the verifier fails or returns a malformed batch', async () => {
    const spy = vi.spyOn(localClient(), 'verifyProposals').mockRejectedValueOnce(new Error('worker stopped')).mockResolvedValueOnce([conflict]);
    gateway({ suggestions: ['Add login', 'Show office hours'] });
    for (let i = 0; i < 2; i++) expect(await fetchSuggestions(suggestions, signal, endpoint, scope)).toEqual(['Show office hours']);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('drops duplicate IDs and never lets a cancelled result through', async () => {
    const controller = new AbortController();
    gateway({ answers: [{ id: 'a', answer: 'One' }, { id: 'a', answer: 'Two' }, { id: 'b', answer: 'Office hours' }] });
    const result = await fetchDecisions(input, signal, endpoint, scope);
    expect(result.answers.map(a => a.id)).toEqual(['b']);
    vi.spyOn(localClient(), 'verifyProposals').mockImplementation(async () => { controller.abort(); return null; });
    await expect(fetchDecisions(input, controller.signal, endpoint, scope)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it.each([
    ['Add a blog without login', false], ['No sign-in and add a blog', false], ['A no-frills blog', false],
    ['No blog or sign-in', true], ['Only a contact form, no blog', true], ['Newsletter signup', true],
    ['Offer workshop registration', true], ['WordPress without a blog', true], ['Keep the blog out of scope', true],
    ['No login required but add a blog later', false], ['Loyalty points at launch, newsletter later', false],
    ['Set aside loyalty points for phase two', true], ['Add log\u200bin', false],
  ])('checks each positive phrase in “%s” (allowed %s)', async (answer, allowed) => {
    gateway({ suggestions: [answer] });
    expect(await fetchSuggestions(suggestions, signal, endpoint, scope)).toEqual(allowed ? [answer] : []);
  });

  it.each(['Should we exclude a blog?', 'Keep login out of scope?', 'Leave out login?'])('interprets answers to the negative question “%s”', async question => {
    gateway({ suggestions: ['Yes', 'No'] });
    expect(await fetchSuggestions({ ...suggestions, question }, signal, endpoint, scope)).toEqual(['Yes']);
  });

  it.each([0, 5])('checks a paraphrase at position %s across multiple bounded batches', async position => {
    const extra = editField(draft, 'exclusions', 'Blog; User login and accounts; SMS; custom calendars; maps');
    const spy = vi.spyOn(localClient(), 'verifyProposals').mockImplementation(async pairs =>
      pairs.map(p => p.premise.includes('Loyalty points') && p.hypothesis.includes('reward credits') ? conflict : neutral));
    const questions = Array.from({ length: 6 }, (_, i) => ({ id: String(i), question: 'Include what?', decision: 'features' }));
    const answers = questions.map(({ id }, i) => ({ id, answer: i === position ? 'Offer reward credits' : 'Contact form' }));
    gateway({ answers });
    const result = await fetchDecisions({ request, questions }, signal, endpoint, { review, draft: extra });
    expect(result.answers).toEqual(answers.filter((_, i) => i !== position));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.every(([pairs]) => pairs.length <= 24)).toBe(true);
  });

  it('passes the same draft to the legacy point-by-point fallback', async () => {
    const q = { ...draft.questions[0]!, decision: 'features' as const, text: 'Which features?' };
    const batch = vi.fn<typeof fetchDecisions>().mockRejectedValue(new DecideUnsupported());
    const each = vi.fn<typeof fetchSuggestions>().mockResolvedValue(['Contact form']);
    await decideOpenPoints(review, [q], { draft, cloud: true, batch, each, local: async () => null });
    expect(each.mock.calls[0]?.[3]).toEqual(scope);
  });

  it('passes current scope to batch and lets the next tier answer a blocked question', async () => {
    const q = { ...draft.questions[0]!, decision: 'features' as const, text: 'Which features?' };
    const batch = vi.fn<typeof fetchDecisions>().mockResolvedValue({ provider: 'Gemini', answers: [] });
    const local = vi.fn().mockResolvedValue(null);
    await decideOpenPoints(review, [q], { draft, cloud: true, batch, local });
    expect(batch.mock.calls[0]?.[3]).toEqual(scope);
    expect(local).toHaveBeenCalled();
  });
});
