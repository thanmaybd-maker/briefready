import { expect, test } from './fixtures';

const MIXED_REQUEST =
  'Build a website with a contact form and booking calendar. No blog.';

test.describe('Improvement 2 — Launch scope vs Later (phase 2)', () => {
  test('Checklist separates Launch scope, Later (phase 2), Not included, persists Move across reload, and exports show both sections', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByLabel('Client request').fill(MIXED_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await page.getByRole('tab', { name: /Checklist/i }).click();
    const launchList = page.getByRole('list', { name: 'Deliverables' });
    const excludedList = page.getByRole('list', { name: 'Not included' });
    await expect(launchList).toBeVisible();
    await expect(excludedList).toBeVisible();

    // Move "Booking and appointments" to Later (phase 2)
    await page.getByRole('button', { name: /Move to later.*"Booking and appointments"/i }).click();
    const laterList = page.getByRole('list', { name: 'Later (phase 2)' });
    await expect(laterList).toBeVisible();
    await expect(laterList.getByRole('textbox', { name: /Booking and appointments/ })).toHaveValue('Booking and appointments');

    // Brief shows Later (phase 2) item under Core features
    await page.getByRole('tab', { name: /^Brief\b/ }).click();
    await expect(page.locator('#brief-section').getByText('Later (phase 2):')).toBeVisible();
    await expect(page.locator('#brief-section .brief-later-row').getByText('Booking and appointments', { exact: true })).toBeVisible();

    // Exports include the moved item without losing Launch scope
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('Contact form');
    expect(copied).toContain('Booking and appointments');

    // Reload preserves moved Launch/Later placement
    page.once('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Draft brief', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /Checklist/i }).click();
    await expect(
      page.getByRole('list', { name: 'Later (phase 2)' }).getByRole('textbox', { name: /Booking and appointments/ }),
    ).toHaveValue('Booking and appointments');

    // Move back to launch
    await page.getByRole('button', { name: /Move to launch.*"Booking and appointments"/i }).click();
    await expect(page.getByRole('list', { name: 'Later (phase 2)' })).toHaveCount(0);
    await expect(
      page.getByRole('list', { name: 'Deliverables' }).getByRole('textbox', { name: /Booking and appointments/ }),
    ).toHaveValue('Booking and appointments');
  });
});
