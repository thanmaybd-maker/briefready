/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { refinePlugin } from './server/refine';
import { sharePlugin } from './server/liveShare';

/**
 * The commit this build comes from (12 hex digits), with "-dirty" when tracked files had uncommitted
 * changes. The Device Check shows it and puts it in its JSON, so a phone result names the exact build.
 * CI builds without git history fall back to the commit the CI names, then to "unknown".
 */
function buildCommit(): string {
  try {
    const sha = execSync('git rev-parse --short=12 HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{12}$/.test(sha)) return dirty ? `${sha}-dirty` : sha;
  } catch {
    // Not a git checkout: use what the CI says below.
  }
  const ci = process.env.GITHUB_SHA ?? process.env.CF_PAGES_COMMIT_SHA ?? '';
  return /^[0-9a-f]{12,40}$/.test(ci) ? ci.slice(0, 12) : 'unknown';
}

/**
 * Strict CSP. With no Gemini gateway configured, the default load sends nothing anywhere (e2e/smoke.spec.ts).
 * The opt-in on-device model downloads ONNX weights once from the Hugging Face CDN. The Gemini layer talks
 * only to BriefReady's own gateway: same-origin /api/refine locally, or the Worker origin named by
 * VITE_REFINE_URL at build time, which is added to connect-src and nothing else is.
 */
function refineOrigin(url: string | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('VITE_REFINE_URL must use https.');
  }
  return parsed.origin;
}

const buildCsp = (refine: string | null) => [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  `connect-src 'self'${refine ? ` ${refine}` : ''} https://huggingface.co https://*.huggingface.co https://*.hf.co blob: data:`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspInBuild = (csp: string): Plugin => ({
  name: 'briefready-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      /(<meta charset[^>]*>)/i,
      `$1\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`,
    ),
});

/**
 * Cross-origin isolation, so ONNX Runtime Web can run the on-device models on several threads (src/ai/threads.ts).
 * The Cloudflare Pages preview sends the same headers (scripts/deploy-pages-preview.mjs); GitHub Pages cannot send
 * headers, so the build it serves runs the models on one thread.
 */
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
} as const;

function loadServerEnv(mode: string): Record<string, string> {
  if (process.env.BRIEFREADY_DISABLE_CLOUD === '1') return {};
  const loaded = loadEnv(mode, process.cwd(), '');
  return Object.fromEntries(
    Object.entries(loaded).filter(([k]) => /^(?:GEMINI|GROQ|OPENROUTER|CLOUDFLARE)_/.test(k)),
  );
}

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __BRIEFREADY_COMMIT__: JSON.stringify(buildCommit()) },
  plugins: [
    react(),
    cspInBuild(buildCsp(refineOrigin(loadEnv(mode, process.cwd(), 'VITE_').VITE_REFINE_URL))),
    refinePlugin(loadServerEnv(mode)),
    sharePlugin(),
  ],
  server: { host: '127.0.0.1', headers: ISOLATION_HEADERS },
  preview: { host: '127.0.0.1', headers: ISOLATION_HEADERS },
  worker: {
    format: 'es',
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['./scripts/vitest-global-setup.mjs'],
  },
}));
