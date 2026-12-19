# v3.7.0 音高推定・メロディ生成・採点の検証報告

検証: 2026-10-30〜31 / Windows、Intel Core i9-13950HX、RAM 15.65 GiB、CPU推論。
比較元は配布済みv3.6.0。以下は自作合成音の小規模試験であり、実歌唱全般の品質保証ではない。
新しい学習・ファインチューニング、第三者楽曲の収集、録音の外部送信は行っていない。

## 既存構成と問題点

- Node.js 24のローカルHTTPサーバー、ブラウザーのES modules、Web Audio/AudioWorklet、任意のPython 3.12解析環境。既定npm依存はqrcode/yaml/yauzl/yazlのまま。
- `Player`が曲時計、キー/テンポ/映像/マイク補正と結果を所有。`microphone`がPCM、`engine`がYINと共通採点。終了後AIはPESTO子プロセス→同じ`evaluate`で追加採点する既存構造。
- メロディはDemucs→torchcrepe→音符化。従来の探索域65〜1100 Hzでは低音欠測/高音のオクターブ誤検出があった。長い中央値窓と遷移待ちで短い装飾音を落とす場合があった。
- 従来は詳細F0を保存せず、再生成で編集した旋律を置換していた。音程ミスがリズムにも影響する評価と、周期的なビブラートを安定性から区別しない問題も確認した。
- 字幕は既存cues/wordsの開始・終了秒、notesは開始・終了秒とMIDI音高。UserDataのlyrics.local / karaoke.okm / pitch.local / media.localに分離し、UIでは再結合する。この境界は変更していない。
- 通常結果、マイクごとの結果、AI追加評価、タイムラインUndo、既存遅延テスト・自動補正、キー/テンポ履歴を再利用する。新しいプレイヤー/録音時計/採点式の重複は作らない。

## 採用方式と判断

| 用途 | 今回の方式 | 理由・条件 |
| --- | --- | --- |
| リアルタイム | 既存YINの範囲・周期候補処理を改善 | モデル常駐不要。40〜4000 Hzを探索し、周期の整数倍を基準音への近さだけで別の声として選ばない |
| 標準メロディ生成 | torchcrepe 0.0.24 full → 波形周期性検証 → 音符化 | 既存任意環境を再利用。今回の5音試験ではPESTOより音符F1が良かった |
| 比較用メロディ生成 | PESTO 2.0.1 → 同じ波形検証/音符化 | AI採点で登録済みの信頼済みcheckpointを共用。高速・省RAMだったが、この試験の音符F1は標準に届かないため既定にしない |
| 終了後追加採点 | PESTO → 実波形検証 → 共通evaluate | 通常結果を先に保持。基準旋律に引き寄せず、実録音から音高を再推定 |
| ボーカル分離 | 既存Demucs 4.0.1 / htdemucsを維持 | 新しい重みを無検証で導入しない。リード優先のmid/side処理は完全なコーラス分離ではない |

波形検証は16 kHzの実PCM、中心付近128 ms窓で周期性を調べる。周期性>=.97かつモデル信頼度<.85またはモデル音高の周期不一致>.1の場合だけ独立候補を採用する。基準MIDIは渡さない。高信頼度でも波形と合わないモデル出力を検証する一方、整数倍周期が曖昧なときは無条件にオクターブを変更しない。非周期的な白色雑音の除外はスペクトル平坦度も使う。これらは確率の校正や声の意味認識ではない。

元のモデルF0/confidenceを補正結果と別に保持する。複数モデルの出力や信頼度を単純平均しない。新規ノートの`confidence`は「音符内の支持フレーム率」（supported-fraction-1）。モデル>=.75、検証波形>=.97、実RMS>=.003の支持を数え、`confidenceBySource`に元モデル平均と波形周期性を分けて残す。この値を歌唱力や正解確率として説明しない。

### 今回採用しなかった候補

