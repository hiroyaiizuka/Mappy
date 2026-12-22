import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { assertCoverage } from './coverage.mjs';

const out = process.argv[2];
assert(out && homedir() === process.env.HOME && homedir() === process.env.TEST_HOME);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'exit-order-'));
const require = createRequire(import.meta.url);
const read = path => readFileSync(path, 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const path = 'Map.md';
const source = '- A\n- C\n';
const after = '- B\n- C\n';
const edits = [{ from: 2, to: 3, text: 'B' }];
const phases = ['prepare', 'applyOver', 'markApplied', 'finish'];
const cases = [];
for (const cut of phases) {
  cases.push({ cut, edit: 'none' });
  for (const when of [1, 2]) {
    for (const edit of ['new', 'other', 'restore']) {
      if (cut !== 'prepare' || edit !== 'restore') cases.push({ cut, edit, when });
    }
  }
}
for (const when of ['beforeRead', 'beforeProcess']) {
  for (const edit of ['new', 'other']) cases.push({ cut: 'finish', when, edit });
}

// Each control changes a single source fragment in the temporary bundle.
const controls = {
  twice: ['obsidian/document-store', 'if (saved !== after) throw new ConflictError();',
    'await this.app.vault.process(file, () => after);', 'finish', 'none', 'Once'],
  overwrite: ['obsidian/document-store', 'if (current !== before) throw new ConflictError();\n          return applyEdits(current, edits);',
    'return applyEdits(current, edits);', 'finish', 'new', 'Preserve', 'beforeProcess'],
  drop: ['ui/exit-drafts', 'throw new Error(text.exitBackupPending);',
    'return "had";', 'prepare', 'none', 'Recover'],
  retain: ['ui/exit-drafts', 'written = saveWithout(app, draft);',
    'written = saveWithout(app, null);', 'finish', 'none', 'Complete'],
  replay: ['ui/exit-drafts', 'throw new Error(text.exitBackupPending);',
    'if (file && now === draft.source) await store.applyOver(file, now, draft.edits); throw new Error(text.exitBackupPending);',
    'applyOver', 'restore', 'Once', 1],
};

// A violation name alone cannot distinguish an extra initial write from a replay.
function assertControl(label, { events, writes, errors }, text) {
  const initial = { pass: 0, before: source, disk: after };
  const external = source.replace('A', 'X');
  const wrote = text.exitWrittenWithBackup('B', path, text.cmdRescueDrafts);
  const unconfirmed = text.exitWrittenUnconfirmed('B', path, text.cmdRescueDrafts);
  const kept = reason => [text.exitDraftNotWritten('B', path), reason, text.exitKeptSource(text.cmdRescueDrafts)].join(' ');
  const applied = kept(text.exitBackupAlreadyApplied);
  const completed = ['prepare', 'process', 'applyOver', 'markApplied'];
  const expected = {
    twice: {
      cut: 'finish', writes: [initial, { pass: 0, before: after, disk: after }],
      steps: [['prepare', 'process', 'process', 'applyOver', 'markApplied'], [], []],
      backup: 'applied', drafts: [false, false, false], notices: [[wrote], [], []],
    },
    overwrite: {
      cut: 'finish', edit: { edit: 'new', before: source, disk: external },
      writes: [{ pass: 0, before: external, disk: after }], steps: [completed, [], []],
      backup: 'applied', drafts: [false, false, false], notices: [[wrote], [], []],
    },
    drop: {
      cut: 'prepare', writes: [], steps: [['prepare'], [], []],
      backup: 'prepared', drafts: [true, false, false], notices: [[], [], []],
    },
    retain: {
      cut: 'finish', writes: [initial], steps: [completed, [], []],
      backup: 'applied', drafts: [true, true, true], notices: [[wrote], [applied], [applied]],
    },
    replay: {
      cut: 'applyOver', edit: { edit: 'restore', before: after, disk: source },
      writes: [initial, { pass: 1, before: source, disk: after }],
      steps: [['prepare', 'process', 'applyOver'], ['process', 'applyOver'], []],
      backup: 'prepared', drafts: [true, true, true], notices: [[], [kept(text.exitBackupPending)], [unconfirmed]],
    },
  }[label];
  assert.equal(errors[0], controls[label][5], 'control missed ' + controls[label][5]);
  assert.deepEqual(writes, expected.writes, label + ' write sequence');
  assert.deepEqual(events.map(e => e.pass ?? e), expected.edit ? [0, expected.edit, 1, 2] : [0, 1, 2]);
  const passes = events.filter(e => 'pass' in e);
  for (const entry of passes) {
    const { pass, trace } = entry;
    assert.equal(entry.reached, pass === 0 ? expected.cut : 'finish');
    assert(trace.includes('load'));
    assert.equal(trace.includes('survey'), !pass || expected.drafts[pass - 1]);
    assert.deepEqual(trace.filter(step => completed.includes(step)), expected.steps[pass]);
    assert.equal(entry.count, writes.filter(w => w.pass <= pass).length);
    assert.equal(entry.disk, expected.writes.length ? after : source);
    assert.deepEqual(entry.unchecked, []);
    assert.deepEqual(entry.backups.map(b => b.state), [expected.backup]);
    assert.equal(entry.backups[0].backup.note.before, source);
    assert.deepEqual(entry.draft, expected.drafts[pass] ? [entry.backups[0].backup.draft] : null);
    assert.deepEqual(entry.notices, expected.notices[pass]);
  }
}

async function bundle(label) {
  const outfile = join(work, label + '.cjs');
  const [target, from, to] = controls[label] ?? [];
  let changed = false;
  await build({
    bundle: true, platform: 'node', outfile,
    stdin: { resolveDir: process.cwd(), contents: [
      'export { installExitDrafts } from "./src/ui/exit-drafts";',
      'export { rescuedBackupText, rescuedNoteText } from "./src/ui/exit-draft-recovery";',
      'export { ExitBackupStore } from "./src/obsidian/exit-backup-store";',
      'export { DocumentStore } from "./src/obsidian/document-store";',
      'export { textFingerprint } from "./src/core/exit-drafts";',
      'export { t } from "./src/i18n";',
      'export { notices } from "obsidian";',
    ].join('\n') },
    plugins: [{ name: 'isolated-host', setup(api) {
      api.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'host', namespace: 'stub' }));
      api.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents:
        'export const notices = []; export class Notice { constructor(text) { notices.push(text); } } ' +
        'export class MarkdownView {} export class Modal {} export class Setting {} export class TFolder {} export const Platform = {};',
      }));
      if (target) api.onLoad({ filter: /\.ts$/ }, args => {
        if (!args.path.endsWith('/src/' + target + '.ts')) return;
        const code = read(args.path);
        assert.equal(code.split(from).length, 2);
        changed = true;
        return { contents: code.replace(from, to), loader: 'ts' };
      });
    } }],
  });
  assert.equal(changed, Boolean(target));
  return require.resolve(outfile);
}

