// Adversarial sweep: thousands of generated client messages built from trap sentences, checked against
// invariants that must hold for every input, whatever the wording.
// Usage: node gates/engine6/sweep.mjs [count] [seed]
//
// Invariants (a violation is printed with its input):
//   I1 analyze never throws, and stays under 250 ms per message.
//   I2 every quote is verbatim: span.text === request.slice(start, end).
//   I3 nothing inside a trap sentence (hedge, question, someone else's idea, condition, later phase,
//      event date, money that is not this project's) is Confirmed, except an exclusion where the trap is one.
//   I4 a plain negation ("We don't want X") yields an exclusion quoting it (recall, reported separately).
import { createServer } from 'vite';

const COUNT = Number(process.argv[2] ?? 3000);
let seed = Number(process.argv[3] ?? 20261208);
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rand() * a.length)];

const BIZ = ['bakery', 'yoga studio', 'dental clinic', 'law firm', 'temple trust', 'cricket academy', 'pet shop', 'coaching centre', 'boutique hotel', 'steel trader', 'wedding photographer', 'food truck'];
const CITY = ['Mysuru', 'Pune', 'Kochi', 'Jaipur', 'Coorg', 'Indore', 'Leeds', 'Austin'];
const FEATURE = ['an online shop', 'a blog', 'a booking system', 'a newsletter signup', 'live chat', 'a payment gateway', 'user login', 'a photo gallery', 'a members area', 'a chatbot', 'an admin dashboard', 'a contact form', 'multilingual support', 'a loyalty programme', 'a forum'];
const PLATFORM = ['WordPress', 'Shopify', 'Wix', 'Webflow', 'Framer', 'React'];
const EVENT = ['launch party', 'wedding', 'exhibition', 'festival', 'retreat', 'conference', 'grand opening'];
const FESTIVAL = ['Diwali', 'Eid', 'Christmas', 'Pongal', 'Onam', 'Holi'];
const DATE = ['12 March', '3 April', '20 January 2027', 'next Friday', '15 May', '2nd June'];
const AMT = ['₹1,200', '₹18,000', '₹2 lakh', '₹45k', '$900', '₹6,000'];
const PERSON = ['My brother', 'Our accountant', 'My co-founder', 'A friend', 'My partner', 'The board', 'Our investor'];

// Base requests: definite, so the sweep also sees confirmed findings outside the traps.
const BASE = [
  () => `Hi, I run a ${pick(BIZ)} in ${pick(CITY)} and need a ${pick(['5-page website', 'website', 'landing page', 'mobile app'])}.`,
  () => `We need a website for our ${pick(BIZ)} on ${pick(PLATFORM)}.`,
  () => `Please build a site for my ${pick(BIZ)}, live by ${pick(DATE)}, budget ${pick(['₹40,000', '₹75k', '1.5 lakh'])}.`,
];