| 候補 | 調査結果・見送り理由 |
| --- | --- |
| Basic Pitch 0.4.0 | 音符開始/終了候補の比較先として有用。公式依存定義でPython>=3.11向けTensorFlow<2.15.1が必要となり、現在の組込みPython 3.12へそのまま導入する互換性を確認できない。隔離した別環境/ONNX版の実測は未実施。精度が低いという判断ではない |
| UVR-MDX-NET / MDX23C | UVRのコードとモデル別の由来を調査。SINGROOMで同一素材による分離品質/時間/RAM/VRAM比較は未実施。コードのライセンスをすべての重みへ転記しない。外部で作ったボーカル音声は直接入力できる |
| BS-Roformer | MITコード実装を確認。特定checkpointの配布条件・CPU/GPU性能・主旋律/コーラス分離を今回検証していないため標準環境を増やさない |
| BS PolarFormer | MSSTのv1.0.20公開重み/モデル表を確認。公開された候補はvocals/other分離であり、リード/コーラス分離完了とは扱わない。個別重みの許諾・Windowsでの実測はUnknown / Needs confirmation |
| ONNX Runtime | ランタイムはMIT。今回固定したPESTO 2.0.1と同一条件の変換済み重み、出力等価性、速度を未検証。別バックエンドを推測で追加しない |
| リアルタイムPESTO常駐 | 終了後PESTOは動作確認済みだが、4マイク同時の常駐負荷/通信遅延は未測定。現在の軽量YINを維持 |

## メロディ生成の変更

- 分離後・ボーカルのみ・元音源の直接解析を選択可能。必要なら分離音声と元音源を別々に解析し、比較候補を手動で選べる。高いconfidenceの方を自動的に正解扱いしない。
- CREPE探索域40〜2000 Hz、8秒窓/前後200 ms、batch 128。生F0と丸めた音符は分離。中央値は約50 ms窓、音高遷移の持続判定は50 ms、抽出最小ノート長40 ms。高信頼度の短い装飾音は残す。
- 同音高に挟まれた60 ms以下の低信頼度オクターブ飛びだけを音符化時に抑制。元F0は書き換えない。無音/長い欠測/異なる音高への移行を一律で埋めない。
- notesにはestimatedPitch/confidence/phraseId/generatedBy/manualEditedを追加。既存part/chorus/kindを維持。
- 詳細F0をUserData/media/pitch-<hash>.jsonに保存。pitch.localのanalysisから参照し、モデル版/入力hash/処理設定/区間/品質/メモリー/時間も保存する。OKM共有形式には音高曲線を追加しない。
- 手動修正/取り込み旋律/削除した区間の保持が既定ON。OFFで再生成する場合は置換確認。区間再解析は外側を保持する。分離モードでは分離自体は全曲、F0解析のみ指定区間。
- キャッシュはモデル/重みhash/方式/区間/平滑化/検証版/信頼度定義を含む。再生中の軽量処理はキャッシュ目的でモデルを常駐させない。

## 共通採点の変更

音程判定はセント差を使い、Perfect 12.5 / Great 25 / Good 50 / OK 100を詳細設定で変更できる。得点は境界で大きく飛ばない区分線形。既存の5軸配点55/15/10/10/10を維持し、公開サービスの配点をコピーしていない。

音程とリズムを分離し、リズムは実測の発声/有声音開始を基準にする。80 msの静音releaseで短い子音を新たな発声と数えない。一定のタイミング差の中央値/ばらつきは診断値で、機器遅延と歌唱の遅れを自動で識別したとは表示しない。既存の手動遅延テストと自動補正を継続利用する。

安定性は3.5〜8 Hz、3周期以上、周期一致度>=.72の規則的変調を検出した場合に残差を使う。すべての揺れをビブラートとして免除しない。技法検出にはrawMidiを維持する。表現力の音量比は有効フレームの相対床を使い、全体ゲインだけで点数が変わらないようにした。ただしAGC/コンプレッサーによる波形変形までは復元できない。

