import { describe, expect, it } from 'vitest';
import { analyze, createDraft } from '../engine';
import { DecideUnsupported } from '../ai/cloud';
import { decidable, decidedTag, decideOpenPoints } from './decide';
import { ruleAnswer } from './guide';
import { appReducer, INITIAL_STATE } from './state';

const request = 'Build a modern website quickly';
const review = analyze(request);
const open = () => decidable(createDraft(review).questions);
const noBrowser = async () => null;

describe('decideOpenPoints: every open point always gets an answer', () => {
  it('answers everything in ONE batch call when the gateway works, labelled with the provider', async () => {
    let calls = 0;
    const qs = open();
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      browser: noBrowser,
      batch: async (input) => {
        calls++;
        return { provider: 'Gemini', answers: input.questions.map((q) => ({ id: q.id, answer: `Agreed default for ${q.decision}.` })) };
      },
    });
    expect(calls).toBe(1);
    expect(items).toHaveLength(qs.length);
    expect(items.every((i) => i.source === 'Gemini')).toBe(true);
  });

  it('drops an AI answer that invents a date or amount, and the rules fill that point', async () => {
    const qs = open();
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      browser: noBrowser,
      batch: async (input) => ({ provider: 'Groq', answers: input.questions.map((q) => ({ id: q.id, answer: q.decision === 'deadline' ? 'Launch on 14 March.' : 'Fine as proposed.' })) }),
    });
    const deadline = items.find((i) => i.key === 'deadline')!;
    expect(deadline.source).toBe('Rules');
    expect(deadline.answer).toMatch(/two to three weeks/);
  });

  it('asks point by point when the deployed gateway predates batch mode', async () => {
    const qs = open();
    let each = 0;
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      browser: noBrowser,
      batch: async () => { throw new DecideUnsupported('old gateway'); },
      each: async () => { each++; return ['A sensible default the client can confirm.']; },
    });
    expect(each).toBe(qs.length);
    expect(items.every((i) => i.source === 'AI')).toBe(true);
  });

  it('uses Chrome AI when the cloud fails, then the rules for anything left', async () => {
    const qs = open();
    const items = await decideOpenPoints(review, qs, {
      cloud: true,
      batch: async () => { throw new Error('offline'); },
      browser: async (_r, asked) => [{ id: asked[0]!.id, answer: 'Chosen on the device.' }],
    });
    expect(items[0]!.source).toBe('Chrome AI');
    expect(items.slice(1).every((i) => i.source === 'Rules')).toBe(true);
    expect(items).toHaveLength(qs.length);
  });

  it('with no network at all, still answers every point with request-aware rules', async () => {
    const qs = open();
    const items = await decideOpenPoints(review, qs, { cloud: false, browser: noBrowser });
    expect(items).toHaveLength(qs.length);
    for (const i of items) {
      expect(i.answer.trim().length).toBeGreaterThan(10);
      expect(i.answer).not.toMatch(/\[|\?$/);
    }
    expect(items.find((i) => i.key === 'deadline')!.answer).toMatch(/two to three weeks/);
    expect(items.find((i) => i.key === 'assets')!.answer).toMatch(/clean, modern look/);
  });
});

