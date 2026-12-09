// Scores Improvement 2 (launch scope vs later phases) on a set-L file.
// Run from the repository root:
//   node gates/finals/score-phase.mjs gates/finals/sets/dev/set-L.json [--verbose]
//   node gates/finals/score-phase.mjs gates/finals/sets/heldout/set-L.json --totals      (held-out: totals only)
//   node gates/finals/score-phase.mjs gates/finals/sets/dev/set-L.json --compare r2-baseline
//
// Per case the set lists verbatim phrases: mustLaunch (needed at launch), mustLater (phase 2 / later),
// mustExclude (ruled out) and mustNotConfirm (tentative, trap or reference-only mentions).
// Headline numbers (the Round 2 promise): missed launch requirements and unsupported launch confirmations.
//   missedLaunch      mustLaunch phrase not in the launch scope (brief values + closed launch checklist items)
//   laterInLaunch     mustLater phrase shown as launch scope                         (unsupported confirmation)
//   wronglyConfirmed  mustNotConfirm phrase shown as launch scope                    (unsupported confirmation)
//   laterFound        mustLater phrase shown in a Later list (brief `later` values or later checklist items)
//   notExcluded       mustExclude phrase not among confirmed exclusions
//   notQuotedAnywhere mustLaunch/mustLater phrase quoted by no finding at all (silently dropped)
// Matching: a phrase counts as found when a qualifying finding quotes the same place in the request
// (span overlap) or its words appear literally in the qualifying text. Literal-only scoring overcounts
// misses (normalised values) and undercounts wrong confirmations, so overlap is the primary method.
import { createServer } from 'vite';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const argv = process.argv.slice(2);
const file = argv.find((a) => a.endsWith('.json'));
if (!file) {
  console.error('usage: node gates/finals/score-phase.mjs <set-L.json> [--verbose | --totals] [--compare <git-rev>]');
  process.exit(2);
}
const verbose = argv.includes('--verbose') && !argv.includes('--totals');
const cmpIdx = argv.indexOf('--compare');
const compareRev = cmpIdx >= 0 ? argv[cmpIdx + 1] : null;
const NOW = new Date('2026-12-10T12:00:00+05:30');

