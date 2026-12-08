# /dev/dungeon 自動生成 設計書 敵対的レビュー

2026-12-07

対象: [`generation-design.md`](./generation-design.md)  
照合対象: [`index.html`](../index.html), [`test/run.js`](../test/run.js)

全体として「計画・検証・構築の分離」「乱数系列の分離」「データ駆動化」の方向性は堅実ですが、そのまま実装に入ると検証ループが退避（`fallbackPlan`）し続ける・プレイヤーが詰む・既存機能と矛盾する箇所が複数あります。重要度順に整理します。

---

## Critical（そのまま実装すると詰み・破綻・高確率の検証失敗が起きる）

### 1. `cron` の配置先 `/etc/cron.d` が地形生成で作られない
* **該当**: [`generation-design.md` L174-L178](./generation-design.md#L174-L178), [L232-L236](./generation-design.md#L232-L236), [L375-L376](./generation-design.md#L375-L376)
* **問題**: `cron` は 3F 以降で 35% 発生し `/etc/cron.d/<種>` を置きますが、地形生成（段 2）で `/etc/cron.d` を生成するのは `batch` 役割だけです。`/etc` すら作られない階もあり、`SUBS`（[`index.html` L156](../index.html#L156)）にも `cron.d` は含まれません。結果、V7（親が存在する）と V8（cron ファイルが開いた部屋にある）に **`batch` 以外で 100% 違反し、20 回リトライして `fallbackPlan` に落ちます**。
* **修正案**: `cron` を置く階では `/etc/cron.d` を確実に作成する（段の順序を見直すか、段 2 で cron 用に予約する／既存の開いた部屋の下に置く）仕様を明記する。

### 2. 鍵を `vault` に隠すと「チケット先消費」で完全ソフトロックする
* **該当**: [`generation-design.md` L252](./generation-design.md#L252), [L264](./generation-design.md#L264), [L370](./generation-design.md#L370), [L430-L433](./generation-design.md#L430-L433)
* **問題**: V2 は「開いた部屋に `sudo_ticket` が 1 枚以上ある」ことしか保証しません。現行の宝物庫は任意報酬でしたが、**必須の鍵を `vault` に入れると、プレイヤーが探索中に `daemon` 等の強敵へ `sudo kill` でチケットを使った瞬間にクリア不可能（完全詰み）になります**。
* さらに現行の bot（[`test/run.js` L33](../test/run.js#L33)）自体が `daemon` に会うと即 `sudo kill` するため、`vault` に到達する前にチケットを消費して `STUCK` します。設計書 L430-433 の bot 変更案にはこの制御が抜けています。
* **修正案**: 以下のいずれかを採用する。
  * `vault` を鍵パズルに使う場合、チケットを 2 枚以上保証するか、あるいは `vault` 用の別解（例：パスワード/別鍵、または `sudo kill` 時に vault 存在の警告）を設ける。
  * そもそも `sudo_ticket` の用途衝突を避け、`vault` は従来どおり任意報酬に留める。

### 3. `planFloor` の初期 PID と `G.pid`（プレイヤー PID）の衝突による詰み
* **該当**: [`generation-design.md` L56](./generation-design.md#L56), [L84](./generation-design.md#L84), [L87](./generation-design.md#L87) / [`index.html` L909](../index.html#L909), [L1203](../index.html#L1203)
* **問題**: `planFloor` は純粋関数で `G` を読まないため、敵の初期 PID（300〜9899）がプレイヤー自身の `G.pid` と衝突し得ます（400 シード × 5 階 × 平均 5 体 ≈ 10,000 体で高確率に発生）。衝突すると `CMDS.kill`（[`index.html` L909](../index.html#L909)）が `pid === String(G.pid)` で攻撃を拒否するため、**その敵（特に `keeper`）を `kill` で倒せず詰みます**。また `usedPids` を階ごとに初期化・登録しないと、戦闘中の `spawnRuntime` が生存中の敵と同一 PID を採番するリスクもあります。
* **修正案**: `G.pid` を敵のレンジ外（例: `100` や `200` 台）に固定し、階ごとに `usedPids` をリセットして計画内の PID を登録する。V7 にも「計画内の PID に重複がないこと」を追加する。

### 4. `validatePlan` V5（脅威合計）の定義矛盾と `cron` / `ambush` / `rootkit` の予算破綻
* **該当**: [`generation-design.md` L254](./generation-design.md#L254), [L270-L285](./generation-design.md#L270-L285), [L290](./generation-design.md#L290), [L373](./generation-design.md#L373)
* **問題**:
  1. **3F で `cron` 発生時に V5 違反が確定する恐れ**: 3F の予算 `B(3)=15` で `worm` の `cron`（脅威 `2.64×2 = 5.28`）を引くと、敵の残り予算は `9.72 < 0.7×15 (10.5)` になります。V5 の「脅威の合計」に `cron.threat` を含めるか明記されておらず、含めなければ 100% V5 違反します。
  2. **`ambush` で予算超過**: 2F（`B(2)=10`）で `zombie` は `hp=9, A=4, TTK=3` → 脅威 `6.60`。`ambush` の 2 体を予算確認なしに抽選すると `zombie×2 = 13.20 > 10` で即 V5 違反になります。`ambush` の具体的な抽選手順が書かれていません。
  3. **`rootkit` の脅威値が未定義**: 5F の `rootkit` の特性はすべて「抽選外」であり、V5 の合算対象か否かが曖昧です（現行 5F の期待値 25.2 は通常敵 7 体分の値なので、`rootkit` は予算外と明記すべき）。
  4. **5F での `fallbackPlan` が詰みを生む**: [L386](./generation-design.md#L386), [L390](./generation-design.md#L390) は「現行 1 階相当の最小構成」とありますが、5F で退避すると `/root/flag.txt` や `rootkit` が消えてクリア不能になります。

### 5. `archive` の中身が展開時に乱数で感染決定される現行仕様の見落とし
* **該当**: [`generation-design.md` L194](./generation-design.md#L194), [L347-L348](./generation-design.md#L347-L348), [L409-L428](./generation-design.md#L409-L428) / [`index.html` L279](../index.html#L279), [L284](../index.html#L284), [L290](../index.html#L290), [L1021](../index.html#L1021)
* **問題**: 現行コードでは `loot.tar.gz` の `contains` に `{t:'script', effect:...}` しか持たず、プレイヤーが **`tar -xf` を実行した瞬間** に `spawnSpec` → `makeScript` で `exec`（30% で false）と `infected`（15% で true）を乱数決定しています。
* このままでは「アーカイブの中身も回復保証に数える」「感染スクリプトは数えない」という V6 の保証が成立しません（開けたら感染していて回復 0 になる）。また展開時に `RC` を使うか計画値を使うかも未定義で、既存コード変更一覧に `tar` / `spawnSpec` が抜けています。
* **修正案**: `archive.contains` の各要素に計画時点で `exec`・`infected`（および `size`）を確定して持たせ、`spawnSpec` が乱数を使わないように変更する。

---

## High（仕様の自己矛盾・設計意図の破綻・明確なバグ）

### 6. 特性 `resist` と修飾 `l` で `killall` のシグナル扱いが自己矛盾している
* **該当**: [`generation-design.md` L140](./generation-design.md#L140), [L166-L167](./generation-design.md#L166-L167) / [`index.html` L937](../index.html#L937)
* **問題**:
  * 修飾 `l`（マルチスレッド）は「SIGTERM で倒すと分裂。対処は `kill -9` か `sudo kill`、または `killall`」（[L167](./generation-design.md#L167)）。つまり `SIGTERM` と `killall` を別シグナルとして区別する必要があります。
  * 一方 `TRAITS.resist.onDamage`（[L140](./generation-design.md#L140)）は `sig === 'TERM'` しか半減していません。現行の `killall`（[`index.html` L937](../index.html#L937)）は `zombie` に対して半減します。`killall` に別シグナルを渡すと `zombie` の耐性が消え、`'TERM'` を渡すと `l` が分裂してしまいます。
  * そもそも Linux の `killall` はデフォルトで SIGTERM を送るコマンドであり、[L15](./generation-design.md#L15) の「実在の Linux コマンドやシグナルになるものに限る」にも反します。また `bomb.sh` で倒したときの `l` の挙動や、`resist` + `L` 重複時の適用順序も未定義です。
* **修正案**: `sig` の種別（`'TERM' | 'KILL' | 'KILLALL' | 'BOMB' | 'SUDO'`）と各特性・修飾の反応マトリクスを明文化する。`l` の対処から `killall` を外すか、「`killall` で分裂後をまとめて処理する」という位置づけに整理する。

### 7. 修飾 `<`（高優先度）の推奨対処法がルール上実行不可能
* **該当**: [`generation-design.md` L165](./generation-design.md#L165) / [`index.html` L912](../index.html#L912)
* **問題**: 「気づいたターンにそのまま攻撃する。対処：入る前に `ps aux` で確認、`kill -STOP`」とありますが、現行の `kill` は同じディレクトリにいないと届きません（[`index.html` L912](../index.html#L912)）。`cd` で入室した瞬間に 1 ターン経過して `enemyTurn` が走るため、**`kill -STOP` を撃つ前に先制攻撃を 1 回必ず食らいます**（対処不能な確定ダメージ）。
* さらに脅威係数 `1.4` も過小評価です。`TTK=2` の敵（多くの通常敵）は攻撃回数が 1 回 → 2 回へと実質 **2.0 倍** になります。
* **修正案**: 確定ダメージを許容するなら対処文言を修正し脅威係数を見直す（例: 1.7〜1.8）。回避可能にしたいなら「入室直後の `enemyTurn` では攻撃せず、`alerted` のまま逃走や別行動時に即反応する」等に変えるか、`firewall` 展開を対処法として明記する。

### 8. `proc` 手がかりが `ps aux` で完全バイパスされ、しかも出現率が極端に低い
* **該当**: [`generation-design.md` L248](./generation-design.md#L248), [L255-L257](./generation-design.md#L255-L257) / [`index.html` L885-L889](../index.html#L885-L889)
* **問題**:
  1. `proc` 手がかりは「番人の PID だけ出て、`cat /proc/<PID>/cwd` で調べる」とありますが、`keeper` の `daemon` は `stealth` を持たないため **`ps aux` を打てば 0 ターンで居場所が丸見えになります**（`/proc` を見る理由がない）。
  2. `proc`（1 点）は `keeper`（2 点）のときしか選べないため、合計点が必ず 3 点になります。目標 3 点は 4F（2 か 3）のさらに 6 候補中の 1 つでしかなく、**1 ランあたりの出現率は約 8% 程度**に沈みます。
* **修正案**: `proc` 手がかりのときだけ番人に `stealth`（または `ps` 偽装）を付与するか、目標点配分を見直す。

### 9. `otherlog` のログファイル名未定義 & `grep key /var/log/syslog` との衝突
* **該当**: [`generation-design.md` L200-L211](./generation-design.md#L200-L211), [L247](./generation-design.md#L247), [L307](./generation-design.md#L307), [L371](./generation-design.md#L371) / [`index.html` L1146](../index.html#L1146)
* **問題**:
  1. `ROLES` 表に各役割の別ログファイル名が定義されていません（`web`・`db`・`batch` 等は何というファイル名か不明）。
  2. 誘導行 `rsyslogd: auth messages are routed to auth.log` に `key` が含まれないため、プレイヤーが定石の `grep key /var/log/syslog` を打つと **0 件ヒット**になります。
  3. 現行の `G.tut.know`（[`index.html` L1146](../index.html#L1146)）は `/key for /` を含む行の出力でしか `true` になりません。V3 で「`key for <next>` を含むこと」や「`otherlog` 時に `syslog` へ誘導行があること」を検査していないため、ヒントシステムが永遠に「ログを見ろ」と出し続ける恐れがあります。

### 10. 現行コードのフック化（段階 2）で表現できない既存仕様が抜けている
* **該当**: [`generation-design.md` L134-L156](./generation-design.md#L134-L156), [L417-L420](./generation-design.md#L417-L420), [L442](./generation-design.md#L442) / [`index.html` L923](../index.html#L923), [`test/run.js` L33-L34](../test/run.js#L33-L34)
* **問題**:
  1. `sudo kill` が `rootkit` に対して一撃必殺ではなく **12 ダメージ**になる仕様（[`index.html` L923](../index.html#L923)）が `TRAITS` にありません。
  2. `nostop` や `stealth`（入室時の気配メッセージ、`ps`/`killall`/`complete`/`nextHint` からの除外、被弾時の解除）に対応するフックが [L143-L144](./generation-design.md#L143-L144) のフック一覧にありません。
  3. 段階 2 で `def.boss` や名前分岐を消すと、[`test/run.js` L33-L34](../test/run.js#L33-L34) と [L52](../test/run.js#L52) が `t.def.boss` を直接参照しているため **段階 2 のテスト自体がクラッシュします**（変更一覧に未記載）。

### 11. `vault` の配置先が `rooms` に入るか不明 & 敵・道具の誤配置リスク
* **該当**: [`generation-design.md` L101](./generation-design.md#L101), [L263-L264](./generation-design.md#L263-L264), [L275](./generation-design.md#L275), [L294](./generation-design.md#L294)
* **問題**: 鍵パズルで `hide: 'vault'` を選んだとき、「選んだ `leaf` 部屋自体に `locked: true` を付ける」のか「下に `/vault` を新設する」のかが不明です。
  * 前者だと `rooms` に `locked` な部屋が混ざり、敵配置（[L275](./generation-design.md#L275)）や道具・回復保証配置（[L294](./generation-design.md#L294)）が `locked` 部屋に落ちてしまいます。またログ例（[L308](./generation-design.md#L308)）の `vault sealed at /opt/vault` と食い違います。
  * 後者だと、深さ 3 の `leaf` の下に作ると深さ 4 になり、`leaf` がない場合のフォールバック（[L263](./generation-design.md#L263)）で非 leaf 部屋をロックすると配下の全部屋が到達不能になります。
  * さらに現行の `nextHint()`（[`index.html` L553](../index.html#L553)）は `!n.locked` の中を探索しないため、鍵が `vault` 内にあると「鍵が見当たらない。reboot -f でやり直せ」という誤ヒントを出します。

---

## Medium（難易度モデルの歪み・エッジケースの未定義・仕様の漏れ）

### 12. 予算制による深刻な出現バイアス（1F の固定化 & 4F/5F の `forkbomb` 大量発生）
* **該当**: [`generation-design.md` L271-L285](./generation-design.md#L271-L285), [L319-L341](./generation-design.md#L319-L341)
* **検算結果**:
  * **1F（`B(1)=5`, `A(1)=3`）**: `bug = 1.32`, `worm = 2.64`。予算 5.0 に入る最大の組み合わせは **`3.96`（`bug×3` または `bug+worm`）の 2 パターンだけ**です。現行の期待値 5.0 より約 20% 弱く、`worm×2` は二度と出ません。しかも `bug+worm` だと階全体の XP が 5 しかなく、Lv2（必要 XP 6）に届きません。
  * **4F/5F の端数バイアス**: `forkbomb` は `hp=5` のため 3F 以降 `TTK=1` → 脅威 `0.99` と極端に低くなります。ループ終盤で残り予算が `0.99〜2.63` になると **候補が `forkbomb` だけになり、重みを無視してほぼ毎階 1〜2 体の `forkbomb` が詰め込まれます**。
  * **Lv 想定 `A(n) = 2 + n` の楽観**: 新修飾 `L`・`l` の推奨対処は `kill -9`（XP 0）であるため、現行よりレベルが上がりにくくなり、後半の実際の TTK がモデルより伸びます。

### 13. 修飾 `l`・`N`・`s` のエッジケース未定義
* **`l`（マルチスレッド）**:
  * `bug` / `forkbomb`（ATK 1）が分裂すると `ATK - 1 = 0` になり、0 ダメージ攻撃で画面フラッシュだけ起きます（最小 1 のクランプが必要）。
  * 分裂後に `l` を引き継がないこと、`keeper` に付いたときの鍵ドロップ時期、分裂直後の `alerted` 状態が未定義です。
  * 分裂させて倒すと XP が増える（元の XP + 1 + 1）ため、意図しない XP 稼ぎになります。
* **`N`（低優先度）**: 「偶数のときだけ動く」の対象に、`alerted` の気づき判定・`stun` の減少・`cd` 逃走時の機会攻撃・`hunt` 移動が含まれるか未定義です。
* **`s`（セッションリーダー）**:
  * [L280](./generation-design.md#L280) の `count(dir) === 1` 条件では「2 体目として入った敵」にしか付かず、`s` のバフによる相方の脅威増加が予算に計上されていません。
  * 「倒すと残りが 1 ターン止まる」の `stun` 値（現行 [`index.html` L493](../index.html#L493), [L917](../index.html#L917) では倒した直後の `enemyTurn` で即 1 消費されるため `stun=1` だとそのターンしか止まらない）、既存の `kill -STOP` の残りターンを縮めない `Math.max` 処理、`ps` での ATK 表示（バフ込みか素の値か）が未定義です。

### 14. `cron` の仕様の抜けとファーミング問題
* **該当**: [`generation-design.md` L109](./generation-design.md#L109), [L172-L180](./generation-design.md#L172-L180), [L422](./generation-design.md#L422)
* **問題**:
  1. `every`（湧き間隔）の決定ルールが本文にありません（例示に `8` があるだけ）。
  2. `rm` だけでなく **`mv /etc/cron.d/bug ~`** で移動したときの挙動が未定義です（ファイルが `/etc/cron.d/` にあるかで判定すべき）。
  3. 湧き先が `worm`（`hunt` 持ち）の場合、プレイヤーを追って部屋を離れると同室カウントが 0 に戻り、8 ターンごとにホスト全体へ無限増殖します。逆にプレイヤーが待機すれば OOM まで無限に XP と 20% ドロップの clean `potion` を稼げます。
  4. `batch` 役割の雑音も「CRON の実行行」であり、通常雑音にも `CRON` 行があるため、手がかりが見分けにくいです。

### 15. 地形生成のアルゴリズム不備（1F 部屋数超過・`core` 役割の空候補・重複親）
* **該当**: [`generation-design.md` L204](./generation-design.md#L204), [L211](./generation-design.md#L211), [L230-L236](./generation-design.md#L230-L236)
* **問題**:
  1. 1F の目標部屋数は `6〜8` ですが、骨格 2 部屋 + 役割候補 2 つ（途中ディレクトリ込みで 3〜4 部屋）+ 最上位 3 個までの補充（1 部屋）で、**目標 6 を超過して 7 部屋になるケースが頻発**します。
  2. 5F の `core` 役割は追加候補が「なし」なのに、段 2 の手順（[L233](./generation-design.md#L233)）が「候補 3 つから 2 つを選ぶ」となっており、分岐が明記されていません。
  3. `mail`（`/var/spool/mail`, `/var/spool/postfix`）は共通親 `/var/spool` を持つため、既存チェックなしで途中ディレクトリを作ると重複します。また `cache` の `/run/redis` の `/run` が最上位カウント対象かも曖昧です。

### 16. 疑似コード・API・テスト仕様の細かなバグと不備
* **`R.weighted` の引数不足**（[L278](./generation-design.md#L278)）: `AFFIX.filter(...)` に対して重み関数が渡されておらず、`AFFIX` 自体に重み定義もありません。
* **`createGame.plan(seed, n)` のインターフェース矛盾**（[L403](./generation-design.md#L403) vs [L425](./generation-design.md#L425)）: L425 では「戻り値に追加」と書きつつ名前は静的メソッド風の `createGame.plan(seed, n)` です。また `gen` モードで違反や退避を集計するなら、計画だけでなく `attempt` 数や退避フラグ・違反履歴も返す API が要ります。
* **`seedcheck` が `buildFloor` の乱数リークを検知できない**（[L399](./generation-design.md#L399)）: `plan` の JSON だけ比較しても、`buildFloor` が `mkfile`（[`index.html` L248](../index.html#L248) で `size: ri(40,4000)` を呼ぶ）等を通じて暗黙に `RC` や `G` を参照するバグを見逃します。実体（`G.host` の初期スナップショット）を比較すべきです。
* **`ps` の桁崩れ**（[L420](./generation-design.md#L420)）: 現行 [`index.html` L889](../index.html#L889) は `st` 1 文字前提の固定空白なので、`R<` 等の 2 文字化に合わせて `padEnd` 修正が必要です。
* **シード表示の変更漏れ**（[L407](./generation-design.md#L407), [L426](./generation-design.md#L426)）: 死亡ログ（[`index.html` L456](../index.html#L456)）とクリアログ（[L1154](../index.html#L1154)）にもシード表示があり、`status()` に `genVersion` を含めないと UI 側で `g2` を二重管理することになります。

---

## Low（設計上の改善提案・表現の整理）

* **計画スキーマの参照方式の統一**（[L99-L109](./generation-design.md#L99-L109)）: `procs`・`files` は `dir: <数値ID>` なのに `crons` は `file: '/etc/cron.d/bug'`（パス文字列）と `dir: 5`（ID）が混在しています。`cron` ファイルも `files` 配列に `kind: 'cron'` として入れ、ID 参照に統一したほうが V7・V8 の検査が単純になります。
* **`hash32` のシード正規化と avalanche**（[L64-L68](./generation-design.md#L64-L68)）: `seed` を `seed >>> 0` で正規化してからハッシュに入れること、`attempt = 0, 1, 2` のような末尾 1 文字違いでの相関を避けるため FNV-1a 後に 1 回ファイナライズ（`fmix32` 相当）を挟むと安全です。
* **bot 勝率 35〜45% の意味づけ**（[L444-L448](./generation-design.md#L444-L448)）: 現行 bot は `l` 分裂や `s` 優先撃破や `cron` 探索を行わないため、新要素追加後も「現行 bot の勝率 4 割」に予算定数を合わせると、人間プレイヤーには易化しすぎる恐れがあります。bot に新要素への最小限の対処を入れるか、勝率目標の意味を整理しておくと調整時に迷いません。

---

## 実装前に設計書へ反映すべき優先項目（第 1 回チェックリスト — 改訂版で対応済み）

- [x] `cron` のディレクトリ生成ルール（`/etc/cron.d` の保証、`every` の値、`mv` 時の挙動）と、V5 に `cron.threat` を含める定義の明文化
- [x] `vault` 鍵パズル時の `sudo_ticket` 枯渇対策（`vault` を鍵パズルから外し任意報酬に限定）
- [x] `G.pid` の固定レンジ分離と `archive.contains` の計画時確定（`exec` / `infected` / `size`）
- [x] シグナル種別と `resist` / `L` / `l` / `boss`（`sudo kill` 耐性含む）の完全なフック対応表
- [x] 1F 予算の離散化と 4F/5F の `forkbomb` 端数バイアスの見直し、および 5F 用 `fallbackPlan` の定義

---

# 第 2 回敵対的レビュー（改訂版 `generation-design.md` に対する追加指摘）

2026-12-07（改訂後レビュー）

第 1 回レビューの指摘事項は概ね解消されていますが、改訂後のパイプライン・データ形・数値モデルを [`index.html`](../index.html)・[`test/run.js`](../test/run.js) および数値シミュレーションと突き合わせると、**循環依存・スキーマ不整合によるクラッシュ／`STUCK`・ターン実行順による設計意図の破綻**が新たに確認されました。

---

## Critical（実装不能・クラッシュ・`STUCK`・検証破綻が確実に起きる）

### 17. `cron` の決定順序が循環依存している（`役割`・`地形` より前に決められない）
* **該当**: [`generation-design.md` L85](./generation-design.md#L85), [L119-L120](./generation-design.md#L119-L120), [L207](./generation-design.md#L207), [L239](./generation-design.md#L239), [L249-L256](./generation-design.md#L249-L256), [L422](./generation-design.md#L422)
* **問題**:
  1. **役割との逆転**: [L249](./generation-design.md#L249) で「`planFloor` は最初に cron 湧きの有無を決め、そのあと 6 段（1. 役割 → 2. 地形 …）を順に実行する」としていますが、`batch` 役割に **`cron 湧き確率 +0.2`**（[L239](./generation-design.md#L239)）があるため、段 1（役割）より前には有無を抽選できません。
  2. **地形との逆転**: [L85](./generation-design.md#L85) で `cron` 系列は「cron 湧きの有無・種・**湧き先（地形より先に決める）**」としていますが、段 2（地形）より前には部屋数も部屋 ID（`target: 3`）も確定しておらず、存在しない部屋 ID を引くか、`/`・`/root`・`vault` を誤って指定します。
  3. **4〜5 階での種の抽選方法**: 4〜5 階では `SPECIES` の `bug` の重みが `0`（[L136](./generation-design.md#L136)）になるため、`cron` の種（`bug か worm`、[L207](./generation-design.md#L207)）を等確率（1/2）で選ぶのか `SPECIES` 重みで選ぶのかが未定義です。
* **修正案**: 「1. 役割」→「cron の有無と種の決定（`cron` 系列）」→「2. 地形（必要なら `/etc/cron.d` 作成）」→「cron の湧き先 `target` を開いた通常部屋から決定（同じ `cron` 系列の続き）」に分割する。V8（[L422](./generation-design.md#L422)）にも「湧き先が開いた通常部屋（`/`・`/root`・`vault` 以外）であること」を追加する。

### 18. `plan.dirs` に `/` と 5 階の `/root` の定義がなく、ファイル配置・V7・5 階ボス戦が破綻する
* **該当**: [`generation-design.md` L106-L121](./generation-design.md#L106-L121), [L263-L273](./generation-design.md#L263-L273), [L331](./generation-design.md#L331), [L339](./generation-design.md#L339), [L421](./generation-design.md#L421) / [`index.html` L376-L388](../index.html#L376-L388), [`test/run.js` L54](../test/run.js#L54)
* **問題**:
  1. **ルート `/` の ID 不在**: `plan.dirs` の例（[L106](./generation-design.md#L106)）は `{ id: 0, path: '/var' }` から始まっており `/` が存在しません。すると 1 階の `/README` と 5 階の `/NOTE.txt`（[L273](./generation-design.md#L273), [L339](./generation-design.md#L339)）が `plan.files` で参照すべき `dir` ID を持てず、V7（[L421](./generation-design.md#L421)「すべてのパスに親が存在する」）も最上位ディレクトリで失敗します。
  2. **5 階 `/root` の生成段と部屋区分が未定義**: 「2. 地形」（[L263-L273](./generation-design.md#L263-L273)）に `/root` を作る手順がありません。もし `/root` を通常の `rooms`（`G.host.rooms`）に含めると、以下が連鎖的に壊れます。
     * 通常敵（修飾 `s` 付きを含む）や `cron` 湧き、`vault`、`oom_killer` が `/root`（`rootkit` と同室）に配置され得る。
     * 現行 bot（[`test/run.js` L54](../test/run.js#L54)）はボス戦前のアイテム回収として `G.host.rooms.find(r => !r.visited ...)` を巡回するため、`firewall` を張る前に `/root` に踏み込んでしまいます（現行 [`index.html` L376](../index.html#L376) は `/root` を `H.rooms` に入れていません）。
* **修正案**: `dirs` に `id: 0, path: '/', tags: ['root']`、5 階では `path: '/root', tags: ['boss']` を明示的に持たせ、通常敵・道具・`cron`・`vault` の抽選対象 `rooms`（および `G.host.rooms`）は `root` / `boss` / `vault` タグを除外した集合と定義する。

### 19. `validatePlan`（V1・V3・V5）と `fallbackPlan` が自己矛盾している
* **該当**: [`generation-design.md` L415-L436](./generation-design.md#L415-L436), [L444](./generation-design.md#L444)
* **問題**:
  1. **5 階で V1・V3 が常に不合格になる**: 5 階には鍵が存在しません（[L290](./generation-design.md#L290)）が、V1（鍵の部屋までの到達性）と V3（ログ内の `key for <次のホスト>` 検査）に「1〜4 階のみ」の条件がありません。逆に **5 階で `/root` に到達可能で `flag.txt` と `rootkit` が存在すること**を検査する項目が V1〜V8 にありません。
  2. **`fallbackPlan` 自体が 2〜5 階すべてで V5 に違反する**: [L436](./generation-design.md#L436) の最小構成は「敵は bug 3 体、修飾なし、cron なし、番人なし」ですが、`bug` 1 体の脅威値は全階で `1.32`（3 体合計 **`3.96`**）です。2〜5 階の V5 下限 `0.7 × B(n)`（`7.0 / 10.5 / 14.0 / 17.5`）を絶対に満たさず、万一退避が起きると V5 違反の計画（かつ 4〜5 階では本来重み 0 の `bug`）が生成されます。
* **修正案**: V1・V3 に「1〜4 階のみ」を明記し、5 階用には `/root` 到達性・`flag.txt`・`rootkit` の検査を設ける。`fallbackPlan` の敵は各階で `0.7 × B(n)` 以上 `B(n)` 以下を満たす固定構成（例：階に応じた `worm` / `daemon` の定数配置）にする。

### 20. `archive.contains` のプロパティ名変更（`t` → `kind`）が `CMDS.tar` と `test/run.js` を壊す
* **該当**: [`generation-design.md` L116-L118](./generation-design.md#L116-L118), [L478](./generation-design.md#L478) / [`index.html` L282-L285](../index.html#L282-L285), [L1018](../index.html#L1018) / [`test/run.js` L46](../test/run.js#L46)
* **問題**: 計画データ（[L117](./generation-design.md#L117)）では `contains: [{ kind: 'script', ... }]` とキー名を `kind` に変えていますが、現行の `CMDS.tar -tf`（[`index.html` L1018](../index.html#L1018)）と **bot の鍵探索（[`test/run.js` L46](../test/run.js#L46) `n.contains.some(c => c.t === 'key')`）** は VFS ノード上の `c.t` を直接参照しています。変更一覧（[L478](./generation-design.md#L478)）に bot 側の修正が含まれておらず、そのままでは `hide: 'archive'` の階で **`tar -tf` が `undefined.sh` を出し、bot が 100% `STUCK` します**。
* **修正案**: `contains` 内のスキーマを `kind` に統一するなら `CMDS.tar`・`spawnSpec`・`test/run.js` L46 の変更を明記する（または `buildFloor` / スキーマ側で互換を保つ）。

### 21. `seedcheck` が仕様どおりでは約 6 割のシードで完走できず、かつ `/home` 混入で必ず不一致になる
* **該当**: [`generation-design.md` L445](./generation-design.md#L445), [L493](./generation-design.md#L493) / [`index.html` L322-L323](../index.html#L322-L323)
* **問題**:
  1. **途中死亡で 5 階まで到達できない**: bot 勝率は 35〜45% のため、通常の bot 2 種を走らせると **約 6 割のシードでどちらか（または両方）が 2〜4 階で死亡**し、以降の階が構築されず「全階で一致」を検査できません。
  2. **`G.host.root` 配下の `/home/user` が混入する**: `genFloor`（[`index.html` L322-L323](../index.html#L322-L323)）は `G.home` を `G.host.root` の子（`/home/user`）に繋ぎ直します。戦い方の違う 2 つの bot は持ち越しアイテム（`G.home.children`）が異なるため、「構築直後の `G.host` のファイル一覧」をそのまま比較すると **2 階以降で必ず不一致**になります。
  3. **段階 1 での実施矛盾**: 段階 1（[L493](./generation-design.md#L493)）の完了条件に `seedcheck` がありますが、段階 1 ではまだ `planFloor`（段階 3）が存在しないため「計画の JSON」は比較できません。また段階 1 の時点で `G.pid` の範囲分離と階ごとの `usedPids` リセット（[L464](./generation-design.md#L464)）も同時に行わないと、1 階での `fork` / `oom_killer` 出現有無で 2 階の初期 PID がずれて `seedcheck` が失敗します。
* **修正案**: `seedcheck` 用の 2 つの bot は不死（または十分な HP 付与）で戦闘乱数 `RC` の消費量だけを変えて全 5 階を踏破させ、`G.host` 比較時は `/home` と `/proc` を除外する。段階 1 では `G.host` の比較＋`usedPids` 分離まで行い、`plan` JSON 比較は段階 3 で追加する。

---

## High（ゲームプレイ上のバグ・設計意図の破綻・未定義によるクラッシュ）

### 22. 修飾 `l`（マルチスレッド）の分裂体が「分裂したそのターン」に即 2 回連続攻撃してくる
* **該当**: [`generation-design.md` L183](./generation-design.md#L183) / [`index.html` L476](../index.html#L476), [L494-L499](../index.html#L494-L499), [L1157](../index.html#L1157)
* **問題**:
  * `l` の分裂体は「気づいた状態（`alerted: true`）で現れる」と定義されています。`forkbomb` の増殖は `enemyTurn()` 内で起きるため増えた個体は次ターンまで攻撃しませんが、**`l` の分裂はプレイヤーの `kill` / `bomb.sh` 実行中（`enemyTurn()` の直前）に起きます**。結果、直後に走る同ターンの `enemyTurn()` で `alerted === true` と判定され、**推奨対処である `killall` を 1 手も打つ前に分裂体 2 体から即座に確定で連続攻撃を受けます**。
  * **ドロップ判定の抜け**: 現行 `killProc`（[`index.html` L476](../index.html#L476)）は `xp > 0` ではなく `!noxp` で 20% の potion ドロップを抽選しています。`l` の分裂体（XP 0）や `cron` 湧き個体（[L210](./generation-design.md#L210)「XP 0、ドロップなし」）を `kill` で倒した際にドロップしないよう、`noDrop` フラグ（または `xp > 0` 条件）への変更が必要です。
  * **`forkbomb` との複合未定義**: `forkbomb` に修飾（`l`, `s`, `<` 等）が付いた場合、3 ターンごとの `fork` 複製体が修飾を引き継ぐか否かが未定義です（引き継ぐと `s` や `l` が増殖します）。
* **修正案**: 分裂体は生成されたターンの `enemyTurn` では行動しない（生成ターンフラグまたは `alerted: false` で出して同ターンの `enemyTurn` で気づかせる）ようにし、分裂体・`fork` 複製体ともに「修飾なし・XP 0・ドロップなし」と明記する。

### 23. `ROLES.backup` の「隠し方は archive を優先」が未定義で、1 階でクラッシュの危険がある
* **該当**: [`generation-design.md` L244](./generation-design.md#L244), [L277-L290](./generation-design.md#L277-L290)
* **問題**: `backup` 役割の重み補正に「隠し方は archive を優先」とだけ書かれていますが、鍵パズル抽選（段 3）には重みが定義されていません。もし実装者が `hide === 'archive'` で候補をフィルタすると、**1 階（目標 0 点）で `backup01` が選ばれたとき（全シードの 1/9）、`archive`（1 点）を含む 0 点の組が存在しないため候補が空になりクラッシュします**。
* **修正案**: 目標点を満たす候補のうち `hide === 'archive'` の組の抽選重みを `×2`（または `×3`）にする、と数値で定義する。

### 24. 鍵パズル `keeper` の候補除外ルールと段階 6 完了条件「全組み合わせ出現」の不整合
* **該当**: [`generation-design.md` L279-L290](./generation-design.md#L279-L290), [L498](./generation-design.md#L498)
* **問題**:
  1. `keeper`（2 点）は「隠し方は plain 扱い」（[L288](./generation-design.md#L288)）とありますが、候補列挙時に `hide !== 'plain'` を除外するかが明記されていません。除外しないと 4 階（目標 3 点）で `(syslog, hidden, keeper)`（0+1+2=3 点）や `(syslog, archive, keeper)` が当選し、`mission.hide` と実際のドロップ（plain）やログ文言が食い違います。
  2. 除外すると有効な組み合わせは全 14 通り（除外しなくても `otherlog + hidden/archive + keeper` の 4 点組は最大目標が 3 点のため **出現率 0%**）になるため、段階 6 の完了条件「`gen` で全組み合わせが出現」（[L498](./generation-design.md#L498)）は「有効な 14 通りすべてが出現」と定義しないと達成不能になります。

### 25. `plan` データ例自体が `otherlog` の仕様（V3）に違反しており、役割ログ・5 階必須ログが欠落している
* **該当**: [`generation-design.md` L104-L122](./generation-design.md#L104-L122), [L234-L245](./generation-design.md#L234-L245), [L343-L351](./generation-design.md#L343-L351) / [`index.html` L389](../index.html#L389)
* **問題**:
  1. [L104-L122](./generation-design.md#L104-L122) の `plan` データ例では `host.role: 'db'`, `mission.clue: 'otherlog'` なのに、`files` に `syslog` しかなく **`/var/log/mysql.log` が存在しません**（例自体が V3 違反）。
  2. `clue === 'syslog'` の階でも役割ログ（`mysql.log` 等）を雑音入りで常時生成するのか、`otherlog` のときだけ生成するのかが未定義です（`otherlog` 時のみ生成すると `ls /var/log` だけで判別可能になり、常時生成するなら役割ログの雑音行数・時刻ルールが必要です）。
  3. **5 階の必須ログの脱落**: 現行 [`index.html` L389](../index.html#L389) にある 5 階のヒント行 `audit[...]: WARNING: hidden process detected. ps is compromised, check /proc` が「6. 演出」（[L345-L351](./generation-design.md#L345-L351)）の必須行一覧から抜け落ちています。

### 26. `cron` ファイルの `cat`・同室内リネーム・次階への持ち越し（`mv /etc/cron.d/bug ~`）の未定義挙動
* **該当**: [`generation-design.md` L119-L120](./generation-design.md#L119-L120), [L204-L213](./generation-design.md#L204-L213), [L472](./generation-design.md#L472) / [`index.html` L564-L575](../index.html#L564-L575), [L964-L990](../index.html#L964-L990)
* **問題**:
  1. `plan.files` の `kind: 'cron'`（[L119](./generation-design.md#L119)）に `lines` がなく、変更一覧にも `readFile()`（[`index.html` L564](../index.html#L564)）の対応がないため、`cat /etc/cron.d/bug` が空出力になります。
  2. [L204](./generation-design.md#L204)「`/etc/cron.d/<種>` というファイルがある限り湧く」と [L472](./generation-design.md#L472)「`/etc/cron.d` の外へ動かしたら湧きを止め」が食い違っており、`mv /etc/cron.d/bug /etc/cron.d/bug.bak`（同室内リネーム）の扱いが曖昧です。
  3. `mv /etc/cron.d/bug ~` でホームに移すと**次のホストへ持ち越せます**。次階の `/etc/cron.d` に戻された際、前ホストの `target` 部屋参照で湧き処理が走らないよう、湧き判定はそのホスト固有の cron オブジェクト参照で行う必要があります。
  4. `cron` で敵が湧いた瞬間のイベントメッセージ（同室時／別室時）および初期 `alerted` 状態が未定義です。

---

## Medium（難易度モデル・UI・ヒント・既存挙動との不整合）

### 27. 修飾 `N` の行動条件「ホスト滞在ターンが偶数」をプレイヤーが UI で確認できない
* **該当**: [`generation-design.md` L180](./generation-design.md#L180) / [`index.html` L488](../index.html#L488), [L685-L692](../index.html#L685-L692), [L1265](../index.html#L1265)
* **問題**: ステータスバーと `status` コマンドが表示しているのはラン通算の `G.turns` であり、ホスト滞在ターン `H.turns` は隠しコマンド `uptime` でしか見えません。2 階以降では `G.turns` と `H.turns` の偶奇がずれるため、プレイヤーから偶奇の法則が壊れて見えます。また `forkbomb` に `N` が付いたとき、奇数ターンに `fork` カウンタ（`pr.t`）が進むかも未定義です。
* **修正案**: UI に見えている `G.turns` の偶奇を使うか、個体ごとの 2 ターン周期トグルにする。

### 28. 修飾 `s`（セッションリーダー）撃破時のスタンが `nostop`（`rootkit`）を貫通する
* **該当**: [`generation-design.md` L160](./generation-design.md#L160), [L184-L186](./generation-design.md#L184-L186)
* **問題**: 5 階で `hunt` を持つ `worm` に `s` が付いた場合、プレイヤーを追って `/root` に侵入し得ます。このとき `worm` を倒した際の `stun = max(現在値, 2)` に `!nostop` 条件がないため、`SIGSTOP` 無効のはずの `rootkit` が停止してしまいます。また `hunt` 移動で同室に `s` が 2 体揃った場合に ATK 補正が重複（+2）するか上限 +1 かも明記が必要です。

### 29. `nextHint` での `otherlog`・`cron` 案内がパズル性を壊すかデッドコードになる
* **該当**: [`generation-design.md` L473](./generation-design.md#L473) / [`index.html` L526-L556](../index.html#L526-L556)
* **問題**:
  1. `otherlog` の階で最初から `nextHint` が `grep -r key /var/log` を出すと、`syslog` の誘導行から別ログを辿る 1 点分のパズルが最初からスキップされます（`syslog` 未読時は従来どおり `syslog` を案内し、誘導行出力後に別ログまたは `grep -r` を案内すべきです）。
  2. `nextHint` は単一のヒントを優先度順に返しますが、1〜4 階には常に鍵目標、5 階には常に `rootkit` / `flag.txt` 目標が存在するため、**`cron` の `rm` 案内を出す条件が未定義**です（鍵より優先すると未発見の cron をネタバレして進行ヒントを塞ぎ、鍵より後に置くと一度も表示されないデッドコードになります）。

### 30. 乱数分離の漏れ（`motd`・戦闘中ドロップ・初期 `potion.sh`）と `SPECIES.info` の欠落
* **該当**: [`generation-design.md` L459-L471](./generation-design.md#L459-L471) / [`index.html` L438](../index.html#L438), [L476](../index.html#L476), [L589](../index.html#L589), [L1204](../index.html#L1204)
* **問題**:
  1. `motd()`（[`index.html` L438](../index.html#L438)）がログイン時刻・IP 生成で乱数を 4 回消費しています。UI は起動時に `game.intro()` → `motd()` を呼びますが、`test/run.js` の `bot` は `intro()` を呼ばないため、`motd()` を戦闘系列 `RC` に繋ぐと **UI プレイ時とテスト時で戦闘乱数が最初からずれます**（`motd` も計画の `flavor` 系列で確定させるべきです）。
  2. `makeScript` / `mkfile` から乱数を完全に除去する（[L465](./generation-design.md#L465)）と、起動時の初期アイテム `makeScript(G.home, 'potion', true)`（[L1204](../index.html#L1204)）や敵撃破時 20% ドロップの `makeScript(pr.dir, 'potion', true)`（[L476](../index.html#L476)）で `size` の決定手段がなくなります（固定サイズまたは `RC` を使うランタイム用ヘルパが必要）。
  3. `EN` を `SPECIES` に置き換える際（[L130-L142](./generation-design.md#L130-L142), [L461](./generation-design.md#L461)）、`/proc/<PID>/status` の末尾コメント（[`index.html` L589](../index.html#L589) `# ${pr.def.info}`）で使っている `info` 文字列が `SPECIES` 定義から抜けています。

### 31. 難易度モデルと報酬の数値的なズレ（実質難度の約 20% 低下・5 階ポーション二重保証・bot の `cd` 直行）
* **該当**: [`generation-design.md` L225](./generation-design.md#L225), [L335-L339](./generation-design.md#L335-L339), [L381-L387](./generation-design.md#L381-L387), [L481-L485](./generation-design.md#L481-L485)
* **問題**:
  1. **現行期待値の手計算に `keeper` が含まれていない**: [L385-L386](./generation-design.md#L385-L386) の現行期待値（3F=`14.5`, 4F=`21.6`）は通常敵のみの値で、1/3 の確率で追加される `keeper`（daemon: `+6.16` → 期待値 `+2.05`）が抜けています（実際は 3F=`16.59`, 4F=`23.64`）。さらに予算上限 `B(n)` で打ち切ると実際の生成平均は約 `0.85 × B(n)`（3F≈`13.1`, 4F≈`17.8`）に留まるため、初期値 `B(n) = 5n` では現行より **20〜25% 敵が弱体化**します。
  2. **5 階の回復二重保証**: [L336](./generation-design.md#L336)（手順 2）で回復保証 16（potion 2 個）を満たした後、[L339](./generation-design.md#L339)（手順 5）でさらに「最終階は現行どおり clean な potion 1 個を置く」とあるため、5 階だけ最低 24（potion 3 個）になります（手順 5 を手順 2 より先に行うべきです）。
  3. **`LOOT.archive` 内の重み落ち**: 現行 [`index.html` L289](../index.html#L289) のアーカイブ中身は `potion` だけ重み 2（6 要素中 2 つ）ですが、[L225](./generation-design.md#L225) では等確率の 5 択に読めます。
  4. **bot が 1〜4 階で `cron` を一切踏まない**: [`test/run.js` L45](../test/run.js#L45) の bot は `cd /a/b/c` で鍵部屋へ 1 ターンで直行し数ターンで `ssh` するため、間隔 8〜10 ターンの `cron` は 1〜4 階の bot テストでは一度も発火せず、[L483](./generation-design.md#L483) の「cron を見つけたら `rm` する」もほぼ実行されません。

---

## Low（細部の仕様整理・UX 改善）

* **死亡ログのシード表示とコマンドコピペ性**（[L477](./generation-design.md#L477) / [`index.html` L456](../index.html#L456)）: 現行の死亡ログは `同じダンジョンに再挑戦するなら reboot 12345` とコマンド形式で案内しています。機械的に `reboot 12345 (g2)` に変えると `(g2)` が引数に見えて紛らわしいため、`reboot 12345  # seed 12345 (g2)` のようにコマンドと版表示を分けるのが安全です。
* **`/etc/cron.d` 配下への不自然なサブディレクトリ生成**（[L268-L271](./generation-design.md#L268-L271)）: `/etc/cron.d` は深さ 2 のため、手順 5 で親に選ばれると `/etc/cron.d/www` や `/etc/cron.d/db` が作られます。`cron` タグの部屋は手順 5 の親候補から外すときれいになります。
* **`createGame.plan(seed, n)` の `violations` の意味**（[L444](./generation-design.md#L444), [L449](./generation-design.md#L449)）: 戻り値の `violations` が「作り直しで捨てた試行の違反履歴」だと、`gen` テストの合格条件「V1〜V8 の違反 0」と名前が衝突して誤判定しやすいため、`retryViolations` と最終計画の検査結果（常に空）を分けることを推奨します。
* **`ps` での停止中 `zombie` の STAT 表示優先順位**（[L470](./generation-design.md#L470) / [`index.html` L888](../index.html#L888)）: `zombie`（`stat: 'Z'`）に `kill -STOP` や `s` 撃破スタンが入った際、現行どおり `T` を優先して `T` / `Tl` と出す（`Z` に固定しない）ことを明記しておくと実装ブレを防げます。

---

## 実装前に設計書へ反映すべき優先項目（第 2 回チェックリスト）

- [ ] `cron` の決定順序を「1. 役割 → cron 有無・種 → 2. 地形 → cron 湧き先 `target`」に修正し、V8 に湧き先の部屋条件（通常部屋・非ロック）を追加
- [ ] `plan.dirs` に `/`（`root` タグ）と 5 階の `/root`（`boss` タグ）を追加し、`rooms`（敵・道具・`cron`・`vault`・bot 巡回対象）から除外
- [ ] V1・V3 を 1〜4 階限定にして 5 階用の検査（`/root`・`flag.txt`・`rootkit`）を追加し、`fallbackPlan` が V5（`0.7 × B(n)` 以上）を満たすよう修正
- [ ] `archive.contains` の `kind` / `t` を `CMDS.tar`・`spawnSpec`・`test/run.js` と統一し、`seedcheck` に「不死 bot での全 5 階踏破」と「`/home`・`/proc` 比較除外」を明記
- [ ] 修飾 `l` 分裂体の生成ターン即攻撃の防止・ドロップ無効化・`fork` 時の修飾非継承、および修飾 `s` スタンの `!nostop` 条件を明記
- [ ] `ROLES.backup` の `archive` 優先度（重み倍率）、`keeper` の `hide === 'plain'` 限定、役割ログの常時生成有無、5 階 `hidden process` ログ、`motd` の乱数系列を確定
