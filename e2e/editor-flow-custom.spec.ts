import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

const REQUEST = 'Build a website for our pottery studio. No blog. Launch by 12 March.';

test('Full editor supports presets + separate custom wording on any field and walks Brief -> Checklist -> Questions -> Findings -> Finish review', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('Client request').fill(REQUEST);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();

  // Add separate custom wording on an already-confirmed field (Deliverable) while keeping its Source link.
  const deliverableField = page.locator('.brief-field', { has: page.locator('label[for="brief-deliverable"]') });
  await deliverableField.getByRole('button', { name: /Options and custom wording/ }).click();
  await expect(deliverableField.getByRole('group', { name: 'Preset choices for Deliverable' })).toBeVisible();
  await deliverableField.getByLabel('Custom wording for Deliverable').fill('Bilingual English and Kannada edition');
  await deliverableField.getByRole('button', { name: 'Add custom wording', exact: true }).click();
  await expect(deliverableField.locator('.tag-inline--custom')).toHaveText('Custom wording');
  await expect(deliverableField.getByRole('button', { name: 'View source for Deliverable' })).toBeVisible();
  await expect(page.getByLabel('Deliverable', { exact: true })).toHaveValue(/Website; Bilingual English and Kannada edition/);

  // Open an open field (Hosting and domain) -> presets and custom wording open together; pick a preset and add custom wording.
  await page.getByRole('button', { name: 'Edit Hosting and domain', exact: true }).click();
  const hostingField = page.locator('.brief-field', { has: page.locator('label[for="brief-hosting"]') });
  await expect(hostingField.getByRole('group', { name: 'Preset choices for Hosting and domain' })).toBeVisible();
  await hostingField.locator('.field-presets .chip-btn').first().click();
  await hostingField.getByLabel('Custom wording for Hosting and domain').fill('Client renews domain yearly');
  await hostingField.getByRole('button', { name: 'Add custom wording', exact: true }).click();
  await expect(page.getByLabel('Hosting and domain', { exact: true })).toHaveValue(/Client renews domain yearly/);

  // Full editor forward navigation: Brief -> Checklist -> Client questions -> Findings -> Finish review (Simple View) -> What changed -> Step 3 Client questions.
  await page.getByRole('button', { name: /Next: Checklist/ }).click();
  await expect(page.getByRole('tab', { name: /^Checklist\b/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#checklist-heading')).toBeFocused();

  await page.getByRole('button', { name: /Next: Client questions/ }).click();
  await expect(page.getByRole('tab', { name: /Client questions/ })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: /Next: Findings/ }).click();
  await expect(page.getByRole('tab', { name: /Findings/ })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: /Finish review/ }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
  await expect(page.locator('#editor-finish-banner')).toBeVisible();

  // Exported brief and downloaded Markdown from Simple View both contain the separate custom wording.
  await page.getByRole('button', { name: 'Copy brief', exact: true }).click();
  const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  expect(copied).toContain('Bilingual English and Kannada edition');
  expect(copied).toContain('Client renews domain yearly');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .md', exact: true }).click();
  const dl = await downloadPromise;
  const md = readFileSync((await dl.path())!, 'utf8');
  expect(md).toContain('Bilingual English and Kannada edition');
  expect(md).toContain('Client renews domain yearly');
  expect(md).toContain('_(custom wording)_');

  // Proceed from Simple View -> What changed -> Client questions (Step 3) and add custom option D + custom question.
  await page.locator('#editor-finish-banner').getByRole('button', { name: /Proceed: see what changed/ }).click();
  await expect(page.getByRole('heading', { name: 'What changed', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Proceed:/ }).click();
  await expect(page.getByRole('heading', { name: 'Client questions', exact: true })).toBeVisible();

  await page.locator('#qcard-custom-input').fill('Custom option from client step');
  await page.getByRole('button', { name: /Add option D/ }).click();
  await expect(page.locator('.qopt', { hasText: 'Custom option from client step' })).toBeVisible();

  await page.locator('#ask-add-question').fill('Will you provide seasonal photos later?');
  await page.getByRole('button', { name: 'Add question', exact: true }).click();
  for (let i = 0; i < 12; i++) {
    const keepBtn = page.getByRole('button', { name: /Ask the client/ });
    if ((await keepBtn.count()) === 0) break;
    await keepBtn.click();
    await page.waitForTimeout(260);
  }
  await expect(page.locator('.send__preview')).toContainText('D) Custom option from client step');
  await expect(page.locator('.send__preview')).toContainText('Will you provide seasonal photos later?');
});

test.describe('cloud-disabled Let AI decide uses on-device models honestly', () => {
  test.use({
    localAi: true,
    allowedConsoleErrors: [/^Failed to load resource: net::ERR_FAILED$/],
  });

  test('with cloud gateway blocked, Let AI decide runs local model worker and tags On-device AI', async ({ page }) => {
    await page.addInitScript(() => {
      class LocalDecideWorker extends EventTarget {
        postMessage(msg: { type: string; requestId?: number; questions?: { id: string; candidates: string[] }[]; canary?: unknown }) {
          if (msg.type === 'warmup') {
            const report = {
              profile: 'warm',
              totalMs: 120,
              checks: [
                { stage: 'router', model: 'Xenova/all-MiniLM-L6-v2', state: 'ready', ms: 30 },
                { stage: 'nli', model: 'Xenova/nli-deberta-v3-xsmall', state: 'ready', ms: 40 },
                { stage: 'qa', model: 'onnx-community/roberta-base-squad2-ONNX', state: 'ready', ms: 50 },
              ],
            };
            setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ready', report } })), 20);
            return;
          }
          if (msg.type === 'enhance') {
            const m = msg as { requestId: number; review: unknown };
            setTimeout(() => this.dispatchEvent(new MessageEvent('message', {
              data: { type: 'result', requestId: m.requestId, review: m.review, bundle: { routes: [], demotions: [], exclusions: [], rescues: [], conflicts: [], extractions: [], timingsMs: { router: 5, nli: 8, qa: 10, total: 23 }, memoryProfile: 'warm' } },
            })), 20);
            return;
          }
          if (msg.type === 'decide') {
            const answers = (msg.questions ?? []).map((q) => ({
              id: q.id,
              answer: q.candidates[0] ?? 'Confirm scope with the client.',
              similarity: 0.72,
              nli: { entailment: 0.7, neutral: 0.25, contradiction: 0.05 },
            }));
            setTimeout(() => this.dispatchEvent(new MessageEvent('message', {
              data: {
                type: 'decide-result',
                requestId: msg.requestId,
                result: { answers, modelsUsed: ['router', 'nli', 'qa'], elapsedMs: 35 },
              },
            })), 30);
          }
        }
        terminate() {}
      }
      Object.defineProperty(window, 'Worker', { value: LocalDecideWorker });
    });

    // Block ONLY the cloud gateway, leaving everything else untouched.
    await page.route('**/api/refine**', (route) => route.abort('failed'));
    await page.goto('/');
    await page.getByLabel('Client request').fill('Build a big website for our cafe. No blog.');
    await page.getByRole('button', { name: 'Review request', exact: true }).click();
    await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();

    await expect(page.getByText(/decided by On-device AI/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.brief-tag--ai').first()).toContainText('Chosen by On-device AI');
    // "No blog" must never become a Blog page.
    await expect(page.locator('.bp-row', { hasText: 'Pages or screens' })).not.toContainText(/\bBlog\b/i);
  });
});
