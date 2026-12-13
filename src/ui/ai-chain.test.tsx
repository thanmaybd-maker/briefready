// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';
import { analyze } from '../engine';
import { appReducer, INITIAL_STATE } from './state';

afterEach(() => {
  cleanup();
});

describe('F19 Late AI response isolation across edits and project switches', () => {
  it('discards late AI enhancements belonging to a previous project even with identical request text', () => {
    const req = 'Build a boutique website with gallery and contact form.';
    const projA = appReducer({ ...INITIAL_STATE, composerText: req }, { type: 'REVIEW_REQUEST' });
    const projAId = projA.projectId;
    const baseReview = analyze(req);

    // Simulate switching to another project (new projectId) that happens to have the same request text:
    const projB = appReducer(projA, {
      type: 'RESTORE_SESSION',
      session: {
        v: 1,
        projectId: 'project-b-distinct',
        request: req,
        draft: projA.draft!,
        findingChanges: [],
        savedAt: '2026-12-13T05:00:00.000Z',
        view: 'review',
      },
    });
    expect(projB.projectId).toBe('project-b-distinct');

    // Late APPLY_AI_REVIEW from Project A must be ignored!
    const afterLate = appReducer(projB, {
      type: 'APPLY_AI_REVIEW',
      record: {
        projectId: projAId,
        text: req,
        review: {
          ...baseReview,
          findings: [
            ...baseReview.findings,
            {
              id: 'ai-stale-1',
              decision: 'budget',
              kind: 'item',
              label: 'unclear',
              value: 'Stale suggestion',
              spans: [],
              reason: 'From previous project.',
              source: 'ai',
            },
          ],
        },
        totalMs: 12,
        memoryProfile: 'warm',
        addedCount: 1,
      },
    });
    expect(afterLate.aiEnhanced).toBeNull();
    expect(afterLate.draft).toBe(projB.draft);
  });

  it('preserves manual edits and exclusions if matching-project AI enhancement finishes after editing', () => {
    const req = 'Build a boutique website with contact form.';
    let state = appReducer({ ...INITIAL_STATE, composerText: req }, { type: 'REVIEW_REQUEST' });
    state = appReducer(state, { type: 'EDIT_FIELD', key: 'exclusions', value: 'Online payments' });
    const baseReview = analyze(req);

    const enhanced = appReducer(state, {
      type: 'APPLY_AI_REVIEW',
      record: {
        projectId: state.projectId,
        text: req,
        review: baseReview,
        totalMs: 10,
        memoryProfile: 'warm',
        addedCount: 0,
      },
    });
    expect(enhanced.draft?.fields.find((f) => f.key === 'exclusions')?.value).toBe('Online payments');
    expect(enhanced.draft?.fields.find((f) => f.key === 'exclusions')?.edited).toBe(true);
  });
});
