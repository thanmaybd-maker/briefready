import { describe, expect, it } from 'vitest';
import { analyze, analyzeReply, applyReply, createDraft, recordSentQuestions } from './index';

const now = new Date('2026-12-13T12:00:00Z');
const base = 'Build a website for a vet clinic. Include appointment booking and live chat.';

function setup(request = base, noQuestions = false) {
  const review = analyze(request, { now });
  const draft = createDraft(review);
  const sent = recordSentQuestions(noQuestions ? { ...draft, questions: [] } : draft);
  const conversation = { request, replies: [] };
  const read = (text: string) => analyzeReply(conversation, review, sent, text, { now });
  const apply = (text: string) => {
    const a = read(text);
    return applyReply(conversation, review, sent, a, a.changes.filter(c => c.defaultAccept).map(c => c.id));
  };
  return { review, sent, conversation, read, apply };
}

describe('reply values and contradictions', () => {
  it.each([
    'Project budget is not $4500.',
    'The project budget isn’t ₹45,000.',
    'Budget is not 45000.',
  ])('does not confirm a rejected initial price in %s', text => {
    const { review } = setup(text);
    expect(review.decisions.find(f => f.key === 'budget')?.label).not.toBe('confirmed');
  });

  it('confirms 35k without conflict on trailing negation "Budget 35k max, not 50k."', () => {
    const { review } = setup('Build a dental clinic website. Budget 35k max, not 50k.');
    const b = review.brief.find(f => f.key === 'budget');
    expect(b?.value).toBe('35k');
    expect(review.findings.some(f => f.decision === 'budget' && f.kind === 'conflict')).toBe(false);
  });

  it('keeps a stated price separate from a rejected alternative', () => {
    const { apply } = setup();
    const result = apply('The budget is $3800, not $4500.');
    expect(result.draft.fields.find(f => f.key === 'budget')?.value).toBe('$3800');
    expect(result.draft.fields.find(f => f.key === 'exclusions')?.value).toBeNull();
  });

  it('distinguishes currencies even for identical figures', () => {
    const { read, apply } = setup(base + ' Project budget is $4,500.');
    const text = 'Actually our project budget is ₹4,500.';
    expect(read(text).changes[0]).toMatchObject({ kind: 'changes', defaultAccept: true });
    expect(apply(text).draft.fields.find(f => f.key === 'budget')?.value).toBe('₹4,500');
    expect(read('Budget is USD 4500.').changes[0]?.kind).toBe('restates');
  });

  it.each(["The budget is not $4500, it's $3600.", 'The budget isn’t $4500. It is $3600.'])('keeps the replacement in %s', text => {
    const { apply } = setup();
    const result = apply(text);
    expect(result.draft.fields.find(f => f.key === 'budget')?.value).toBe('$3600');
    expect(result.review.grounding.ok).toBe(true);
  });

  it('never confirms a rejected figure or date', () => {
    const { read } = setup();
    expect(read('The budget is not $4500.').changes.some(c => c.defaultAccept)).toBe(false);
    expect(read('Do not launch on June 17, 2027.').changes.some(c => c.defaultAccept)).toBe(false);
  });

  it.each([
    ['Budget: $4,500.\nBudget: $3,600.', 'budget'],
    ['Launch on June 17, 2027.\nLaunch on June 23, 2027.', 'deadline'],
    ['Budget $4500.\nBudget £4500.', 'budget'],
  ])('keeps conflicting answers open for %s', (text, decision) => {
    const { read, apply } = setup();
    const parsed = read(text);
    expect(parsed.changes).toHaveLength(2);
    expect(parsed.changes.every(c => !c.defaultAccept && c.kind === 'unclear')).toBe(true);
    expect(parsed.stillOpenQuestionIds).toContain('q-' + decision);
    expect(apply(text).draft.fields.find(f => f.key === decision)?.value).toBeNull();
  });

  it('keeps unrelated changes and distinguishes repeated answers from corrections', () => {
    const { read, apply } = setup();
    const changes = read('Please add a blog.\nNo blog.\nBudget $3900.').changes;
    expect(changes.filter(c => c.defaultAccept).map(c => c.decision)).toEqual(['budget']);
    expect(apply('Budget $4900.\nActually our budget is $3800.').draft.fields.find(f => f.key === 'budget')?.value).toBe('$3800');
    expect(read('Budget $4900.\nBudget $4,900.').changes.filter(c => c.defaultAccept)).toHaveLength(1);
    expect(read('Add a contact form.\nNo contact page.').changes.filter(c => c.defaultAccept)).toHaveLength(2);
  });
});

describe('scope receipts', () => {
  it.each(['legacy', 'current'])('records only a matching %s confirmation with zero questions', format => {
    const { sent, read, apply, review, conversation } = setup(base, true);
    const id = sent.sentScopeId!;
    const text = format === 'legacy' ? 'Scope ' + id + ' confirmed: Launch vs Phase 2 looks good.' : '[Scope ' + id + ']\r\nScope confirmed.';
    expect(read(text)).toMatchObject({ scopeConfirmation: id, changes: [], unmatched: [] });
    expect(apply(text).conversation.replies[0]?.text).toBe(text);
    const stale = { ...sent, sentScopeId: id === '#DEAD' ? '#BEEF' : '#DEAD' };
    expect(analyzeReply(conversation, review, stale, text)).toMatchObject({ scopeMismatch: true, changes: [] });
    expect(applyReply(conversation, review, stale, read(text), []).conversation).toBe(conversation);
    expect(analyzeReply(conversation, review, createDraft(review), text).scopeMismatch).toBe(true);
  });

  it('does not infer confirmation from a bare marker, unversioned text or a qualified reply', () => {
    const { sent, read } = setup();
    for (const text of ['[Scope ' + sent.sentScopeId + ']', 'Scope confirmed.', '[Scope ' + sent.sentScopeId + ']\nScope confirmed.\nExcept booking.']) {
      expect(read(text)).not.toHaveProperty('scopeConfirmation');
    }
  });

  it('refuses stale numbered claims even if a current marker is appended', () => {
    const { sent, read, conversation, review } = setup();
    const text = '1. 17 June 2027\n[Scope ' + sent.sentScopeId + ']';
    const analysis = read(text);
    const stale = { ...sent, sentScopeId: sent.sentScopeId === '#DEAD' ? '#BEEF' : '#DEAD' };
    expect(read(text + '\n[Scope ' + stale.sentScopeId + ']').scopeMismatch).toBe(true);
    expect(applyReply(conversation, review, stale, analysis, analysis.changes.map(c => c.id)).conversation).toBe(conversation);
  });
});
