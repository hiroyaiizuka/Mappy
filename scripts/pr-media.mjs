import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const warnings = {
  pair: 'UI の変更なら PR 本文に別々の変更前・変更後の画像を載せてください。',
  motion: '操作の変更なら操作と結果が連続する GIF か動画も載せてください。',
  unknown: '添付の種類を判定できません。GitHub で画像と録画を確認してください。',
  scope: 'UI への影響を判定できません。UI 変更時は前後の画像、操作変更時は録画も確認してください。',
};

export function mediaAdvice(paths, body) {
  const ui = paths.some(path => /^src\/(ui|interaction|layout|i18n)\//u.test(path));
  if (!ui && !paths.includes('styles.css')) {
    return paths.some(path => path.startsWith('src/')) ? ['scope'] : [];
  }
  const visible = body.replace(/<!--[\s\S]*?-->|[\x60]{3}[\s\S]*?[\x60]{3}/gu, '');
  const pictures = new Set();
  let motion = false;
  let unknown = false;
  for (const match of visible.matchAll(/(!\[[^\]\n]*\]\(|<img\s+[^>\n]*?src=["'])?https:\/\/[^\s<>"')]+/giu)) {
    const url = URL.parse(match[0].slice(match[1]?.length ?? 0));
    if (url && /\.(gif|mp4|mov|webm)$/iu.test(url.pathname)) motion = true;
    else if (match[1] && url && /\.(png|jpe?g)$/iu.test(url.pathname)) pictures.add(url.origin + url.pathname);
    else if (match[1] || url?.pathname.includes('/user-attachments/assets/')) unknown = true;
  }
  const notes = [];
  if (pictures.size < 2) notes.push('pair');
  if (ui && !motion) notes.push('motion');
  if (unknown) notes.push('unknown');
  return notes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const revisions = [pr.base.sha, pr.head.sha];
  if (!revisions.every(sha => typeof sha === 'string' && /^[0-9a-f]{40}$/u.test(sha))) throw Error('Invalid PR SHA');
  const paths = execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', revisions.join('...'), '--'],
    { encoding: 'utf8' }).split('\0');
  for (const note of mediaAdvice(paths, pr.body ?? '')) console.log('::warning::' + warnings[note]);
}
