import { expect, test } from './fixtures';

// Improvement 1 with the REAL reply engine (no mock): the client answers the numbered questions the app
// itself sent, the brief updates with quoted answers, the next client message asks only what is still
// open, and pasting the same reply twice applies nothing.
const REQUEST =
  'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. ' +
  'Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

function numberOf(message: string, pattern: RegExp): number {
  const line = message.split(/\r?\n/).find((l) => /^\s*\d+[.)]\s/.test(l) && pattern.test(l));
  expect(line, `the copied client message should ask about ${pattern}`).toBeTruthy();
  return Number(/^\s*(\d+)/.exec(line!)![1]);
}

test.describe('Improvement 1 — reply merge with the real engine', () => {
  test('numbered answers update the brief, close those questions, and a duplicate paste applies nothing', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }

    // The client answers in the order of the message the app copied.
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    const sent = await page.evaluate(() => navigator.clipboard.readText());
    const nDate = numberOf(sent, /date|go live|launch/i);
    const nBudget = numberOf(sent, /budget/i);
    const reply = `${nDate}. 20 Dec please\n${nBudget}. 45k is final\nAlso add a WhatsApp chat button. Thanks!`;

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();

    // Each proposed change is visible with the client's own words.
    const review = page.locator('.reply-review__col--changes');
    await expect(review.getByText('20 Dec please').first()).toBeVisible();
    await expect(review.getByText('45k is final').first()).toBeVisible();
    await expect(review.getByText(/WhatsApp chat button/).first()).toBeVisible();

    // I1.d with real engine: quote is highlighted in both original request and client reply.
    const budgetCard = page.locator('.reply-change-card', { hasText: 'Budget' });
    if (testInfo.project.name === 'desktop') {
      await budgetCard.getByRole('button', { name: /in request/i }).first().click();
      await expect(page.locator('.reply-review__col--request mark.quote-mark--active')).toContainText(/40-50k/i);
      await expect(page.locator('.reply-review__col--reply mark.quote-mark--active')).toContainText(/45k is final/i);
    } else {
      await budgetCard.getByRole('button', { name: 'Show in request' }).click();
      await expect(page.locator('.reply-mobile-sheet mark.quote-mark--active')).toContainText(/40-50k/i);
      await page.getByRole('button', { name: 'Back to changes' }).click();
      await budgetCard.getByRole('button', { name: 'Show in reply' }).click();
      await expect(page.locator('.reply-mobile-sheet mark.quote-mark--active')).toContainText(/45k is final/i);
      await page.getByRole('button', { name: 'Back to changes' }).click();
    }

    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    // I1.b: Sent questions status shows Answered for date & budget and Still open for the blog question.
    const sentStatus = page.getByRole('region', { name: 'Sent question status' });
    await expect(sentStatus).toBeVisible();
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /Christmas|exact date/i })).toContainText('Answered');
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /budget/i })).toContainText('Answered');
    await expect(sentStatus.locator('.reply-sent-status__row', { hasText: /blog/i })).toContainText('Still open');

    // B2: user can jump straight back into remaining question cards from Ready to send.
    await page.getByRole('button', { name: /Review \d+ remaining questions?/i }).click();
    await expect(page.getByRole('heading', { name: 'Client questions', exact: true })).toBeVisible();
    await expect(page.getByText(/Question 1 of \d+/)).toBeVisible();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }
    await expect(page.getByRole('heading', { name: 'Ready to send', exact: true })).toBeVisible();

    // The brief now carries the answers. Finish review unlocks Copy brief.
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const brief = await page.evaluate(() => navigator.clipboard.readText());
    expect(brief).toContain('20 Dec');
    expect(brief).toContain('45k');
    expect(brief).toMatch(/WhatsApp chat button/i);

    // Deadline and budget are no longer open; the blog question still is.
    await expect(page.getByRole('heading', { name: 'Still open' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Answer Deadline' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Answer Budget' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Answer Core features' })).toBeVisible();

    // The next client message asks only what is still open: no date, no budget question.
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await page.getByRole('button', { name: 'Copy message for the client', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
    const next = await page.evaluate(() => navigator.clipboard.readText());
    expect(next).not.toMatch(/What exact date/i);
    expect(next).not.toMatch(/maximum budget/i);
    expect(next).toMatch(/blog/i);

    // Full Editor Questions tab also displays Answered for answered sent questions and Still open for open ones.
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Client questions/i }).click();
    const editorAnswered = page.getByRole('region', { name: 'Answered client questions' });
    await expect(editorAnswered).toBeVisible();
    await expect(editorAnswered.locator('.reply-sent-status__row', { hasText: /Deadline/i })).toContainText('Answered');
    await expect(editorAnswered.locator('.reply-sent-status__row', { hasText: /Budget/i })).toContainText('Answered');
    await expect(page.locator('#questions-section .question-row', { hasText: 'Still open' }).first()).toBeVisible();

    // Pasting the same reply again changes nothing.
    await page.getByRole('button', { name: 'Client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByText(/This reply is already merged/i)).toBeVisible();
  });

  test('I1.e: cancel applies nothing, unclear changes start unticked, and unticked changes stay out of the brief', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }

    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    const sent = await page.evaluate(() => navigator.clipboard.readText());
    const nDate = numberOf(sent, /date|go live|launch/i);
    const nBudget = numberOf(sent, /budget/i);
    const reply = `${nDate}. 20 Dec please\n${nBudget}. maybe 45k, not sure yet`;

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();

    // Definite answer starts checked; hedged/unclear answer starts unticked.
    const deadlineCard = page.locator('.reply-change-card', { hasText: 'Deadline' });
    const unclearCard = page.locator('.reply-change-card--unclear');
    await expect(deadlineCard.locator('input[type="checkbox"]')).toBeChecked();
    await expect(unclearCard).toBeVisible();
    await expect(unclearCard.locator('.reply-kind-chip')).toHaveText('Unclear');
    await expect(unclearCard.locator('input[type="checkbox"]')).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Apply 1 change', exact: true })).toBeVisible();

    // Nothing applies without clicking Apply: Cancel leaves the brief untouched.
    await page.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(page.getByText('Brief updated from reply 1')).toHaveCount(0);
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const beforeBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(beforeBrief).not.toContain('20 Dec');
    expect(beforeBrief).not.toContain('45k');

    // Re-check and apply only the 1 ticked definite change: the unticked Unclear budget stays open.
    await page.getByRole('button', { name: 'Ask client', exact: true }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(reply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.locator('.reply-change-card--unclear input[type="checkbox"]')).not.toBeChecked();
    await page.getByRole('button', { name: 'Apply 1 change', exact: true }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const afterBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(afterBrief).toContain('20 Dec');
    expect(afterBrief).not.toContain('45k');
  });

  test('B10: Try an example reply fills a generated reply, labels it as an example, checks, applies, and marks Answered badges', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
    while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Ask the client/i }).click();
      await page.waitForTimeout(260);
    }

    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();

    const tryExampleBtn = page.getByRole('button', { name: 'Try an example reply' });
    await expect(tryExampleBtn).toBeVisible();
    await tryExampleBtn.click();

    await expect(page.getByText('Example reply, not from your client')).toBeVisible();
    await expect(tryExampleBtn).toHaveCount(0);

    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
    await expect(page.getByText(/Example reply preview — not from your client/i)).toBeVisible();
    await expect(page.locator('.reply-change-card input[type="checkbox"]').first()).toBeChecked();

    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByText('Brief updated from reply 1')).toBeVisible();

    const sentStatus = page.getByRole('region', { name: 'Sent question status' });
    await expect(sentStatus).toBeVisible();
    await expect(sentStatus.getByText('Answered', { exact: true }).first()).toBeVisible();
  });
});
