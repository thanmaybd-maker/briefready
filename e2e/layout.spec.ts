import { expect, test } from './fixtures';

const POTTERY_PROBE =
  'We need a website for our pottery studio. Visitors must be able to reserve a wheel for two hours. No online payments. Maybe add a glaze gallery later. Our budget is ₹45,000.';

const WIDTHS = [320, 375, 768, 1024, 1352] as const;

test.describe('Responsive hierarchy and wrapping checks', () => {
  test('375x812 and 1352x636 show Draft brief, Copy brief, first editable Deliverable, and Next client question above the fold', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Explicitly tests both phone and wide desktop viewports');

    // Phone: 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.getByLabel('Client request').fill(POTTERY_PROBE);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish review' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    const deliverable = page.locator('#brief-deliverable');
    await expect(deliverable).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Next client question' })).toBeVisible();

    const phoneBox = await deliverable.boundingBox();
    expect(phoneBox).toBeTruthy();
    expect(phoneBox!.y).toBeLessThan(560);

    // Phone View original + Back to brief return focus + Edit request inline access
    await page.getByRole('button', { name: 'View original' }).click();
    await expect(page.locator('#proof-ledger')).toBeVisible();
    await page.locator('#source-btn-deliverable').click();
    const backToBrief = page.getByRole('button', { name: 'Back to brief' });
    await expect(backToBrief).toBeVisible();
    await backToBrief.click();
    await expect(page.locator('#source-btn-deliverable')).toBeFocused();

    await page.getByRole('button', { name: 'Edit request' }).click();
    await expect(page.getByLabel('Client request')).toBeVisible();

    // Desktop: 1352x636 (clear sessionStorage so fresh composer appears)
    await page.evaluate(() => window.sessionStorage.clear());
    await page.setViewportSize({ width: 1352, height: 636 });
    await page.goto('/');
    await page.getByLabel('Client request').fill(POTTERY_PROBE);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.locator('#brief-deliverable')).toBeVisible();
    await expect(page.locator('#proof-ledger')).toBeVisible();
    const desktopBox = await page.locator('#brief-deliverable').boundingBox();
    expect(desktopBox).toBeTruthy();
    expect(desktopBox!.y).toBeLessThan(460);
  });

  for (const width of WIDTHS) {
    test(`at ${width}px, Review details wraps cleanly with zero clipping or horizontal overflow`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Runs across 5 explicit widths once');

      await page.setViewportSize({ width, height: 812 });
      await page.goto('/');
      await page.getByLabel('Sample request').selectOption('scoped');
      await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Draft brief' })).toBeVisible();

      await page.locator('#review-details > summary').click();
      const rows = page.locator('.decision-row');
      await expect(rows).toHaveCount(12);

      const layoutAudit = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        const clipping: string[] = [];
        const smallControls: string[] = [];

        const textBoundsOf = (el: Element): DOMRect => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const rect = range.getBoundingClientRect();
          return rect.width > 0 ? rect : el.getBoundingClientRect();
        };

        for (const btn of document.querySelectorAll('.decision-row')) {
          const br = btn.getBoundingClientRect();
          const nameEl = btn.querySelector('.decision-row__name');
          const statusEl = btn.querySelector('.decision-row__status');
          if (!nameEl || !statusEl) continue;
          const nr = textBoundsOf(nameEl);
          const sr = textBoundsOf(statusEl);
          if (nr.right > sr.left + 1) {
            clipping.push(`overlap:${nameEl.textContent}:${nr.right.toFixed(1)}>${sr.left.toFixed(1)}`);
          }
          if (sr.right > br.right + 1 || nr.left < br.left - 1 || nr.bottom > br.bottom + 1) {
            clipping.push(`clip:${nameEl.textContent}:${sr.right.toFixed(1)}>${br.right.toFixed(1)}`);
          }
        }

        for (const el of document.querySelectorAll('button, summary, .check-target, .check-target-inline')) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 43.5 || r.height < 43.5) {
            smallControls.push(`${el.textContent?.trim()}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
          }
        }

        return { overflow, clipping, smallControls };
      });

      expect(layoutAudit.overflow).toBe(false);
      expect(layoutAudit.clipping).toEqual([]);
      expect(layoutAudit.smallControls).toEqual([]);
    });
  }
});
