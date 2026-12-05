/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'none'",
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
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
