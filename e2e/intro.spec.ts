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

  test('the BriefReady wordmark replays the intro over the current step; an ordinary reload clears the brief and skips the intro', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a modern website quickly');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    const changes = page.getByRole('heading', { name: 'What changed', exact: true });
    await expect(changes).toBeVisible();

    const wordmark = page.getByRole('button', { name: 'BriefReady', exact: true });
    await wordmark.click();
    const intro = page.getByRole('dialog', { name: 'BriefReady introduction' });
    await expect(intro).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);
    await expect(changes).toBeVisible();
    await expect(wordmark).toBeFocused();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await expect(page.getByLabel('Client request')).toHaveValue('');
    await expect(intro).toHaveCount(0);
  });

  test('ordinary browser refresh from an active brief resets to a blank request without replaying the intro in a normal session', async ({ page }) => {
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

    // Also open full editor to verify refresh clears active state from any workspace step.
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();

    await page.reload();
    await expect(intro).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Turn a client request into a brief' })).toBeVisible();
    await expect(page.getByLabel('Client request')).toHaveValue('');
    expect(page.url()).not.toContain('tab=');

    // Deliberate brand wordmark click still replays the intro on demand.
    await page.getByRole('button', { name: 'BriefReady', exact: true }).click();
    await expect(intro).toBeVisible();
  });
});
