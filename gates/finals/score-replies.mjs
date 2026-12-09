// Scores Improvement 1 (merge the client's reply) on a set-R file.
// Run from the repository root:
//   node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json [--verbose]
//   node gates/finals/score-replies.mjs gates/finals/sets/heldout/set-R.json --totals
//
// Each case: a request, the questions the freelancer sent (in order) and the client's reply. The scorer
// simulates the freelancer: the sent questions replace the engine's own (as if edited and sent), one field the
// reply does not touch is edited by hand, the reply is pasted, and every change the engine marks
// defaultAccept is accepted (keep-mine for edited fields). Then it checks:
//   resolvedRight      expected decision settled by an accepted change that quotes the expected reply phrase
//   resolvedWrongKey   the phrase is quoted by an accepted change filed under another decision
//   resolvedMissed     no accepted change quotes the phrase
//   wronglyConfirmed   a must-not phrase ("maybe", "let me check") quoted by an accepted Confirmed change
//   stillOpenRight     an expected-still-open decision is not Confirmed after the merge
//   newFound           an expected new-scope phrase quoted by an 'adds' change
//   laterFound         an expected later phrase quoted by a 'defers' change or a change into Later
//   dropped            a labelled reply phrase shown nowhere (no change quote, no unmatched line)
//   editsLost          the hand-edited field changed after the merge
//   duplicateMissed    pasting the same reply again is not recognised as a duplicate
//   groundingFailures  merged review fails grounding across request + reply
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const file = argv.find((a) => a.endsWith('.json'));
if (!file) {
  console.error('usage: node gates/finals/score-replies.mjs <set-R.json> [--verbose | --totals]');
  process.exit(2);
}
const verbose = argv.includes('--verbose') && !argv.includes('--totals');
const NOW = new Date('2026-12-10T12:00:00+05:30');
const rev = (() => {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
})();

