import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const r = analyze(process.argv[2], { now: new Date('2026-12-08T10:00:00+05:30') });
for (const f of r.findings.filter((f) => f.kind !== 'missing')) console.log(f.label, f.decision, f.kind, JSON.stringify(f.value.slice(0,40)), '|', f.reason, '|', f.facet ?? '');
await server.close(); process.exit(0);
