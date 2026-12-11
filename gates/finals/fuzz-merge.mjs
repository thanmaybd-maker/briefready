// Fuzzes the reply merge: seeded random replies, edits and choices, checking the merge invariants every time.
//   node gates/finals/fuzz-merge.mjs [--n 10000] [--seed 20261210]
// Prints "merges: N  invariant faults: F" and a per-invariant breakdown; exits 1 on any fault with the seed and a reproducer.
import { createServer } from 'vite';

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? Number(argv[i + 1]) : dflt; };
const n = arg('--n', 10000);
const seed = arg('--seed', 20261210);

const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
let code = 0;
try {
  const { runSequence } = await server.ssrLoadModule('/src/engine/__fixtures__/reply-fuzz.ts');
  let merges = 0;
  let faults = 0;
  const by = {};
  let first = null;
  // --n counts merges (each analysed reply and its apply); sequences of 1-3 merges run until the count is reached.
  for (let i = 0; merges < n; i++) {
    const res = runSequence(seed + i, n - merges);
    merges += res.merges;
    // A "merge" for the headline count is each analysed-and-applied reply.
    for (let k = 0; k < res.faults.length; k++) {
      faults++;
      by[res.faults[k].invariant] = (by[res.faults[k].invariant] ?? 0) + 1;
      first ??= { seed: seed + i, fault: res.faults[k], repro: res.repro[k] };
    }
  }
  console.log(`merges: ${merges}  invariant faults: ${faults}`);
  console.log(`seed: ${seed}`);
  const names = ['no-throw', 'unique-ids', 'inputs-unchanged', 'deterministic', 'grounding', 'confirmed-has-quote', 'ai-not-confirmed', 'quote-exact', 'unclear-not-default', 'edited-field-kept', 'duplicate-detected', 'duplicate-applies-nothing', 'unmatched-exact', 'clause-covered', 'still-open-known'];
  for (const k of names) console.log(`  ${k.padEnd(26)} ${by[k] ?? 0}`);
  if (faults) {
    console.log(`first fault: seed ${first.seed}  ${first.fault.invariant}: ${first.fault.detail}`);
    console.log(`reproducer: ${first.repro}`);
    code = 1;
  }
} finally {
  await server.close();
}
process.exit(code);
