import assert from 'node:assert/strict';

// Keep the required combinations independent of replay.mjs's case generator.
export function assertCoverage(rows) {
  const cuts = ['prepare', 'applyOver', 'markApplied', 'finish'];
  const required = cuts.map(cut => [cut, 'none', null]);
  for (const edit of ['new', 'other']) {
    required.push(['finish', edit, 'beforeRead'], ['finish', edit, 'beforeProcess']);
    for (const cut of cuts) required.push([cut, edit, 1], [cut, edit, 2]);
  }
  for (const cut of ['applyOver', 'markApplied', 'finish']) {
    required.push([cut, 'restore', 1], [cut, 'restore', 2]);
  }
  const actual = rows.map(({ scenario: { cut, edit, when } }) => [cut, edit, when ?? null]);
  assert.equal(actual.length, 30);
  assert.deepEqual(actual.sort(), required.sort(), 'missing or duplicate recovery scenario');
  for (const { scenario, events } of rows) {
    const passes = events.filter(event => 'pass' in event);
    assert.deepEqual(passes.map(p => [p.pass, p.reached]), [[0, scenario.cut], [1, 'finish'], [2, 'finish']]);
    const order = [0, 1, 2];
    if (scenario.edit !== 'none') {
      const slot = { beforeRead: 0, beforeProcess: 1 }[scenario.when] ?? scenario.when;
      order.splice(slot, 0, scenario.edit);
    }
    assert.deepEqual(events.map(e => e.pass ?? e.edit), order);
  }
}
