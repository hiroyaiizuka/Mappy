# 保存したマップに戻る

## Sub-features
タブを閉じてファイル一覧から開く。終了後にファイルを再確認する。

## How to get to it (user POV)
改名後にタブを閉じ、ファイル一覧の同じノートをクリックする。

## Driving it with CDP
workspace:close 後にマップがゼロになったことを確認し、data-path が一致する .nav-file-title をクリックする。
mappy-map に戻り、親と改名した子だけが見え、ディスクの全文が F2 確定時と一致する。終了後も両方のノートを読む。

## Gotchas
同じタブを見続けた場合や Markdown 表示に戻った場合は不合格。アプリ再起動は検査しない。
