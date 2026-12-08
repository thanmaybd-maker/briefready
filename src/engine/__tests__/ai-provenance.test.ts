/**
 * Accepted AI suggestions keep their AI provenance (Antigravity's c3fa769), and the reverse holds too: the
 * client's own confirmed words are never relabelled as an AI pick. Found overnight on 8 Dec 2026: adding an
 * AI item that the field already contained, or saving an AI answer the client had already given, flipped the
 * whole field to "Chosen by AI", and exports put that tag after the client's words as well as the AI's.
 */
import { describe, expect, it } from 'vitest';
import { addCloudItem, analyze, briefMarkdown, briefPlainText, createDraft, saveReviewAnswer } from '../index';

const NOW = new Date('2026-12-08T10:00:00+05:30');
const request = 'We need a website for our bakery with online ordering and a photo gallery, launch by 20 March.';
const review = analyze(request, { now: NOW });
const base = createDraft(review);
const features = (d: typeof base) => d.fields.find((f) => f.key === 'features')!;

describe('AI provenance is exact', () => {
  it('an AI addition the field already holds changes nothing and is not tagged as an AI pick', () => {
    const before = features(base);
    expect(before.value).toMatch(/ordering/i);
    const after = features(addCloudItem(base, 'features', 'Online ordering', 'Gemini'));
    expect(after.value).toBe(before.value);
    expect(after.decidedByAi ?? false).toBe(false);
  });

  it('an AI answer the client already gave answers the question but keeps the client as the source', () => {
    const q = base.questions[0]!;
    const after = features(saveReviewAnswer(base, 'features', 'online ordering', q.id, 'ai', 'Gemini'));
    expect(after.decidedByAi ?? false).toBe(false);
  });

  it('a genuine AI addition is tagged, and exports put the tag after the AI part only', () => {
    const d = addCloudItem(base, 'features', 'Order status by SMS', 'Gemini');
    const f = features(d);
    expect(f.decidedByAi).toBe(true);
    expect(f.decidedBy).toBe('Gemini');
    const md = briefMarkdown(d, review).split('\n').find((l) => l.startsWith('- **Core features'))!;
    expect(md).toMatch(/ordering.* _\(from the client\)_; Order status by SMS _\(chosen by Gemini, check it\)_$/i);
    expect(md.match(/chosen by/g)).toHaveLength(1);
    const txt = briefPlainText(d, review).split('\n').find((l) => l.startsWith('Core features'))!;
    expect(txt).toMatch(/\(from the client\); Order status by SMS \(chosen by Gemini, check it\)$/);
  });
});
