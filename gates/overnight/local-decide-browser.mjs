/**
 * Real-browser proof for checklist 3.7 with the REAL on-device models in Chromium (WASM worker), the
 * production build, and the cloud gateway healthy at load and then cut on the already-loaded page. The
 * model files download from Hugging Face into a fresh browser profile (a cold first visit). Synthetic
 * brief only; no client text and nothing cloud reaches the brief.
 *
 * Run: npm run build && node gates/overnight/local-decide-browser.mjs [desktop|mobile]
 */
import { chromium, devices } from '@playwright/test';
import { preview } from 'vite';

const PORT = 4181;
const which = process.argv.includes('mobile') ? 'mobile' : 'desktop';
const BRIEF = 'Hi, I run a small bakery in Mysore. Need a simple website asap before Diwali. Modern look please. Budget is tight.';

const srv = await preview({ preview: { port: PORT, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
const context = await browser.newContext(which === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const consoleLines = [];
const modelRequests = [];
context.on('request', (r) => { if (/huggingface\.co|hf\.co|xethub/.test(new URL(r.url()).hostname)) modelRequests.push(new URL(r.url()).hostname); });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleLines.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
page.on('crash', () => consoleLines.push('PAGE CRASHED'));
page.on('pageerror', (e) => consoleLines.push(`pageerror: ${e.message.slice(0, 200)}`));
let gatewayCut = false;
const gatewayCalls = [];
await page.route('**/api/refine**', (route) => {
  const r = route.request();
  gatewayCalls.push(`${gatewayCut ? 'CUT ' : ''}${r.method()} ${new URL(r.url()).search}`);
  if (gatewayCut) return route.abort('internetdisconnected');
  if (r.method() === 'GET' && !new URL(r.url()).searchParams.has('check')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: true }) });
  return route.abort('internetdisconnected'); // no readiness or answers before the cut: nothing cloud reaches the brief
});

const t0 = Date.now();
await page.goto(`http://127.0.0.1:${PORT}/`);
await page.getByLabel('Client request').fill(BRIEF);
const summary = page.locator('.ai-status__summary .visually-hidden');
try {
  await summary.filter({ hasText: /3 of 3 on-device models/ }).waitFor({ state: 'attached', timeout: 180_000 });
} catch (error) {
  console.log('summary now:', await summary.textContent().catch(() => '?'), '\n', consoleLines.join('\n'));
  throw error;
}
const modelsReadyMs = Date.now() - t0;
await page.getByRole('button', { name: 'Review request', exact: true }).click();
await page.getByRole('heading', { name: 'Your brief', exact: true }).waitFor();
await page.getByRole('status').filter({ hasText: 'Checking for anything missed' }).waitFor({ state: 'detached', timeout: 120_000 }).catch(() => undefined);

gatewayCut = true; // only the gateway: the page, the worker and the loaded models stay as they are
const t1 = Date.now();
await page.getByRole('button', { name: 'Let AI decide all', exact: true }).click();
await page.locator('.open-item').first().waitFor({ state: 'detached', timeout: 60_000 });
const decideMs = Date.now() - t1;
const note = await page.locator('.brief-page__status--done').innerText();
const tags = await page.locator('.brief-tag--ai').allInnerTexts();
const rows = await page.locator('.bp-row').evaluateAll((els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim() ?? ''));
const hosts = [...new Set(modelRequests)];
console.log(JSON.stringify({ which, modelFiles: `${modelRequests.length} requests to ${hosts.join(', ') || 'no model host'}`, modelsReadyMs, decideMs, note, tags, gatewayCalls, consoleLines }, null, 1));
for (const r of rows.filter((r) => /Chosen by/.test(r))) console.log('ROW', r);
await browser.close();
await new Promise((r) => srv.httpServer.close(r));
process.exit(tags.some((t) => t.includes('On-device AI')) ? 0 : 1);
