# /dev/dungeon

ブラウザのターミナル画面で Linux コマンドを打って遊ぶローグライク。
ディレクトリが部屋、プロセスが敵、スクリプトが道具。5 台のホストを `ssh` で渡り、最深部の `/root/flag.txt` を読めばクリア。倒れたら最初から。

## 遊び方

`index.html` をブラウザで開くだけで動く（ビルド不要、依存は Google Fonts のみ）。

| やりたいこと | コマンド |
| --- | --- |
| あたりを見る | `ls` / `ls -a` / `ls -l` / `tree` |
| 移動する | `cd <dir>` / `cd ..` / `cd -` |
| 読む | `cat <file>`（スクリプトは実行前に読むと安全） |
| 敵を調べる | `ps` / `ps aux` / `ls /proc` |
| 攻撃する | `kill <PID>` / `kill -9` / `kill -STOP` / `killall <name>` / `sudo kill` |
| 道具を使う | `./potion.sh` / `sh potion.sh` / `chmod +x` / `tar -xf` |
| 持ち帰る | `mv <file> ~`（ホームは 6 個まで。次のホストへ持ち越せる） |
| 探す | `grep key /var/log/syslog` / `find / -name "*.pem"` |
| 先へ進む | `ssh <host>`（鍵 `<host>.pem` が必要） |

パイプ（`|`）、`&&`、Tab 補完、↑↓ の履歴が使える。`help` で一覧、`man <command>` で各コマンドの効果。

### ヒント

常時の案内はない。次のときだけヒントが出る。

- 進展のないコマンドが続いたとき（6 回分でぼかしたヒント、12 回分で具体的な次の一手。エラーは 2 回分）
- 60 秒入力がないとき
- 自分で `hint` と打ったとき（続けてもう一度打つと具体的になる）

`hint off` で自動ヒントを止められる。

### シード

画面右上にシードが出る。`reboot <seed>` で同じダンジョンを再現できる。

## 構成

- `index.html` — ゲーム本体。1 ファイルに CSS とスクリプトを含む
  - `<script id="engine">` — ゲームエンジン。DOM に触らず、`createGame(seed)` が `exec` / `complete` / `status` / `idle` を返す
  - 2 つ目の `<script>` — ターミナル UI（入力、履歴、補完、ステータスバー）
- `test/run.js` — エンジンを取り出して Node で動かすテスト

## テスト

```sh
node test/run.js index.html smoke   # 主要コマンドを一通り実行して出力を表示
node test/run.js index.html bot     # 400 シードを自動プレイして勝敗と死因を集計
node test/run.js index.html one 42  # シード 42 を自動プレイして経過を表示
```

`bot` は敵を全部相手にする単純な戦い方で、勝率は約 4 割。クラッシュや詰み（`STUCK` / `TIMEOUT`）が出ないことの確認に使う。
