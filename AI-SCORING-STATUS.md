# 採点拡張の調査記録（2026-10-29）

## v3.7.0: 実波形の検証と共通採点の精度変更（2026-10-31）

以下のv3.6以前の同項目より優先。PESTOの生F0に参照MIDIを与えず、実波形の周期性で
検証する。model_midi/model_confidenceを別保持し、異なる方式の信頼度は平均しない。
同じ検証器をメロディ生成でも利用。PESTOのモデル/任意環境/登録は既存経路を共用する。
通常/AIでscoring-policyを共有し、低信頼度基準の除外、リズム独立評価、規則的変調の残差、
マイク別フレーズ診断を適用。通常結果は置換しない。履歴version3/policyを保持し過去値は不変。
終了後AIジョブを中止可能。子プロセス終了を待って一時録音を削除。完了/取消競合を検査する。
elapsedSeconds/RTFはPython起動/import/検証込みの壁時計へ変更。inferenceSecondsとは別。
初期採点OFF、採点OFF時は録音/F0解析なし。マイク出力/エコーの音声取得は別の目的。
AI環境のrequirementsへ既存imageio-ffmpeg==0.6.0を追加し、PESTOでのファイル入力に利用する。
PESTO自体のversion/weight SHA/ライセンスはv3.6と同じ。新しいモデルは配布しない。

CPUの実PESTO→共通採点→履歴→一時音声削除、実CREPEメロディ生成→保存→編集保持を確認。
PESTOは合成5音の音符F1=.727で、CREPE+検証の.80（両端50ms条件）より低いので
メロディ生成の標準を置換しない。実歌唱/GPU/分離品質は未測定。
詳しい失敗例、性能、モデル比較、変更一覧は[PRECISION-REPORT.md](PRECISION-REPORT.md)。

## v3.6.0: 録音から追加結果まで接続（以下の旧保留記録より優先）

初期OFF。通常結果を先に表示し、実際のマイクPCMをPESTOで再推論した追加結果を表示・
history[].aiResultsへ保存。history[].resultsや推薦/ランキングをAI値で置換しません。
自然終了だけを対象とし、途中停止では録音を破棄。最大10分・4マイク。
原曲再現度は原曲の連続音高が未提供なので未測定です。0点を捏造しません。

### 導入・モデル

setup-ai-scoring.cmd / requirements-ai-scoring.txtでpesto-pitch==2.0.1を任意導入。
採点ページで出所・利用条件を確認してからモデルを登録します。標準ボタンは公式wheel内
mir-1k_g7.ckptをSHA照合してUserData/models/ai-scoringへコピー。別のcheckpointも明示確認後に
登録でき、登録時のSHAを毎推論前に検証。pickle形式なのでハッシュと安全な由来を同一視しません。
ZIPはPESTOコード/重みを含みません。条件の詳細はMODEL-LICENSES.md。

- 公式PyPI pesto_pitch-2.0.1-py3-none-any.whl: 627,938 bytes
- wheel SHA256: 2eb1e5ac1c2f78f7563f4800cccd73daf04d52717ff0d95ea30257a56f3f9d37
- mir-1k_g7.ckpt SHA256: 16c32e06ddd950e3e4866dfa3c7f8a87c4988f8adf43e57977b189f031f26f3e
- wheelのLGPL-3.0本文: legal/optional-pesto-pitch-2.0.1-LICENSE.md

### 時刻・負荷・保存

ai-recordingは既存workletのフィルター後PCMを16kHz/16bitの曲時計へ配置。
重なる窓は連結せず上書き、pause中は記録せずseekで未来を破棄。segmentsのtempo/keyを使い、
ai-scoring-modelで再サンプリングによるF0変化を戻しキーを基準ノートへ反映。
手動/自動遅延は既存captureSongTimeを共用。AI OFFはバッファ確保/モデルimportなし。
実RMSで無音を除き、モデル音量をRMSとして使わない。休符/コーラス/間奏は採点対象外。

Python子プロセスで8秒窓/前後200msコンテキスト、CPU2スレッド、マイクを直列解析。
GPUメモリー50%（使用率制限ではない）、未対応/torch CUDA OOM時CPU再試行。
進捗は解析済み区間、モデル読み込みは不定進捗。30分でタイムアウト。
解析時間/RTFはモデルロード以降で、Python起動/import/転送/待ち時間を含まない。
UserData/cache/jobs/ai-UUIDの音声/request/resultを終了/失敗後削除、集計だけ履歴へ。
突然の電源断では一時ファイルが残り得る。設定のキャッシュ削除対象、active jobはPIDで保護。

### 検証・限界

隔離work環境の実PESTO2.0.1/Windows CPUで合成440Hz10秒を解析し、中央音高69.0/confidence1.0、
推論約0.74秒（RTF約0.074）。実worker→サービス→履歴で約6秒の合成音3マイク分を確認し、
440Hzは音程約99.97、523.25Hzは0、無音はvalid=false。CUDA非対応時CPUへ戻り、通常結果不変・
追加履歴3件・一時音声削除を確認。計測はこの環境の合成音だけで、モデル信頼度は歌唱力の確率ではない。
実歌唱品質比較、息声/ラップ等、NVIDIA実機/OOM、学習データ由来の包括的な権利はUnknown / Needs confirmation。
test-v360.mjs / alignment/test_ai_scoring.py / test_pesto_backend.pyを参照。
モデル固有コード=pesto_backend、WAV/RMS=ai_scoring_worker、共通採点=engine.evaluate。別採点式を重複実装しない。