休符・コーラス・間奏・scoring=falseは採点しない。基準confidence<.5も既定で除外し、修正済みmanualEditedだけは利用者確認済みとして使う。旧MIDI等のconfidenceなしノートは従来どおり。オクターブ許容設定と厳密評価は独立し、声域は補正前の実測値。

新規環境は採点OFF。既存利用者のON/OFFは変更しない。採点OFFでF0/AI録音/モデル起動は行わない。エコー・マイク出力を使う場合の音声取り込みは必要な機能として残す。

通常結果とAI追加結果に判定内訳、平均セント差、除外基準数、フレーズ別coverage/音程差、未評価区間を追加。無音や未評価を0点の成功結果として捏造しない。結果version=3と適用policyを保存し、過去結果は再計算しない。

## 客観評価: メロディ

自作5秒・5音、倍音と5 Hz/±.35半音変調、100 ms装飾音、MIDI 90の高音、MIDI 29の低音を含む。同一float32 PCMのSHA-256:
`746074ca1e54a7fa65ebb634ea8c7991d6d7cab25d19e532d48a4acf2719acec`。

一致条件はMIDI音高一致、開始/終了許容内、一対一対応。厳密条件は両端50 ms、緩和条件は開始100 ms/終了150 ms。Onset/Offset誤差は一致した音符のみの平均なので、欠測が多い方式の小さい誤差を優秀と誤読しない。

| 方式 | 出力音符数 | 厳密P/R/F1 | 緩和P/R/F1 | 緩和Onset/Offset平均誤差 |
| --- | ---: | --- | --- | --- |
| v3.6 CREPE | 3 | 1.00 / .60 / .75 | 1.00 / .60 / .75 | 10.0 / 6.7 ms |
| 探索拡張のみ・波形検証なし | 4 | .75 / .60 / .667 | .75 / .60 / .667 | 10.0 / 13.3 ms |
| v3.7 CREPE + 検証（標準） | 5 | .80 / .80 / .80 | 1.00 / 1.00 / 1.00 | 22.0 / 24.0 ms |
| v3.7 PESTO + 検証 | 6 | .667 / .80 / .727 | .667 / .80 / .727 | 10.0 / 20.0 ms |

10 ms刻みの正解有声音区間に対する「音符列の音高一致率(50 cents)」は旧40.98%、拡張のみ66.34%、標準96.34%、PESTO95.61%。この指標はモデル生F0のRPAとは別。音符列のオクターブ誤り率はこの試験では全方式0%で、旧方式の主な失敗は欠測。標準の低音の開始は70 ms遅れ/末尾60 ms短く、厳密条件では不一致。この時間境界の課題を隠してF1=1だけを強調しない。

失敗例: 探索範囲を広げるだけではF1が.75→.667に悪化。PESTOは一部低音を分割し、標準より出力数が多い。したがって「新しいモデルほど正確」と扱わない。

## 客観評価: リアルタイム音高・採点

48 kHz/4096 samples、各30窓、seed固定、計16条件。13種類の単一音/雑音混入/小音量音、白色雑音、無音、2声混合。RPA/RCAは50 cents以内（RCAはオクターブ不問）、欠測を不正解と数える。

| 条件 | 旧RPA | 新RPA | 新平均セント誤差 |
| --- | ---: | ---: | ---: |
| 45 / 55 Hz | 0 / 0 | 1 / 1 | .003 / .010 |
| 110 / 220 / 440 Hz | 1 / 1 / 1 | 1 / 1 / 1 | .016 / .123 / .427 |
| 1400 / 1800 / 2200 Hz | 0 / 0 / 0 | 1 / 1 / 1 | 3.78 / 7.91 / 16.14 |
| 2800 / 3500 / 4000 Hz | 0 / 0 / 0 | 1 / 1 / 1 | 5.54 / 3.37 / 31.01 |
| 雑音付き220 / 小音量440 Hz | 1 / 1 | 1 / 1 | .268 / .505 |
| 440 + 523.25 Hzの2声 | 0 | 0 | 140.17 |

