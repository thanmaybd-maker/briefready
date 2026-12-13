import { expect, test } from './fixtures';

const REQUEST_TEXT =
  'Need a website for Crumbs Bakery. Maybe 4 or 5 pages? Launch by 12 Dec or 19 Dec. Need online booking.';

const REPLY_1 = [
  '[10/12/26, 9:41 pm] Riya: 1. 5 pages is fine',
  '2. Go with 19 Dec for launch',
].join('\n');

const REPLY_2 = '3. Add Instagram feed integration please';

function installMockReplyEngine() {
  return () => {
    window.__briefReadyReplyEngine = {
      analyzeReply: (conv, review, draft, replyText) => {
        const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
        const dup = conv.replies.find((r) => norm(r.text) === norm(replyText));
        if (dup) {
          return {
            replyIndex: dup.index,
            text: replyText,
            changes: [],
            unmatched: [],
            duplicateOf: dup.index,
            stillOpenQuestionIds: [],
          };
        }
        const replyIndex = conv.replies.length + 1;
        const doc = `reply-${replyIndex}` as const;
        const changes = [];
        const sentIds = draft.sentQuestionIds ?? draft.questions.map((q) => q.id);

        if (replyText.includes('5 pages is fine')) {
          const phrase = '5 pages is fine';
          const start = replyText.indexOf(phrase);
          const pagesField = draft.fields.find((f) => f.key === 'pages');
          changes.push({
            id: `${doc}:pages:${start}-${start + phrase.length}`,
            decision: 'pages' as const,
            kind: 'answers' as const,
            before: {
              value: pagesField?.value ?? null,
              label: 'unclear' as const,
              findingIds: [],
              quotes: [],
            },
            after: { value: '5 pages', label: 'confirmed' as const },
            quotes: [{ doc, start, end: start + phrase.length, text: phrase }],
            answersQuestionId: draft.questions.find((q) => q.decision === 'pages')?.id ?? sentIds[0],
            reason: 'Answers question 1 about page count.',
            touchesEditedField: Boolean(pagesField?.edited),
            defaultAccept: true,
          });
        }
        if (replyText.includes('Go with 19 Dec for launch')) {
          const phrase = 'Go with 19 Dec for launch';
          const start = replyText.indexOf(phrase);
          const dlField = draft.fields.find((f) => f.key === 'deadline');
          const origQuote = '19 Dec';
          const reqStart = review.request.indexOf(origQuote);
          changes.push({
            id: `${doc}:deadline:${start}-${start + phrase.length}`,
            decision: 'deadline' as const,
            kind: 'resolves' as const,
            before: {
              value: dlField?.value ?? null,
              label: 'unclear' as const,
              findingIds: [],
              quotes:
                reqStart >= 0
                  ? [{ doc: 'request' as const, start: reqStart, end: reqStart + origQuote.length, text: origQuote }]
                  : [],
            },
            after: { value: '19 December 2026', label: 'confirmed' as const },
            quotes: [{ doc, start, end: start + phrase.length, text: phrase }],
            answersQuestionId: draft.questions.find((q) => q.decision === 'deadline')?.id,
            reason: 'Resolves the conflicting launch dates.',
            touchesEditedField: Boolean(dlField?.edited),
            defaultAccept: true,
          });
        }
        if (replyText.includes('Instagram feed integration')) {
          const phrase = 'Add Instagram feed integration please';
          const start = replyText.indexOf(phrase);
          changes.push({
            id: `${doc}:integrations:${start}-${start + phrase.length}`,
            decision: 'integrations' as const,
            kind: 'adds' as const,
            before: { value: null, label: 'missing' as const, findingIds: [], quotes: [] },
            after: { value: 'Instagram feed integration', label: 'confirmed' as const },
            quotes: [{ doc, start, end: start + phrase.length, text: phrase }],
            reason: 'Adds new requested integration.',
            touchesEditedField: false,
            defaultAccept: true,
          });
        }

        const answered = new Set(changes.map((c) => c.answersQuestionId).filter(Boolean));
        return {
          replyIndex,
          text: replyText,
          changes,
          unmatched: [],
          stillOpenQuestionIds: sentIds.filter((id) => !answered.has(id)),
        };
      },
      applyReply: (conv, review, draft, analysis, acceptedIds, choices = {}) => {
        if (analysis.duplicateOf !== undefined) return { conversation: conv, review, draft };
        const acceptedSet = new Set(acceptedIds);
        const applied = analysis.changes.filter(
          (c) =>
            acceptedSet.has(c.id) &&
            !(c.touchesEditedField && (choices[c.id] ?? 'keep-mine') === 'keep-mine'),
        );
        const nextReply = { index: analysis.replyIndex, text: analysis.text };
        const conversation = { ...conv, replies: [...conv.replies, nextReply] };

        const newFindings = [...review.findings];
        for (const c of applied) {
          if (c.after.value) {
            newFindings.push({
              id: `f-${c.id}`,
              decision: c.decision,
              kind: 'item',
              label: 'confirmed',
              value: c.after.value,
              spans: c.quotes,
              reason: c.reason,
              source: 'rules',
            });
          }
        }

        const nextReview = { ...review, replies: conversation.replies, findings: newFindings };
        const nextFields = draft.fields.map((f) => {
          const hit = applied.find((c) => c.decision === f.key);
          if (!hit) return f;
          return { ...f, value: hit.after.value };
        });
        const answeredSet = new Set(applied.map((c) => c.answersQuestionId).filter(Boolean));
        const nextQuestions = draft.questions.filter((q) => !answeredSet.has(q.id));
        const nextDraft = {
          ...draft,
          fields: nextFields,
          questions: nextQuestions,
        };
        return { conversation, review: nextReview, draft: nextDraft };
      },
    };
  };
}

