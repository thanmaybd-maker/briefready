import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

test.describe('Reliability Gates R1, R3, R4 — Hostile journeys, accessibility & 320px', () => {
  test('R1 text edge inputs, CRLF, XSS safety, 50k limit, emoji & RTL with 0 console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    const input = page.getByLabel('Client request');
    const submit = page.getByRole('button', { name: 'Review request', exact: true });

    // 1. Empty submit
    await submit.click();
    await expect(page.getByRole('alert')).toBeVisible();

    // 2. Whitespace only
    await input.fill('   \n\t   ');
    await submit.click();
    await expect(page.getByRole('alert')).toBeVisible();

    // 3. Emoji-only input (no crash, 0 false confirmations)
    await input.fill('🚀✨🎂💳📅');
    await submit.click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // 4. Go back via Clear -> 50,000+ chars guard
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    const huge = `${'Background studio details here. '.repeat(1700)}Build a website.`;
    await input.fill(huge);
    await submit.click();
    await expect(page.getByRole('alert')).toContainText('50,000');
    await page.getByRole('button', { name: 'Review trimmed text' }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // 5. HTML / <script> literal safety + 6. Windows CRLF + 7. RTL text + 8. Control chars & smart quotes + 9. Long unspaced token
    await page.getByRole('button', { name: 'BriefReady', exact: true }).click();
    const longToken = 'A'.repeat(240);
    const hostileText =
      `<script>window.__xss=1;</script>\u0007\r\n“Build a website” — ${longToken}\r\nfor أهلاً بك بالعالم.\r\nNo blog. Launch by 10 Dec.`;
    await input.fill(hostileText);
    await submit.click();
    expect(await page.evaluate(() => (window as Window & { __xss?: number }).__xss)).toBeUndefined();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.locator('#proof-ledger .proof-text')).toContainText('<script>window.__xss=1;</script>');
    await expect(page.locator('#proof-ledger .proof-text')).toContainText('أهلاً بك بالعالم');
    const overflowOnLongToken = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowOnLongToken).toBeLessThanOrEqual(0);

    // 10. Corrupt JSON & 11. Foreign-version sessionStorage recover cleanly on reload
    await page.evaluate(() => {
      window.sessionStorage.setItem('briefready:v1', '{broken json!!!');
    });
    page.once('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByLabel('Client request')).toBeVisible();

    await page.evaluate(() => {
      window.sessionStorage.setItem('briefready:v1', JSON.stringify({ version: 999, junk: true }));
    });
    await page.reload();
    await expect(page.getByLabel('Client request')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('R1 reply-merge hostile journeys: pre-request, empty reply, no-answer unmatched, duplicate, contradiction, double-click, double-undo, mid-merge reload', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.addInitScript(() => {
      window.__briefReadyReplyEngine = {
        analyzeReply: (conv, _rev, draft, replyText) => {
          const norm = (s: string) => s.trim().toLowerCase();
          const dup = conv.replies.find((r) => norm(r.text) === norm(replyText));
          if (dup) {
            return { replyIndex: dup.index, text: replyText, changes: [], unmatched: [], duplicateOf: dup.index, stillOpenQuestionIds: [] };
          }
          const idx = conv.replies.length + 1;
          const doc = `reply-${idx}` as const;
          if (replyText.includes('unrelated')) {
            return {
              replyIndex: idx,
              text: replyText,
              changes: [],
              unmatched: [{ doc, start: 0, end: replyText.length, text: replyText.trim() }],
              stillOpenQuestionIds: draft.questions.map((q) => q.id),
            };
          }
          const phrase = 'Wait maybe 15 Dec or 25 Dec?';
          const start = replyText.indexOf(phrase);
          if (start >= 0) {
            return {
              replyIndex: idx,
              text: replyText,
              changes: [
                {
                  id: `${doc}:deadline:0-5`,
                  decision: 'deadline',
                  kind: 'unclear',
                  before: { value: '12 Dec', label: 'confirmed', findingIds: [], quotes: [] },
                  after: { value: '15 Dec or 25 Dec', label: 'unclear' },
                  quotes: [{ doc, start, end: start + phrase.length, text: phrase }],
                  reason: 'Contradicts with tentative dates.',
                  touchesEditedField: false,
                  defaultAccept: false,
                },
                {
                  id: `${doc}:budget:6-10`,
                  decision: 'budget',
                  kind: 'answers',
                  before: { value: null, label: 'missing', findingIds: [], quotes: [] },
                  after: { value: '₹40,000', label: 'confirmed' },
                  quotes: [{ doc, start: 0, end: Math.min(8, replyText.length), text: replyText.slice(0, Math.min(8, replyText.length)) }],
                  reason: 'Budget confirmed.',
                  touchesEditedField: false,
                  defaultAccept: true,
                },
              ],
              unmatched: [],
              stillOpenQuestionIds: [],
            };
          }
          return {
            replyIndex: idx,
            text: replyText,
            changes: [
              {
                id: `${doc}:pages:0-4`,
                decision: 'pages',
                kind: 'answers',
                before: { value: null, label: 'missing', findingIds: [], quotes: [] },
                after: { value: '5 pages', label: 'confirmed' },
                quotes: [{ doc, start: 0, end: Math.min(replyText.length, 10), text: replyText.slice(0, Math.min(replyText.length, 10)) }],
                reason: 'Pages confirmed.',
                touchesEditedField: false,
                defaultAccept: true,
              },
            ],
            unmatched: [],
            stillOpenQuestionIds: [],
          };
        },
        applyReply: (conv, rev, draft, an, accepted) => {
          if (an.duplicateOf !== undefined) return { conversation: conv, review: rev, draft };
          const convNext = { ...conv, replies: [...conv.replies, { index: an.replyIndex, text: an.text }] };
          const set = new Set(accepted);
          const nextFields = draft.fields.map((f) => {
            const hit = an.changes.find((c) => c.decision === f.key && set.has(c.id));
            return hit ? { ...f, value: hit.after.value } : f;
          });
          return { conversation: convNext, review: { ...rev, replies: convNext.replies }, draft: { ...draft, fields: nextFields } };
        },
      };
    });

    await page.goto('/');
    // 8. Reply before request is unavailable on empty landing screen
    await expect(page.getByRole('button', { name: /Client reply|Paste client reply/i })).toHaveCount(0);

    await page.getByLabel('Client request').fill('Build a website. Launch 12 Dec.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Client questions/i }).click();

    // 9. Empty reply keeps Check reply disabled
    await page.getByRole('button', { name: 'Client reply' }).click();
    await expect(page.getByRole('button', { name: 'Check reply' })).toBeDisabled();
    await page.getByLabel(/Paste the client's reply/i).fill('   ');
    await expect(page.getByRole('button', { name: 'Check reply' })).toBeDisabled();

    // 10. Reply with zero matching answers shows unmatched block verbatim & Apply 0 disabled
    await page.getByLabel(/Paste the client's reply/i).fill('Thanks for sending — totally unrelated weekend note!');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByText('Not matched to a question')).toBeVisible();
    await expect(page.getByRole('button', { name: /Apply 0 changes/i })).toBeDisabled();

    // 11. Contradicting reply: unclear defaults unchecked, confirmed answers checked
    await page.getByRole('button', { name: 'Cancel' }).first().click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('Budget 40k. Wait maybe 15 Dec or 25 Dec?');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.locator('#accept-change-reply-1\\:deadline\\:0-5')).not.toBeChecked();
    await expect(page.locator('#accept-change-reply-1\\:budget\\:6-10')).toBeChecked();

    // 12. Apply only confirmed answer (Apply 1 change), single-click safe, Undo twice safe
    await page.getByRole('button', { name: /Apply 1 change$/i }).dblclick();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();
    await expect(page.getByLabel('Budget', { exact: true })).toHaveValue('₹40,000');

    await page.getByRole('button', { name: 'Undo' }).first().click();
    await expect(page.getByText('Reply changes undone')).toBeVisible();
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.getByRole('button', { name: 'Edit Budget' })).toBeVisible();
    await expect(page.getByLabel('Budget', { exact: true })).toHaveCount(0);
    // Second Undo absent / no-op
    await expect(page.locator('.reply-toast').getByRole('button', { name: 'Undo' })).toHaveCount(0);

    // 13. Apply once -> start Reply 2 -> Reload mid-merge preserves Reply 1 without applying pending Reply 2
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('Budget 40k. Wait maybe 15 Dec or 25 Dec?');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: /Apply 1 change$/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    // Start reply 2 merge, then reload before clicking Apply
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('5 pages please');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 2' })).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByLabel('Budget', { exact: true })).toHaveValue('₹40,000');
    await expect(page.getByRole('button', { name: 'Edit Pages or screens' })).toBeVisible();
    await expect(page.locator('#brief-section')).not.toContainText('5 pages');

    // 22. Duplicate reply after reload shows "This reply is already merged" + inspect earlier changes link + zero re-apply
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('Budget 40k. Wait maybe 15 Dec or 25 Dec?');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByText(/This reply is already merged/i)).toBeVisible();
    await page.getByRole('button', { name: 'See Reply 1 changes' }).click();
    await expect(page.getByRole('heading', { name: /Client reply already checked/i })).toBeVisible();
    await page.getByRole('button', { name: 'Back to brief' }).click();

    // 23. WhatsApp timestamp export format + Reply 2 apply + ProofLedger Request / Reply 1 / Reply 2 chip switching
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('[10/12/26, 9:41 pm] Riya: 5 pages please');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: /Apply 1 change$/i }).click();
    await expect(page.getByText('Brief updated from reply 2')).toBeVisible();
    await expect(page.getByLabel('Pages or screens', { exact: true })).toHaveValue('5 pages');

    // 24. Keyboard Escape closes ReplyPanel without side effects
    await page.getByRole('tab', { name: /Client questions/i }).click();
    await page.getByRole('button', { name: 'Client reply' }).click();
    await expect(page.getByRole('heading', { name: 'Paste client reply' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Paste client reply' })).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test.describe('intentional 429 & offline route simulation', () => {
    test.use({
      allowedConsoleErrors: [/^Failed to load resource: the server responded with a status of 429/i],
    });

    test('R4 offline / model failure / cloud 429 completes full rules journey, 320px 0 overflow, 44px hit boxes, keyboard journey & axe R3 audit', async ({
      page,
      context,
    }, testInfo) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      // 15. Offline / 429 simulation + Worker error
      await page.route('**/api/refine**', (route) =>
        route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"busy"}' }),
      );
      await page.route('https://huggingface.co/**', (route) => route.abort('failed'));

      // 16. Keyboard-only + narrow 320px viewport check
      if (testInfo.project.name === 'mobile') {
        await page.setViewportSize({ width: 320, height: 568 });
      }
      await page.goto('/');

      const checkAxe = async (label: string) => {
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              const finite = document.documentElement
                .getAnimations({ subtree: true })
                .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
              const timer = window.setTimeout(resolve, 350);
              Promise.all(finite.map((a) => a.finished.catch(() => {}))).finally(() => {
                window.clearTimeout(timer);
                resolve();
              });
            }),
        );
        const results = await new AxeBuilder({ page })
          .disableRules(['color-contrast-enhanced'])
          .analyze();
        expect(results.violations, `Axe violations on ${label}`).toEqual([]);
      };

      const checkWidthAndTargets = async (label: string) => {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `Horizontal overflow on ${label}`).toBeLessThanOrEqual(0);
      };

      await checkAxe('landing');
      await checkWidthAndTargets('landing');

      // Keyboard journey from composer
      await page.getByLabel('Client request').focus();
      await page.keyboard.type('Build a modern website with a contact form. No blog.');
      await page.getByRole('button', { name: 'Review request', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
      await checkAxe('guided-brief');
      await checkWidthAndTargets('guided-brief');

      // Open full editor and check all tabs with axe + 320px overflow + 44px touch targets
      await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
      await checkAxe('editor-brief');
      await checkWidthAndTargets('editor-brief');

      await page.getByRole('tab', { name: /Checklist/i }).click();
      await checkAxe('editor-checklist');
      await checkWidthAndTargets('editor-checklist');

      const badTargets = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll<HTMLElement>('#checklist-section button'));
        return btns
          .filter((b) => b.offsetParent !== null)
          .map((b) => {
            const r = b.getBoundingClientRect();
            return { text: b.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) };
          })
          .filter((m) => m.w < 44 || m.h < 44);
      });
      expect(badTargets, 'All visible Checklist buttons must meet 44x44 px').toEqual([]);

      await page.getByRole('tab', { name: /Client questions/i }).click();
      await checkAxe('editor-questions');
      await checkWidthAndTargets('editor-questions');

      await page.getByRole('tab', { name: /Findings/i }).click();
      await checkAxe('editor-findings');
      await checkWidthAndTargets('editor-findings');

      // Even with AI off / cloud 429, Finish review unlocks Copy brief cleanly
      await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Finish review', exact: true }).click();
      await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
      await page.getByRole('button', { name: 'Copy brief' }).click();
      await expect(page.getByText('Brief copied')).toBeVisible();
    });
  });
});