function adapterFor(dir, trace) {
  const local = name => join(dir, name);
  return {
    async exists(name) { return existsSync(local(name)); },
    async mkdir(name) { mkdirSync(local(name)); },
    async stat(name) {
      const info = statSync(local(name));
      return { type: info.isDirectory() ? 'folder' : 'file', size: info.size };
    },
    async list(name) {
      return { files: readdirSync(local(name)).map(file => join(name, file)), folders: [] };
    },
    async read(name) {
      const value = read(local(name));
      trace?.push('read:' + name);
      return value;
    },
    async write(name, text) { writeFileSync(local(name), text); },
    async rename(from, to) { renameSync(local(from), local(to)); },
  };
}

async function replay(file, scenario, rows) {
  const { cut, edit, when } = scenario;
  const root = mkdtempSync(join(work, 'vault-'));
  const note = join(root, path);
  const storage = join(root, 'mappy-exit-drafts');
  const { textFingerprint } = require(file);
  const draft = { path, title: 'B', at: Date.now(), before: textFingerprint(source), after: textFingerprint(after), edits, source };
  writeFileSync(note, source);
  writeFileSync(storage, JSON.stringify([draft]));
  const writes = [];
  const events = [];
  const errors = [];
  rows.push({ scenario, events, writes, errors });
  let expected = source;
  function handEdit() {
    const before = read(note);
    expected = edit === 'other' ? before.replace('C', 'Z') : before.replace(/[AB]/, edit === 'new' ? 'X' : 'A');
    assert.notEqual(expected, before);
    writeFileSync(note, expected);
    events.push({ edit, before, disk: read(note) });
  }
  if (when === 'beforeRead') handEdit();
  const base = expected;
  const refused = when === 'beforeRead' && edit === 'new';
  const saved = !refused && cut !== 'prepare' && when !== 'beforeProcess';
  const completed = saved && cut === 'finish';
  const kind = refused ? null : completed || cut === 'markApplied' ? 'applied' : 'prepared';
  const id = hash(JSON.stringify([path, 'B', draft.at, draft.before, draft.after, edits]));
  const result = base.replace('A', 'B');
  const check = (ok, reason) => { if (!ok) errors.push(reason); };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  for (let pass = 0; pass <= 2; pass++) {
    if (when === pass) handEdit();
    delete require.cache[file];
    const { DocumentStore, ExitBackupStore, installExitDrafts, notices, t, rescuedNoteText, rescuedBackupText } = require(file);
    const trace = [];
    const entry = { pass, trace, notices };
    events.push(entry);
    const target = { path };
    const app = {
      loadLocalStorage(key) {
        assert.equal(key, 'mappy-exit-drafts');
        trace.push('load');
        return JSON.parse(read(storage));
      },
      saveLocalStorage(key, items) {
        assert.equal(key, 'mappy-exit-drafts');
        trace.push('save');
        writeFileSync(storage, JSON.stringify(items));
      },
      workspace: { getLeavesOfType: () => [], onLayoutReady: start => start() },
      vault: {
        getFileByPath: name => name === path ? target : null,
        async read(item) { assert.equal(item, target); trace.push('read'); return read(note); },
        async process(item, transform) {
          assert.equal(item, target);
          trace.push('process');
          if (!pass && when === 'beforeProcess') handEdit();
          const before = read(note);
          const next = transform(before);
          writeFileSync(note, next);
          writes.push({ pass, before, disk: read(note) });
          return next;
        },
      },
    };
    const store = new DocumentStore(app);
    const adapter = adapterFor(root, trace);
    const backups = new ExitBackupStore(adapter, 'backups', 'test');
    const stop = Promise.withResolvers();
    for (const method of ['survey', ...phases.slice(0, 3)]) {
      const service = method === 'applyOver' ? store : backups;
      const original = service[method].bind(service);
      service[method] = async (...args) => {
        const value = await original(...args);
        trace.push(method);
        if (!pass && cut === method) {
          stop.resolve(method);
          return new Promise(() => {}); // Abandon this module while its caller is still awaiting S2, S3 or S4.
        }
        return value;
      };
    }
    const settled = installExitDrafts({ register() {}, registerDomEvent() {} }, app, store, backups, () => []);
    const timer = setTimeout(() => stop.reject(new Error('unreached boundary')), 4000);
    try { entry.reached = await Promise.race([stop.promise, settled().then(() => 'finish')]); }
    finally { clearTimeout(timer); }

    const survey = await new ExitBackupStore(adapterFor(root), 'backups', 'test').survey();
    const records = [...survey.records.values()].flatMap(record => Object.values(record));
    entry.backups = records;
    entry.unchecked = survey.unchecked;
    entry.disk = read(note);
    entry.draft = JSON.parse(read(storage));
    entry.count = writes.length;
    if (pass === 2 && !saved) {
      entry.rescue = [
        ...(entry.draft ?? []).map(item => rescuedNoteText(item)),
        ...records.map(record => rescuedBackupText(record)),
      ];
      check(entry.rescue.length === (kind ? 2 : 1)
        && entry.rescue.every(text => text.includes(source) && text.includes('\nB\n')), 'RescueText');
    }
    if (!pass && saved) expected = result;
    check(writes.length <= 1, 'Once');
    check(entry.disk === expected, 'Preserve');
    check(same(entry.draft, completed ? null : [draft]), completed ? 'Complete' : 'Recover');
    check(entry.count === Number(saved) && writes.every(w => !w.pass && w.before === base && w.disk === result), 'Commit');
    check(!survey.unchecked.length && records.length === Number(Boolean(kind)), 'Inventory');
    if (kind) {
      const record = records[0];
      const backup = record?.backup;
      check(record?.state === kind && backup?.id === id && same(backup.draft, draft) && same(backup.edits, edits)
        && backup.note.path === path && backup.note.before === base && backup.note.beforeSha256 === hash(base)
        && backup.note.afterSha256 === hash(result) && backup.note.afterLength === result.length, 'Backup');
    }
    const expectedSteps = refused ? [] : when === 'beforeProcess' ? ['prepare'] : phases.slice(0, phases.indexOf(cut) + 1);
    if (!pass && !refused) {
      const readback = trace.indexOf('read:backups/' + id + '.prepared.json');
      check(readback >= 0 && readback < trace.indexOf('prepare')
        && (cut === 'prepare' || trace.indexOf('prepare') < trace.indexOf('process')), 'Readback');
    }
    check(entry.reached === (pass ? 'finish' : cut) && trace.includes('load')
      && trace.includes('survey') === !(pass && completed)
      && same(trace.filter(step => phases.includes(step)), pass ? [] : expectedSteps.filter(step => step !== 'finish'))
      && trace.filter(step => step === 'process').length === Number(!pass && !refused && cut !== 'prepare'), 'Reach');
    const text = t();
    const args = ['B', path, text.cmdRescueDrafts];
    const reason = refused ? text.exitNoteChanged : !pass && when === 'beforeProcess' ? text.exitBackupLeftPrepared
      : kind === 'applied' ? text.exitBackupAlreadyApplied : expected === after ? text.exitWrittenUnconfirmed(...args)
      : text.exitBackupPending;
    const notice = completed ? pass ? null : text.exitWrittenWithBackup(...args) : !pass && cut !== 'finish' ? null : reason;
    check(notice ? notices.length === 1 && notices[0].includes(notice) : !notices.length, 'Result');
  }
  check(events.filter(event => event.edit).length === Number(edit !== 'none'), 'Edit');
  return [...new Set(errors)];
}

globalThis.window = {};
for (const label of ['baseline', ...Object.keys(controls), 'restored']) {
  const rows = [];
  try {
    const file = await bundle(label);
    const control = controls[label];
    const selected = control ? cases.filter(c => c.cut === control[3] && c.edit === control[4] && c.when === control[6]) : cases;
    assert.equal(selected.length, control ? 1 : 30);
    for (const scenario of selected) {
      try {
        const errors = await replay(file, scenario, rows);
        if (control) assertControl(label, rows.at(-1), require(file).t());
        else assert.deepEqual(errors, []);
        console.log(label, JSON.stringify(scenario), errors);
      } catch (error) {
        console.error(label, scenario, error);
        process.exitCode = 1;
      }
    }
    if (!control) assertCoverage(rows);
  } catch (error) {
    console.error(label, error);
    process.exitCode = 1;
  } finally {
    writeFileSync(join(out, label + '.json'), JSON.stringify(rows, null, 2));
  }
}
