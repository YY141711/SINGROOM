# SINGROOM v2.16

設定の「待機・採点結果BGM」で、待機画面と採点結果画面の音源を個別に変更・解除できます。待機用は複数登録でき、登録順に繰り返します。保存した音源名と試聴操作を表示します。解除は設定から外す操作で、素材ファイルを物理削除しません。更新は既存のdata/mediaを保持します。

メイン画面の「音声を有効化」ボタンを削除しました。ブラウザーが自動再生を制限した場合は主画面を一度クリックしてください。待機動画に音声がある場合は動画を優先します。

その他の今回の変更：入力を検知済みのマイクは曲末まで有効、フォール判定と独自技法マーク、音程差の明るさ段階、結果の個別／全体選択、声域ピアノ、お気に入り、ガイドのオフ／小／大、紹介プレロール、映像終了時の非表示、リモコンの映像／採点オフセット、MIDIパート指定、タイムライン終了確認。

変更したファイルと役割

- public/bgm-ui.js：独立BGM設定・アップロード・保存済み音源の表示。
- public/performance-model.js：BGM旧設定互換、採点色、紹介判定、集約結果、採点補正。
- public/index.html、app.js、sections.js、v216.css：設定と操作UI、BGM保存、音声ボタン撤去。
- public/player.js：BGM再生、予約、紹介、結果、リモコン通知とオフセット。
- public/engine.js、mic-latency-model.js、timeline-model.js、technique-marks.js：マイク活動、採点・技法と描画。
- public/results.js：レーダー軸、声域ピアノ、技法表示。
- public/users-ui.js、viewport-ui.js、server.mjs：お気に入りとプロフィール保存。
- public/song-page.js、room-model.js：ガイドの既定値と予約設定。
- public/timeline.js、menu-ui.js、krk.mjs：MIDIパート、終了確認、共有時のパート検証。
- public/introduction-model.js、AGENTS.md：今回の案内と引き継ぎルール。
- test-v216.mjs、test-v215.mjs、test-youtube-key.mjs、test-update.mjs：回帰検証。
- package.json、package-lock.json：2.16.0とテスト登録。追加依存なし。

検証：JavaScriptテスト125件成功。独立した検証環境でBGM変更→保存→再表示とメインの音声ボタン撤去を確認。実際の歌唱・機器による採点品質は未検証です。更新前に既に消失した音声ファイルを復元する機能ではありません。
