// Run from the repository root: node docs/repair/acceptance.mjs
import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom' });
try {
  const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
  const cases = [
    ['supported website', 'Build a website with a contact form.', /contact form/i],
    ['reservation and duration', 'We need a website for our pottery studio. Visitors must be able to reserve a wheel for two hours.', /reserv\w*.*wheel.*two hours/i],
    ['custom spreadsheet', 'Create an Excel workbook for our warehouse. Each aisle manager must be able to flag damaged cartons.', /flag.*damaged cartons/i],
    ['captioned film', 'Deliver a 75-second film with captions in 1080p. The existing website is for reference only.', /caption/i],
  ];
  let failures = 0;
  for (const [name, input, expected] of cases) {
    const review = analyze(input);
    const items = review.checklist.filter(item => !item.open && item.kind !== 'exclusion').map(item => item.text);
    const pass = items.some(item => expected.test(item)) && !(name === 'captioned film' && items.some(item => /^website$/i.test(item)));
    console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(items));
    if (!pass) failures++;
  }
  // Distinguish a source quote from a fact that survives in the generated brief.
  const handoff = analyze('Build a website. Mira supplies the product photos by 12 March. Dev signs off after the contact form emails a receipt. Each uploaded photo must be under 2 MB. Launch by 20 March.', { now: new Date('2026-12-05T12:00:00Z') });
  const confirmedValues = [
    ...handoff.brief.map(field => field.value ?? ''),
    ...handoff.checklist.filter(item => !item.open && item.kind !== 'exclusion').map(item => item.text),
  ];
  for (const [name, facts] of [
    ['asset owner and handoff date', [/\bMira\b/i, /photo/i, /12 March/i]],
    ['approver and definition of done', [/\bDev\b/i, /sign.?off|signs off|approv/i, /receipt/i]],
    ['per-photo upper limit', [/photo/i, /under|less than|</i, /2\s*MB/i]],
  ]) {
    const pass = confirmedValues.some(value => facts.every(fact => fact.test(value)));
    console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(confirmedValues.filter(Boolean)));
    if (!pass) failures++;
  }
  process.exitCode = failures ? 1 : 0;
} finally {
  await server.close();
}
