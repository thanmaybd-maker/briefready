import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const { CANARY_REQUEST } = await server.ssrLoadModule('/src/engine/policy.ts');
const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
const pipe = new NeuralEnsemblePipeline({ memoryProfile: 'warm', models: { router: "briefready-test/does-not-exist" } });
const report = await pipe.selfTest(analyze(CANARY_REQUEST));
console.log(JSON.stringify(report.checks.map((c) => [c.stage, c.state, (c.detail ?? '').slice(0, 70)])));
await server.close(); process.exit(0);
