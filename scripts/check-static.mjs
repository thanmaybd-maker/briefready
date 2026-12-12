import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const srcRoot = join(root, 'src');

const FORBIDDEN = [
  { name: 'dangerouslySetInnerHTML', re: /dangerouslySetInnerHTML/ },
  { name: 'innerHTML assignment', re: /innerHTML\s*=/ },
  { name: 'eval()', re: /\beval\s*\(/ },
  { name: 'new Function', re: /\bnew\s+Function\b/ },
  { name: 'fetch()', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'EventSource', re: /\bEventSource\b/ },
  { name: 'sendBeacon', re: /\bsendBeacon\b/ },
  { name: 'external URL', re: /https?:\/\/(?!www\.w3\.org)/ },
  { name: '@ts-ignore', re: /@ts-ignore/ },
  { name: '@ts-expect-error', re: /@ts-expect-error/ },
  { name: 'explicit any', re: /:\s*any\b|\bas\s+any\b/ },
  { name: 'console.log', re: /\bconsole\.log\b/ },
];

const INLINE_STYLE_RE = /\bstyle=\{\{/;

// The Gemini layer is the one deliberate network path: it talks only to BriefReady's own gateway
// (same-origin /api/refine or the Worker in VITE_REFINE_URL). Every other file stays network-free.
const NETWORK_FILES = new Set(['src/ai/cloud.ts']);
const NETWORK_RULES = new Set(['fetch()']);

// Outbound user-triggered handoff tabs (never fetch/XHR) are isolated in src/utils/handoff.ts.
const HANDOFF_FILE = 'src/utils/handoff.ts';
const ALLOWED_HANDOFF_ORIGINS = [
  'https://chatgpt.com/',
  'https://claude.ai/',
  'https://gemini.google.com/',
  'https://grok.com/',
  'https://wa.me/',
  'https://mail.google.com/',
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(srcRoot).filter((f) => {
  const rel = relative(root, f).replace(/\\/g, '/');
  return !rel.includes('__tests__/') && !rel.endsWith('.test.ts') && !rel.endsWith('.test.tsx');
});

const failures = [];

for (const file of files) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const rule of FORBIDDEN) {
      if (NETWORK_FILES.has(rel) && NETWORK_RULES.has(rule.name)) continue;
      if (
        rel === HANDOFF_FILE &&
        rule.name === 'external URL' &&
        ALLOWED_HANDOFF_ORIGINS.some((prefix) => line.includes(prefix))
      ) {
        continue;
      }
      if (rule.re.test(line)) {
        failures.push(`${rel}:${idx + 1}: forbidden ${rule.name}`);
      }
    }
    if (rel.startsWith('src/ui/') && INLINE_STYLE_RE.test(line)) {
      failures.push(`${rel}:${idx + 1}: inline style={{...}} breaks strict style-src 'self' CSP`);
    }
  });
}

if (failures.length > 0) {
  console.error('Static check failed:');
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}

console.log(`Static check passed (${files.length} source files checked, 0 violations).`);
