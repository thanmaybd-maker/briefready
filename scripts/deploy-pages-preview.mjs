import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, execSync } from 'node:child_process';
import { verifyPreview } from './preview-build.mjs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const distDir = resolve('dist');
if (!existsSync(distDir)) {
  console.error('dist/ does not exist. Run npm run build:finals first.');
  process.exit(1);
}

// Remove ONNX WASM binary > 25 MiB (Cloudflare Pages per-file asset cap = 25 MiB)
// and proxy it cleanly from the public GitHub Pages release via Pages _worker.js.
const assetsDir = join(distDir, 'assets');
const wasmFiles = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => /^ort-wasm-simd-threaded\.asyncify-.*\.wasm$/.test(f))
  : [];

const fallbackWasm = 'https://thanmaybd-maker.github.io/briefready/assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm';
// The proxy serves the pinned file for any runtime name, so this build's runtime must be that exact file (the name
// carries a content hash). After a dependency upgrade, publish the new runtime on GitHub Pages and update the pin.
const pinned = fallbackWasm.split('/').pop();
if (wasmFiles.length !== 1) {
  console.error(`Expected exactly one ONNX runtime file (${pinned}) in dist/assets, found ${wasmFiles.length}. Not deploying.`);
  process.exit(1);
}
const mismatched = wasmFiles.filter((f) => f !== pinned);
if (mismatched.length) {
  console.error(`This build's ONNX runtime (${mismatched.join(', ')}) is not the pinned ${pinned}; the preview would load a mismatched runtime. Not deploying.`);
  process.exit(1);
}

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
verifyPreview((name) => readFileSync(join(distDir, name), 'utf8'), commit.slice(0, 12));
const previewDir = mkdtempSync(join(tmpdir(), 'briefready-pages-preview-'));
cpSync(distDir, previewDir, { recursive: true });
for (const file of wasmFiles) {
  rmSync(join(previewDir, 'assets', file), { force: true });
}

// Cross-origin isolation on every response, so the on-device models can run on several threads (src/ai/threads.ts).
// Same headers as the local dev and preview servers (ISOLATION_HEADERS in vite.config.ts).
const workerJs = `const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
function isolate(response) {
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(ISOLATION)) out.headers.set(name, value);
  return out;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (/^\\/assets\\/ort-wasm-simd-threaded\\.asyncify-.*\\.wasm$/.test(url.pathname)) {
      const upstream = await fetch('${fallbackWasm}', {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        // Only a good copy is cached at the edge; a failed fetch is never cached.
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '300-599': 0 } },
      });
      const headers = new Headers(upstream.headers);
      if (upstream.ok) {
        headers.set('Content-Type', 'application/wasm');
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        headers.set('Cache-Control', 'no-store');
      }
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      return isolate(new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers,
      }));
    }
    return isolate(await env.ASSETS.fetch(request));
  },
};
`;
writeFileSync(join(previewDir, '_worker.js'), workerJs, 'utf8');

console.log(`Prepared preview directory at ${previewDir} (removed ${wasmFiles.length} >25 MiB wasm files, wrote _worker.js).`);
// BRIEFREADY_PAGES_BRANCH deploys to another branch alias (https://<branch>.briefready-finals.pages.dev) for a trial
// without touching the main preview.
const branch = process.env.BRIEFREADY_PAGES_BRANCH || 'finals';
if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(branch)) {
  console.error(`BRIEFREADY_PAGES_BRANCH must be lowercase letters, digits and dashes, got "${branch}". Not deploying.`);
  process.exit(1);
}
if (process.env.BRIEFREADY_PAGES_DRY_RUN === '1') {
  console.log(`Dry run: would deploy ${previewDir} to branch ${branch}.`);
  process.exit(0);
}
execSync(
  `npx wrangler pages deploy "${previewDir}" --project-name briefready-finals --branch ${branch} --commit-hash=${commit}`,
  { stdio: 'inherit' },
);
