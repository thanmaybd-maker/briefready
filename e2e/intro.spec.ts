import { expect, test, type Page } from './fixtures';

// The opening intro is skipped under automation; ?intro=1 forces it on.

const ROOM_ACTIONS = ['Read it word by word', 'Take a second look', 'Write the brief', 'Open BriefReady'];

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function walkThrough(page: Page) {
  await page.getByRole('button', { name: 'Take the tour' }).click({ timeout: 20_000 });
  for (const name of ROOM_ACTIONS) {
    await page.getByRole('button', { name }).click({ timeout: 10_000 });
  }
}

test.describe('Opening intro', () => {
  test('stays out of the way under automation unless forced', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
  });

  test('Esc skips straight to a usable app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);
    const input = page.getByLabel('Client request');
    await input.fill('Need a logo');
    await expect(input).toHaveValue('Need a logo');
    expect(errors).toEqual([]);
  });

  test('the Skip intro button skips straight to a usable app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await page.getByRole('button', { name: /Skip intro/ }).click();
    await expect(intro).toHaveCount(0);
    await page.getByLabel('Client request').fill('Need a logo');
    expect(errors).toEqual([]);
  });

  test('Start a brief flies through the window onto the app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    await page.getByRole('button', { name: 'Start a brief' }).click({ timeout: 20_000 });
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await page.getByLabel('Client request').fill('Need a logo');
    expect(errors).toEqual([]);
  });

  test('the tour goes room by room and lands on the app', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?intro=1');
    await walkThrough(page);
    await expect(page.getByRole('dialog', { name: 'BriefReady introduction' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reduced motion cuts between scenes and still reaches the app', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/?intro=1');
    await walkThrough(page);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await context.close();
  });
});

test.describe('Intro opened in a background tab', () => {
  test('the glyph title still appears once the tab is seen', async ({ page }) => {
    // A background tab gets no animation frames: hold every frame until the test "shows" the tab.
    await page.addInitScript(() => {
      const w = window as Window & { __held?: FrameRequestCallback[]; __hidden?: boolean; __show?: () => void };
      const real = window.requestAnimationFrame.bind(window);
      w.__held = [];
      w.__hidden = true;
      window.requestAnimationFrame = (cb: FrameRequestCallback) => {
        if (w.__hidden) { w.__held!.push(cb); return 0; }
        return real(cb);
      };
      w.__show = () => { w.__hidden = false; for (const cb of w.__held!.splice(0)) real(cb); };
    });
    await page.goto('/?intro=1');
    // The safety net brings the buttons while the tab is still hidden.
    await expect(page.locator('.intro--ready')).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => (window as Window & { __show?: () => void }).__show!());
    await expect(page.locator('canvas.intro-dots')).toHaveCount(1, { timeout: 5_000 });
    await expect(page.getByRole('button', { name: 'Start a brief' })).toBeVisible();
  });
});

test.describe('Intro timing and replay', () => {
  test('with no choice, the dots reveal the app by themselves after two minutes', async ({ page }) => {
    await page.clock.install();
    await page.goto('/?intro=1');
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    // Wall (4.2 s), its fade (0.65 s), then the dots; the 5 s safety net brings the buttons at the latest.
    await page.clock.fastForward(4_300);
    await page.clock.fastForward(700);
    await page.clock.fastForward(200);
    await page.clock.fastForward(5_100);
    const start = page.getByRole('button', { name: 'Start a brief' });
    await expect(start).toBeVisible();
    await page.clock.fastForward(118_000);
    await expect(intro).toBeVisible();
    await page.clock.fastForward(2_500);
    await page.clock.runFor(2_500);
    await expect(intro).toHaveCount(0);
    await expect(page.getByLabel('Client request')).toBeVisible();
  });

  test('upper-left BriefReady returns active work to the paste page; on blank landing page it replays intro; ordinary reload asks before resetting', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a modern website quickly');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    const changes = page.getByRole('heading', { name: 'What changed', exact: true });
    await expect(changes).toBeVisible();

    // Clicking BriefReady in upper-left while working returns to blank paste page without replaying intro.
    const wordmark = page.getByRole('button', { name: 'BriefReady', exact: true });
    await wordmark.click();
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await expect(page.getByLabel('Client request')).toHaveValue('');

    // Clicking BriefReady on the blank landing page replays the intro dialog on demand.
    await wordmark.click();
    await expect(intro).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);

    // Start a request again -> reload triggers browser confirmation dialog and resets cleanly on accept.
    await page.getByLabel('Client request').fill('Build a modern website quickly');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    let sawBeforeUnload = false;
    page.once('dialog', async (dialog) => {
      sawBeforeUnload = dialog.type() === 'beforeunload';
      await dialog.accept();
    });
    await page.reload();
    expect(sawBeforeUnload).toBe(true);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await expect(page.getByLabel('Client request')).toHaveValue('');
    await expect(intro).toHaveCount(0);
  });

  test('ordinary browser refresh from an active brief confirms, resets to blank without replaying the intro in a normal session, and Replay intro button works', async ({ page }) => {
    // Emulate an ordinary non-automation visitor so the intro plays on first entry and sessionStorage controls replay.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
    });
    await page.goto('/');
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await page.getByRole('button', { name: /Skip intro/ }).click();
    await expect(intro).toHaveCount(0);

    await page.getByLabel('Client request').fill('Build a 4-page bakery website with a contact form. Launch by 15 May.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    // Also open full editor to verify refresh asks to reload and clears active state from any workspace step.
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await page.reload();
    await expect(intro).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await expect(page.getByLabel('Client request')).toHaveValue('');
    expect(page.url()).not.toContain('tab=');

    // Deliberate Replay intro / wordmark click on blank page still replays the intro on demand.
    await page.getByRole('button', { name: 'Replay intro', exact: true }).click();
    await expect(intro).toBeVisible();
  });

  test('displays 3-model stack proof, Why chosen provenance, and export destination icons with zero horizontal overflow', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a modern website quickly. No blog.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();

    const proof = page.locator('.engine-proof summary');
    await expect(proof).toContainText('MiniLM');
    await expect(proof).toContainText('DeBERTa-v3');
    await expect(proof).toContainText('RoBERTa-SQuAD2');

    // Why chosen provenance on confirmed deliverable opens cleanly
    const delivWhy = page.locator('.bp-row', { hasText: 'Deliverable' }).locator('.why-chosen summary');
    await delivWhy.click();
    await expect(page.locator('.bp-row', { hasText: 'Deliverable' }).locator('.why-chosen__text')).toContainText(/deterministic grounding rules/i);
    await expect(page.locator('.bp-row', { hasText: 'Deliverable' }).locator('.why-chosen__text')).toContainText(/chars \d+–\d+/);

    // Export buttons are hidden before Finish review, then display destination icons after Finish review
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copy brief', exact: true }).locator('.btn-dest-icons')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy as AI prompt', exact: true }).locator('.btn-dest-icons')).toBeVisible();

    // Proceed to Step 3 Ready to send (skipping cards) and check client destination icons
    await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
    await expect(page.locator('.brief-page__status--done')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed:/ }).click();
    await expect(page.getByRole('button', { name: 'Copy message for the client', exact: true }).locator('svg')).toHaveCount(1);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
