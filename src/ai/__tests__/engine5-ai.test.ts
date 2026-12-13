/**
 * Round 5 checks on the AI paths: one rule book for every provider, the shared evidence check, and no
 * question lost when the on-device models re-rank the client message.
 */
import { describe, expect, it } from 'vitest';
import { analyze, createDraft, questionsMessage, rebaseDraft, saveReviewAnswer } from '../../engine/index';
import { aiEvidenceVerdict, ANSWER_RULES, DECISION_DEFINITIONS, EVIDENCE_RULES, quoteVerdict } from '../../engine/policy';
import { DECIDE_INSTRUCTIONS, REVIEW_INSTRUCTIONS, SUGGEST_INSTRUCTIONS } from '../../../server/gemini-core';
import { SYSTEM as CHROME_SYSTEM } from '../browserAi';
import { mergeNeuralIntoReview } from '../merge';
import type { NeuralBundle } from '../types';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const empty = (): NeuralBundle => ({ routes: [], demotions: [], exclusions: [], rescues: [], conflicts: [], extractions: [], timingsMs: { router: 0, nli: 0, qa: 0, total: 0 }, memoryProfile: 'warm' });

describe('one rule book for every provider', () => {
  const prompts = { gemini_review: REVIEW_INSTRUCTIONS, decide: DECIDE_INSTRUCTIONS, suggest: SUGGEST_INSTRUCTIONS, chrome: CHROME_SYSTEM };
  it('every prompt carries the same decision definitions and evidence rules', () => {
    for (const [name, text] of Object.entries(prompts)) {
      for (const def of Object.values(DECISION_DEFINITIONS)) expect(text, `${name} lacks a definition`).toContain(def);
      for (const rule of EVIDENCE_RULES) expect(text, `${name} lacks an evidence rule`).toContain(rule);
    }
  });
  it('every answering prompt carries the same answer rules', () => {
    for (const text of [prompts.decide, prompts.suggest, prompts.chrome]) for (const rule of ANSWER_RULES) expect(text).toContain(rule);
  });
});

describe('the shared evidence check', () => {
  const text = 'We need a website for our clinic. Maybe a blog later. Does it need SEO? Someone suggested a chatbot, I am not sure about it. No online shop.';
  const review = analyze(text, { now: NOW });
  it('accepts the client\'s definite words', () => {
    expect(quoteVerdict(review, 'a website for our clinic', 'deliverable')).toBe('ok');
  });
  it('refuses a hedge, a question, someone else\'s idea and a paraphrase', () => {
    expect(quoteVerdict(review, 'Maybe a blog later', 'features')).toBe('tentative');
    expect(quoteVerdict(review, 'Does it need SEO', 'features')).toBe('question');
    expect(quoteVerdict(review, 'Someone suggested a chatbot', 'features')).toBe('tentative');
    expect(quoteVerdict(review, 'a blog for later', 'features')).toBe('not-verbatim');
  });
  it('an exclusion may come from a ruled-out clause, a requirement may not', () => {
    expect(quoteVerdict(review, 'No online shop', 'exclusions')).toBe('ok');
    expect(quoteVerdict(review, 'No online shop', 'features')).toBe('ruled-out');
  });
  it('a quote inside a chat speaker label is refused', () => {
    const chat = analyze('Priya: we want a website\nArun: with a booking form', { now: NOW });
    const at = chat.request.indexOf('Priya');
    expect(aiEvidenceVerdict(chat, at, at + 5, 'features')).toBe('speaker-label');
  });
  it('the on-device merge refuses a rescue from a question clause', () => {
    const base = analyze('We need a website for our gym. Can it send reminders by SMS?', { now: NOW });
    const q = base.request.indexOf('Can it send reminders by SMS');
    const merged = mergeNeuralIntoReview(base, {
      ...empty(),
      rescues: [{ clauseIndex: 1, decision: 'features', span: { doc: 'request', start: q, end: q + 28, text: base.request.slice(q, q + 28) }, requirementScore: 0.95, contextScore: 0.01 }],
    } as NeuralBundle);
    expect(merged.findings.filter((f) => f.source === 'ai')).toEqual([]);
  });
});

