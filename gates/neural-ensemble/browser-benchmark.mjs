/**
 * Real Chrome/Chromium browser benchmark for BriefReady's opt-in On-Device AI.
 *
 * Serves the actual production build (`dist/`) via `vite preview`, opens real
 * Chromium via Playwright with a clean persistent profile directory, and measures:
 *   1. Default load: 0 external network requests, 0 console/CSP errors
 *   2. Cold download + init time (seconds) & exact model bytes transferred (MB)
 *   3. Warm cached reload time (seconds) from browser Cache API (0 MB network)
 *   4. Per-request real browser WASM inference latency (ms) across 4 requests
 *   5. Real Chromium OS Working Set memory (MB) across browser + renderer + WASM worker
 *   6. Both Desktop ('warm' 3-model profile) AND Mobile UA ('compact' 2-model profile)
 *
 * Run: node gates/neural-ensemble/browser-benchmark.mjs
 */
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/`;

const SAMPLE_REQUESTS = [
  {
    id: 'R1-pottery-indirect-budget',
    text: 'We run a ceramics studio in Jaipur and need a website where visitors can book a pottery wheel for 2 hours. Pocket limit is forty grand. No online payment right now.',
  },
  {
    id: 'R2-retraction-chat',
    text: 'Need a booking website for our yoga studio. Also add a live chat widget for visitors. Actually scrap the live chat widget.',
  },
  {
    id: 'R3-dashboard-exclusion',
    text: 'Build a Power BI dashboard for our sales team showing monthly revenue by region and top 10 products. Integration with the existing ERP is not within the present scope.',
  },
  {
    id: 'R4-hinglish-site',
    text: 'Sir hume apne coaching centre ke liye website chahiye. Teen course pages hone chahiye: JEE, NEET aur Foundation. Demo class booking ka form chahiye. Fees page mat banana.',
  },
];

async function startPreviewServer() {
  const srv = await preview({
    preview: { port: PORT, strictPort: true, host: '127.0.0.1' },
  });
  return srv;
}

/** Return all Chromium/Chrome-like process IDs & WorkingSet bytes currently running on Windows. */
function snapshotChromeProcesses() {
  if (process.platform !== 'win32') return new Map();
  try {
    const out = execSync(
      'powershell -NoProfile -Command "Get-Process | Where-Object { $_.ProcessName -match \'chrome|chromium|msedge\' } | ForEach-Object { \'\' + $_.Id + \',\' + $_.WorkingSet64 + \',\' + $_.PrivateMemorySize64 }"',
      { encoding: 'utf8' },
    ).trim();
    const map = new Map();
    for (const line of out.split(/\r?\n/)) {
      const [idStr, wsStr, privStr] = line.split(',');
      const id = Number(idStr);
      if (Number.isFinite(id) && id > 0) {
        map.set(id, { ws: Number(wsStr) || 0, priv: Number(privStr) || 0 });
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

/** Sum WorkingSet & PrivateMemory (MB) of all Chrome processes spawned AFTER `beforePids`. */
function measureSpawnedChromeMemoryMB(beforePids) {
  const now = snapshotChromeProcesses();
  let totalWs = 0;
  let totalPriv = 0;
  let maxProcWs = 0;
  let maxProcPriv = 0;
  let count = 0;
  for (const [pid, mem] of now.entries()) {
    if (beforePids.has(pid)) continue;
    count += 1;
    totalWs += mem.ws;
    totalPriv += mem.priv;
    if (mem.ws > maxProcWs) maxProcWs = mem.ws;
    if (mem.priv > maxProcPriv) maxProcPriv = mem.priv;
  }
  return {
    totalTreeWorkingSetMB: Number((totalWs / 1e6).toFixed(1)),
    totalTreePrivateMB: Number((totalPriv / 1e6).toFixed(1)),
    maxSingleProcWorkingSetMB: Number((maxProcWs / 1e6).toFixed(1)),
    maxSingleProcPrivateMB: Number((maxProcPriv / 1e6).toFixed(1)),
    processCount: count,
  };
}

async function runProfile(label, contextOptions) {
  const beforePids = new Set(snapshotChromeProcesses().keys());
  const userDataDir = mkdtempSync(join(tmpdir(), `briefready-bench-${label}-`));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    ...contextOptions,
  });

  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const consoleErrors = [];
    const pageErrors = [];
    let modelBytesCold = 0;
    let wasmBytesCold = 0;
    let preEnableExternal = 0;
    let measuringWarm = false;
    let modelBytesWarm = 0;

    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('response', (res) => {
      const u = res.url();
      const cl = Number(res.headers()['content-length'] ?? 0);
      if (u.includes('huggingface.co') || u.includes('hf.co')) {
        if (measuringWarm) {
          if (cl > 0) modelBytesWarm += cl;
        } else if (cl > 0) {
          modelBytesCold += cl;
        }
      } else if (u.endsWith('.wasm') || u.includes('worker-')) {
        if (!measuringWarm && cl > 0) wasmBytesCold += cl;
      }
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    preEnableExternal = modelBytesCold;
    const baseMem = measureSpawnedChromeMemoryMB(beforePids);

    // 1. Cold download + warmup
    const tWarm0 = performance.now();
    await page.locator('#on-device-ai-toggle').click();
    await page.waitForFunction(
      () => {
        const bar = document.getElementById('ai-status-bar');
        return Boolean(bar && /ready|active|unavailable/i.test(bar.textContent ?? ''));
      },
      undefined,
      { timeout: 240_000 },
    );
    const coldLoadMs = Math.round(performance.now() - tWarm0);
    const warmStatus = (await page.locator('#ai-status-bar').textContent())?.trim() ?? '';

    if (/unavailable/i.test(warmStatus)) {
      return { label, error: warmStatus, consoleErrors, pageErrors };
    }

    // 2. Measure 4 real requests in browser WASM
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const perRequest = [];
    let peakChromeTreeMB = 0;
    let peakChromePrivateMB = 0;
    let peakRendererProcMB = 0;
    let peakRendererPrivMB = 0;
    let peakProcCount = 0;

    for (const req of SAMPLE_REQUESTS) {
      const editBtn = page.getByRole('button', { name: /edit request/i }).first();
      if (await editBtn.isVisible().catch(() => false)) {
        await editBtn.click();
      }
      const ta = page.locator('#client-request-input');
      await ta.fill(req.text);

      const t0 = performance.now();
      await page.getByRole('button', { name: /^review request$/i }).click();

      await page.waitForFunction(
        () => {
          const bar = document.getElementById('ai-status-bar');
          const hasProgress = Boolean(bar?.querySelector('progress'));
          return Boolean(bar && !hasProgress && /On-device AI active/i.test(bar.textContent ?? ''));
        },
        undefined,
        { timeout: 120_000 },
      );
      const wallMs = Math.round(performance.now() - t0);
      const barText = (await page.locator('#ai-status-bar').textContent())?.trim() ?? '';
      const mMs = /(\d+)\s*ms/.exec(barText);
      const mChecks = /(\d+)\s*extra check/.exec(barText);
      const workerMs = mMs ? Number(mMs[1]) : wallMs;
      const extraChecks = mChecks ? Number(mChecks[1]) : 0;

      const perf = await cdp.send('Performance.getMetrics');
      const heapUsed = perf.metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
      const osMem = measureSpawnedChromeMemoryMB(beforePids);
      if (osMem) {
        if (osMem.totalTreeWorkingSetMB > peakChromeTreeMB) peakChromeTreeMB = osMem.totalTreeWorkingSetMB;
        if (osMem.totalTreePrivateMB > peakChromePrivateMB) peakChromePrivateMB = osMem.totalTreePrivateMB;
        if (osMem.maxSingleProcWorkingSetMB > peakRendererProcMB) peakRendererProcMB = osMem.maxSingleProcWorkingSetMB;
        if (osMem.maxSingleProcPrivateMB > peakRendererPrivMB) peakRendererPrivMB = osMem.maxSingleProcPrivateMB;
        if (osMem.processCount > peakProcCount) peakProcCount = osMem.processCount;
      }

      perRequest.push({
        id: req.id,
        workerMs,
        wallMs,
        extraChecks,
        mainThreadHeapMB: Number((heapUsed / 1e6).toFixed(1)),
      });
    }

    // 3. Reload page & measure warm Cache-API startup time (0 MB network download!)
    measuringWarm = true;
    await page.reload({ waitUntil: 'networkidle' });
    const tCached0 = performance.now();
    await page.locator('#on-device-ai-toggle').click();
    await page.waitForFunction(
      () => {
        const bar = document.getElementById('ai-status-bar');
        const hasProgress = Boolean(bar?.querySelector('progress'));
        return Boolean(bar && !hasProgress && /ready|active/i.test(bar.textContent ?? ''));
      },
      undefined,
      { timeout: 120_000 },
    );
    const cachedReloadMs = Math.round(performance.now() - tCached0);

    // 4. Verify turning AI off cleans up cleanly
    await page.locator('#on-device-ai-toggle').click();
    await page.waitForTimeout(200);
    const turnedOffCleanly = !(await page.locator('#ai-status-bar').isVisible().catch(() => false));

    const workerMsList = perRequest.map((r) => r.workerMs);
    const avgWorkerMs = Math.round(workerMsList.reduce((a, b) => a + b, 0) / workerMsList.length);
    const maxWorkerMs = Math.max(...workerMsList);

    return {
      label,
      preEnableExternalBytes: preEnableExternal,
      coldDownloadAndInitSec: Number((coldLoadMs / 1000).toFixed(2)),
      coldModelDownloadMB: Number((modelBytesCold / 1e6).toFixed(1)),
      wasmAndWorkerMB: Number((wasmBytesCold / 1e6).toFixed(1)),
      warmCachedReloadSec: Number((cachedReloadMs / 1000).toFixed(2)),
      warmNetworkModelMB: Number((modelBytesWarm / 1e6).toFixed(1)),
      avgWorkerMs,
      maxWorkerMs,
      baseChromeTreeMB: baseMem?.totalTreeWorkingSetMB ?? null,
      peakChromeTreeWorkingSetMB: peakChromeTreeMB,
      peakChromeTreePrivateMB: peakChromePrivateMB,
      deltaChromeTreeWorkingSetMB: baseMem ? Number((peakChromeTreeMB - baseMem.totalTreeWorkingSetMB).toFixed(1)) : null,
      peakTabRendererWorkerWorkingSetMB: peakRendererProcMB,
      peakTabRendererWorkerPrivateMB: peakRendererPrivMB,
      spawnedChromeProcesses: peakProcCount,
      perRequest,
      turnedOffCleanly,
      consoleErrors,
      pageErrors,
    };
  } finally {
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
}

const server = await startPreviewServer();
try {
  console.log('Running real Chromium production benchmark on', URL);
  const desktop = await runProfile('desktop-warm', { viewport: { width: 1352, height: 800 } });
  console.log('\n[DESKTOP CHROMIUM — warm 3-model profile]');
  console.log(JSON.stringify(desktop, null, 2));

  const mobile = await runProfile('mobile-compact', {
    viewport: { width: 390, height: 844 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36',
  });
  console.log('\n[MOBILE UA CHROMIUM — compact 2-model profile (laptop CPU, mobile profile)]');
  console.log(JSON.stringify(mobile, null, 2));
} finally {
  server.httpServer.close();
}
