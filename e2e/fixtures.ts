import { test as base, expect, type ConsoleMessage } from '@playwright/test';

export interface RequestLike {
  url: string | (() => string);
  method: string | (() => string);
  postData: string | null | (() => string | null);
  resourceType: string | (() => string);
}

const readField = <K extends keyof RequestLike>(
  req: RequestLike,
  key: K,
): RequestLike[K] extends (...args: never[]) => infer R ? R : RequestLike[K] => {
  const value = req[key];
  return (typeof value === 'function' ? (value as () => unknown).call(req) : value) as never;
};

/**
 * Shared allowlist helper for bodiless same-origin favicon GET requests that Chrome
 * dispatches asynchronously on some builds (`resourceType === 'other'`).
 */
export function isAllowedFaviconRequest(req: RequestLike, origin: string): boolean {
  const url = readField(req, 'url');
  return (
    readField(req, 'resourceType') === 'other' &&
    readField(req, 'method') === 'GET' &&
    readField(req, 'postData') === null &&
    url.startsWith(`${origin}/`) &&
    url.endsWith('/favicon.svg')
  );
}

/**
 * The on-device models load automatically in the app. Most specs test the rules path and the UI, so
 * they run with the models switched off through the test-only window flag; specs that test the models
 * set `test.use({ localAi: true })` and supply a fake Worker (or block the downloads) themselves.
 *
 * Every spec using this fixture also fails automatically on any unexpected browser `console.error` or
 * uncaught `pageerror`. Specs that intentionally trigger HTTP 4xx/5xx or aborted network routes can
 * opt in narrowly via `test.use({ allowedConsoleErrors: [...] })`.
 */
export const test = base.extend<{
  localAi: boolean;
  allowedConsoleErrors: RegExp[];
}>({
  localAi: [false, { option: true }],
  allowedConsoleErrors: [[], { option: true }],
  page: async ({ page, localAi, allowedConsoleErrors }, use) => {
    const errors: string[] = [];
    const onConsole = (m: ConsoleMessage) => {
      if (m.type() === 'error') errors.push(m.text());
    };
    const onPageError = (e: Error) => {
      errors.push(e.message);
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageError);

    if (!localAi) {
      await page.addInitScript(() => {
        (window as Window & { __BRIEFREADY_TEST_NO_LOCAL_AI__?: boolean }).__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
      });
    }
    await use(page);

    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    const unexpected = errors.filter(
      (msg) => !allowedConsoleErrors.some((pattern) => pattern.test(msg)),
    );
    expect(unexpected, 'Unexpected browser console/page errors').toEqual([]);
  },
});

export { expect };
export type { Page } from '@playwright/test';
