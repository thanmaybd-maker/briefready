import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';

const JOURNEY1_REQUEST = [
  '[10/12/26, 9:41 pm] Priya: Need a website for our Coorg homestay.',
  'Include room gallery photos and an enquiry form.',
  'Phase 2: online shop for estate coffee.',
  'No user login.',
  'Budget around 40-50k.',
].join('\n');

async function openStepAndQueueAll(page: Page) {
  await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
  await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
  while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: /Ask the client/i }).click();
    await page.waitForTimeout(260);
  }
  await expect(page.getByRole('heading', { name: 'Ready to send', exact: true })).toBeVisible();
}

async function editBriefFieldInEditor(page: Page, key: string, label: string, value: string) {
  const expandBtn = page.locator(`#open-edit-${key}`);
  if (await expandBtn.isVisible().catch(() => false)) {
    await expandBtn.click();
  }
  await page.getByLabel(label, { exact: true }).fill(value);
}

test.describe('Phase 5 — End-to-End Release Integrity Journeys', () => {
  test('Journey 1: full freelancer + separate-context client link round trip, reload persistence, export & Undo', async ({
    page,
    browser,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Multi-context client round trip exercises full desktop workspace + clean browser context');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    // 1-2. Input -> Review Launch, Later, and Exclusions
    await page.getByLabel('Client request').fill(JOURNEY1_REQUEST);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
    await expect(page.locator('.brief-page')).toContainText('Later (phase 2)');
    await expect(page.locator('.brief-page')).toContainText('Out of scope');

    // 3. Answer one question manually (Deadline) via Answer one by one
    await page.getByRole('button', { name: 'Answer one by one', exact: true }).click();
    while ((await page.locator('.guided__field').textContent()) !== 'Deadline') {
      await page.getByRole('button', { name: /Not sure.*skip/i }).click();
    }
    await page.getByLabel('Your answer', { exact: true }).fill('15 February 2027');
    await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
    await page.getByRole('button', { name: 'Back to brief', exact: true }).click();

    // Go to Step 3 (Client questions)
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();

    // 4-5. Edit two currently included outgoing questions and deselect the third
    await page.getByRole('button', { name: /^Preview all \(/ }).click();
    const includedRows = page.locator('.outgoing-preview__row:has(input[type="checkbox"]:checked)');
    await expect(includedRows.nth(2)).toBeVisible();
    await includedRows.nth(0).locator('input[type="text"]').fill('What exact project budget works for the homestay launch?');
    await includedRows.nth(1).locator('input[type="text"]').fill('Who will write the homestay copy and when?');
    await includedRows.nth(2).locator('input[type="checkbox"]').uncheck();

    // 6. Copy the client link
    await page.getByRole('button', { name: 'Interactive link' }).click();
    await page.getByText('Share a fixed copy instead').click();
    await page.getByRole('button', { name: 'Copy offline link' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const clientUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(clientUrl).toContain('#client=');

    // 7-9. Open client link in a completely separate clean browser context, answer, and generate reply
    const cleanContext = await browser.newContext();
    await cleanContext.grantPermissions(['clipboard-read', 'clipboard-write']);
    const clientPage = await cleanContext.newPage();
    await clientPage.goto(clientUrl);

    const clientView = clientPage.getByRole('region', { name: 'Client scope confirmation view' });
    await expect(clientView).toBeVisible();
    await expect(clientView).toContainText('What exact project budget works for the homestay launch?');
    await expect(clientView).toContainText('Who will write the homestay copy and when?');

    await clientPage.locator('.client-check__q').first().getByRole('textbox').fill('₹45,000 fixed budget');
    const q2FirstOpt = clientPage.locator('.client-check__q').nth(1).locator('.client-check__opt').first();
    if (await q2FirstOpt.isVisible().catch(() => false)) {
      await q2FirstOpt.click();
    } else {
      await clientPage.locator('.client-check__q').nth(1).getByRole('textbox').fill('Host Priya will supply the text');
    }
    await clientView.getByRole('button', { name: 'Copy confirmation reply' }).click();
    await expect(clientView.getByRole('button', { name: /Copied/ })).toBeVisible();
    const generatedReply = await clientPage.evaluate(() => navigator.clipboard.readText());
    expect(generatedReply).toContain('₹45,000 fixed budget');
    await cleanContext.close();

    // 10-12. Paste into freelancer workspace, verify quotes, and apply
    await page.bringToFront();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(generatedReply);
    await page.getByRole('button', { name: 'Check reply' }).click();

    await expect(page.getByRole('heading', { name: /Review changes from Reply 1/ })).toBeVisible();
    await expect(page.locator('.reply-review__col--changes')).toContainText('₹45,000 fixed budget');
    await expect(page.locator('.reply-review__col--reply')).toContainText('₹45,000 fixed budget');
    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Brief updated from reply 1' })).toBeVisible();

    // 16a. Compare Undo against updated state, then re-apply to test Persistence & Export
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.locator('.brief-page')).not.toContainText('₹45,000 fixed budget');

    // Re-apply and reload to verify storage persistence + export parity
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed:/ }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(generatedReply);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Brief updated from reply 1' })).toBeVisible();

    // 13-14. Reload and verify updated scope survives
    await page.reload();
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.locator('.brief-page')).toContainText('₹45,000 fixed budget');
    await expect(page.locator('.brief-page')).toContainText('15 February 2027');

    // 15. Finish review, export brief and confirm clipboard includes updated launch/later/exclusions
    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const exportedBrief = await page.evaluate(() => navigator.clipboard.readText());
    expect(exportedBrief).toContain('Budget: ₹45,000');
    expect(exportedBrief).toContain('Deadline: 15 February 2027');
    expect(exportedBrief).toContain('LATER (PHASE 2)');
    expect(exportedBrief).toContain('Not included');
  });

  test('Journey 2: revised client link preserves version A snapshot when answered after version B, and blocks unknown scope markers', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    const req = 'Need a dental clinic website. Budget and launch date TBD.';
    await page.getByLabel('Client request').fill(req);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await openStepAndQueueAll(page);

    // Send Version A (read Scope ID from offline client link preview)
    await page.getByRole('button', { name: 'Interactive link' }).click();
    await page.getByText('Share a fixed copy instead').click();
    await page.getByRole('button', { name: 'Copy offline link' }).click();
    await page.getByRole('button', { name: 'Preview as client' }).click();
    const previewA = (await page.locator('.client-check__head').textContent()) ?? '';
    const scopeA = /#([0-9A-F]{4})/i.exec(previewA)?.[1];
    expect(scopeA).toBeTruthy();

    // Reorder questions in Full Editor and Send Version B
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await page.getByRole('tab', { name: /Client questions/ }).click();
    await page.locator('#questions-section button[aria-label$="question down"]').first().click();
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();
    await openStepAndQueueAll(page);
    await page.getByRole('button', { name: 'Interactive link' }).click();
    await page.getByText('Share a fixed copy instead').click();
    await page.getByRole('button', { name: 'Copy offline link' }).click();
    await page.getByRole('button', { name: 'Preview as client' }).click();
    const previewB = (await page.locator('.client-check__head').textContent()) ?? '';
    const scopeB = /#([0-9A-F]{4})/i.exec(previewB)?.[1];
    expect(scopeB).toBeTruthy();

    // Reply referencing Version B first, then older Version A
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(`[Scope #${scopeB}]\n1. Home, Services, Contact`);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(`[Scope #${scopeA}]\nBudget: ₹38,000 fixed`);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.locator('.reply-review__col--changes')).toContainText('₹38,000 fixed');
    await page.getByRole('button', { name: /Apply \d+ changes?/i }).click();

    // Unknown Scope marker must be refused safely with zero proposed changes
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('[Scope #FFFF]\n1. Budget ₹9,99,999');
    await page.getByRole('button', { name: 'Check reply' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /does not match the last questions shared from this brief/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply 0 changes' })).toBeDisabled();
  });

  test('Journey 3: Keep my wording preserves manual edits through apply, reanalysis, reload, export & client link', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    const req = 'Build a website for a pottery studio with gallery and contact form.';
    await page.getByLabel('Client request').fill(req);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await editBriefFieldInEditor(page, 'pages', 'Pages or screens', 'Home, Studio Gallery, Booking, Contact');
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();

    await openStepAndQueueAll(page);
    await page.getByRole('button', { name: 'Copy message for the client' }).click();
    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill('Pages: Just a single scrolling page with 3 sections');
    await page.getByRole('button', { name: 'Check reply' }).click();

    const keepRadio = page.getByRole('radio', { name: /Keep my wording/i });
    await expect(keepRadio).toBeChecked();
    await page.getByRole('button', { name: /^Apply \d+ changes?$/i }).click();

    // Reload and verify brief, export, and client link all keep manual wording
    await page.reload();
    await page.locator('.stepper__btn', { hasText: 'Brief' }).click();
    await expect(page.locator('.brief-page')).toContainText('Home, Studio Gallery, Booking, Contact');
    await expect(page.locator('.brief-page')).not.toContainText('single scrolling page');

    await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Copy brief' }).click();
    const exported = await page.evaluate(() => navigator.clipboard.readText());
    expect(exported).toContain('Pages or screens: Home, Studio Gallery, Booking, Contact');
    expect(exported).not.toContain('single scrolling page');
  });

  test.describe('Journey 4: total storage + local ONNX + cloud gateway failure recovery', () => {
    test.use({
      localAi: true,
      allowedConsoleErrors: [/Failed to load resource|QuotaExceededError|SecurityError|net::ERR_|429|500|wasm|onnx|fetch/i],
    });

    test('completes rules-based review and export cleanly when storage, models, and gateway fail', async ({
      page,
      context,
    }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Blocked storage', 'QuotaExceededError');
        };
      });
      await page.route('https://huggingface.co/**', (route) => route.abort('failed'));
      await page.route('**/*.wasm', (route) => route.abort('failed'));
      await page.route('**/*.onnx', (route) => route.abort('failed'));
      await page.route('**/api/refine**', (route) =>
        route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Rate limited' }) }),
      );

      await page.goto('/');
      await page.getByLabel('Client request').fill('Build a physiotherapy clinic website. No online payments. Budget ₹40,000.');
      await page.getByRole('button', { name: 'Review request', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: /session storage is unavailable/i })).toBeVisible();

      await expect(page.getByRole('button', { name: 'Copy brief' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Finish review', exact: true }).click();
      await page.getByRole('button', { name: 'Copy brief' }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain('Budget: ₹40,000');
      expect(copied).toContain('Online payments');
    });
  });

  test('Journey 5: interrupted stale edit shows Resume draft, blocks stale outputs, and preserves manual edits after re-review', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a website for a woodworking workshop in Mysore.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();

    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await editBriefFieldInEditor(page, 'deliverable', 'Deliverable', 'Handcrafted Woodworking Showcase Website');
    await page.getByRole('button', { name: 'Edit request' }).first().click();

    const editedText = 'Build a website for a woodworking workshop in Mysore. Include a gallery and contact form.';
    await page.getByLabel('Client request').fill(editedText);
    await page.reload();

    await expect(page.getByRole('button', { name: 'Resume draft' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume draft' }).click();
    await expect(page.getByLabel('Client request')).toHaveValue(editedText);
    await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue('Handcrafted Woodworking Showcase Website');
    await expect(page.getByRole('button', { name: 'Simple view' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Finish review' })).toBeDisabled();

    // Explicitly choose "Review and keep edits" — preserves Deliverable right in the active editor view
    await page.getByRole('button', { name: 'Review and keep edits', exact: true }).click();
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copy brief' })).toBeEnabled();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue('Handcrafted Woodworking Showcase Website');
  });

  test('Journey 6: zero-question confirmation binds to exact Scope ID and becomes historical after budget edit', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a website for a dental clinic. Budget ₹35,000. Launch 25 Jan 2027.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed:/ }).click();

    while (await page.getByRole('button', { name: /Drop it/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Drop it/i }).click();
      await page.waitForTimeout(260);
    }

    await page.getByRole('button', { name: 'Preview as client' }).click();
    const scopeHeading = (await page.locator('.client-check__head').textContent()) ?? '';
    const scopeId = /#([0-9A-F]{4})/i.exec(scopeHeading)?.[0];
    expect(scopeId).toBeTruthy();
    await page.getByRole('button', { name: 'Hide client preview' }).click();

    await page.getByRole('button', { name: 'Paste client reply' }).click();
    await page.getByLabel(/Paste the client's reply/i).fill(`[Scope ${scopeId}]\nScope confirmed.`);
    await page.getByRole('button', { name: 'Check reply' }).click();
    await page.getByRole('button', { name: 'Record confirmation', exact: true }).click();

    await expect(page.getByText(new RegExp(`Client confirmed scope ${scopeId}`))).toBeVisible();

    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await editBriefFieldInEditor(page, 'budget', 'Budget', '₹42,000 fixed');
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();
    await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
    await page.getByRole('button', { name: /^Proceed:/ }).click();

    await expect(page.getByText(new RegExp(`Scope updated since ${scopeId}.*awaiting confirmation`))).toBeVisible();
  });

  test('Journey 7: two projects with identical requests stay separate across backup export and restore', async ({
    page,
  }) => {
    const sharedReq = 'Build a modern studio website. Contact form included. Launch next month.';
    await page.goto('/');

    // Project A
    await page.getByLabel('Client request').fill(sharedReq);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await editBriefFieldInEditor(page, 'deliverable', 'Deliverable', 'Studio Alpha Website');
    await editBriefFieldInEditor(page, 'budget', 'Budget', '₹25,000');
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    const drawer = page.getByRole('dialog', { name: /Saved briefs/i });
    await drawer.getByRole('button', { name: 'Save current brief' }).click();
    await drawer.getByRole('button', { name: 'Close' }).click();

    // Start a fresh review with the exact same request for Project B
    await page.getByRole('button', { name: 'Edit request', exact: true }).click();
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    await editBriefFieldInEditor(page, 'deliverable', 'Deliverable', 'Studio Beta Website');
    await editBriefFieldInEditor(page, 'budget', 'Budget', '₹75,000');
    await page.getByRole('button', { name: 'Simple view', exact: true }).click();

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await drawer.getByRole('button', { name: 'Save current brief' }).click();
    await expect(drawer.locator('.saved-briefs__list li')).toHaveCount(2);

    const dlPromise = page.waitForEvent('download');
    await drawer.getByRole('button', { name: /Export backup/i }).click();
    const dl = await dlPromise;
    const backupJson = readFileSync((await dl.path())!, 'utf8');

    // Delete both entries then restore from JSON backup
    await drawer.getByRole('button', { name: /Delete/i }).first().click();
    await drawer.getByRole('button', { name: /Delete/i }).first().click();
    await expect(drawer.locator('.saved-briefs__list li')).toHaveCount(0);

    await page.getByLabel('Import saved briefs JSON').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backupJson, 'utf8'),
    });
    await expect(drawer.locator('.saved-briefs__list li')).toHaveCount(2);

    const items = drawer.locator('.saved-briefs__list li');
    await items.nth(0).getByRole('button', { name: /^Open\b/i }).click();
    const firstOpenedText = await page.locator('.brief-page').textContent();

    await page.getByRole('button', { name: /Saved briefs/i }).click();
    await items.nth(1).getByRole('button', { name: /^Open\b/i }).click();
    const secondOpenedText = await page.locator('.brief-page').textContent();

    const combined = `${firstOpenedText ?? ''}\n${secondOpenedText ?? ''}`;
    expect(combined).toContain('Studio Alpha Website');
    expect(combined).toContain('₹25,000');
    expect(combined).toContain('Studio Beta Website');
    expect(combined).toContain('₹75,000');
    expect(firstOpenedText).not.toEqual(secondOpenedText);
  });

  test('Journey 8: CRLF + emoji + Hinglish quote grounding, normalized Markdown export, and conflict keyboard navigation', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Tests full editor ledger side-by-side and keyboard return focus');
    const crlfRequest =
      'Namaste 🎨 bhai!\r\nWebsite banana hai for artisan studio.\r\nLaunch 12 March 2027 chahiye.\r\nFlyer says launch 19 March 2027.';

    await page.goto('/');
    await page.getByLabel('Client request').fill(crlfRequest);
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

    // Finish review unlocks Markdown download; check zero \r characters and normalized \n
    await page.getByRole('button', { name: 'Finish review', exact: true }).click();
    await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
    if (!(await page.locator('#more-exports-disclosure').evaluate((el: HTMLDetailsElement) => el.open))) {
      await page.locator('#more-exports-disclosure > summary').click();
    }
    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download \.md/i }).click();
    const mdDownload = await dlPromise;
    const mdText = readFileSync((await mdDownload.path())!, 'utf8');
    expect(mdText).not.toContain('\r');
    expect(mdText).toContain('Namaste 🎨 bhai!');

    // Highlight both dates in the conflict via Findings and navigate back using the keyboard
    await page.getByRole('tab', { name: /Findings/ }).click();
    const conflictQuotes = page.locator('#findings-section .finding-row--unclear button[id^="finding-source-"]');
    const count = await conflictQuotes.count();
    expect(count).toBeGreaterThanOrEqual(2);

    for (const idx of [0, 1]) {
      const qBtn = conflictQuotes.nth(idx);
      const qRaw = ((await qBtn.textContent()) ?? '').replace(/^[“"]|[”"]$/g, '');
      expect(crlfRequest.includes(qRaw)).toBe(true);
      await qBtn.focus();
      await page.keyboard.press('Enter');
      const activeMark = page.locator('#proof-ledger mark.quote-mark--active', { hasText: qRaw });
      await expect(activeMark).toBeVisible();
      const returnBtn = page.getByRole('button', { name: /Back to finding/i });
      await returnBtn.focus();
      await page.keyboard.press('Enter');
      await expect(qBtn).toBeFocused();
    }
  });
});
