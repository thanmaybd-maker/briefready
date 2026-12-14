import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures';

const SAMPLES = {
  cap: 'Build an online store with a catalogue. Customers can browse products but cannot pay online. They will pay at pickup.',
  logo: 'I need a new portfolio site. We have no logo. Please design a logo for us.',
  partial: 'Build a website. I have a domain but no hosting. You will set up hosting.',
  range: 'Need a website. Our budget is between ₹30,000 and ₹40,000.',
  deposit: 'Build a website. Our budget is ₹60,000, payable as ₹20,000 on signing and ₹40,000 at launch.',
  discount: 'Build an app. Budget ₹80,000 plus 18% GST. The total including tax is ₹94,400.',
  rate: 'Build a website. I can pay ₹1,500 per hour for up to 20 hours.',
  limit: 'Build a landing page. Do not spend more than ₹25,000. Launch no later than 20 April 2027.',
  own: 'Build a website for our shop. We will write the copy. You must supply the photos.',
};

const INVOICE =
  'Build a website for the theatre. Budget ₹25,000. Launch by 19 March 2027. Add a contact form.';

async function compose(page: import('@playwright/test').Page, text: string, first = true) {
  if (!first) await page.getByRole('button', { name: 'Edit request', exact: true }).click();
  await page.getByLabel('Client request', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
}

async function finishAndDownloadMd(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('button', { name: 'Finish review', exact: true }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Download \.md/i }).click(),
  ]);
  return readFile((await dl.path())!, 'utf8');
}

