// Diagnostic witnesses, not a locked accuracy set. Run from repository root.
import { createServer } from 'vite';
const cases = [
  ['asset deadline', 'The photographer will supply the images. They are due on 16 May. Launch on 2 June.', 'Photo handoff 16 May; launch 2 June.'],
  ['delivery deadline', 'The website is the final deliverable. It is due on 16 May. The photographer supplies the images on 2 June.', 'Site 16 May; photo handoff 2 June.'],
  ['project price', 'Budget: 60,000 rupees. Payment: half on signing.', 'Confirm budget only; no checkout feature.'],
  ['turnover', 'Turnover: 60,000 rupees. Payment: half on signing.', 'No project budget; no checkout feature.'],
  ['cross-turn correction', 'Rina: Please include a supplier directory. Omar: That was for the old portal. For this release, only export invoices.', 'Qualify or query the directory; invoice export belongs to this release.'],
  ['short constraints', 'A booking website. No SMS. PDF only.', 'Preserve SMS exclusion and qualify the object of PDF only.'],
  ['format change', 'The old export is a PDF. Keep its layout. Change its output to CSV.', 'Keep layout; CSV is the requested format; PDF describes the old export.'],
];
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
let pipeline;
try {
  const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
  const { NeuralEnsemblePipeline } = await server.ssrLoadModule('/src/ai/pipeline.ts');
  pipeline = new NeuralEnsemblePipeline({ memoryProfile: 'warm' });
  await pipeline.warmup();
  for (const [name, text, expected] of cases) {
    const base = analyze(text, { now: new Date('2026-12-06T10:00:00Z') });
    const { review, bundle, diagnostics } = await pipeline.enhance(base, { collectDiagnostics: true });
    const brief = r => Object.fromEntries(r.brief.filter(f => f.value).map(f => [f.key, f.value]));
    console.log(JSON.stringify({
      name,
      text,
      expected,
      rules: brief(base),
      merged: brief(review),
      grounding: review.grounding,
      addedOrDemoted: review.findings.filter(f => f.source === 'ai'),
      routes: bundle.routes.map(r => [r.span.text, r.decision, r.abstained ? `abstained:${r.abstainReason ?? 'margin'}` : 'routed']),
      modelInputs: diagnostics?.clauses.map(c => c.modelInput) ?? [],
      mergeRejections: diagnostics?.mergeTrace.filter(t => !t.accepted) ?? [],
      questions: review.questions.map(q => q.text),
    }));
  }
} finally {
  try { await pipeline?.dispose(); } finally { await server.close(); }
}
