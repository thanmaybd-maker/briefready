import { test as base, expect } from '@playwright/test';

/**
 * The on-device models load automatically in the app. Most specs test the rules path and the UI, so
 * they run with the models switched off through the test-only window flag; specs that test the models
 * set `test.use({ localAi: true })` and supply a fake Worker (or block the downloads) themselves.
 */
export const test = base.extend<{ localAi: boolean }>({
  localAi: [false, { option: true }],
  page: async ({ page, localAi }, use) => {
    if (!localAi) {
      await page.addInitScript(() => {
        (window as Window & { __BRIEFREADY_TEST_NO_LOCAL_AI__?: boolean }).__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
      });
    }
    await use(page);
  },
});

export { expect };
export type { Page } from '@playwright/test';
