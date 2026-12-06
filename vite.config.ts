/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Strict CSP: default load triggers zero outbound requests (verified by e2e/smoke.spec.ts).
 * Opt-in on-device AI downloads quantized ONNX weights once from Hugging Face CDN and
 * caches them locally in the browser; user text never leaves the tab.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspInBuild = (): Plugin => ({
  name: 'briefready-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      /(<meta charset[^>]*>)/i,
      `$1\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    ),
});

export default defineConfig({
  base: './',
  plugins: [react(), cspInBuild()],
  worker: {
    format: 'es',
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
