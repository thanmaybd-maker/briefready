import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// This URL is public. Keep local builds and the ordinary static test build independent of the gateway.
const gateway = 'https://briefready-gateway.thanmaybd-maker.workers.dev/api/refine';

function hasLiteral(js, value) {
  return ['"', "'", String.fromCharCode(96)].some((quote) => js.includes(quote + value + quote));
}

export function verifyPreview(read, commit) {
  const html = read('index.html');
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i.exec(html)?.[1];
  const sources = /\bconnect-src\s+([^;]+)/i.exec(csp ?? '')?.[1].split(/\s+/);
  if (!sources?.includes(new URL(gateway).origin)) throw Error('Missing finals gateway in connect-src. Run npm run build:finals.');
  const entry = /<script type="module"[^>]* src="\.\/(assets\/index-[\w-]+\.js)"/.exec(html)?.[1];
  const js = entry && read(entry);
  if (!js || !hasLiteral(js, gateway)) throw Error('Missing finals gateway in entry. Run npm run build:finals.');
  const panel = /\bDeviceCheckPanel-[\w-]+\.js\b/.exec(js)?.[0];
  if (!panel || !hasLiteral(read('assets/' + panel), commit)) throw Error('Missing, dirty or stale build stamp. Rebuild from a clean commit.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], {
    env: { ...process.env, VITE_REFINE_URL: gateway },
    stdio: 'inherit',
  });
}
