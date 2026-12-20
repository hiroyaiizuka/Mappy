import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { caseReasons } from '../harness-gate.mjs';
import { getHarnessPaths, runPreflight } from '../preflight.mjs';

export const files = { command: 'Untitled mind map.md', ribbon: 'Untitled mind map 2.md' };
export const stages = ['create', 'Tab', 'F2', 'reopen'];
export const proof = 'artifacts/map-save';

export function checkSnapshot(entry, stage, actual) {
  const labels = ['Central topic'];
  let disk = '---\nmappy: true\n---\n\n## Central topic\n';
  if (stage !== 'create') {
    const child = entry + (stage === 'Tab' ? '-draft' : '-final');
    labels.push(child);
    disk += '\n- ' + child + '\n';
  }
  assert.deepEqual(actual, { file: files[entry], labels, disk });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const record = JSON.parse(readFileSync(proof + '/map-save.json', 'utf8'));
  const paths = getHarnessPaths();
  const { sha256, version } = runPreflight(paths);
  assert.deepEqual(caseReasons('map-save', record, { head: process.env.MAPPY_CHECKED_SHA, build: 'release', sha256 }), []);
  assert.equal(record.steps.doctor.version, version);
  for (const entry of Object.keys(files)) {
    assert.equal(record.steps[entry], true);
    assert.equal(readFileSync(join(paths.vault, files[entry]), 'utf8'), record.steps[entry + '-reopen'].disk);
    for (const stage of stages) {
      const key = entry + '-' + stage;
      checkSnapshot(entry, stage, record.steps[key]);
      const png = readFileSync(proof + '/' + key + '.png');
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.equal(png.subarray(-8).toString('hex'), '49454e44ae426082');
    }
  }
  console.log('Checked map-save after Obsidian exit', record.harness.head, sha256);
}
