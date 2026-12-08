import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const texts = process.argv.slice(2);
for (const t of texts) {
  const r = analyze(t, { now: new Date('2026-12-08T10:00:00+05:30') });
  console.log(`\n> ${t}`);
  for (const f of r.findings.filter((f) => f.kind !== 'missing')) console.log(`  ${f.label.padEnd(9)} ${f.decision.padEnd(12)} ${f.kind.padEnd(10)} ${JSON.stringify(f.value).slice(0,50)} <= ${f.spans.map((s) => JSON.stringify(s.text)).join(' / ').slice(0,90)} | ${f.reason.slice(0,60)}`);
  console.log(`  roles: ${(r.clauses ?? []).map((c) => `[${c.role}] ${c.text.slice(0,40)}`).join(' | ')}`);
}
await server.close(); process.exit(0);
