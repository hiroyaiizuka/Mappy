---
name: verify
description: Mappy の Obsidian デスクトップ版で作成・編集・保存・再表示を PR ごとに検証し、実機の証跡を調べる。
---

## Launch

[入口別の手順](features/README.md)を読む。専用枝を通常 push すると Quality checks の map-save が動く。
再実行は `gh run rerun "$run" --job "$job"`。run と job は対象 SHA の実行と map-save の数値 ID を使う。
実機を起動できるのは GitHub ホストの隔離 Linux だけ。手元で Vault を開かない。

[check.yml](../../../.github/workflows/check.yml) は PR の head をビルドし、MAPPY_CHECKED_SHA を渡して
`xvfb-run -a dbus-run-session -- npm run harness:e2e:map-save` を実行する。
空の HOME・専用プロファイル・英語 UI・テスト Vault を毎回作る。既存 Vault、認証、別の CDP セッションを使わない。

## Doctor

`gh run view "$run" --log` と map-save.json の doctor を先に読む。
CDP 9231 の Vault パス、layoutReady、配布物と実行中の Mappy の版、コマンド、リボンを確認する。
doctor に到達しなければ起動失敗。failure.png と最初のエラーを調べ、未実行の入口を列挙する。

## Drive

[map-save.mjs](../../../scripts/e2e/map-save.mjs) が [作成](features/create.md) → [編集](features/edit.md) → [再表示](features/reopen.md) を入口ごとに行う。
別ウィンドウ、OS の IME、クラッシュ復旧、Editor 経由の競合はこの結果に含めない。既存の追加ケースは [実機検証表](../../../docs/harness.md) を参照。

## Evidence

終了後に `gh run download "$run" -n map-save -D "artifacts/run-$run"`。再実行分は空の別ディレクトリを使う。
map-save.json の harness.head が対象と一致し、両入口の操作・各時点の全文と表示・PNG が揃い、
ログに `Checked map-save after Obsidian exit` があり job が成功した場合だけ合格。モック結果は別記する。
この job は実機1ケースの結果を検査する。PR の受領記録、レビュー対象、必須ケース、CI 全体は既存の
[`harness:gate`](../../../scripts/harness-gate.mjs) が照合する。実機1ケースの成功だけで PR の合格とはしない。
UI 変更 PR では GitHub 上で変更前後の画像と、操作変更なら操作から結果までの GIF または動画を再生確認する。
pr-media.mjs は本文の表記から警告する。画像の中身や閲覧可否は判定できない。

## Cleanup

[map-ci.sh](../../../scripts/e2e/map-ci.sh) が起動した PID だけを止め、終了後にディスクと記録を再照合する。
失敗時も EXIT で生成した Vault と作業領域を片付け、証跡を残す。強制終了時はランナー破棄に任せる。

## 週次保守

Sync: 055ca91dc764f0b7a7039d2f0fa5eac9619298a2

`maintain-verification-skill` で上記のコミットを sync に取り、次の差分を確認する。

```sh
git diff "$sync" HEAD -- src/main.ts src/obsidian/{ribbon,map-files,document-store,view-routing}.ts src/ui/{mindmap-view,inline-editor,node-renderer}.ts src/interaction src/i18n scripts/e2e .github/workflows/check.yml
```

新しい入口も探し、操作・画面・原文を照合する。対象の版で両入口を再検証してから Sync を進める。
