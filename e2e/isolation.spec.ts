import { expect, test } from './fixtures';

/**
 * Improvement 3 on phones (12 Dec, inside the Round 3 window). ONNX Runtime Web runs the on-device models on several
 * threads only when the page is cross-origin isolated. The production preview (Cloudflare Pages) and the local dev and
 * preview servers send COOP and COEP headers; GitHub Pages cannot. Every other browser test also runs under these
 * headers, so they prove nothing on the page breaks with them.
 */
test('the page is cross-origin isolated, so the on-device models may use several threads', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.headers()['cross-origin-opener-policy']).toBe('same-origin');
  expect(res?.headers()['cross-origin-embedder-policy']).toBe('require-corp');
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe('function');
});
