---
name: exit-draft-order
description: Mappy の終了時下書きの復旧、控えの記録、閉じたノートの保存経路を変えるときに、再適用と手編集・救出データの消失を検査する。
---

# 終了時の下書きを二度書かない

Sync: bb489291205c9a55d481d4c11e135efeb25fe57a

閉じた Map.md で A を B に変える下書き1件を復旧する。控えがあれば、手で B を A に戻しても再適用しない。
未反映なら原文と入力を救出できる。適用済みの印が付いた直後に終了した場合は、下書きが残っても二度書かない。

## 実行と判定

専用の [workflow](../../../.github/workflows/exit-draft-order.yml) の paths を含む通常 push で Exit draft order が動く。
Actions の Linux 限定。既存の Quality checks の check、save-conflicts、map-save は別途確認する。
対象コミットを再検査する場合は、その SHA の Exit draft order の run ID で `gh run rerun "$run"`。
終了後に `gh run download "$run" -n exit-draft-order -D "artifacts/exit-order-$run"` で新しい場所に取り出す。

1. head.txt を対象 SHA と照合する。[replay](../../../scripts/exit-draft-order/replay.mjs) の baseline.json と restored.json は各30件。
   各件で pass 0, 1, 2 の reached、trace、notices、disk、count、backups、draft と writes の全履歴を見る。
   errors は空。未反映なら最後の rescue に原文と B が出る。故障版だけで下表の違反が必要。
   [組み合わせの照合](../../../scripts/exit-draft-order/coverage.mjs) は初読前の2件も含め、生成器と別に定めた30通りを実行後と比較時の両方で確認する。
   故障版は各回の到達点、書き込み前後の全文、控え、下書きと通知も照合する。twice は初回に A→B→B、replay は初回に A→B、手で A に戻した後の再開1回目に A→B となる。
2. [compare](../../../scripts/exit-draft-order/compare.mjs) は [ExitOrder.tla](ExitOrder.tla) と [設定](ExitOrder.cfg) を
   版ごとに両エンジンへ同じ内容で渡す。graph は不変条件を外した全探索、checked は条件付きの判定。
   各結果を pstack の `/statechart` で読み、反例を最初の違反まで操作順にたどる。手元で探索しない。
   compare.log、各 result.log、states.dump と照合後の JSON を確認する。全探索の期待値は初期1、全82、終端28、生成110、残り0。
   9状態の初回から再開直前17状態、次の再開直前28状態、最終28状態。終端だけ自己ループする。
   通常・復元の終端は実処理の28件と全項目を突合する。故障時は違反名と操作列に加えて反例の全状態を比較する。
   差異、未対応、空、未到達、途中停止、証跡欠落は未完。どちらかの検査が失敗しても他方を実行する。
3. [run.sh](../../../scripts/exit-draft-order/run.sh) は一時 HOME で TLC v1.8.0 の SHA-256 と
   [固定依存](../../../scripts/exit-draft-order/checker.lock) の SHA-256 を確認し、npm ci が tla 0.0.24 と
   TypeScript 6.0.2 の SHA-512 を検査する。TLA-ts の採用判断は保留。既存 TLC を置き換えない。

## 実装との対応

[applyEach と applyExitDraft](../../../src/ui/exit-drafts.ts) を installExitDrafts のレイアウト準備完了から呼ぶ。
各回でモジュール、App、DocumentStore、ExitBackupStore を作り直す。Vault、控え、localStorage 相当の JSON は一時ファイルで引き継ぐ。
初回だけ表の await の解決を呼び出し側に返さず、古い処理を再開させない。拒否例外に置き換えない。

| 遷移 | 観測点 |
| --- | --- |
| Prepare | L336 の [prepare](../../../src/obsidian/exit-backup-store.ts) が prepared の読み戻しと照合を終えた S2 |
| Race, Conflict | [DocumentStore.writeSafely](../../../src/obsidian/document-store.ts) の Vault.process が原文を照合する直前に A→X または別行 C→Z。競合で拒否 |
| Process | L340 の applyOver 完了後 S3。process コールバックから書き込みまでは割らず、同一本文でも毎回数える |
| Mark | L345 の markApplied が applied に改名した S4。下書きの除去前 |
| Remove | applyEach の saveWithout まで完走。同期中に終了させない |
| Restart, HandEdit, Resume | 最初の完走または中断後に2回再開。そのどちらかの前に0〜1回、同じ行を X、B を A、別行を Z に変更。L305–317 の既存控え判定を通す |

disk は2行の題名、slot は編集時点。控えの実体、通知、[救出用 Markdown](../../../src/ui/exit-draft-recovery.ts) は実処理だけで調べる。
初読前の手編集2件も実処理だけで検査する。同じ行は拒否し、別行は手編集を残して反映する。
モデルは各待機点間をまとめ、再開中の追加割り込みを扱わない。ファイル操作の成功と原子的な書き込み、期限内の有効な下書きを仮定する。
一時ファイルの破損、複数下書き、Editor、実際の OS 終了、救出 UI と別ファイルへの書き出しは対象外。

| 隔離した故障 | 最初に検出する害 |
| --- | --- |
| twice / Once | 同じ B をもう一度書き込む |
| overwrite / Preserve | process の照合を外し、直前の X を B に戻す |
| drop / Recover | S2 で終了後に未反映の下書きを除去する |
| replay / Once | S3 後に手で戻した A に同じ下書きを再適用する |
| retain / Complete | 正常完走時に適用済みの下書きを残す |

## 保守

`/maintain-formal-verification-skill` で Sync 以降の上表の各関数、src/core の exit-backup、exit-drafts、commands、text-edits と新しい書き込み元を照合する。
既存の [保存競合](../save-conflicts/SKILL.md) は編集と Undo、[実機](../verify/features/reopen.md) はタブ再表示までを扱う。
実装でも再現する違反は通常検査を失敗のまま残し、順序と再読値を報告する。到達不能な反例ならコード上の根拠とともにモデルを直す。
境界と判定、故障と復元、両エンジンの一致を確認してから対象コードのコミットへ Sync を進める。
