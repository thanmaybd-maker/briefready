import { describe, expect, it } from 'vitest';
import { analyze, createDraft, laterEntries, SAMPLES, scopeOf } from '../index';

describe('opening sample requests', () => {
  it('keeps canonical opening example intact', () => {
    expect(SAMPLES[0]?.id).toBe('canonical');
    expect(SAMPLES[0]?.text).toBe('Build a modern website quickly');
  });

  it('messy WhatsApp chat sample demonstrates Launch, Later, Exclusions, and an Implied Conflict', () => {
    const chat = SAMPLES.find((s) => s.id === 'chat');
    expect(chat).toBeDefined();
    const review = analyze(chat!.text);
    const draft = createDraft(review);

    // Launch confirmed item(s)
    const launchConfirmed = draft.checklist.filter((c) => scopeOf(c) === 'launch');
    expect(launchConfirmed.length).toBeGreaterThan(0);

    // Later (phase 2) item(s)
    const later = laterEntries(draft, review);
    expect(later.length).toBeGreaterThan(0);

    // Exclusions
    const exclusions = review.findings.filter((f) => f.decision === 'exclusions');
    expect(exclusions.length).toBeGreaterThan(0);

    // Implied conflict / tension
    const conflicts = review.findings.filter(
      (f) => f.label === 'unclear' && (f.kind === 'tension' || f.kind === 'conflict'),
    );
    expect(conflicts.length).toBeGreaterThan(0);
  });
});
