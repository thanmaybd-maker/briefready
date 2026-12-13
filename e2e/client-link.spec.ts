import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

test.describe('Unified Round 3 — Client Scope-Check Link & What Changed Summary', () => {
  test('previews client scope link, merges tapped answers, shows completion & 3-column What changed summary', async ({
    page,
  }, testInfo) => {
    await page.goto('/');

    const req = [
      'Need a website for my bakery in Pune with menu showcase and UPI payments.',
      'Phase 2: blog and loyalty program.',
      'No user login.',
    ].join(' ');

    await page.getByLabel('Client request').fill(req);
    await page.getByRole('button', { name: 'Review request' }).click();

    await page.getByRole('button', { name: /^Proceed: see what changed/i }).click();
    await expect(page.getByRole('heading', { name: /Launch, Later & Not Included/i })).toBeVisible();
    await page.getByText(/Client asking for extra features mid-project/i).click();
    await expect(page.getByRole('button', { name: /Copy scope reminder/i })).toBeVisible();
    await expect(page.locator('.scope-pushback-details__preview')).toContainText(/Launch scope/i);

    await page.getByRole('button', { name: /^Proceed:/i }).click();
    await page.getByRole('button', { name: 'Preview as client' }).click();

    const preview = page.getByRole('region', { name: 'Client scope confirmation view' });
    await expect(preview).toBeVisible();

    // Tap first option under Question 1
    const firstOpt = preview.locator('.client-check__opt').first();
    await firstOpt.click();
    await expect(firstOpt).toHaveAttribute('aria-pressed', 'true');

    // Feed tapped answer directly into BriefReady's real 3-column reply merge
    await preview.getByRole('button', { name: /Review & merge reply in BriefReady/i }).click();
    await expect(page.getByRole('heading', { name: /Review changes from Reply/i })).toBeVisible();
    await page.getByRole('button', { name: /^Apply \d+ changes?$/i }).click();

    const axeRes = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
    expect(
      axeRes.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
      `axe on ${testInfo.project.name} merged client link flow`,
    ).toEqual([]);

    // Verify no horizontal overflow on desktop or mobile
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noOverflow).toBe(true);
  });

  test('renders standalone client view directly from copied #client= hash link', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.getByRole('button', { name: 'Try messy WhatsApp chat' }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/i }).click();
    await page.getByRole('button', { name: /^Proceed:/i }).click();

    await page.getByRole('button', { name: 'Interactive link' }).click();
    await page.getByText('Share a fixed copy instead').click();
    await page.getByRole('button', { name: 'Copy offline link' }).click();
    const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedUrl).toContain('#client=');

    await page.goto(copiedUrl);
    const standalone = page.getByRole('region', { name: 'Client scope confirmation view' });
    await expect(standalone).toBeVisible();
    await expect(standalone.getByRole('button', { name: /Open BriefReady workspace/i })).toBeVisible();

    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noOverflow).toBe(true);

    await standalone.getByRole('button', { name: /Open BriefReady workspace/i }).click();
    await expect(page.getByLabel('Client request')).toBeVisible();
  });

  test('standalone client link has zero axe/overflow at 320px and corrupted hash shows dismissible recovery banner', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.getByRole('button', { name: 'Try messy WhatsApp chat' }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/i }).click();
    await page.getByRole('button', { name: /^Proceed:/i }).click();

    await page.getByRole('button', { name: 'Interactive link' }).click();
    await page.getByText('Share a fixed copy instead').click();
    await page.getByRole('button', { name: 'Copy offline link' }).click();
    const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());

    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(copiedUrl);
    const standalone = page.getByRole('region', { name: 'Client scope confirmation view' });
    await expect(standalone).toBeVisible();

    const firstOpt = standalone.locator('.client-check__opt').first();
    await firstOpt.click();
    await expect(standalone.getByText(/Reply ready to send/i)).toBeVisible();

    const noOverflow320 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noOverflow320).toBe(true);

    const axeStandalone = await new AxeBuilder({ page }).disableRules(['color-contrast-enhanced']).analyze();
    expect(
      axeStandalone.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
      `axe on ${testInfo.project.name} standalone 320px`,
    ).toEqual([]);

    // Corrupted/truncated client hash shows visible recovery alert and dismiss clears it cleanly
    await page.goto('/#client=CORRUPTED_TRUNCATED_LINK!!!');
    const alert = page.getByRole('alert').filter({ hasText: /incomplete or corrupted/i });
    await expect(alert).toBeVisible();
    await alert.getByRole('button', { name: 'Dismiss' }).click();
    await expect(alert).toHaveCount(0);
    expect(await page.evaluate(() => window.location.hash)).toBe('');
  });
});
