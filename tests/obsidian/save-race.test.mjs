import { expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { DocumentStore } from '../../src/obsidian/document-store';
import { ConflictError } from '../../src/obsidian/conflict-error';

const original = '- A\n';
const edited = '- B\n';
const external = '- X\n';

// The single external write can first become visible at any one of these boundaries.
const operations = ['applyOver', 'navigateHistory'];
it.each([
  ['none', true, true],
  ['applyOver/readCurrent', false, false],
  ['applyOver/Vault.process', false, false],
  ['applyOver/saved', true, false],
  ['navigateHistory/readCurrent', true, false],
  ['navigateHistory/Vault.process', true, false],
  ['navigateHistory/saved', true, true],
])('preserves external Markdown during edit → undo at %s', async (slot, edit, undo) => {
  const file = new TFile();
  file.path = 'Map.md';
  let disk = original;
  let operation = -1;
  const commits = [];
  const trace = [];
  function boundary(at) {
    const point = operations[operation] + '/' + at;
    trace.push(point);
    if (slot === point) disk = external;
  }

  const store = new DocumentStore({
    workspace: { getLeavesOfType: () => [] },
    vault: {
      async read() {
        operation++;
        boundary('readCurrent');
        return disk;
      },
      async process(target, transform) {
        expect(target).toBe(file);
        await Promise.resolve();
        boundary('Vault.process');
        const saved = transform(disk);
        commits.push([disk, saved]);
        disk = saved;
        boundary('saved');
        return saved;
      },
    },
  });
  const results = await Promise.allSettled([
    store.applyOver(file, original, [{ from: 2, to: 3, text: 'B' }]),
    store.undo(file),
  ]);
  if (slot !== 'none') expect(trace).toContain(slot);
  expect(trace.filter(step => step.endsWith('/readCurrent'))).toHaveLength(2);
  expect(commits, trace.join(' → ')).toEqual([
    ...(edit ? [[original, edited]] : []),
    ...(undo ? [[edited, original]] : []),
  ]);
  expect(disk).toBe(slot === 'none' ? original : external);
  for (const result of results) {
    if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(ConflictError);
  }
  expect(results.map(result => result.status)).toEqual([
    edit ? 'fulfilled' : 'rejected',
    edit && !undo ? 'rejected' : 'fulfilled',
  ]);
});
