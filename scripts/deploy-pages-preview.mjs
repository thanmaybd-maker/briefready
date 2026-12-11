import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const distDir = resolve('dist');
if (!existsSync(distDir)) {
  console.error('dist/ does not exist. Build first (npm run build).');
  process.exit(1);
}

const previewDir = join(tmpdir(), 'briefready-pages-preview');
rmSync(previewDir, { recursive: true, force: true });
mkdirSync(previewDir, { recursive: true });
cpSync(distDir, previewDir, { recursive: true });

// Remove ONNX WASM binary > 25 MiB (Cloudflare Pages per-file asset cap = 25 MiB)
// and proxy it cleanly from the public GitHub Pages release via Pages _worker.js.
const assetsDir = join(previewDir, 'assets');
const wasmFiles = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => /^ort-wasm-simd-threaded\.asyncify-.*\.wasm$/.test(f))
  : [];

const fallbackWasm = 'https://thanmaybd-maker.github.io/briefready/assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm';
// The proxy serves the pinned file for any runtime name, so this build's runtime must be that exact file (the name
// carries a content hash). After a dependency upgrade, publish the new runtime on GitHub Pages and update the pin.
const pinned = fallbackWasm.split('/').pop();
const mismatched = wasmFiles.filter((f) => f !== pinned);
if (mismatched.length) {
  console.error(`This build's ONNX runtime (${mismatched.join(', ')}) is not the pinned ${pinned}; the preview would load a mismatched runtime. Not deploying.`);
  process.exit(1);
}

for (const file of wasmFiles) {
  rmSync(join(assetsDir, file), { force: true });
}

const workerJs = `export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (/^\\/assets\\/ort-wasm-simd-threaded\\.asyncify-.*\\.wasm$/.test(url.pathname)) {
      const upstream = await fetch('${fallbackWasm}', {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        cf: { cacheEverything: true, cacheTtl: 86400 },
      });
      const headers = new Headers(upstream.headers);
      headers.set('Content-Type', 'application/wasm');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers,
      });
    }
    return env.ASSETS.fetch(request);
  },
};
`;
writeFileSync(join(previewDir, '_worker.js'), workerJs, 'utf8');

console.log(`Prepared preview directory at ${previewDir} (removed ${wasmFiles.length} >25 MiB wasm files, wrote _worker.js).`);
execSync(
  `npx wrangler pages deploy "${previewDir}" --project-name briefready-finals --branch finals --commit-dirty=true`,
  { stdio: 'inherit' },
);