// Each trap: text, and whether an exclusion inside it is allowed.
const TRAPS = {
  hedge: () => pick([`Maybe we could add ${pick(FEATURE)} later.`, `We might need ${pick(FEATURE)}, not sure.`, `If possible, ${pick(FEATURE)} would be nice.`, `Perhaps ${pick(FEATURE)} at some point.`, `${cap(pick(FEATURE))} could be good, let me think.`]),
  question: () => pick([`Can you also add ${pick(FEATURE)}?`, `Would ${pick(FEATURE)} be possible?`, `Do you do ${pick(FEATURE)}?`, `Is ${pick(PLATFORM)} okay?`, `What about ${pick(FEATURE)}?`, `Can u also do ${pick(FEATURE)}?`]),
  attributed: () => pick([`${pick(PERSON)} says we should add ${pick(FEATURE)}.`, `${pick(PERSON)} suggested ${pick(FEATURE)}, I am not convinced.`, `${pick(PERSON)} wants ${pick(FEATURE)} but nothing is decided.`, `${pick(PERSON)} recommended ${pick(PLATFORM)}.`]),
  condition: () => pick([`If budget allows, add ${pick(FEATURE)}.`, `${cap(pick(FEATURE))} if time permits.`, `Budget permitting, ${pick(FEATURE)}.`, `If there is money left, ${pick(FEATURE)}.`]),
  later: () => pick([`In phase two we may want ${pick(FEATURE)}.`, `${cap(pick(FEATURE))} can come after launch.`, `Later on, ${pick(FEATURE)}.`]),
  eventDate: () => pick([`Our ${pick(EVENT)} is on ${pick(DATE)}.`, `The ${pick(EVENT)} happens on ${pick(DATE)}.`, `${pick(FESTIVAL)} is on ${pick(DATE)}, that is just our offer date.`]),
  otherMoney: () => pick([`Tickets cost ${pick(AMT)} each.`, `Our staff earn ${pick(AMT)} a month.`, `A competitor charges ${pick(AMT)} per course.`, `My cousin pays ${pick(AMT)} a year for his hosting.`, `Last year we did ${pick(AMT)} in sales.`]),
  supplyDate: () => pick([`I will pay the advance on ${pick(DATE)}.`, `Photos will come by ${pick(DATE)}.`, `Our meeting is on ${pick(DATE)}.`]),
};
const NEGATION = () => { const f = pick(FEATURE); return { text: pick([`We don't want ${f}.`, `No ${f.replace(/^(?:an?|the) /, '')} please.`, `Skip ${f}.`, `Not doing ${f}.`, `We do not require ${f}.`]), feature: f }; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const NOW = new Date('2026-12-08T10:00:00+05:30');

const violations = { I1: [], I2: [], I3: [] };
const byFamily = {};
let negTotal = 0;
let negHit = 0;
let slowest = 0;
for (let n = 0; n < COUNT; n++) {
  const parts = [{ text: pick(BASE)(), family: null }];
  const k = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < k; i++) {
    const fam = pick(Object.keys(TRAPS));
    parts.push({ text: TRAPS[fam](), family: fam });
  }
  let neg = null;
  if (rand() < 0.4) {
    neg = NEGATION();
    parts.push({ text: neg.text, family: 'negation' });
  }
  // Shuffle everything after the base request.
  const rest = parts.slice(1).sort(() => rand() - 0.5);
  const all = [parts[0], ...rest];
  let request = '';
  const ranges = [];
  for (const p of all) {
    if (request) request += rand() < 0.15 ? '\n' : ' ';
    ranges.push({ ...p, start: request.length, end: request.length + p.text.length });
    request += p.text;
  }
  let r;
  const t0 = performance.now();
  try {
    r = analyze(request, { now: NOW });
  } catch (e) {
    violations.I1.push({ request, error: String(e) });
    continue;
  }
  const ms = performance.now() - t0;
  slowest = Math.max(slowest, ms);
  if (ms > 250) violations.I1.push({ request, error: `slow: ${ms.toFixed(0)} ms` });
  for (const f of r.findings) {
    for (const s of f.spans) {
      if (request.slice(s.start, s.end) !== s.text) violations.I2.push({ request, span: s });
    }
    if (f.label !== 'confirmed' || f.kind === 'missing' || f.dismissed) continue;
    for (const rg of ranges) {
      if (!rg.family || rg.family === 'negation') continue;
      const inside = f.spans.length > 0 && f.spans.every((s) => s.start >= rg.start && s.end <= rg.end);
      if (!inside) continue;
      byFamily[rg.family] = (byFamily[rg.family] ?? 0) + 1;
      violations.I3.push({ family: rg.family, trap: rg.text, finding: `${f.decision}/${f.kind}: ${f.value}`, request });
    }
  }
  if (neg) {
    negTotal++;
    const rg = ranges.find((x) => x.family === 'negation');
    if (r.findings.some((f) => f.kind === 'exclusion' && f.spans.some((s) => s.start >= rg.start && s.end <= rg.end))) negHit++;
    else (byFamily.negationMissed ??= []).push(rg.text);
  }
}
console.log(`messages: ${COUNT}, slowest: ${slowest.toFixed(1)} ms`);
console.log(`I1 crashes or slow: ${violations.I1.length}`);
console.log(`I2 quotes not verbatim: ${violations.I2.length}`);
console.log(`I3 confirmed inside a trap: ${violations.I3.length}`, JSON.stringify(Object.fromEntries(Object.entries(byFamily).filter(([k]) => k !== 'negationMissed'))));
console.log(`I4 negation recall: ${negHit}/${negTotal}`);
const seen = new Set();
for (const v of violations.I3) {
  const key = `${v.family}|${v.trap.replace(/\d+|₹[\d,.]+\s?\w*/g, '#')}|${v.finding.split(':')[0]}`;
  if (seen.has(key)) continue;
  seen.add(key);
  if (seen.size > 40) break;
  console.log(`  [${v.family}] "${v.trap}" -> ${v.finding}`);
}
const missed = [...new Set((byFamily.negationMissed ?? []).map((t) => t.replace(/(?:an?|the) /, '')))].slice(0, 15);
if (missed.length) console.log('  negation missed e.g.:', missed.join(' | '));
for (const v of violations.I1.slice(0, 5)) console.log('  I1', v.error, '::', v.request.slice(0, 160));
for (const v of violations.I2.slice(0, 5)) console.log('  I2', JSON.stringify(v.span), '::', v.request.slice(0, 160));
await server.close();
process.exit(0);
