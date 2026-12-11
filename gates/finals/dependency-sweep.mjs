// Lists every implied-conflict (dependency) tension the rules raise on the dev and spent requests, for reading by hand.
//   node gates/finals/dependency-sweep.mjs
// Corpus: the 65 fuzz requests (4 hand-written, the samples, dev halves of sets L, R and A, set L2, unseen sets 1-2).
// Held-out halves are never read. Prints one line per tension and a JSON total.
import { createServer } from 'vite';

const NOW = new Date('2026-12-11T10:00:00+05:30');
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
try {
  const { REQUESTS } = await server.ssrLoadModule('/src/engine/__fixtures__/reply-fuzz.ts');
  const { analyze } = await server.ssrLoadModule('/src/engine/analyze.ts');
  const byRule = {};
  let n = 0;
  REQUESTS.forEach((text, i) => {
    const r = analyze(text, { now: NOW });
    for (const f of r.findings.filter((x) => x.kind === 'tension' && x.dependency)) {
      n++;
      byRule[f.dependency] = (byRule[f.dependency] ?? 0) + 1;
      console.log(`#${i} [${f.dependency}] "${f.spans[0].text}" || "${f.spans[1].text}"`);
    }
  });
  console.log(JSON.stringify({ requests: REQUESTS.length, tensions: n, byRule }));
} finally {
  await server.close();
}
