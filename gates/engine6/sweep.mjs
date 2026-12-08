// Adversarial sweep: thousands of generated client messages built from trap sentences, checked against
// invariants that must hold for every input, whatever the wording.
// Usage: node gates/engine6/sweep.mjs [count] [seed]
//
// Invariants (a violation is printed with its input):
//   I1 analyze never throws, and stays under 250 ms per message. Two untimed warm-up calls run first (module
//      start-up, then V8's native regex compile on second use); both are reported, not counted as slow.
//   I2 every quote is verbatim: span.text === request.slice(start, end).
//   I3 nothing inside a trap sentence (hedge, question, someone else's idea, condition, later phase,
//      event date, money that is not this project's) is Confirmed, except an exclusion where the trap is one.
//   I4 a plain negation ("We don't want X") yields an exclusion quoting it (recall, reported separately).
// The same message is then pasted the ways people really paste it, and checked again:
//   I5 Windows line endings (CRLF) give the same findings as LF.
//   I6 WhatsApp and phone decoration (curly quotes, emoji, zero-width and no-break spaces) never breaks
//      I1-I3, and I7 the same text gives the same answer twice (every 10th message).
//   I8 negation recall on the decorated paste (iPhone keyboards type "don’t"), reported like I4.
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

// A second generator for the paste variants, so the plain messages stay identical to earlier runs of a seed.
let seed2 = (seed ^ 0x5bd1e995) >>> 0;
const rand2 = () => ((seed2 = (seed2 * 1103515245 + 12345) % 2147483648) / 2147483648);
const EMOJI = ['🙏', '👍', '😊', '🔥', '✅', '🎉'];
// Curly quotes, an emoji at the end, a zero-width space or a left-to-right mark after the first word, or a
// no-break space: what WhatsApp, Word and phone keyboards put into a copied message.
const decorate = (text) => {
  let t = text.replace(/'/g, '’');
  if (rand2() < 0.5) t = `${t} ${EMOJI[Math.floor(rand2() * EMOJI.length)]}`;
  const r = rand2();
  if (r < 0.25) t = t.replace(' ', '\u200b ');
  else if (r < 0.4) t = t.replace(' ', '\u200e ');
  else if (r < 0.6) t = t.replace(' ', '\u00a0');
  if (rand2() < 0.2) t = t.replace(/"/g, '“');
  return t;
};

const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
const NOW = new Date('2026-12-08T10:00:00+05:30');
// Warm-up, two untimed calls. The first pays for module start-up and regex parsing; V8 compiles each
// regular expression to native code on its second use (regexp tier-up: with --no-regexp-tier-up the second
// call drops from about 290 ms to 3 ms), so the second call pays for that. The page warms up the same way,
// so the per-message budget is measured on a warm engine and the cold calls are reported on their own.
const WARM = 'Hi, I run a bakery in Pune and need a 5-page website by 12 March. Maybe a blog later? No online shop.';
const coldT0 = performance.now();
analyze(WARM, { now: NOW });
const coldT1 = performance.now();
analyze(`${WARM} Our cousin says add a chatbot.`, { now: NOW });
const coldMs = coldT1 - coldT0;
const tierUpMs = performance.now() - coldT1;

const violations = { I1: [], I2: [], I3: [], I5: [], I6: [], I7: [] };
let negDecoTotal = 0;
let negDecoHit = 0;
const negDecoMissed = [];

/** Runs analyze on a variant; a throw or a slow run is an I1 violation tagged with the variant. */
function safeAnalyze(text, tag) {
  const t0 = performance.now();
  try {
    const out = analyze(text, { now: NOW });
    const ms = performance.now() - t0;
    if (ms > 250) violations.I1.push({ request: text, error: `slow (${tag}): ${ms.toFixed(0)} ms` });
    return out;
  } catch (e) {
    violations.I1.push({ request: text, error: `${tag}: ${String(e)}` });
    return null;
  }
}
/** What the review says, independent of character offsets: decision, kind, label and value per finding. */
const signature = (res) => res.findings.map((f) => `${f.decision}|${f.kind}|${f.label}|${f.dismissed ? 'x' : ''}|${(f.value ?? '').replace(/\s+/g, ' ')}`).sort().join('\n');
/** Confirmed findings whose quotes all sit inside one trap part. */
function trapsConfirmed(res, rs) {
  const out = [];
  for (const f of res.findings) {
    if (f.label !== 'confirmed' || f.kind === 'missing' || f.dismissed) continue;
    for (const rg of rs) {
      if (!rg.family || rg.family === 'negation') continue;
      const inside = f.spans.length > 0 && f.spans.every((sp) => sp.start >= rg.start && sp.end <= rg.end);
      if (inside && !(f.kind === 'exclusion' && rg.exclusionOk)) out.push({ family: rg.family, trap: rg.text, finding: `${f.decision}/${f.kind}: ${f.value}` });
    }
  }
  return out;
}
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
  const seps = [];
  for (const p of all) {
    if (request) {
      const sep = rand() < 0.15 ? '\n' : ' ';
      seps.push(sep);
      request += sep;
    }
    ranges.push({ ...p, start: request.length, end: request.length + p.text.length });
    request += p.text;
  }
  // Rebuilds the message with each part's text changed by `shape` and each newline written as `newline`.
  const assemble = (shape, newline) => {
    let text = '';
    const rs = [];
    all.forEach((p, i) => {
      if (i > 0) text += seps[i - 1] === '\n' ? newline : ' ';
      const t = shape(p.text);
      rs.push({ ...p, text: t, start: text.length, end: text.length + t.length });
      text += t;
    });
    return { text, ranges: rs };
  };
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

  // I5: the same message with Windows line endings must give the same findings.
  if (seps.includes('\n')) {
    const crlf = assemble((t) => t, '\r\n');
    const rc = safeAnalyze(crlf.text, 'I5');
    if (rc) {
      if (signature(rc) !== signature(r)) violations.I5.push({ request: crlf.text, plain: signature(r), crlf: signature(rc) });
      for (const f of rc.findings) for (const sp of f.spans) if (crlf.text.slice(sp.start, sp.end) !== sp.text) violations.I2.push({ request: crlf.text, span: sp });
    }
  }
  // I6: the decorated paste keeps quotes verbatim and confirms nothing inside a trap; I8 negation recall.
  const deco = assemble(decorate, rand2() < 0.5 ? '\r\n' : '\n');
  const rd = safeAnalyze(deco.text, 'I6');
  if (rd) {
    for (const f of rd.findings) for (const sp of f.spans) if (deco.text.slice(sp.start, sp.end) !== sp.text) violations.I6.push({ request: deco.text, problem: `span not verbatim: ${JSON.stringify(sp)}` });
    for (const v of trapsConfirmed(rd, deco.ranges)) violations.I6.push({ request: deco.text, problem: `confirmed inside ${v.family}: ${v.finding}`, trap: v.trap });
    if (neg) {
      negDecoTotal++;
      const rg = deco.ranges.find((x) => x.family === 'negation');
      if (rd.findings.some((f) => f.kind === 'exclusion' && f.spans.some((sp) => sp.start >= rg.start && sp.end <= rg.end))) negDecoHit++;
      else negDecoMissed.push(rg.text);
    }
  }
  // I7: the same text gives the same answer twice.
  if (n % 10 === 0) {
    const again = safeAnalyze(request, 'I7');
    if (again && JSON.stringify(again.findings) !== JSON.stringify(r.findings)) violations.I7.push({ request });
  }
}
console.log(`messages: ${COUNT}, slowest: ${slowest.toFixed(1)} ms; cold first call (module start-up, untimed): ${coldMs.toFixed(1)} ms; second call (regex native compile, untimed): ${tierUpMs.toFixed(1)} ms`);
console.log(`I1 crashes or slow: ${violations.I1.length}`);
console.log(`I2 quotes not verbatim: ${violations.I2.length}`);
console.log(`I3 confirmed inside a trap: ${violations.I3.length}`, JSON.stringify(Object.fromEntries(Object.entries(byFamily).filter(([k]) => k !== 'negationMissed'))));
console.log(`I4 negation recall: ${negHit}/${negTotal}`);
console.log(`I5 CRLF changed the findings: ${violations.I5.length}`);
console.log(`I6 decorated paste broke a quote or confirmed a trap: ${violations.I6.length}`);
console.log(`I7 same text, different answer: ${violations.I7.length}`);
console.log(`I8 negation recall on decorated paste: ${negDecoHit}/${negDecoTotal}`);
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
for (const v of violations.I5.slice(0, 3)) console.log('  I5', JSON.stringify(v.request.slice(0, 200)), '\n    LF:  ', v.plain.replace(/\n/g, ' || ').slice(0, 300), '\n    CRLF:', v.crlf.replace(/\n/g, ' || ').slice(0, 300));
const seen6 = new Set();
for (const v of violations.I6) {
  const key = v.problem.replace(/\d+/g, '#').slice(0, 80);
  if (seen6.has(key)) continue;
  seen6.add(key);
  if (seen6.size > 12) break;
  console.log('  I6', v.problem, '::', JSON.stringify(v.request.slice(0, 200)));
}
for (const v of violations.I7.slice(0, 3)) console.log('  I7', v.request.slice(0, 160));
const missedDeco = [...new Set(negDecoMissed)].slice(0, 12);
if (missedDeco.length) console.log('  decorated negation missed e.g.:', missedDeco.map((t) => JSON.stringify(t)).join(' | '));
await server.close();
process.exit(0);
