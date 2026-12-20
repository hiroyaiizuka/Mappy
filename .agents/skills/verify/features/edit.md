# 子を作って改名する

## Sub-features
子の追加とタイトルの置換。

## How to get to it (user POV)
作ったマップで Central topic をクリックし Tab、名前を入れ Enter。子をクリックし F2、改名して Enter。

## Driving it with CDP
makeSelect で選択を確認し makeAddNamed と makeRename を使う。入口名に -draft、次に -final を付けた文字列を送る。
各回の確定後に親と子が表示され、見出しの下にあるリスト1行だけが同じ名前になり、その他の原文が保たれる。

## Gotchas
Tab は仮名を先に書く。仮名を観測して完了扱いにしない。入力中の textarea.mappy-inline-input が残れば失敗。
