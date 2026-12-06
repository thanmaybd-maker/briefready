/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { refinePlugin } from './server/refine';

/**
 * Strict CSP. With no Gemini gateway configured, the default load sends nothing anywhere (e2e/smoke.spec.ts).
 * The opt-in on-device model downloads ONNX weights once from the Hugging Face CDN. The Gemini layer talks
 * only to BriefReady's own gateway: same-origin /api/refine locally, or the Worker origin named by
 * VITE_REFINE_URL at build time, which is added to connect-src and nothing else is.
 */
function refineOrigin(url: string | undefined): string | null {
  if (!url?.trim()) return null;
  const parsed = new URL(url.trim());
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

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    cspInBuild(buildCsp(refineOrigin(loadEnv(mode, process.cwd(), 'VITE_').VITE_REFINE_URL))),
    refinePlugin(process.env.BRIEFREADY_DISABLE_CLOUD === '1' ? {} : loadEnv(mode, process.cwd(), 'GEMINI_')),
  ],
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  worker: {
    format: 'es',
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    environment: 'node',
  },
}));
