/**
 * Real-model proof for checklist 3.7: "Let AI decide" with the gateway unreachable and no Chrome AI uses
 * BriefReady's own on-device models (MiniLM topic model + DeBERTa NLI wording model) and labels each point
 * by who chose it. Synthetic briefs only. Needs the model files in the transformers.js cache (offline).
 *
 * Run: node gates/overnight/local-decide.mjs
 */
import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { env } = await server.ssrLoadModule('@huggingface/transformers');
env.allowRemoteModels = false;
const { analyze, createDraft } = await server.ssrLoadModule('/src/engine/index.ts');
const { decidable, decideOpenPoints } = await server.ssrLoadModule('/src/ui/decide.ts');
const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');

const BRIEFS = [
  'Hi, I run a small bakery in Mysore. Need a simple website asap before Diwali. Modern look please. Budget is tight.',
  'We are a law firm with 3 partners. We want a professional website with our practice areas, team profiles and a contact form. No blog. We will send all the text.',
  'Need an app for my gym members to book classes. Members should log in. Payments maybe later. We have no logo yet.',
  'Planning a big website for our school: admissions, events, gallery, staff, results. Parents mostly use phones. No blog. Launch whenever it is ready, no rush.',
  'Sir hume apne coaching centre ke liye website chahiye. Teen course pages: JEE, NEET aur Foundation. Demo class booking form chahiye. Premium feel chahiye.',
];

const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'compact' });
const t0 = performance.now();
await pipe.warmup();
console.log(`models loaded in ${Math.round(performance.now() - t0)} ms (router + NLI, compact profile)`);
let local = 0, rules = 0, runs = 0;
for (const text of BRIEFS) {
  const review = analyze(text);
  const qs = decidable(createDraft(review).questions);
  const s = performance.now();
  const items = await decideOpenPoints(review, qs, {
    cloud: true,
    batch: async () => { throw new Error('gateway unreachable'); },
    browser: async () => null,
    local: async (input) => { runs++; return pipe.decide(input); },
  });
  const ms = Math.round(performance.now() - s);
  console.log(`\n${text.slice(0, 72)}… (${items.length} points, ${ms} ms)`);
  for (const i of items) {
    console.log(`  ${i.source.padEnd(12)} ${i.key.padEnd(12)} ${i.answer}`);
    if (i.source === 'On-device AI') local++; else if (i.source === 'Rules') rules++;
  }
  if (items.length !== qs.length) throw new Error('a point went unanswered');
  if (items.some((i) => !i.answer.trim() || /\[[^\]]+\]/.test(i.answer))) throw new Error('unusable answer');
}
console.log(`\nTOTAL on-device AI=${local} rules=${rules} model runs=${runs}`);
await pipe.dispose();
await server.close();
process.exit(local > 0 ? 0 : 1);