test.describe('Rigorous QA Regression Suite (R01-R12)', () => {
  test('R01, R02a/b, R07, R08a/b, R09, R10, R11 exported Markdown matches client agreement', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop multi-sample export pass');
    await page.goto('/');

    await compose(page, SAMPLES.cap, true);
    let md = await finishAndDownloadMd(page);
    expect(md).not.toContain('[ ] Online payments');
    expect(md).toMatch(/Out of scope:.*Online payments/i);

    await compose(page, SAMPLES.logo, false);
    md = await finishAndDownloadMd(page);
    expect(md).toContain('[ ] Logo design');
    expect(md).not.toMatch(/Out of scope:.*Logo/i);

    await compose(page, SAMPLES.partial, false);
    md = await finishAndDownloadMd(page);
    expect(md).toContain('You will set up hosting');
    expect(md).not.toMatch(/Out of scope:.*Hosting/i);

    await compose(page, SAMPLES.range, false);
    md = await finishAndDownloadMd(page);
    expect(md).not.toMatch(/reconcile/i);
    expect(md).toContain('₹30,000');
    expect(md).toContain('₹40,000');

    await compose(page, SAMPLES.deposit, false);
    md = await finishAndDownloadMd(page);
    expect(md).not.toMatch(/reconcile/i);
    expect(md).toContain('₹60,000');
    expect(md).toContain('₹20,000');
    expect(md).toContain('₹40,000');

    await compose(page, SAMPLES.discount, false);
    md = await finishAndDownloadMd(page);
    expect(md).not.toMatch(/reconcile/i);
    expect(md).toContain('₹94,400');

    await compose(page, SAMPLES.rate, false);
    md = await finishAndDownloadMd(page);
    expect(md).not.toContain('**Acceptance and sign-off:** I can pay');
    expect(md).toContain('₹1,500 per hour');

    await compose(page, SAMPLES.limit, false);
    md = await finishAndDownloadMd(page);
    expect(md).toContain('**Budget:** up to ₹25,000');
    expect(md).toContain('**Deadline:** by 20 April 2027 (2027-04-20)');

    await compose(page, SAMPLES.own, false);
    md = await finishAndDownloadMd(page);
    expect(md).not.toMatch(/\*\*Core features:\*\*.*You must supply the photos/i);
  });

  test('R03: 3-way merges disjoint multi-tab edits and flags concurrent same-field conflict', async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Multi-tab browser test');
    await page.goto('/');
    await compose(page, INVOICE, true);

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    const d1 = page.getByRole('dialog', { name: /Saved briefs/i });
    await d1.getByRole('button', { name: 'Save current brief' }).click();
    await d1.getByRole('button', { name: 'Close' }).click();

    const page2 = await context.newPage();
    await page2.goto('/');
    await page2.getByRole('button', { name: /Saved briefs/i }).click();
    const d2 = page2.getByRole('dialog', { name: /Saved briefs/i });
    await d2.getByRole('button', { name: /^Open\b/i }).first().click();

    // Tab 1 edits Budget -> ₹42,000 and saves
    await page.bringToFront();
    await page.getByRole('button', { name: 'Edit Budget' }).click();
    await page.locator('#edit-budget').fill('₹42,000');
    await page.locator('#edit-budget').press('Control+Enter');
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await d1.getByRole('button', { name: 'Save current brief' }).click();
    await d1.getByRole('button', { name: 'Close' }).click();

    // Tab 2 edits Deadline -> 28 March 2027 and saves -> must preserve BOTH ₹42,000 and 28 March 2027
    await page2.bringToFront();
    await page2.getByRole('button', { name: 'Edit Deadline' }).click();
    await page2.locator('#edit-deadline').fill('28 March 2027');
    await page2.locator('#edit-deadline').press('Control+Enter');
    await page2.getByRole('button', { name: /Saved briefs/i }).click();
    await d2.getByRole('button', { name: 'Save current brief' }).click();
    await expect(d2).toContainText(/Merged changes from another tab/i);

    const [dl] = await Promise.all([
      page2.waitForEvent('download'),
      d2.getByRole('button', { name: /Export backup/i }).click(),
    ]);
    const backup = JSON.parse(await readFile((await dl.path())!, 'utf8')) as {
      entries: { session: { draft: { fields: { key: string; value: string }[] } } }[];
    };
    expect(backup.entries).toHaveLength(1);
    const fields = backup.entries[0]!.session.draft.fields;
    expect(fields.find((f) => f.key === 'budget')?.value).toBe('₹42,000');
    expect(fields.find((f) => f.key === 'deadline')?.value).toBe('28 March 2027');

    // Same-field conflict in Tab 1 against Tab 1's older budget edit base
    await d2.getByRole('button', { name: 'Close' }).click();
    await page.bringToFront();
    await page.getByRole('button', { name: 'Edit Budget' }).click();
    await page.locator('#edit-budget').fill('₹65,000');
    await page.locator('#edit-budget').press('Control+Enter');
    // Force a stale base in another new page opened before Tab 1 saved:
    await page2.bringToFront();
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await d1.getByRole('button', { name: 'Save current brief' }).click();
    await d1.getByRole('button', { name: 'Close' }).click();
    // Tab 2 still has base rev before ₹65,000 -> edit Budget in Tab 2 -> ₹77,000 -> conflict alert!
    await page2.getByRole('button', { name: 'Edit Budget' }).click();
    await page2.locator('#edit-budget').fill('₹77,000');
    await page2.locator('#edit-budget').press('Control+Enter');
    await page2.getByRole('button', { name: /Saved briefs/i }).click();
    await d2.getByRole('button', { name: 'Save current brief' }).click();
    await expect(d2.getByRole('alert')).toContainText(/Another tab saved changes/i);
    await d2.getByRole('button', { name: 'Save as separate copy' }).click();
    const [dl2] = await Promise.all([
      page2.waitForEvent('download'),
      d2.getByRole('button', { name: /Export backup/i }).click(),
    ]);
    const backup2 = JSON.parse(await readFile((await dl2.path())!, 'utf8')) as {
      entries: unknown[];
    };
    expect(backup2.entries).toHaveLength(2);
    await page2.close();
  });

  test('R04: protects 12 saved briefs on 13th project save and requires explicit Replace or Cancel', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop 13-slot capacity test');
    await page.goto('/');
    for (let i = 1; i <= 12; i++) {
      await compose(page, `Build a website for Studio ${i}. Budget ₹${20 + i},000.`, i === 1);
      await page.getByRole('button', { name: /Saved briefs/i }).click();
      const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
      await drawer.getByRole('button', { name: 'Save current brief' }).click();
      await drawer.getByRole('button', { name: 'Close' }).click();
    }

    await compose(page, 'Build a website for Studio 13. Budget ₹33,000.', false);
    await page.getByRole('button', { name: /Saved briefs/i }).click();
    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    await drawer.getByRole('button', { name: 'Save current brief' }).click();
    await expect(drawer.getByRole('alert')).toContainText(/All 12 local slots are full/i);

    const [dlCancel] = await Promise.all([
      page.waitForEvent('download'),
      drawer.getByRole('button', { name: /Export backup/i }).first().click(),
    ]);
    const backupCancel = JSON.parse(await readFile((await dlCancel.path())!, 'utf8')) as {
      entries: { session: { request: string } }[];
    };
    expect(backupCancel.entries).toHaveLength(12);
    expect(backupCancel.entries.some((e) => e.session.request.includes('Studio 1.'))).toBe(true);
    expect(backupCancel.entries.some((e) => e.session.request.includes('Studio 13.'))).toBe(false);

    // Explicitly replace Studio 2 -> keeps Studio 1 and stores Studio 13
    const studio2Item = drawer.locator('.saved-briefs__list li', { hasText: /Studio 2\./i });
    await studio2Item.getByRole('button', { name: /^Replace\b/i }).click();
    await expect(drawer.getByRole('alert')).toHaveCount(0);

    const [dlReplaced] = await Promise.all([
      page.waitForEvent('download'),
      drawer.getByRole('button', { name: /Export backup/i }).first().click(),
    ]);
    const backupReplaced = JSON.parse(await readFile((await dlReplaced.path())!, 'utf8')) as {
      entries: { session: { request: string } }[];
    };
    expect(backupReplaced.entries).toHaveLength(12);
    expect(backupReplaced.entries.some((e) => e.session.request.includes('Studio 1.'))).toBe(true);
    expect(backupReplaced.entries.some((e) => e.session.request.includes('Studio 13.'))).toBe(true);
    expect(backupReplaced.entries.some((e) => e.session.request.includes('Studio 2.'))).toBe(false);
  });

  test('R05: prompts on Finish review with open inline edit and exports committed ₹59,000 or discarded ₹25,000', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop Finish review inline-edit guard');
    await page.goto('/');
    await compose(page, INVOICE, true);

    await page.getByRole('button', { name: 'Edit Budget' }).click();
    await page.locator('#edit-budget').fill('₹59,000');
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Save changes & continue' }).click();
    const [dlSaved] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.md/i }).click(),
    ]);
    const mdSaved = await readFile((await dlSaved.path())!, 'utf8');
    expect(mdSaved).toContain('**Budget:** ₹59,000');
    expect(mdSaved).not.toContain('**Budget:** ₹25,000');

    // Separate check: Discard edit & continue keeps original ₹25,000
    await compose(page, INVOICE, false);
    await page.getByRole('button', { name: 'Edit Budget' }).click();
    await page.locator('#edit-budget').fill('₹88,000');
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard edit & continue' }).click();
    const [dlDiscarded] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.md/i }).click(),
    ]);
    const mdDiscarded = await readFile((await dlDiscarded.path())!, 'utf8');
    expect(mdDiscarded).toContain('**Budget:** ₹25,000');
  });

  test('R06: Point to it keeps request text stationary across forward & backward drags at 320, 375, and 390 px', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'Mobile wrapping viewport drag test');
    await page.goto('/');
    await compose(page, 'Build a website. Pocket limit is forty grand.', true);
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.locator('#tab-findings').click();

    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 812 });
      await page.locator('#decision-budget').getByRole('button', { name: 'Point to it' }).click();
      const textEl = page.locator('#proof-ledger .proof-text:visible').first();
      await textEl.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForTimeout(250);

      const coords = await textEl.evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const n = walker.currentNode;
          const idx = (n.textContent ?? '').indexOf('forty grand');
          if (idx < 0) continue;
          const r = document.createRange();
          r.setStart(n, idx);
          r.setEnd(n, idx + 11);
          const rects = r.getClientRects();
          const first = rects[0]!;
          const last = rects[rects.length - 1]!;
          return {
            sx: first.left + 1,
            sy: first.top + Math.min(7, first.height / 2),
            ex: last.right - 1,
            ey: last.top + Math.min(7, last.height / 2),
            rectCount: rects.length,
          };
        }
        return null;
      });
      expect(coords, `coords at ${width}px`).not.toBeNull();

      for (const dir of ['forward', 'backward'] as const) {
        const startX = dir === 'forward' ? coords!.sx : coords!.ex;
        const startY = dir === 'forward' ? coords!.sy : coords!.ey;
        const endX = dir === 'forward' ? coords!.ex : coords!.sx;
        const endY = dir === 'forward' ? coords!.ey : coords!.sy;
        const yBefore = (await textEl.boundingBox())!.y;

        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(endX, endY, { steps: 15 });
        await page.mouse.up();
        await page.waitForTimeout(120);

        const yAfter = (await textEl.boundingBox())!.y;
        const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
        expect(Math.abs(yAfter - yBefore), `zero shift ${dir} at ${width}px`).toBe(0);
        expect(selected, `${dir} selection at ${width}px`).toBe('forty grand');
      }

      await page.getByRole('button', { name: 'Use selected text', exact: true }).click();
      await expect(page.locator('#brief-budget')).toHaveValue('forty grand');
      await page.locator('#tab-findings').click();
    }
  });

  test('R12: @media print Scope sheet reserves gutter for double-digit open issue numbers', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop print stylesheet check');
    await page.goto('/');
    await compose(page, 'Build a website.', true);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();

    await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    await page.emulateMedia({ media: 'print' });

    const metrics = await page.evaluate(() => {
      const sheet = document.querySelector('.print-sheet');
      const ol = document.querySelector('.print-sheet ol');
      if (!sheet || !ol) return null;
      const items = [...ol.querySelectorAll('li')];
      const sheetRect = sheet.getBoundingClientRect();
      const olRect = ol.getBoundingClientRect();
      return {
        paddingInlineStartPx: parseFloat(getComputedStyle(ol).paddingInlineStart),
        itemCount: items.length,
        olOffsetFromSheetLeft: olRect.left - sheetRect.left,
      };
    });

    expect(metrics).not.toBeNull();
    expect(metrics!.itemCount).toBeGreaterThanOrEqual(11);
    expect(metrics!.paddingInlineStartPx).toBeGreaterThanOrEqual(36);
    const pdfBytes = await page.pdf({ format: 'A4', printBackground: true });
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
    await page.emulateMedia({ media: 'screen' });
  });
});
