import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

test.describe('Improvement 3 — Device check screen (stubbed in CI)', () => {
  test('opens from AI status, shows Wi-Fi notice, runs stubbed benchmark, copies JSON & summary, supports cancel & failure copy', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      let call = 0;
      window.__briefReadyBenchRunner = async (settings, opts) => {
        call += 1;
        if (call === 2) {
          return new Promise((_resolve, reject) => {
            opts?.onProgress?.('Loading the on-device models', 18);
            opts?.signal?.addEventListener('abort', () => {
              const e = new Error('Cancelled');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        if (call === 3) {
          return {
            harness: 'r3-device-check-1',
            build: 'production',
            settings,
            profile: 'compact',
            device: { userAgent: 'MockPhone/1.0', deviceMemoryGb: 4, cores: 8, webgpu: false, online: true },
            download: { modelBytes: 23_000_000, runtimeBytes: 0, cachedModelBytes: 23_000_000, fromCache: false },
            timings: { coldLoadMs: 4100, perModelLoadMs: { 'Xenova/all-MiniLM-L6-v2': 4100 }, requestMs: [] },
            memory: {},
            outputHash: '',
            ok: false,
            error: 'Ran out of memory while loading DeBERTa',
            lastStep: 'Loading the on-device models',
            startedAt: '2026-12-10T01:10:00Z',
            finishedAt: '2026-12-10T01:10:05Z',
          };
        }
        opts?.onProgress?.('Checking the model cache', 5);
        opts?.onProgress?.('Loading the on-device models', 45);
        opts?.onProgress?.('Running request 1 of 3', 75);
        opts?.onProgress?.('Done', 100);
        return {
          harness: 'r3-device-check-1',
          build: 'production',
          settings,
          profile: 'compact',
          device: { userAgent: 'MockPhone/1.0', deviceMemoryGb: 4, cores: 8, webgpu: false, online: true },
          download: { modelBytes: 116_000_000, runtimeBytes: 0, cachedModelBytes: 116_000_000, fromCache: false },
          timings: {
            coldLoadMs: 12400,
            perModelLoadMs: { 'Xenova/all-MiniLM-L6-v2': 2400, 'Xenova/nli-deberta-v3-xsmall': 10000 },
            requestMs: [320, 350, 390],
          },
          memory: { jsHeapUsedMb: 185, jsHeapLimitMb: 512 },
          outputHash: 'deadbeef12345678cafebabe00112233',
          ok: true,
          lastStep: 'Done',
          startedAt: '2026-12-10T01:08:00Z',
          finishedAt: '2026-12-10T01:08:15Z',
        };
      };
    });

    await page.goto('/');
    await page.locator('.ai-status__summary').click();
    await page.getByRole('button', { name: 'Run device check' }).click();

    await expect(page.getByRole('heading', { name: 'On-device AI device check' })).toBeVisible();
    await expect(page.getByText(/Uses about 120–250 MB of data/i)).toBeVisible();
    await page.getByLabel(/Round 2/i).check();
    await page.getByLabel(/Round 3/i).check();
    await page.getByLabel(/Start cold/i).check();

    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByText('Device check complete.')).toBeVisible();
    await expect(page.getByText(/runtime: loaded by the worker, 26.9 MB file/i)).toBeVisible();
    await expect(page.getByText(/deadbeef12345678/)).toBeVisible();

    await page.getByRole('button', { name: 'Copy results (JSON)' }).click();
    const jsonClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(JSON.parse(jsonClip).outputHash).toBe('deadbeef12345678cafebabe00112233');

    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download JSON' }).click();
    const download = await dlPromise;
    expect(download.suggestedFilename()).toMatch(/^briefready-device-check-[a-z0-9-]+-\d{8}-\d{4}\.json$/i);
    const dlPath = await download.path();
    expect(readFileSync(dlPath!, 'utf8')).toBe(jsonClip.replace(/\r\n/g, '\n'));

    await page.getByRole('button', { name: 'Copy summary' }).click();
    const sumClip = await page.evaluate(() => navigator.clipboard.readText());
    expect(sumClip).toContain('BriefReady device check (round3 settings');

    // Run 2 -> Cancel
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Device check cancelled.')).toBeVisible();

    // Run 3 -> partial failure still allows Copy JSON and Download JSON
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByText(/Ran out of memory while loading DeBERTa/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy results (JSON)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download JSON' })).toBeVisible();

    // Non-blocking: Close returns workspace cleanly
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByLabel('Client request')).toBeVisible();
  });
});
