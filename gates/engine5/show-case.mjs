import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
const { cases } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const only = process.argv[3];
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
for (const c of cases) {
  if (only && !only.split(',').includes(c.id)) continue;
  const r = analyze(c.text, { now: new Date('2026-12-08T10:00:00+05:30') });
  console.log(`\n=== ${c.id}\n${c.text}\n-- notes: ${c.notes}`);
  for (const f of r.findings.filter((f) => f.kind !== 'missing')) console.log(`  ${f.label.padEnd(9)} ${f.decision.padEnd(12)} ${f.kind.padEnd(11)} ${JSON.stringify(f.value).slice(0,60)}  <= ${f.spans.map((s) => JSON.stringify(s.text)).join(' / ').slice(0,110)}`);
  console.log(`  clauses: ${(r.clauses ?? []).map((cl) => `[${cl.role}] ${cl.text.slice(0,50)}`).join(' | ')}`);
}
await server.close(); process.exit(0);