単一音13条件の平均RPAは5/13→13/13、RCAは9/13→13/13。1/2オクターブ誤りは4/13→0/13。2声は別掲のまま改善未確認。有声判定Precisionは両方1、Recallは2声込み14条件で12/14→14/14。無音/白色雑音の偽有声音は両方0/60窓。ホワイトノイズだけの試験から環境雑音全般の除外性能は保証しない。

220 Hzの平均誤差は.105→.123 cents、雑音付き220 Hzは.264→.268にわずかに悪化。検出域拡張でCPUも増える。実声の裏声切替・息声・子音連続・強い残響・伴奏漏れは実録音コーパスの評価が必要。

同一100フレーム/4秒の採点試験:

| 歌唱例 | 旧 音程/安定性/リズム/総点 | 新 音程/安定性/リズム/総点 |
| --- | --- | --- |
| 正音・定時 | 100 / 100 / 100 / 90.00 | 100 / 100 / 100 / 90.00 |
| 半音上・定時 | 61.6 / 100 / 0 / 55.36 | 55 / 100 / 100 / 61.73 |
| 1オクターブ下・許容ON | 100 / 100 / 100 / 90.00 | 100 / 100 / 100 / 90.00 |
| 発声開始約300 ms遅れ | 100 / 100 / 61.6 / 82.63 | 同じ |
| 規則的ビブラート | 91.46 / 90.60 / 100 / 84.42 | 90.30 / 100 / 100 / 85.19 |
| 不規則な音程 | 76 / 73.61 / 100 / 70.52 | 73 / 73.61 / 100 / 68.87 |
| 無音 | valid=false | valid=false |

半音ミスの総点増は音程の甘さではなくリズムの二重減点の解消。厳密オクターブ評価、ゲイン変更、低信頼度基準除外、短い子音の扱いは回帰テストでも確認。意図的ビブラートかどうかを完全には識別できない。

## 負荷・遅延

| CPUメロディ試験（5秒） | 経過秒 / RTF | プロセスPeak RSS |
| --- | --- | --- |
| 旧CREPE | 31.67 / 6.33 | 2.15 GiB |
| 拡張のみCREPE | 17.48 / 3.50 | 1.69 GiB |
| 標準CREPE+検証 | 17.01 / 3.40 | 1.73 GiB |
| PESTO+検証 | 4.87 / .97 | .32 GiB |

同一ホストの各1回で、モデルimport/ロード/推論/検証を含み、分離/音声decode/Node/UI待ちを含まない。モデルやOSキャッシュの影響があり「何倍速い」と一般化しない。Peak RSSはOSのプロセス最大ワーキングセット、PyTorch allocatorやモデル容量とは別。

リアルタイムYINの480窓測定は旧中央値約.16 ms、新約.36 ms、p95約.6 ms。これは計算時間であり入力〜表示の物理的遅延ではない。4096窓は48 kHzで85.3 ms、既存3フレーム中央値・遷移保留の遅延も別にある。マイク別に実処理total/count/maxを診断へ記録。音声取得時刻、バッファ長、output/baseLatency、設定補正と処理時間を混ぜない。

180秒/4500観測/90音符を4マイク分まとめてevaluateした負荷試験は約43〜65 ms（5回、ウォーム後約44 ms）。ブラウザー/低速PCでの500 ms定期評価の余裕は別途確認が必要。AI結果のelapsedSeconds/RTFはv3.7からPython起動/import/検証込みの壁時計で、推論内時間inferenceSecondsとは区別する。

CPU2スレッド、GPUメモリー50%、1ジョブ/マイクずつ。GPUメモリー上限は使用率固定ではない。GPUなし/OOM時のCPU再試行は既存方式。NVIDIA実機の速度/VRAM/失敗復帰、分離の品質/分離時間/メモリーは今回未測定。

## 操作と保存

