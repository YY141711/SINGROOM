# SINGROOM v2.17

- ローカル自動同期の新規ボーカル分離チェックを削除。字幕解析用音源か、MIDI生成・分離で作成したボーカルを明示選択できます。
- 計算稼働率の目安50%（10〜100）とGPUメモリ上限50%（10〜90）を追加。計算の合間に休止します。CPUは最大4スレッド。GPUメモリ不足はCPUで再試行。アンカー無しの曲全体CTCはCPUで照合し、GPUの長時間連続負荷を避けます。
- 全体と実行項目の進捗を分離。取得・モデル読込など割合が分からない処理は処理中表示。ふりがな候補生成を字幕・同期へ移動。
- 歌いだしYouTubeプレビューの操作UIを復元。
- ゲストのお気に入り登録をUIとサーバーの両方で禁止。ゲストページの声域・おすすめ・お気に入りを非表示。履歴は保持。
- しゃくり＝黄、こぶし＝青緑、ビブラート＝ピンク、フォール＝紫の独自マーク。
- 音量などのmix操作を順番に保存し、応答待ち中の数値上書きを防止。停止などはこの保存待ちに巻き込まれません。
- BGM素材ごとの音量を追加。待機動画も一覧・試聴・使用ON/OFF・素材音量を設定できます。設定保存で確定。使用OFFは素材ファイルを消しません。

負荷設定について

稼働率は計算と休止の時間比の目安で、タスクマネージャーのGPU使用率を固定する機能ではありません。瞬間的な計算・モデル読込は高負荷になり得ます。GPUメモリ上限はPyTorchの割当器に適用するもので、他プロセスやCUDA管理領域の総量を制限するものではありません。実GPUによる操作性の改善量は未測定です。
根拠：[PyTorchのメモリ制限](https://docs.pytorch.org/docs/main/generated/torch.cuda.memory.set_per_process_memory_fraction.html)、[CPUスレッド数](https://docs.pytorch.org/docs/stable/generated/torch.set_num_threads.html)。

変更したファイルと役割

- public/alignment-ui.js、editor.js、index.html：解析音声選択・負荷入力・二段進捗・ふりがな配置。
- alignment-service.mjs、alignment/worker.py：設定検証・進捗の中継・負荷制御・CPU退避。
- public/shared.js：歌いだしYouTubeの操作UI。
- public/users-ui.js、users-model.js、server.mjs：ゲスト制限と表示。
- public/technique-marks.js：技法ごとの色。
- public/app.js、player.js：リモコン数値の反映・操作順序・素材別の再生音量。
- public/bgm-ui.js、performance-model.js、assets-ui.js：BGM／待機素材の編集と保存。
- public/v217.css：追加項目の配置。既存AGENTS.mdの暗色・ピンク・角丸を維持。
- public/introduction-model.js、AGENTS.md：起動時案内と引き継ぎ規則。
- test-v217.mjs、alignment/test_resources.py、alignment/test_worker_backend.py：回帰検証。
- package.json、package-lock.json：バージョン・テスト登録。追加依存なし。

検証：JavaScript128件、Python22件成功。独立環境で編集UI、BGM音量保存、ゲスト表示、リモコン連続操作を確認。実曲・実GPUの同期精度や負荷低下の割合は保証しません。
