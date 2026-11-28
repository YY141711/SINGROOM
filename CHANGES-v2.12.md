# SINGROOM v2.12

## 導入・更新・旧環境からの移行

- 配布ZIPを新規導入・更新で共用。直下はstart.cmd、README.md、appフォルダ。本体・保存データはapp内。
- 設定→アップデートからZIPの検査、内容確認、更新・自動再接続。起動PC限定。演奏・予約・解析・セットアップ・転送中は更新不可。
- ZIPのパス、重複、リンク、展開上限、CRC、ファイル一覧・SHA-256、バージョンを検査。ハッシュは破損検出であり発行元の電子署名ではない。
- 曲、素材、ユーザー、履歴、設定、導入済みPython・モデル・キャッシュは更新対象外。更新前のプログラムをバックアップし、置換失敗時は復元。
- SINGROOM-Migration-v2.12.zipを別ソフトとして提供。旧SINGROOMフォルダのZIP＋新配布ZIPから別フォルダに新環境を作成。元ZIPは変更しない。

## 前回からの編集・表示変更

- 間奏前は間奏後の歌詞を先読みしない。前の歌詞が終わると中央に間奏を表示し、終了直前（最大1秒前）に次の歌詞を表示。
- 曲ページの予約3ボタンを右側に縦並び。左側にキーの数直線、ガイドのオフ／小／大、プレビュー。
- 検索の幅とキーボードの高さを広げ、右側のおすすめを縦並びに。50音キーボードの一字消す・消去・英数／かな・濁点・半濁点・検索の位置を整理。英字は大文字、空白キー削除。
- リモコンの数値と＋／−を統一し、送り戻し・再生／一時停止・停止／次予約・歌いなおし／歌詞ボタンを整理。
- 曲の長さは自動取得が標準。「長さを手動で固定」で指定値を保持。
- 字幕タイムラインの単体選択、入力即時反映、字幕直下の伸縮、歌詞追加サブメニュー、改行チェック項目、パート色と複数選択への一括割当、上下の重なり編集。
- USTのbr・breath等の単独記号を読み込み時に除外。連続音の「aが」「a が」等と休符の長さは保持。

詳しい検証と制限はUPDATE.mdとAGENTS.mdを参照してください。


## 主な変更ファイルと役割

| ファイル | 役割 |
| --- | --- |
| update-package.mjs | 共通ZIP検査、安全な展開、本体更新・復元、旧データ移行 |
| update-service.mjs / update-worker.mjs | 更新API、別プロセスでの置換・再起動 |
| migrate-cli.mjs | 別配布ツールから実行する旧環境ZIP移行 |
| public/update-ui.js / index.html | 設定内の更新操作・確認・進捗 |
| server.mjs / room-service.mjs / system-service.mjs | 更新ルート、演奏・導入中の保護、バージョンAPI |
| public/shared.js / launch.ps1 | 全画面の版変更検出、サーバー準備を待って起動 |
| test-update.mjs | データ保護・ZIP検査・復元・移行・重複実行の回帰検証 |
| README.md / UPDATE.md / AGENTS.md | 導入手順、更新・移行と開発境界 |
| public/caption-parts.js / rolling-lyrics.js / timeline.js | 間奏の先読み制御、字幕パート・重なり編集 |
| public/search-keyboard-model.js / app.js / v211.css | 検索配列・高さ・配置と既存UIの調整 |
| public/song-page.js / room-model.js / player.js / editor.js | 予約ガイド音量、曲ページ、手動長さと自動取得 |
| public/engine.js / test-v211.mjs | UST記号除外と連続音・時刻維持 |
| krk.mjs / alignment-service.mjs | 新しい字幕属性・手動長さの保持 |
| package.json / package-lock.json | 版番号・テスト対象の更新（依存追加なし） |

検証：JS108件、Python11件、移行ツールの実CLIと共通ZIPによる自動更新・両画面の再接続。Windows移行フォームは構文検査。GPU・実マイク・外部サービス全条件の実機動作を保証するものではありません。