test.describe('Improvement 1 — Client reply merge end-to-end', () => {
  test('copy -> paste reply -> 3-col / mobile review -> apply -> export -> reload -> undo -> second reply -> duplicate', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(installMockReplyEngine());
    await page.goto('/');

    await page.getByLabel('Client request').fill(REQUEST_TEXT);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Manually edit Pages in Full Editor so touchesEditedField edit protection triggers
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Pages or screens' }).click();
    const pagesBox = page.getByLabel('Pages or screens', { exact: true });
    await pagesBox.fill('Custom 4 boutique pages');
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();

    // Walk Brief -> What changed -> Client questions -> Ready to send
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }

    // U4 discoverable entry point after Copy message for the client
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    await expect(page.getByText('Client replied? Paste it here')).toBeVisible();
    await page.getByRole('button', { name: 'Paste client reply' }).click();

    // Empty check reply disabled
    await expect(page.getByRole('button', { name: 'Check reply' })).toBeDisabled();
    await page.getByLabel(/Paste the client's reply/i).fill(REPLY_1);
    await page.getByRole('button', { name: 'Check reply' }).click();

    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();

    if (testInfo.project.name === 'desktop') {
      const reqBox = await page.locator('.reply-review__col--request').boundingBox();
      const chBox = await page.locator('.reply-review__col--changes').boundingBox();
      const repBox = await page.locator('.reply-review__col--reply').boundingBox();
      expect(reqBox && chBox && repBox).toBeTruthy();
      expect(reqBox!.x).toBeLessThan(chBox!.x);
      expect(chBox!.x).toBeLessThan(repBox!.x);

      // I1.d: clicking the deadline quote highlights the matching verbatim quote in BOTH columns
      await page.getByRole('button', { name: /19 Dec.*in request/i }).click();
      await expect(page.locator('.reply-review__col--request mark.quote-mark--active')).toContainText('19 Dec');
      await expect(page.locator('.reply-review__col--reply mark.quote-mark--active')).toContainText('Go with 19 Dec for launch');
    } else {
      const deadlineCard = page.locator('.reply-change-card', { hasText: 'Deadline' });
      await deadlineCard.getByRole('button', { name: 'Show in request' }).click();
      await expect(page.locator('.reply-mobile-sheet mark.quote-mark--active')).toContainText('19 Dec');
      await page.getByRole('button', { name: 'Back to changes' }).click();

      await deadlineCard.getByRole('button', { name: 'Show in reply' }).click();
      await expect(page.locator('.reply-mobile-sheet mark.quote-mark--active')).toContainText('Go with 19 Dec for launch');
      await page.getByRole('button', { name: 'Back to changes' }).click();
    }

    // Edited field keeps "Keep my wording" selected by default
    await expect(page.getByRole('radio', { name: 'Keep my wording' })).toBeChecked();

    await page.getByRole('button', { name: /Apply 2 changes/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    // I1.b: Sent questions status shows Answered for the resolved deadline question and Still open for remaining ones
    const sentStatus = page.getByRole('region', { name: 'Sent question status' });
    await expect(sentStatus).toBeVisible();
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /date|launch/i })).toContainText('Answered');
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: 'Still open' }).first()).toBeVisible();

    // Return to Brief step in Simple View so Copy brief & resolved fields are visible
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Export contains reply's resolved deadline AND preserved manual edit (unlocked after Finish review)
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('19 December 2026');
    expect(clip).toContain('Custom 4 boutique pages');

    // Reload keeps the merged reply
    page.once('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.getByText('19 December 2026').first()).toBeVisible();
    await expect(page.getByText('From client reply').first()).toBeVisible();

    // ProofLedger conversation chips (Request / Reply 1)
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'View original' }).click();
    }
    const docChips = page.getByRole('group', { name: 'Conversation messages' });
    await expect(docChips.getByRole('button', { name: 'Request' })).toBeVisible();
    await expect(docChips.getByRole('button', { name: 'Reply 1' })).toBeVisible();
    await docChips.getByRole('button', { name: 'Reply 1' }).click();
    await expect(page.locator('#proof-ledger')).toContainText('Go with 19 Dec for launch');

    // Second reply + duplicate detection
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(REPLY_2);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: /Apply 1 change/i }).click();
    await expect(page.getByText('Brief updated from reply 2')).toBeVisible();

    // Undo reply 2 restores back cleanly
    await page.getByRole('button', { name: 'Undo' }).first().click();
    await expect(page.getByText('Reply changes undone')).toBeVisible();

    // Duplicate reply 1 paste shows "This reply is already merged"
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(REPLY_1);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByText(/This reply is already merged/i)).toBeVisible();
  });
});