describe('ruleAnswer', () => {
  it('reads vague words generously and never returns a blank or a placeholder', () => {
    expect(ruleAnswer('deadline', 'need it ASAP', 'You wrote "ASAP". What date?')).toMatch(/two to three weeks/);
    expect(ruleAnswer('assets', 'something premium', 'You wrote "premium". What does that look like?')).toMatch(/premium, understated/);
    expect(ruleAnswer('budget', 'keep it cheap', '')).toMatch(/tight budget/);
    for (const key of ['deliverable', 'deadline', 'pages', 'features', 'integrations', 'content', 'assets', 'platform', 'hosting', 'budget', 'acceptance', 'exclusions'] as const) {
      const a = ruleAnswer(key, 'hello', '');
      expect(a.length).toBeGreaterThan(5);
      expect(a).not.toMatch(/\[/);
    }
  });

  it('keeps a style word to Visual assets: features and platform never get a description of the look', () => {
    const request = 'Build a modern, premium website quickly';
    expect(ruleAnswer('assets', request, 'You wrote "modern". What does that look like to you?')).toMatch(/clean, modern look/);
    for (const key of ['features', 'platform'] as const) {
      const a = ruleAnswer(key, request, key === 'features' ? 'What should visitors be able to do on it?' : 'Do you prefer a platform?');
      expect(a).not.toMatch(/\blook\b/);
    }
    expect(ruleAnswer('platform', request, 'Do you prefer a platform?')).toMatch(/platform/i);
  });
});

describe('DECIDE_MANY', () => {
  it('saves every answer in one update and records who chose it', () => {
    const reviewed = appReducer(appReducer(INITIAL_STATE, { type: 'SET_COMPOSER', text: request }), { type: 'REVIEW_REQUEST' });
    const qs = decidable(reviewed.draft!.questions);
    const next = appReducer(reviewed, { type: 'DECIDE_MANY', items: qs.map((q) => ({ id: q.id, key: q.decision!, answer: `Default for ${q.decision}.`, source: 'Groq' })) });
    for (const q of qs) {
      const f = next.draft!.fields.find((x) => x.key === q.decision)!;
      expect(f.decidedByAi).toBe(true);
      expect(f.decidedBy).toBe('Groq');
    }
    expect(decidable(next.draft!.questions).filter((q) => qs.some((o) => o.id === q.id))).toHaveLength(0);
    expect(decidedTag('Rules')).toBe('Chosen by BriefReady’s rules · check it');
  });
});

describe('client exclusions are honoured across every AI tier and the rules fallback', () => {
  const cases: { exclusion: string; badAnswer: string; forbidden: RegExp }[] = [
    { exclusion: 'No blog.', badAnswer: 'Home, Menu, Blog and Contact pages.', forbidden: /\bblog\b/i },
    { exclusion: 'No login.', badAnswer: 'User login and member account portal.', forbidden: /\blog ?in\b/i },
    { exclusion: 'No booking.', badAnswer: 'Online booking form and appointment calendar.', forbidden: /\bbooking\b/i },
    { exclusion: 'No newsletter.', badAnswer: 'Newsletter signup and mailing list integration.', forbidden: /\bnewsletter\b/i },
  ];

  for (const { exclusion, badAnswer, forbidden } of cases) {
    it(`never outputs an answer contradicting "${exclusion}" across batch, point-by-point, Chrome AI and rules`, async () => {
      const req = `Build a big website for our cafe. ${exclusion}`;
      const rev = analyze(req);
      const qs = decidable(createDraft(rev).questions);

      const runs = [
        // 1. Cloud batch proposes the excluded thing for every question
        await decideOpenPoints(rev, qs, {
          cloud: true,
          browser: noBrowser,
          batch: async (input) => ({
            provider: 'Gemini',
            answers: input.questions.map((q) => ({ id: q.id, answer: badAnswer })),
          }),
        }),
        // 2. Old gateway point-by-point proposes the excluded thing
        await decideOpenPoints(rev, qs, {
          cloud: true,
          browser: noBrowser,
          batch: async () => { throw new DecideUnsupported('old'); },
          each: async () => [badAnswer],
        }),
        // 3. Chrome AI proposes the excluded thing
        await decideOpenPoints(rev, qs, {
          cloud: false,
          browser: async (_r, asked) => asked.map((q) => ({ id: q.id, answer: badAnswer })),
        }),
        // 4. Rules fallback alone (for "big", VAGUE pages mentions Blog; for "No booking", integrations mentions booking)
        await decideOpenPoints(rev, qs, { cloud: false, browser: noBrowser }),
      ];

      for (const items of runs) {
        expect(items).toHaveLength(qs.length);
        for (const item of items) {
          expect(item.answer, `${exclusion} leaked into ${item.key}: ${item.answer}`).not.toMatch(forbidden);
        }
      }
    });
  }

  it('passes settled draft edits as context to batch decide', async () => {
    let seenContext = '';
    const d0 = createDraft(review);
    const updatedDraft = {
      ...d0,
      fields: d0.fields.map((f) => (f.key === 'budget' ? { ...f, value: '₹80,000 fixed', edited: true } : f)),
    };
    await decideOpenPoints(review, open(), {
      cloud: true,
      draft: updatedDraft,
      browser: noBrowser,
      batch: async (input) => {
        seenContext = input.context ?? '';
        return { provider: 'Gemini', answers: input.questions.map((q) => ({ id: q.id, answer: `Agreed for ${q.decision}.` })) };
      },
    });
    expect(seenContext).toContain('budget: ₹80,000 fixed');
  });
});