1. 音源を曲へ登録し、曲編集の「採点と歌唱区間」からメロディを生成。詳細設定の標準はtorchcrepe、分離あり、手動保持ON。外部で分離済みなら「ボーカルだけの音源」を選ぶ。
2. PESTOを使う場合はスタジオ設定のAI採点セットアップを導入し、採点ページで公式重みの出所/条件を確認して登録する。既存PESTO環境でもimageio-ffmpeg不足ならセットアップを再実行する。
3. 結果をプレビュー編集で確認。低信頼度は薄く表示し場所を通知。任意区間を開始/終了秒で再解析できる。生成原本MIDIと、手動修正を保持した編集結果は区別する。
4. スタジオ設定のマイク/採点の詳細でセント閾値、最低基準信頼度、オクターブ許容と遅延を確認。過去結果は変わらない。
5. AI追加解析は中止でき、通常結果を消さない。一時録音は終了/失敗/中止後に削除。電源断で残ったキャッシュは既存の設定から削除可能。F0 JSONは曲の生成元データとしてmediaに保持しキャッシュ削除では消さない。

## ライセンス・参考資料

本体GPL-3.0-only、派生した音源・歌詞・MIDI・詳細F0・利用者データは公式ZIPへ含めない。新しいモデルの学習や重み同梱はない。コードライセンスと学習データ/重みの条件は別で、未確認事項はMODEL-LICENSES.mdを維持する。

