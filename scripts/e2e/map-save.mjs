import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getHarnessPaths, runPreflight } from '../preflight.mjs';
import { connect, installedVersion, VAULT, wait } from './cdp.mjs';
import { createRecord, finish, makeStep, required, StopCase, until } from './case-runner.mjs';
import { makeAddNamed, makeRename, makeSelect, VIEW } from './dom-helpers.mjs';
import { checkSnapshot, files, proof } from './map-proof.mjs';

const paths = getHarnessPaths();
assert.equal(process.platform, 'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(homedir(), process.env.MAPPY_CI_HOME);
assert.equal(VAULT, paths.vault);
const build = runPreflight(paths);
assert.deepEqual(build.enabledPlugins, ['mappy']);
const record = createRecord(VAULT, 'map-save');
const step = makeStep(record);
let cdp;
const evaluate = code => cdp.evaluate('(async () => {' + code + '})()');

async function launch() {
  let reason;
  try {
    cdp = await until(async () => {
      try { return await connect({ language: null }); }
      catch (error) { reason = String(error); return false; }
    }, 45000, 'No generated test vault');
  } catch (error) {
    throw new Error(reason, { cause: error });
  }
  // Only the generated vault and its sole plugin have passed preflight.
  await until(() => evaluate(`
    const trust = [...document.querySelectorAll('.modal button')].find(button =>
      /^Trust author and enable plugins$/i.test(button.textContent.trim()));
    if (trust) trust.click();
    return !!app.workspace?.layoutReady && !!app.plugins?.plugins && !trust;
  `), 20000, 'Workspace did not become ready');
  if (!await installedVersion(cdp)) await evaluate('await app.plugins.setEnable(true); return true;');
  await until(() => installedVersion(cdp), 15000, 'Mappy did not load');
  cdp.close();
  cdp = await connect({ language: 'en' });
}

async function doctor() {
  const version = await installedVersion(cdp);
  assert.equal(version, build.version);
  assert.equal(await evaluate(`
    return !!app.commands.commands['mappy:create-mindmap']
      && !!document.querySelector('.side-dock-ribbon-action[aria-label="Open mind map"]');
  `), true);
  for (const file of Object.values(files)) {
    assert.equal(await evaluate('return !!app.vault.getAbstractFileByPath(' + JSON.stringify(file) + ');'), false);
  }
  return { version, vault: VAULT, browser: await cdp.send('Browser.getVersion') };
}

async function click(selector) {
  const point = await until(() => evaluate(`
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    node.scrollIntoView({block: 'nearest'});
    const { x, y, width, height } = node.getBoundingClientRect();
    const p = { x: x + width / 2, y: y + height / 2 };
    return node.contains(document.elementFromPoint(p.x, p.y)) && p;
  `), 5000, 'Cannot click ' + selector);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}

async function closeMap() {
  assert.equal(await evaluate("return app.commands.executeCommandById('workspace:close');"), true);
  await until(() => evaluate("return app.workspace.getLeavesOfType('mappy-map').length === 0;"), 5000, 'Map still open');
}

async function snapshot(entry, stage) {
  const key = entry + '-' + stage;
  await until(() => evaluate(`
    const active = app.workspace.getMostRecentLeaf();
    if (active?.view?.getViewType() !== 'mappy-map' || active.view.file?.path !== ${JSON.stringify(files[entry])}) return false;
    window.__mappyE2E = active;
    ${VIEW}
    return nodes().length && !input();
  `), 10000, 'No active map for ' + key);
  await wait(600);
  const actual = await evaluate(`${VIEW}
    if (app.workspace.getMostRecentLeaf() !== leaf || input()) throw Error('Inactive map or draft');
    const labels = nodes().map(node => {
      const title = node.querySelector('.mappy-node-label');
      if (!title?.checkVisibility({opacityProperty:true, visibilityProperty:true}) || !title.getClientRects().length)
        throw Error('Invisible title: ' + label(node));
      return title.innerText.trim();
    });
    return { file: view.file.path, labels };
  `);
  actual.disk = await readFile(join(VAULT, files[entry]), 'utf8');
  await cdp.screenshot(proof + '/' + key + '.png');
  record.steps[key] = actual;
  checkSnapshot(entry, stage, actual);
  console.log(key, actual);
}

async function journey(entry) {
  if (entry === 'command') {
    assert.equal(await evaluate("return app.commands.executeCommandById('mappy:create-mindmap');"), true);
  } else {
    await evaluate("app.workspace.setActiveLeaf(app.workspace.getLeaf('tab'), {focus:true}); return true;");
    assert.equal(await evaluate('return app.workspace.getActiveFile() === null;'), true);
    await click('.side-dock-ribbon-action[aria-label="Open mind map"]');
  }
  await snapshot(entry, 'create');
  const select = makeSelect(cdp, evaluate);
  await select('Central topic');
  await makeAddNamed(cdp, evaluate)('Tab', entry + '-draft');
  await snapshot(entry, 'Tab');
  await select(entry + '-draft');
  await makeRename(cdp, evaluate)(entry + '-final');
  await snapshot(entry, 'F2');
  await closeMap();
  await click('.nav-file-title[data-path="' + files[entry] + '"]');
  await snapshot(entry, 'reopen');
  await closeMap();
  return true;
}

try {
  await launch();
  required(record, 'doctor', await step('doctor', doctor));
  for (const entry of Object.keys(files)) required(record, entry, await step(entry, () => journey(entry)));
} catch (error) {
  if (!(error instanceof StopCase)) record.failures.push(String(error));
  if (cdp && !cdp.closed) await cdp.screenshot(proof + '/failure.png').catch(() => {});
} finally {
  cdp?.close();
  process.exitCode = await finish(record, proof + '/map-save.json');
}
