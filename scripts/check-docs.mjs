// Checks that the docs only point at things that exist: every file path or file name in `code`,
// every relative Markdown link, and every `npm run <script>`. Run: node scripts/check-docs.mjs
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
// git ls-files and the docs use forward slashes on every platform, so all path work uses posix rules
// (node:path's default emits backslashes on Windows and made every lookup miss there).
import { posix } from 'node:path';

const { basename, dirname, join, normalize } = posix;
// Tracked files plus new files not yet committed (ignored files such as coordination/ are left out:
// a fresh clone does not have them).
const tracked = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' }).split('\n').filter(Boolean);
const trackedSet = new Set(tracked);
const trackedDirs = new Set();
for (const f of tracked) {
  let d = dirname(f);
  while (d !== '.' && !trackedDirs.has(d)) { trackedDirs.add(d); d = dirname(d); }
}
const byName = new Map();
for (const f of tracked) {
  const n = basename(f);
  byName.set(n, [...(byName.get(n) ?? []), f]);
}
const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {};

// Paths that a documented command creates later, or that only exist after install or build.
const PRODUCED = new Set(['gates/finals/A_RESULTS.md']);
// File names the app or a script writes for the person (downloads and deploy output), not repo files.
const OUTPUT_NAMES = new Set(['SPEC.md', '_worker.js']);
const GENERATED_PREFIXES = ['node_modules/', 'dist/', 'test-results/', 'playwright-report/', 'graphify-out/'];

const docs = ['README.md', 'CHANGELOG.md', 'ROADMAP.md', 'DISCLOSURE.md', 'AGENTS.md', 'FINISHED_WORK.md', 'worker/README.md', 'gates/finals/KNOWN_FAULTS.md', 'gates/finals/phones/README.md',
  ...readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)].filter((f) => existsSync(f));

const FILE_EXT = /\.(tsx?|mjs|cjs|js|md|json|ps1|ya?ml|sha256|html|css|toml|txt)$/;
const problems = [];
let checked = 0;

function known(path, fromDoc) {
  const p = normalize(path).replace(/\/$/, '');
  if (trackedSet.has(p) || trackedDirs.has(p) || PRODUCED.has(p)) return true;
  if (GENERATED_PREFIXES.some((g) => p.startsWith(g))) return true;
  const rel = normalize(join(dirname(fromDoc), path)).replace(/\/$/, '');
  return trackedSet.has(rel) || trackedDirs.has(rel);
}

for (const doc of docs) {
  const text = readFileSync(doc, 'utf8');
  const lines = text.split('\n');
  let fenced = false;
  lines.forEach((line, i) => {
    const where = `${doc}:${i + 1}`;
    if (line.trim().startsWith('```')) { fenced = !fenced; return; }
    const spans = fenced ? [line] : [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    for (const span of spans) {
      for (const m of span.matchAll(/\bnpm run ([\w:-]+)/g)) {
        checked++;
        if (!scripts[m[1]]) problems.push(`${where}  npm script not found: ${m[1]}`);
      }
      for (const raw of span.split(/\s+/)) {
        const token = raw.replaceAll('\\', '/').replace(/^[('"]+|[),;:'".]+$/g, '').replace(/#.*$/, '').replace(/:\d+(-\d+)?$/, '');
        if (!token || /^(https?:|mailto:)/.test(token) || /[<>*{}$=@]/.test(token)) continue;
        if (token.startsWith('-') || token.startsWith('/') || token.includes('://')) continue;
        if (/^\.[a-z0-9]+$/i.test(token) || /^[\d/.,%]+$/.test(token) || OUTPUT_NAMES.has(token)) continue;
        if (!FILE_EXT.test(token) && !(token.includes('/') && !fenced)) continue;
        if (token.includes('/')) {
          if (/^[a-z-]+\/[A-Za-z0-9._-]+$/.test(token) && !FILE_EXT.test(token) && !existsSync(token)) {
            // Model ids such as Xenova/all-MiniLM-L6-v2 or onnx-community/... are not repo paths.
            if (!token.startsWith('src') && !token.startsWith('docs') && !token.startsWith('gates') && !token.startsWith('scripts') && !token.startsWith('e2e')) continue;
          }
          checked++;
          if (!known(token, doc)) problems.push(`${where}  path not found: ${token}`);
        } else {
          checked++;
          if (!byName.has(token) && !PRODUCED.has(token) && !known(token, doc)) problems.push(`${where}  file not found: ${token}`);
        }
      }
    }
    if (fenced) return;
    for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].replaceAll('\\', '/').replace(/#.*$/, '');
      if (!target || /^(https?:|mailto:)/.test(target)) continue;
      checked++;
      if (!known(target, doc)) problems.push(`${where}  link target not found: ${m[1]}`);
    }
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`Docs check failed: ${problems.length} of ${checked} references point at nothing (${docs.length} docs).`);
  process.exit(1);
}
console.log(`Docs check passed (${docs.length} docs, ${checked} references, 0 missing).`);
