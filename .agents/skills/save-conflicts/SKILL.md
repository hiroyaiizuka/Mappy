---
name: save-conflicts
description: Mappy の DocumentStore で編集と Undo の間に外部更新が消えないことを TLC と実装テストで調べる。保存キューや競合処理を変更するときに使う。
---

Sync: f2644445fb49a0cf773e430fe7fb2f8db20f57dd

## 保証したいこと

Markdown エディタがないノートで、外部更新 X を古い編集 B や Undo の A で上書きしない。
[Save.tla](Save.tla) と [Save.cfg](Save.cfg) で、A からの編集1回と直後にキューに入れた Undo 1回に、
外部書き込み0〜1回を全順序で挟む。PreserveExternal は X が残ること、RoundTrip は競合なしで A → B → A を調べる。

## 対応と限界

[DocumentStore](../../../src/obsidian/document-store.ts) の同一 TFile の enqueue が op を直列化する。
初期履歴は空。history は Undo 可能な1件、disk は同じ長さのリスト項目 A・B・X のいずれか。

| 遷移 | 実装での境界 |
| --- | --- |
| ReadCurrent | readCurrent の vault.read が返す原文を before に取る |
| CarryOrObserve | await 後、applyOver の observe と carry、または navigateHistory の observe と履歴照合。拒否・空履歴では書かない |
| WriteSafely | writeSafely が待つ Vault.process のコールバックで原文照合と [applyEdits](../../../src/core/commands.ts) の1文字置換を一体として扱う。競合時は invalidate |
| Saved | process 解決後の履歴反映から次の enqueue まで。外部書き込みはコールバックの前後に入れる |

外部書き込みがコールバックと実際の永続化の間に割り込まないことを仮定する。
同じ本文への復帰、複数プロセスの非原子的な書き込み、I/O 失敗、クラッシュ、Editor、レイアウト変更、Redo、任意の文字列、進行性は保証しない。

## 再実行と反例

Linux、.nvmrc の Node、JDK 21、完全な Git 履歴で `npm ci` 後に `npm run harness:save-conflicts`。
[check-save.sh](../../../scripts/check-save.sh) は固定ハッシュの TLC（TLA+ tools v1.8.0）を使う。
CheckSource を無効にした反例と復元したモデルの完走を artifacts/save-conflicts.*/ の broken.log と verified.log で確認する。
各結果を `statechart` で読み、到達状態数と反例を分けて報告する。CI の成果物名は save-conflicts。

[実装側の7ケース](../../../tests/obsidian/save-race.test.mjs) は Vault の境界を差し替え、実際の書き込みと拒否を観測する。
モデルの全探索と実装上の有限例は別の結果。隔離コピーで Vault.process 内の current と before の照合を外すと、
applyOver が A を読んだ後に X が入り B を書く。別の順序では navigateHistory が B を読んだ後に X が入り Undo が A を書く。
両方とも X が消える。現行コードで成立する反例は不具合として残す。成立しない遷移だけを根拠とともに修正する。

週次の `maintain-formal-verification-skill` では Sync からの差分と新しい書き込み元を確認する。
対象2ファイルに差分があると CI が止まる。実装と遷移・仮定を照合し、対象コードを含むコミットに Sync を合わせて再実行する。
失敗・未実行の場合は同期済みとして進めない。
