import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertCoverage } from './coverage.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
const [work, out] = process.argv.slice(2);
const read = file => readFileSync(file, 'utf8');
const skill = '.agents/skills/exit-draft-order';
const model = read(join(skill, 'ExitOrder.tla'));
const config = read(join(skill, 'ExitOrder.cfg'));
assert.deepEqual(config.trim().split(/\r?\n/), [
  'INIT Init', 'NEXT Next', 'CONSTANT Fault = "none"', 'INVARIANTS Once Preserve Recover Complete',
]);
const engines = {
  tlc: ['java', '-XX:+UseParallelGC', '-Xmx256m', '-cp', join(work, 'tla2tools.jar'), 'tlc2.TLC'],
  ts: [process.execPath, join(work, 'node_modules/tla/dist/cli.js')],
};
const controls = {
  twice: ['Once', 'Initial Prepare Process'],
  overwrite: ['Preserve', 'Initial Prepare Race Conflict'],
  drop: ['Recover', 'Initial Prepare Restart Resume'],
  replay: ['Once', 'Initial Prepare Process Restart HandEdit Resume'],
  retain: ['Complete', 'Initial Prepare Process Mark Remove'],
};
const fields = ['backup', 'disk', 'draft', 'edit', 'pass', 'slot', 'stage', 'writes'];
const initial = { backup: 'none', disk: 'AC', draft: true, edit: 'none', pass: 'load', slot: 'none', stage: 'start', writes: 'zero' };

function states(log) {
  const blocks = log.split(/^State \d+:.*$/m).slice(1);
  assert(blocks.length);
  return blocks.map(block => {
    const entries = block.split('\n').filter(line => line.startsWith('/\\')).map(line => {
      const match = /^\/\\ (\w+) = ("[A-Za-z]+"|TRUE|FALSE)$/.exec(line);
      assert(match, 'unknown state field: ' + line);
      const [, key, value] = match;
      return [key, JSON.parse(value.startsWith('"') ? value : value.toLowerCase())];
    });
    assert.deepEqual(entries.map(([key]) => key).sort(), fields, block);
    return Object.fromEntries(entries.sort());
  });
}

function run(engine, label, cfg, control) {
  const dir = join(out, label + '-' + engine);
  mkdirSync(dir);
  writeFileSync(join(dir, 'ExitOrder.tla'), model);
  writeFileSync(join(dir, 'ExitOrder.cfg'), cfg);
  const [exe, ...args] = engines[engine];
  const result = spawnSync(exe, [...args, '-workers', '1', '-config', 'ExitOrder.cfg',
    '-dump', 'states.dump', 'ExitOrder.tla'], { cwd: dir, timeout: 60000, encoding: 'utf8' });
  const log = result.stdout + result.stderr;
  writeFileSync(join(dir, 'result.log'), log);
  if (result.error) throw result.error;
  assert.doesNotMatch(log, /unsupported|not supported|not implemented/i);
  const errors = log.split('\n').filter(line => line.startsWith('Error:'));
  if (control) {
    const [rule, path] = control;
    assert.equal(result.status, 12, log);
    assert.deepEqual(errors, ['Error: Invariant ' + rule + ' is violated.', 'Error: The behavior up to this point is:']);
    const trace = states(log);
    const steps = [...log.matchAll(/^State (\d+): <(\w+)/gm)].map((match, index) => {
      assert.equal(Number(match[1]), index + 1);
      return match[2];
    });
    assert.equal(steps.join(' '), path);
    assert.equal(trace.length, steps.length);
    assert.deepEqual(trace[0], initial);
    return { rule, steps, trace };
  }
  assert.equal(result.status, 0, log);
  assert.deepEqual(errors, []);
  assert.match(log, /^Finished computing initial states: 1 distinct state generated at /m);
  assert.match(log, /Model checking completed\. No error has been found\./);
  assert.deepEqual(log.split('\n').filter(line => /^\d+ states generated,/.test(line)),
    ['110 states generated, 82 distinct states found, 0 states left on queue.']);
  const graph = states(read(join(dir, 'states.dump')));
  const canonical = graph.map(state => JSON.stringify(state)).sort();
  assert.equal(graph.length, 82);
  assert.equal(new Set(canonical).size, 82);
  assert.deepEqual(graph.filter(s => s.stage === 'start'), [initial]);
  const terminal = graph.filter(s => s.pass === 'done').map(s => JSON.stringify(s)).sort();
  assert.equal(terminal.length, 28);
  return { graph: canonical, terminal };
}

function compare(label, cfg, control) {
  const results = {};
  for (const engine of Object.keys(engines)) {
    try {
      results[engine] = run(engine, label, cfg, control);
    } catch (error) {
      console.error(label, engine, error);
      process.exitCode = 1;
    }
  }
  assert(results.tlc && results.ts);
  assert.deepEqual(results.ts, results.tlc);
  writeFileSync(join(out, label + '.json'), JSON.stringify(results.tlc, null, 2));
  console.log('matched', label, control ? results.tlc.steps : results.tlc.graph.length);
  return results.tlc;
}

function matchReplay(label, terminal) {
  const rows = JSON.parse(read(join(out, label + '.json')));
  assertCoverage(rows);
  const observed = [];
  for (const { scenario, events, errors } of rows) {
    assert.deepEqual(errors, []);
    if (scenario.when === 'beforeRead') continue;
    const last = events.at(-1);
    assert.equal(last.pass, 2);
    const slot = ({ 1: 'first', 2: 'second' })[scenario.when] ?? scenario.when ?? 'none';
    observed.push(JSON.stringify({
      backup: last.backups[0].state, disk: last.disk.replace(/[- \n]/g, ''), draft: !!last.draft,
      edit: scenario.edit, pass: 'done', slot, stage: slot === 'beforeProcess' ? 'conflict' : scenario.cut,
      writes: ['zero', 'one'][last.count],
    }));
  }
  assert.deepEqual(observed.sort(), terminal);
  console.log('matched terminal readbacks', label, terminal.length);
}

let baseline;
for (const label of ['baseline', ...Object.keys(controls), 'restored']) {
  const control = controls[label];
  const cfg = control ? config.replace('"none"', JSON.stringify(label)) : config;
  // An invariant failure stops BFS early. Explore that same variant without invariants as well.
  let full;
  try {
    full = compare(label + '-graph', cfg.replace(/^INVARIANTS .+$/m, ''));
  } catch (error) {
    console.error(label, error);
    process.exitCode = 1;
  }
  try {
    const checks = control ? cfg.replace(/^INVARIANTS .+$/m, 'INVARIANT ' + control[0]) : cfg;
    const checked = compare(label + '-checked', checks, control);
    assert(full);
    if (control) {
      for (const state of checked.trace) assert(full.graph.includes(JSON.stringify(state)));
    } else {
      assert.deepEqual(checked, full);
      if (label === 'baseline') baseline = checked;
      else assert.deepEqual(checked, baseline);
      matchReplay(label, checked.terminal);
    }
  } catch (error) {
    console.error(label, error);
    process.exitCode = 1;
  }
}