## 2026-10-30: 参照サイト調査とPESTOアダプター

Utavie英語版credits（https://utavie.app/en/credits）にPESTO、Basic Pitch、YIN等の表記を確認。
ただし同サイトのPESTO=MIT表記と、現在の公式LGPL-3.0表記が異なるため、上流の条件を優先する。
https://github.com/SonyCSLParis/pesto / LICENSE.md / pesto/loader.py / pesto/core.py を確認。
PyPI pesto-pitch 2.0.1の公開も確認（https://pypi.org/project/pesto-pitch/2.0.1/）。
utau.link/karaokeはこの取得方法では本文を取得できず、依存ライセンスの根拠として扱っていない。

alignment/pesto_backend.pyは独自の接続コード。PESTOコードや重みを同梱せず、既定のセットアップにも追加しない。
開発用の任意依存はrequirements-ai-scoring.txt。上流のload_modelがpickle形式を読み込むため、
信頼できる出所を別途確認したローカルcheckpointとそのSHA-256の明示指定を要求する。
ハッシュの一致だけで安全な出所や権利を保証するとは扱わない。
無効時にはimportしない。CPU/CUDA切替とCUDA OOM時のCPU再試行、実行時RTFの測定処理を用意。
音高/信頼度の正規化とチェックポイント拒否の合成テストは実施。実モデルによる推論、性能、
Windows依存導入、録音→UI追加結果の一連の接続は未検証/未実装であり、利用者向けAIボタンは保留する。
モデル重みの個別条件・由来、再配布、実音声の精度検証は残る確認事項。

状態: v3.2.0でpublic/ai-scoring.jsの非同期追加評価の境界を実装。
AI OFFで推論を呼ばず、失敗時に通常結果を保持する回帰テストあり。
採点選択ページのAIボタンはaria-disabledで有効化保留。
実録音・モデルアダプター・結果追加表示・ベンチマークは未実装。
利用者の決定: 通常結果を先に表示し、完了後のAI解析を追加する。

## 現行処理

- public/microphone.js: AudioWorkletから入力、フィルター、PitchTracker、マイク別frames。
- public/player.js: 単一の再生時計、キー/遅延補正、マイク別観測、500msごとのevaluate、結果表示。
- public/engine.js: CPUの音高推定とevaluate。休符/コーラス/間奏の除外、オクターブ補正、技法を既に実装。
- alignment/melody.py: torchcrepeで旋律生成、短い欠測修復、中央値と持続遷移で揺れを音符から分離。
- alignment-service.mjs: ローカル音源検証、Python子プロセス、進捗、ジョブ。録音の後解析を受けるAPIではない。
- data-store.mjs: UserData保存。pitch.local/OKMと利用者のメディアを分離。

## 追加する境界

AI OFF時は録音・モデル読込を行わない。ON時だけマイク別の音声を、歌唱時計と
シーク/テンポ/キーの区間情報付きでローカルに記録する必要がある。
既存framesは推定結果であり、音声として再解析できない。framesの再計算をAI採点と呼ばない。
後解析は子プロセスで実施し、通常結果と別の結果IDへ保存する。曲が次へ進んでも通常結果を破棄しない。
失敗時も通常結果・履歴を維持。解析進捗の不明な段階で架空の百分率を出さない。
通常/AIとも同一の基準ノートと採点式を使い、原曲表現再現度は独立値とする。

## モデル調査

- torchcrepe: 既存環境を再利用する候補。上流READMEはtiny/fullの重みをCREPEから変換したと説明。
  CPU/CUDA指定に対応、無音で誤検出するためenergy gate必須。コードはMIT。
- Basic Pitch: 上流はApache-2.0。音声からMIDIへの変換向けで、歌唱技法の上手さの評価モデルではない。
- RMVPE: 音楽中の歌声音高推定向け。ただしコミュニティ配布の重み表記だけを上流の許諾とみなさない。

重み/学習データの条件、正確な取得物とhash、モデルサイズ、導入時の追加容量は未確定。
MODEL-LICENSES.mdの未確認事項を解消するまで、自動ダウンロード・標準モデル同梱は追加しない。
これはユーザーへの一般的な警告ではなく、今回の添付指示の「条件不明のモデルを採用しない」に対応する実装上の保留。

上流: https://github.com/maxrmorrison/torchcrepe （READMEとLICENSE）
https://github.com/marl/crepe/blob/master/LICENSE
https://github.com/spotify/basic-pitch
https://arxiv.org/abs/2306.15412

## 未検証

モデル実測RTF、最大遅延、メモリ/CPU/GPU使用率、CPU fallback時の所要時間、
録音のpause/seek/tempo整合性、実歌唱での評価品質は未測定。
10秒ベンチマークはモデル導入/利用条件確認後の任意操作とする。