describe('no question is lost or repeated when the local models re-rank the client message', () => {
  it('questions plus waiting points are the same set before and after a merge', () => {
    const text = 'Need something for my bakery. Maybe a blog. We might want online orders. Make it modern and premium. Launch soon-ish, budget flexible. Possibly WhatsApp. Not sure about photos.';
    const base = analyze(text, { now: NOW });
    const merged = mergeNeuralIntoReview(base, empty());
    const ids = (r: typeof base) => [...r.questions, ...(r.laterQuestions ?? [])].map((q) => q.id);
    expect(new Set(ids(merged)).size).toBe(ids(merged).length);
    expect(new Set(ids(merged))).toEqual(new Set(ids(base)));
  });
});

describe('what an AI chose stays visibly an AI choice', () => {
  const review = analyze('Build a modern website quickly.', { now: NOW });
  it('a re-check keeps the name of the AI that decided', () => {
    let d = createDraft(review);
    d = saveReviewAnswer(d, 'deadline', 'Launch within three weeks of design approval.', 'q-deadline', 'ai', 'Gemini');
    const again = rebaseDraft(d, review);
    expect(again.fields.find((f) => f.key === 'deadline')).toMatchObject({ decidedByAi: true, decidedBy: 'Gemini' });
  });
  it('the client message lists AI choices as assumptions to confirm', () => {
    let d = createDraft(review);
    d = saveReviewAnswer(d, 'deadline', 'Launch within three weeks of design approval.', 'q-deadline', 'ai', 'Groq');
    const msg = questionsMessage(d);
    expect(msg).toContain('I have assumed the following. Tell me if any of it is wrong:');
    expect(msg).toContain('Launch within three weeks of design approval.');
    expect(msg).not.toContain('I have everything I need');
  });
  it('with nothing open and nothing assumed does not falsely claim everything is settled unless all 12 launch decisions are filled', () => {
    const d = createDraft(review);
    const closed = { ...d, questions: d.questions.map((q) => ({ ...q, included: false })) };
    expect(questionsMessage(closed)).toContain('Please check the scope below and let me know if anything needs changing.');
    expect(questionsMessage(closed)).not.toContain('I have everything I need');
    const allSettled = {
      ...closed,
      fields: closed.fields.map((f) => ({
        ...f,
        value: f.value?.trim() ? f.value : `Settled ${f.title}`,
        answeredInReview: true,
        decidedByAi: false,
      })),
    };
    expect(questionsMessage(allSettled)).toContain('I have everything I need');
  });
});

describe('re-ranking with an AI finding keeps every open point', () => {
  it('an AI rescue that changes the order loses nothing and repeats nothing', () => {
    const text = 'Need something for my bakery. Maybe a blog. We might want online orders. Make it modern and premium. Launch soon-ish. Possibly WhatsApp. Not sure about photos. Customers love our cake tasting evenings.';
    const base = analyze(text, { now: NOW });
    const at = text.indexOf('Customers love our cake tasting evenings');
    const bundle = { ...empty(), routes: [], rescues: [{ clauseIndex: 7, decision: 'features', span: { doc: 'request', start: at, end: at + 40, text: text.slice(at, at + 40) }, requirementScore: 0.95, contextScore: 0.01 }] } as unknown as NeuralBundle;
    const merged = mergeNeuralIntoReview(base, bundle);
    const ids = [...merged.questions, ...(merged.laterQuestions ?? [])].map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const q of [...base.questions, ...(base.laterQuestions ?? [])]) {
      if (merged.decisions.find((d) => d.key === q.decision)?.label !== 'confirmed') expect(ids).toContain(q.id);
    }
  });
});