const cases = JSON.parse(readFileSync(file, 'utf8'));
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
try {
  const e = await server.ssrLoadModule('/src/engine/index.ts');
  const supported = typeof e.analyzeReply === 'function' && typeof e.applyReply === 'function';
  const tot = {
    label: `${rev}${supported ? '' : ' (no reply merge in this revision)'}`, cases: cases.length,
    expectedResolved: 0, resolvedRight: 0, resolvedWrongKey: 0, resolvedMissed: 0,
    mustNotConfirm: 0, wronglyConfirmed: 0,
    expectedStillOpen: 0, stillOpenRight: 0,
    expectedNew: 0, newFound: 0, expectedLater: 0, laterFound: 0,
    labelledPhrases: 0, dropped: 0, editsLost: 0, duplicateMissed: 0, groundingFailures: 0,
  };
  for (const c of cases) {
    const resolved = Object.entries(c.expectedResolved ?? {});
    const mustNot = c.mustNotConfirmFromReply ?? [];
    const news = c.expectedNew ?? [];
    const laters = c.expectedLater ?? [];
    tot.expectedResolved += resolved.length; tot.mustNotConfirm += mustNot.length;
    tot.expectedStillOpen += (c.expectedStillOpen ?? []).length;
    tot.expectedNew += news.length; tot.expectedLater += laters.length;
    tot.labelledPhrases += resolved.length + mustNot.length + news.length + laters.length;
    if (!supported) {
      tot.resolvedMissed += resolved.length;
      tot.dropped += resolved.length + news.length + laters.length;
      continue;
    }
    const review = e.analyze(c.request, { now: NOW });
    let draft = e.createDraft(review);
    // The freelancer sent these exact questions (as if edited before sending).
    draft = {
      ...draft,
      questions: c.questions.map((text, i) => ({ id: `sent-${i + 1}`, decision: null, tier: null, text, original: text, included: true, edited: false, added: true })),
      reserve: [],
    };
    draft = e.recordSentQuestions(draft);
    // One hand edit on a field the reply is not expected to settle (title is never a reply target).
    const untouched = draft.fields.find((f) => !(c.expectedResolved ?? {})[f.key]);
    const editedKey = untouched?.key;
    if (editedKey) draft = e.editField(draft, editedKey, 'MY OWN WORDING 123');
    const conv = { request: c.request, replies: [] };
    const analysis = e.analyzeReply(conv, review, draft, c.reply);
    const accepted = analysis.changes.filter((ch) => ch.defaultAccept).map((ch) => ch.id);
    const merged = e.applyReply(conv, review, draft, analysis, accepted, {});
    const acc = analysis.changes.filter((ch) => accepted.includes(ch.id));
    const at = (p) => {
      const i = c.reply.indexOf(p);
      return i < 0 ? null : [i, i + p.length];
    };
    const quotes = (spans, p) => {
      const r = at(p);
      return r !== null && spans.some((s) => s.doc === `reply-${analysis.replyIndex}` && s.start < r[1] && s.end > r[0]);
    };
    const out = { resolved: [], wrongKey: [], missed: [], wronglyConfirmed: [], stillOpenWrong: [], newMissed: [], laterMissed: [], dropped: [] };
    for (const [key, p] of resolved) {
      const hit = acc.filter((ch) => quotes(ch.quotes, p));
      if (hit.some((ch) => ch.decision === key)) { tot.resolvedRight++; out.resolved.push(key); }
      else if (hit.length) { tot.resolvedWrongKey++; out.wrongKey.push(`${key}->${hit.map((h) => h.decision).join('/')}`); }
      else { tot.resolvedMissed++; out.missed.push(key); }
    }
    for (const p of mustNot) {
      if (acc.some((ch) => ch.after.label === 'confirmed' && quotes(ch.quotes, p))) { tot.wronglyConfirmed++; out.wronglyConfirmed.push(p); }
    }
    for (const key of c.expectedStillOpen ?? []) {
      const d = merged.review.decisions.find((x) => x.key === key);
      if (d && d.label !== 'confirmed') tot.stillOpenRight++; else out.stillOpenWrong.push(key);
    }
    for (const p of news) {
      if (analysis.changes.some((ch) => ch.kind === 'adds' && quotes(ch.quotes, p))) tot.newFound++; else out.newMissed.push(p);
    }
    for (const p of laters) {
      if (analysis.changes.some((ch) => (ch.kind === 'defers' || ch.after.phase === 'later') && quotes(ch.quotes, p))) tot.laterFound++; else out.laterMissed.push(p);
    }
    const shown = [...analysis.changes.flatMap((ch) => ch.quotes), ...analysis.unmatched];
    for (const p of [...resolved.map(([, p]) => p), ...news, ...laters]) {
      if (!quotes(shown, p)) { tot.dropped++; out.dropped.push(p); }
    }
    if (editedKey && merged.draft.fields.find((f) => f.key === editedKey)?.value !== 'MY OWN WORDING 123') tot.editsLost++;
    const again = e.analyzeReply(merged.conversation, merged.review, merged.draft, c.reply);
    if (again.duplicateOf === undefined) tot.duplicateMissed++;
    const g = e.verifyGrounding(e.docTexts(merged.conversation), merged.review.findings, merged.review.brief);
    if (!g.ok) tot.groundingFailures++;
    if (verbose) {
      console.log(`\n## ${c.id}  ${c.notes ?? ''}`);
      console.log(JSON.stringify(out));
      for (const ch of analysis.changes) console.log(`   ${ch.defaultAccept ? 'ACCEPT' : 'skip  '} ${ch.kind.padEnd(9)} ${ch.decision.padEnd(12)} ${ch.after.value ?? ''}  <= "${ch.quotes.map((q) => q.text).join(' | ')}"`);
      for (const u of analysis.unmatched) console.log(`   unmatched "${u.text}"`);
    }
  }
  console.log(JSON.stringify(tot));
} finally {
  await server.close();
}
