/**
 * Screenshots of the Full Editor for design review: desktop 1440x900, laptop 1280x720, mobile 390x844.
 * Run: npm run build && node gates/final/shots.mjs <outdir> [tag]
 * Uses the production build in dist/ with the on-device models off and no gateway (rules only), so
 * the layout is what a judge sees before any AI answers.
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const out = process.argv[2] ?? '/tmp/shots';
const tag = process.argv[3] ?? 'now';
mkdirSync(out, { recursive: true });
const BRIEF = 'Hi! I run a small bakery in Mysore, Sweet Crumbs. Need a website before Diwali (around 25 Oct) so people can see our menu and order cakes on WhatsApp. Pages: home, menu, about us, contact. Modern look please. Budget is tight, maybe around 40k. No blog. My nephew will send the photos.';
const srv = await preview({ preview: { port: 4191, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
const sizes = [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['laptop', { viewport: { width: 1280, height: 720 } }],
  ['mobile', { ...devices['iPhone 13'] }],
];
for (const [name, opts] of sizes) {
  const context = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    window.__BRIEFREADY_TEST_NO_LOCAL_AI__ = true;
    try { localStorage.setItem('briefready.introSeen', '1'); } catch {}
  });
  const page = await context.newPage();
  await page.route('**/api/refine**', (r) => r.abort('internetdisconnected'));
  await page.goto('http://127.0.0.1:4191/?intro=0');
  await page.getByLabel('Client request').fill(BRIEF);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await page.getByRole('heading', { name: 'Your brief', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open full editor' }).click();
  await page.locator('#panel-brief').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${tag}-${name}-brief-top.png` });
  await page.screenshot({ path: `${out}/${tag}-${name}-brief-full.png`, fullPage: true });
  const metrics = await page.evaluate(() => {
    const panel = document.querySelector('#panel-brief');
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
    const controls = panel ? [...panel.querySelectorAll('button, input, textarea, select, a[href]')] : [];
    return {
      panelHeight: Math.round(panel?.getBoundingClientRect().height ?? 0),
      controls: controls.length,
      controlsInFirstScreen: controls.filter(visible).length,
      fields: panel?.querySelectorAll('.brief-field').length ?? 0,
      overflowX: document.documentElement.scrollWidth > innerWidth,
    };
  });
  console.log(name, JSON.stringify(metrics));
  // The forward button walks to the Checklist step; capture it and the Client questions step bar.
  const next = page.getByRole('button', { name: /Next: Checklist/ });
  if (await next.count()) {
    await next.click();
    await page.locator('#panel-checklist').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${tag}-${name}-checklist-full.png`, fullPage: true });
    const cm = await page.evaluate(() => {
      const panel = document.querySelector('#panel-checklist');
      const controls = panel ? [...panel.querySelectorAll('button, input, textarea, select, a[href]')] : [];
      const nav = panel?.querySelector('.editor-step-nav');
      const btn = nav?.querySelector('.editor-step-nav__next-btn');
      const nr = nav?.getBoundingClientRect();
      const br = btn?.getBoundingClientRect();
      return {
        controls: controls.length,
        nextCentredOffset: nr && br ? Math.round(Math.abs((br.left + br.width / 2) - (nr.left + nr.width / 2))) : null,
        nextBg: btn ? getComputedStyle(btn).backgroundColor : null,
        overflowX: document.documentElement.scrollWidth > innerWidth,
      };
    });
    console.log(name, 'checklist', JSON.stringify(cm));
  }
  await context.close();
}
await browser.close();
await new Promise((r) => srv.httpServer.close(r));