async function score(setPath, label) {
  const cases = JSON.parse(readFileSync(setPath, 'utf8'));
  const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    const { analyze } = await server.ssrLoadModule('/src/engine/index.ts');
    const tot = {
      label, method: 'span-overlap-or-literal', cases: cases.length,
      mustLaunch: 0, missedLaunch: 0,
      mustLater: 0, laterInLaunch: 0, laterFound: 0,
      mustNotConfirm: 0, wronglyConfirmed: 0,
      unsupportedConfirmations: 0,
      mustExclude: 0, notExcluded: 0,
      notQuotedAnywhere: 0, groundingFailures: 0,
    };
    for (const c of cases) {
      const r = analyze(c.text, { now: NOW });
      // A phrase is found when a qualifying finding quotes the same place in the request (span overlap),
      // or, failing that, when its words appear literally in the qualifying text. Both are recorded.
      const laterIds = new Set([
        ...r.checklist.filter((x) => x.phase === 'later').flatMap((x) => x.findingIds),
        ...r.brief.flatMap((b) => (b.later ?? []).flatMap((l) => l.findingIds)),
      ]);
      const live = r.findings.filter((f) => !f.dismissed && f.kind !== 'missing');
      const isConfirmed = (f) => f.label === 'confirmed';
      const launchF = live.filter((f) => isConfirmed(f) && f.kind !== 'exclusion' && f.relation?.phase !== 'later' && !laterIds.has(f.id));
      const laterF = live.filter((f) => laterIds.has(f.id));
      const exclF = live.filter((f) => isConfirmed(f) && f.kind === 'exclusion');
      const launchText = [
        ...r.brief.filter((b) => b.key !== 'exclusions').map((b) => b.value ?? ''),
        ...r.checklist.filter((x) => !x.open && x.kind !== 'exclusion' && x.phase !== 'later').map((x) => x.text),
      ].join(' || ').toLowerCase();
      const laterText = [
        ...r.brief.flatMap((b) => (b.later ?? []).map((l) => l.value)),
        ...r.checklist.filter((x) => x.phase === 'later').map((x) => x.text),
      ].join(' || ').toLowerCase();
      const exclText = exclF.map((f) => `${f.value} ${f.spans.map((sp) => sp.text).join(' ')}`).join(' || ').toLowerCase();
      const locate = (p) => {
        let i = c.text.indexOf(p);
        if (i < 0) i = c.text.toLowerCase().indexOf(p.toLowerCase());
        return i < 0 ? null : [i, i + p.length];
      };
      const quotes = (fs, p) => {
        const at = locate(p);
        return at !== null && fs.some((f) => f.spans.some((sp) => sp.doc === 'request' && sp.start < at[1] && sp.end > at[0]));
      };
      const found = (fs, text, p) => quotes(fs, p) || text.includes(p.toLowerCase());
      const missed = c.mustLaunch.filter((p) => !found(launchF, launchText, p));
      const laterIn = c.mustLater.filter((p) => found(launchF, launchText, p));
      const laterOk = c.mustLater.filter((p) => found(laterF, laterText, p));
      const wrong = (c.mustNotConfirm ?? []).filter((p) => found(launchF, launchText, p));
      const notEx = (c.mustExclude ?? []).filter((p) => !found(exclF, exclText, p));
      const dropped = [...c.mustLaunch, ...c.mustLater].filter((p) => !quotes(live, p));
      tot.mustLaunch += c.mustLaunch.length; tot.missedLaunch += missed.length;
      tot.mustLater += c.mustLater.length; tot.laterInLaunch += laterIn.length; tot.laterFound += laterOk.length;
      tot.mustNotConfirm += (c.mustNotConfirm ?? []).length; tot.wronglyConfirmed += wrong.length;
      tot.mustExclude += (c.mustExclude ?? []).length; tot.notExcluded += notEx.length;
      tot.notQuotedAnywhere += dropped.length; tot.groundingFailures += r.grounding.ok ? 0 : 1;
      if (verbose) {
        console.log(`\n## ${c.id}  ${c.notes ?? ''}`);
        console.log(JSON.stringify({ missedLaunch: missed, laterInLaunch: laterIn, laterFound: laterOk, wronglyConfirmed: wrong, notExcluded: notEx, notQuotedAnywhere: dropped }));
        for (const f of live) {
          console.log(`   ${f.label.padEnd(9)} ${f.kind.padEnd(11)} ${f.decision.padEnd(12)} ${(f.relation?.phase ?? '').padEnd(10)} ${f.value}  <= "${f.spans.map((sp) => sp.text).join(' | ').slice(0, 70)}"`);
        }
      }
    }
    tot.unsupportedConfirmations = tot.laterInLaunch + tot.wronglyConfirmed;
    return tot;
  } finally {
    await server.close();
  }
}

if (compareRev) {
  // Score the same set on another revision in its own worktree, then on this checkout.
  const root = process.cwd();
  const rev = execFileSync('git', ['rev-parse', '--short', `${compareRev}^{commit}`], { encoding: 'utf8' }).trim();
  const dir = join(tmpdir(), `briefready-${rev}`);
  if (!existsSync(dir)) {
    execFileSync('git', ['worktree', 'add', '--detach', dir, rev], { stdio: 'ignore' });
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
  }
  const self = fileURLToPath(import.meta.url);
  const passOn = argv.filter((a, i) => a !== '--compare' && i !== cmpIdx + 1 && a !== '--verbose' && !a.endsWith('.json'));
  const other = spawnSync(process.execPath, [self, resolve(file), '--totals', ...passOn, '--label', `baseline ${compareRev} (${rev})`], { cwd: dir, encoding: 'utf8' });
  if (other.status !== 0) {
    console.error(other.stderr);
    process.exit(1);
  }
  process.stdout.write(other.stdout.trim().split('\n').pop() + '\n');
}
const labelIdx = argv.indexOf('--label');
const ownLabel = labelIdx >= 0 ? argv[labelIdx + 1] : `this checkout (${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()})`;
console.log(JSON.stringify(await score(file, ownLabel)));
