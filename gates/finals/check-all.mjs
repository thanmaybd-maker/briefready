// One command for every Round 3 engine number, printed as one short line each.
//   node gates/finals/check-all.mjs            rules-only scorers, sweep, fuzz (about 1 minute)
//   node gates/finals/check-all.mjs --ai       also the on-device AI runs (compact and warm profiles)
//   node gates/finals/check-all.mjs --verify   also `npm run verify` (typecheck, static check, all tests, build)
// Held-out halves are never read here: run them once, with --totals, at final scoring.
// Exit code 1 when a line breaks its floor (the floors are the numbers last recorded in the gate files).
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const withAi = argv.includes('--ai');
const withVerify = argv.includes('--verify');

/** Runs a node script and returns its last JSON line (scorers print their totals last). */
function lastJson(args) {
  const out = execFileSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = out.trim().split('\n').filter((l) => l.trim().startsWith('{'));
  return { json: JSON.parse(lines.at(-1) ?? '{}'), out };
}

const rows = [];
let broken = 0;
function row(name, text, ok) {
  rows.push(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(22)} ${text}`);
  if (!ok) broken++;
}

function ai(file, extra = []) {
  const t0 = Date.now();
  const { json: j } = lastJson(['gates/finals/score-ai.mjs', file, ...extra]);
  const s = ((Date.now() - t0) / 1000).toFixed(0);
  return { j, s };
}

// I3: implied conflicts, routing, noise.
for (const [name, file] of [['dev A', 'gates/finals/sets/dev/set-A.json'], ['A2 (spent)', 'gates/finals/sets/extra/set-A2.json']]) {
  const runs = [['rules', []], ...(withAi ? [['+AI compact', ['--ai', '--compact']], ['+AI warm', ['--ai']]] : [])];
  for (const [label, extra] of runs) {
    const { j, s } = ai(file, extra);
    const text = `caught ${j.conflictsCaught}/${j.conflictPairs} half ${j.conflictsHalf} falseAlarms ${j.falseAlarms} notFlagBroken ${j.notFlagBroken}` +
      ` routed ${j.routedRight}/${j.routingPhrases} aiOnClean ${j.aiAddedOnClean} uncat ${j.uncategorised} grounding ${j.groundingFailures} (${s}s)`;
    row(`I3 ${name} ${label}`, text, j.falseAlarms === 0 && j.groundingFailures === 0 && j.uncategorised === 0);
  }
}

// I2: launch scope vs later phases.
for (const [name, file] of [['dev L', 'gates/finals/sets/dev/set-L.json'], ['L2 (spent)', 'gates/finals/sets/extra/set-L2.json']]) {
  const { json: j } = lastJson(['gates/finals/score-phase.mjs', file]);
  const keys = Object.entries(j).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v}`).join(' ');
  // Grounded quotes alone do not guarantee the item landed in the correct phase.
  const phaseFloor = name !== 'dev L' || (j.missedLaunch === 0 && j.laterInLaunch === 0 &&
    j.laterFound >= 26 && j.wronglyConfirmed === 0 && j.unsupportedConfirmations === 0 &&
    j.notExcluded === 0 && j.notQuotedAnywhere === 0);
  row(`I2 ${name}`, keys, j.groundingFailures === 0 && phaseFloor);
}

// I1: reply merge.
{
  const { json: j } = lastJson(['gates/finals/score-replies.mjs', 'gates/finals/sets/dev/set-R.json']);
  const keys = Object.entries(j).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v}`).join(' ');
  row('I1 dev R', keys, (j.wronglyConfirmed ?? 0) === 0 && (j.groundingFailures ?? 0) === 0 && (j.editsLost ?? 0) === 0);
}
{
  let out = '';
  let ok = true;
  try {
    out = execFileSync(process.execPath, ['gates/finals/fuzz-merge.mjs', '--n', '3000', '--seed', '7'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    out = String(e.stdout ?? '');
    ok = false;
  }
  const line = out.split('\n').find((l) => /merges:/.test(l)) ?? out.trim().split('\n').at(-1);
  row('I1 fuzz 3000 seed 7', line.trim(), ok && /invariant faults:\s*0\b/.test(line));
}

// Dependency sweep over the 65-request corpus: every tension printed is read by hand; the count is the floor.
{
  const { json: j } = lastJson(['gates/finals/dependency-sweep.mjs']);
  row('I3 sweep (65 req)', `tensions ${j.tensions} ${JSON.stringify(j.byRule)}`, j.tensions <= 6);
}

// Large pastes: every input's median analyze() time must stay under 3 s on this machine.
{
  const { json: j } = lastJson(['gates/finals/perf-large.mjs']);
  row('perf large pastes', j.runs.map((r) => `${r.name} ${r.ms}ms`).join(', '), j.worstMs < 3000);
}

if (withVerify) {
  let ok = true;
  let out = '';
  try {
    out = execFileSync('npm', ['run', 'verify'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String(e.stdout ?? '') + String(e.stderr ?? '');
    ok = false;
  }
  const pick = out.split('\n').filter((l) => /Test Files|Tests\s+\d|violations|error TS/.test(l)).map((l) => l.trim()).join(' | ');
  row('verify', pick || 'no summary line', ok);
}

console.log(rows.join('\n'));
console.log(broken ? `${broken} line(s) broke a floor` : 'all lines within floors');
process.exit(broken ? 1 : 0);
