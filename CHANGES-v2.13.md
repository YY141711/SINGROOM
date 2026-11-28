# SINGROOM v2.13.0 の変更点

## 使い方
新規導入・更新の両方に `SINGROOM-v2.13.zip` を使います。新規の場合は展開してstart.cmd、更新の場合は設定のアップデートからZIPを選びます。既存の曲・素材・ユーザー・履歴・解析環境は保持します。

初回導入にはスキップ可能な案内、更新後には今回の変更点を表示します。設定の「使い方」からどちらも再表示できます。

## 今回の改善
- 検索キーボードに小さいかなを追加。濁点・半濁点・伸ばし棒の配置、操作キーの幅、おすすめ欄を調整。
- 検索・一覧・編集設定を画面高に合わせてページ化。画面外の項目は前/次ページから操作できます。
- 曲ページのキー・ガイド・予約配置を整理し、別バージョン登録を曲編集の隣へ移動。
- タイムラインの数値変更は自動反映。Undo/Redo、Spaceの再生、矢印で選択項目の移動に対応。BPM補正はボタンから開く形式。プレビューは右上、音声操作はタイムライン下。
- タップ同期ではYouTube操作を表示。演奏画面のホバー禁止設定はそのまま維持。
- 開始と終了が同じ字幕は次の異なる開始時刻まで延長。最後の行だけ5秒を暫定設定。
- ボーカルMIDI生成の短い認識抜けと震えによる細切れを抑制。無音の休符と持続する音程変更は保持。
- ボーカロイド設定のAuto同期は、導入済みWhisperXとも比較。明示的WhisperXでは行・単語ともCTC同期を使用。
- 設定に曲中のマイク遅延自動調整を追加。既定OFF。手動値を基準に曲中のみ少しずつ調整し、曖昧な区間では保持。機器遅延と歌唱の遅れは完全には区別できません。
- セットアップの確認で環境・モデルの概算容量を表示。実際の容量は環境に依存します。

UST/MIDI・音源・動画は**曲を保存した時点**でmediaにコピーされます。字幕は曲データに保存。保存完了後は元ファイルの移動・削除が可能です。単にファイルを選択しただけの段階では保存は完了していません。既存曲が古い外部パスを参照する場合は再取り込みしてください。

## 変更ファイルと役割
| ファイル | 役割 |
| --- | --- |
| public/index.html、v213.css | 編集・検索・曲ページ・設定の配置 |
| public/app.js、search-keyboard-model.js | キーボードと設定、起動案内の呼び出し |
| public/viewport-ui.js、form-pages.js | 一覧とフォームの画面サイズ対応・ページ化 |
| public/timeline.js | 即時更新、ショートカット、BPMボタン |
| public/model.js、shared.js | 0長字幕の補正、タップ同期のYouTube操作 |
| public/song-page.js、users-ui.js、editor.js | 曲ページ・ユーザー情報・保存完了表示 |
| public/auto-latency.js、player.js | マイクごとの曲中遅延推定と適用 |
| public/introduction-model.js、introduction-ui.js、server.mjs | 新規案内・更新通知と既読の保存 |
| alignment/melody.py、worker.py、schema.py | MIDI平滑化・CTC比較・キャッシュバージョン |
| alignment/setup.mjs、system-service.mjs、setup-whisperx.cmd、public/setup-ui.js | 解析導入と概算容量 |
| package.json、test-v213.mjs、test-v211.mjs、test-v27.mjs、alignment/test_melody.py、test_worker_backend.py | バージョン・回帰検証 |
| AGENTS.md、ALIGNMENT-MODELS.md | 引き継ぎルールと歌唱モデル調査 |

実曲のボーカロイド・実GPUでの精度は未検証です。SOFAの日本語歌唱モデルは調査候補で、今回の配布には同梱していません。タイムラインの時間・レーンを移動する内部スクロールは編集用に保持しています。
