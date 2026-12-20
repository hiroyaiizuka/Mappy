import { expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { parse } from 'yaml';
import { checkSnapshot, files, stages } from '../../scripts/e2e/map-proof.mjs';
import { mediaAdvice } from '../../scripts/pr-media.mjs';

it('waits when the vault is available before the workspace, without masking startup errors', () => {
  // Run the browser predicate alone. Importing the case would start the CDP driver.
  const script = readFileSync(new URL('../../scripts/e2e/map-save.mjs', import.meta.url), 'utf8');
  const source = /await until\(\(\) => evaluate\(`([^`]*?layoutReady[^`]*)`/u.exec(script);
  const ready = new Function('app', 'document', source[1]);
  const page = { querySelectorAll: () => [] };
  const app = { vault: {}, plugins: { plugins: {} } };
  expect(ready(app, page)).toBeFalsy();
  app.workspace = { layoutReady: false };
  expect(ready(app, page)).toBeFalsy();
  app.workspace.layoutReady = true;
  expect(ready({ workspace: app.workspace }, page)).toBeFalsy();
  expect(ready(app, page)).toBe(true);
  expect(() => ready(app, { querySelectorAll() { throw Error('gone'); } })).toThrow('gone');
});

it('keeps the verification entry points and proof index reachable', () => {
  const root = new URL('../../.agents/skills/', import.meta.url);
  for (const name of ['verify', 'save-conflicts']) {
    const skill = new URL(name + '/SKILL.md', root);
    const body = readFileSync(skill, 'utf8');
    const metadata = parse(body.match(/^---\n([\s\S]+?)\n---\n/u)?.[1] ?? '');
    expect(metadata.name).toBe(name);
    expect(metadata.description).toBeTruthy();
    for (const [, path] of body.matchAll(/\]\(([^)]+)\)/gu)) {
      expect(existsSync(new URL(path, skill)), path).toBe(true);
    }
  }
  const index = readFileSync(new URL('verify/features/README.md', root), 'utf8');
  for (const entry of Object.keys(files)) {
    for (const stage of stages) expect(index).toContain(entry + '-' + stage);
  }
});

const saved = {
  file: 'Untitled mind map.md',
  labels: ['Central topic', 'command-final'],
  disk: '---\nmappy: true\n---\n\n## Central topic\n\n- command-final\n',
};
it('requires the entire saved note and the same reopened map', () => {
  checkSnapshot('command', 'reopen', saved);
  for (const change of [
    { file: 'Other.md' }, { labels: ['Central topic'] },
    { disk: saved.disk.replace('final', 'draft') }, { disk: saved.disk + '- extra\n' },
  ]) expect(() => checkSnapshot('command', 'reopen', { ...saved, ...change })).toThrow();
});

const pair = '![before](https://example.org/a.png) ![after](https://example.org/b.png)';
const movie = 'https://example.org/demo.mp4';
it('accepts embedded relative images and excludes examples from both counts', () => {
  const paths = ['src/ui/view.ts'];
  const relative = '![before](./docs/a.png) ![after](docs/b.jpg)';
  expect(mediaAdvice(paths, relative + ' ' + movie)).toEqual([]);
  expect(mediaAdvice(paths, '<img src="a.png"> <img src="b.jpg">\n\n' + movie)).toEqual([]);
  expect(mediaAdvice(paths, relative.replace('docs/b.jpg', 'docs/a.png'))).toContain('pair');
  expect(mediaAdvice(paths, '[a](a.png) [b](b.png) ' + movie)).toContain('pair');
});

it.each(['`', '``', '```md\n', '~~~\n'])('ignores code delimited by %s', fence => {
  const close = fence.length < 3 ? fence : '\n' + fence.slice(0, 3);
  expect(mediaAdvice(['src/ui/view.ts'], fence + pair + ' ' + movie + close)).toEqual(['pair', 'motion']);
});

it('counts only identifiable still images for the before/after pair', () => {
  const paths = ['src/ui/view.ts'];
  for (const suffix of ['mp4', 'gif', 'webm', 'mov', 'unknown']) {
    expect(mediaAdvice(paths, pair.replaceAll('png', suffix))).toContain('pair');
  }
  expect(mediaAdvice(paths, pair.replaceAll('.png', ''))).toEqual(['pair', 'motion', 'unknown']);
  expect(mediaAdvice(paths, pair.replaceAll('.png', '.JPG?raw=true') + ' ' + movie)).toEqual([]);
});

it('flags missing PR pictures, reused links, a missing recording and uncertain UI impact', () => {
  expect(mediaAdvice(['docs/harness.md'], '')).toEqual([]);
  expect(mediaAdvice(['styles.css'], pair)).toEqual([]);
  expect(mediaAdvice(['styles.css'], pair.replace('b.png', 'a.png'))).toContain('pair');
  expect(mediaAdvice(['src/ui/view.ts'], pair)).toContain('motion');
  expect(mediaAdvice(['src/ui/view.ts'], pair + ' ' + movie)).toEqual([]);
  expect(mediaAdvice(['src/main.ts'], '')).toContain('scope');
  expect(mediaAdvice(['src/ui/view.ts'], '<!-- ' + pair + ' --> ' + movie)).toContain('pair');
  expect(mediaAdvice(['src/ui/view.ts'], '$(echo no) https://github.com/user-attachments/assets/abc')).toContain('unknown');
});
