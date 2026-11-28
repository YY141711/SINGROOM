# v3.6.0 — AI採点の実装

- 任意導入のPESTOで歌唱録音を再解析し、通常結果にAI追加評価を表示します。音程・安定性・リズム・表現力を既存採点式で算出します。通常結果は置き換えません。
- 最大4マイクの実音声をローカルで一時録音。キー・テンポ・マイク遅延・シークを曲時計へ反映します。自然終了した10分以内の歌唱が対象です。
- 採点ページでモデル登録・CPU/GPU選択・準備状態を確認できます。モデルは初期OFF、信頼する配布元の確認後だけ登録します。スタジオ設定にAI採点のセットアップと削除を追加しました。
- 解析は1マイクずつ、CPUは2スレッド/8秒単位。GPUメモリーは50%まで、未対応/メモリー不足ならCPUを使います。通常再生を別プロセスの推論で待たせません。
- 追加結果・モデル識別・解析時間/RTFを履歴へ保存。解析失敗時も通常結果を保持し、一時音声は終了後に削除します。録音の外部送信はありません。

## 使用方法

1. 起動したPCの「スタジオ設定 → ローカル解析セットアップ」で「AI採点（PESTO）」を導入します。
2. 「採点 → AI採点」で「導入済みPESTOのモデルを登録」を押し、配布元・利用条件の説明を確認します。
3. 準備完了後「AI採点をオンにする」を押して歌います。CPUが標準です。GPUを使う場合はGPU環境を別途導入して装置を変更します。
4. 通常結果の後に追加解析が表示されます。画面を閉じた後に完了した分も歌唱履歴から見られます。

AIによる音高再推定と明示的な採点式の組み合わせです。人間の聴感による歌唱力や原曲再現度を学習した評価モデルではありません。
Windows上の実PESTOと合成音で、正音/外れ/無音、CPU fallback、履歴保持、録音削除を確認しています。
実歌唱全般の精度、NVIDIA実機のOOM復帰、環境ごとの性能は未検証です。

## 変更したファイルと役割

| ファイル | 役割 |
| --- | --- |
| public/ai-recording.js / player.js | マイク別PCMと曲時計の保存、自然終了後の解析開始 |
| ai-scoring-service.mjs / server.mjs | モデル登録、ローカル録音受付、直列ジョブ、追加履歴と一時ファイル削除 |
| alignment/ai_scoring_worker.py / pesto_backend.py | WAV検証、RMS測定、PESTO推論、CPU/GPU fallback |
| public/ai-scoring-model.js / ai-scoring.js | キー/テンポを反映した共通採点への変換 |
| public/scoring-page.js / ai-scoring-ui.js / ai-scoring.css / app.js / index.html | 選択ページ、進捗、結果・履歴への表示 |
| setup-ai-scoring.cmd / alignment/setup.mjs / requirements-ai-scoring.txt | 任意導入 |
| setup-readiness.mjs / system-service.mjs / alignment-service.mjs / public/setup-ui.js | 導入確認、削除、解析とセットアップの排他 |
| public/locales/ja.json / en.json / introduction-model.js | 日英表示、更新案内 |
| test-v360.mjs / alignment/test_ai_scoring.py | 録音・比較・ジョブ・失敗・履歴保持の検証 |
| package.json / package-lock.json | v3.6.0、検証登録 |
| AGENTS.md / AI-SCORING-STATUS.md / MODEL-LICENSES.md / DEPENDENCIES.md / README.md / legal/optional-pesto-pitch-2.0.1-LICENSE.md | 設計、使い方、モデルの条件と限界 |
