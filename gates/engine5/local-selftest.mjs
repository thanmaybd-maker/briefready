// Proves the three on-device models load and answer on BriefReady's synthetic sample, with timings.
// Node + the cached ONNX files. Usage: node gates/engine5/local-selftest.mjs [warm|compact]
import { createServer } from 'vite';
const profile = process.argv[2] ?? 'warm';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const { CANARY_REQUEST } = await server.ssrLoadModule('/src/engine/policy.ts');
const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
const canary = analyze(CANARY_REQUEST);
const t0 = performance.now();
const pipe = new NeuralEnsemblePipeline({ memoryProfile: profile });
const report = await pipe.selfTest(canary);
const cold = Math.round(performance.now() - t0);
const w0 = performance.now();
await pipe.enhance(canary);
const warm = Math.round(performance.now() - w0);
console.log(JSON.stringify({ profile, coldSelfTestMs: cold, warmEnhanceMs: warm, checks: report.checks.map((c) => ({ stage: c.stage, model: c.model, state: c.state, ms: c.ms, ...(c.detail ? { detail: c.detail } : {}) })) }));
await pipe.dispose();
await server.close();
process.exit(0);