- [Utavie公開解説](https://utavie.app/guide/karaoke-saiten-shikumi)の5軸・セント境界と[credits](https://utavie.app/en/credits)を参考にした。非公開処理は調査/流用しない。PESTOのMITというcredits表記より、実際に導入する2.0.1 wheelのLGPL-3.0本文を優先。`legal/optional-pesto-pitch-2.0.1-LICENSE.md`に保持。
- [PESTO公式](https://github.com/SonyCSLParis/pesto)、[2.0.1](https://pypi.org/project/pesto-pitch/2.0.1/)。公式wheel SHA256 `2eb1e5ac1c2f78f7563f4800cccd73daf04d52717ff0d95ea30257a56f3f9d37`、今回使用checkpoint SHA256 `16c32e06ddd950e3e4866dfa3c7f8a87c4988f8adf43e57977b189f031f26f3e`。LGPLの条件はGPL本体への書き換えで消さない。個別重み/学習データ由来の包括許諾は未確認。
- [Basic Pitch依存定義](https://github.com/spotify/basic-pitch/blob/main/pyproject.toml)、[LICENSE](https://github.com/spotify/basic-pitch/blob/main/LICENSE): Apache-2.0。未導入/未同梱。
- [UVR](https://github.com/Anjok07/ultimatevocalremovergui#license): READMEのMIT/モデル別クレジットを確認。[BS-Roformerコード](https://github.com/lucidrains/BS-RoFormer/blob/main/LICENSE): MIT。[MSSTのPolarFormer重み公開](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.20)と[モデル表](https://github.com/ZFTurbo/Music-Source-Separation-Training/blob/main/docs/pretrained_models.md): 公開SDR等を本ソフトの実測へ転記しない。いずれも新規同梱なし。
- [ONNX Runtime LICENSE](https://github.com/microsoft/onnxruntime/blob/main/LICENSE): MIT、今回依存追加なし。
- torchcrepe/Demucs/PyTorch/NumPyは既存任意環境。追加したrequirements行は既存採用済みデコーダー`imageio-ffmpeg==0.6.0`をAI採点環境にも要求するもの。wrapperのBSD-2-ClauseとFFmpeg実ビルドの条件を混同しない。既存legal/DEPENDENCIES/MODEL-LICENSESに記録。

## 変更ファイルと役割

| ファイル | 主な役割 |
| --- | --- |
| public/engine.js / scoring-policy.js（新規） | 高低音域YIN、共通閾値/独立評価、規則的変調、区間診断 |
| public/microphone.js / player.js | フィルター域、実発声時刻/処理負荷記録、低信頼度除外、共通policy受け渡し |
| public/ai-scoring-model.js / ai-scoring-ui.js / ai-scoring.css | 録音再採点へのpolicy適用、中止・詳細レポート |
| public/scoring-report.js（新規） / results.js / performance-model.js | 通常/追加/マイク統合結果の根拠表示 |
| alignment/melody.py / f0_validation.py（新規） / analysis_metrics.py（新規） | F0解析・音符化・波形検証・実Peak RSS |
| alignment/worker.py / pesto_backend.py / ai_scoring_worker.py | 入力方式・区間・比較・F0保存/キャッシュ、登録モデル共用、追加採点の検証 |
| alignment-service.mjs / ai-scoring-service.mjs | 入力検査、ジョブ中止、実経過時間、録音掃除 |
| public/melody-reference.js（新規） / timeline.js / editor.js | 手動/削除区間の保持、再生成、低信頼度表示とF0取得 |
| public/karaoke-data.js / data-store.mjs / local-content.mjs | F0生成元参照のローカル保存・パス検証、共有OKMとの分離 |
| public/index.html / app.js / server.mjs | 解析詳細、判定設定、新規環境の採点OFF |
| setup-readiness.mjs / alignment/requirements-ai-scoring.txt | PESTO入力decode用の既存imageio-ffmpegを任意環境にも確認/導入 |
| public/locales/ja.json / en.json / introduction-model.js | 日英の操作文とv3.7案内 |
| tests/scoring-precision-and-capture.test.mjs / tests/ai-scoring-recording-and-jobs.test.mjs / tests/helpers/editor-vm.mjs / alignment/test_precision.py | 精度/除外/保持/取消/保存の回帰検証 |
| scripts/benchmark-scoring.mjs / benchmark-melody.py（新規） | 権利のある楽曲不要の再現可能な合成比較 |
| package.json / package-lock.json | v3.7.0と検証登録（npm実行依存の変更なし） |
| AGENTS.md / EDITOR-DESIGN.md / AI-SCORING-STATUS.md / MODEL-LICENSES.md / DEPENDENCIES.md / README.md / CHANGELOG.md / この文書 | 引継ぎ、モデル条件、使い方・測定条件 |

## 再現方法・確認範囲

ソースZIPから、任意の解析環境を導入したPCで実行する。ベンチマーク自身は音声やモデルをダウンロードしない。

```text
node scripts/benchmark-scoring.mjs
python scripts/benchmark-melody.py --output standard.json
python scripts/benchmark-melody.py --without-verification --output ablation.json
python scripts/benchmark-melody.py --engine legacy --baseline <v3.6-source>/alignment/melody.py --output legacy.json
python scripts/benchmark-melody.py --engine pesto --checkpoint <trusted.ckpt> --sha256 <verified-sha> --output pesto.json
npm test
python -m unittest discover -s alignment -p "test_*.py"
```

旧リアルタイム比較は第1引数にv3.6 engine.js、第2引数に出力JSONを指定。相対import先scoring-observations.jsも旧ソース内で解決する。モデル比較で同一PCM hashを確認する。

JS 360件、Python 31件を確認。別の隔離データで、実torchcrepe→検証F0→MIDI→APIキャッシュ→区間解析→編集/再生成保持→保存再読込を確認。実PESTO→CPU fallback→3マイク通常/外れ/無音→追加履歴→一時音声削除も確認。ブラウザー1440×1000、1280×720、390×844で編集/採点ページの表示・通常結果先行・追加結果を確認。

残る課題は、権利確認済み実歌唱コーパスによるノイズ/声質/コーラス/短音の評価、物理ループバック遅延測定、GPU実機性能、分離モデル比較、Basic Pitchの隔離環境/ONNX互換検証。実歌唱評価前に「商用カラオケ同等」「高精度モード」と断言しない。原曲連続F0と歌唱の表情の一致度も未評価。必要な素材・許諾がない測定はUnknown / Needs confirmationとして残す。
