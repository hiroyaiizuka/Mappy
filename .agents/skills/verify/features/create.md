# 新しいマップ

## Sub-features
新規作成と同名ファイルの保護（E71・E82）。

## How to get to it (user POV)
コマンドパレットの Mappy → Create new mind map。もう一つは空のタブでリボンの Open mind map。

## Driving it with CDP
journey は前者を登録コマンド `mappy:create-mindmap` で実行し、後者は aria-label でアイコンを探してクリックする。
最初の Untitled mind map.md と次の Untitled mind map 2.md にそれぞれ Central topic が一つあり、本文に mappy マーカーと見出しがある。

## Gotchas
既存マップ上のリボンはそのマップを開く。空タブにできなければ失敗。パレット内の検索操作は対象外。
