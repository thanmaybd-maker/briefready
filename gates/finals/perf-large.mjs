// Times analyze() on large pasted inputs (critic review, 11 Dec: a quadratic scan took 18-21 s on 32-56 KB).
// Prints one JSON line: { worstMs, runs: [{ name, kb, ms }] }. Each input runs 3 times; the median is reported.
import { createServer } from 'vite';
const server = await createServer({ root: process.cwd(), configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const e = await server.ssrLoadModule('/src/engine/index.ts');
const NOW = new Date('2026-12-11T12:00:00+05:30');
const inputs = {
  'comma 40KB': 'We need a site with ' + Array.from({ length: 3000 }, (_, i) => `item ${i}`).join(', ') + '.',
  'whatsapp 40KB': Array.from({ length: 600 }, (_, i) => `[11/12/26, 9:${String(i % 60).padStart(2, '0')} pm] Riya: need menu page, photos, order form and maybe a blog later, no login pls`).join('\n'),
  'one sentence 45KB': 'we want ' + Array.from({ length: 5000 }, () => 'a nice page and').join(' ') + ' a shop',
};
inputs['nested quotes 29KB'] = '"he said "she said "I want a website"" and "maybe a blog""'.repeat(500);
inputs['no x15000'] = 'no '.repeat(15000);
inputs['tabs 40KB'] = '\t'.repeat(40000) + 'website';
inputs['form padding 48KB'] = 'Build a website.' + ' '.repeat(48_000) + 'Budget Rs 40000.';
const runs = [];
for (const [name, t] of Object.entries(inputs)) {
  const ms = [];
  for (let i = 0; i < 3; i++) { const t0 = performance.now(); e.analyze(t, { now: NOW }); ms.push(performance.now() - t0); }
  ms.sort((a, b) => a - b);
  runs.push({ name, kb: Math.round(t.length / 1024), ms: Math.round(ms[1]) });
}
console.log(JSON.stringify({ worstMs: Math.max(...runs.map((r) => r.ms)), runs }));
await server.close();
