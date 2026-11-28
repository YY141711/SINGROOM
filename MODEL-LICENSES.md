# オプションAI環境・モデル監査

## 2026-10-31 v3.7.0の確認

PESTOは同じ2.0.1/登録済みcheckpointをメロディ生成にも再利用。コード/重みの同梱追加なし。
requirements-ai-scoringに既存採用のimageio-ffmpeg==0.6.0を追加。wrapperとFFmpeg実バイナリの条件は別。
Basic Pitch（Apache-2.0）、UVR/BS-Roformer/ONNX Runtime（各コードMIT）、MSST PolarFormerの
公開候補を調査したが、新規モデル/ランタイムは採用していない。Windows互換性/重み条件/性能の
未確認箇所は[PRECISION-REPORT.md](PRECISION-REPORT.md)に明記。未導入候補のコードライセンスを
重み一式へ一般化しない。PESTOの上流LGPL-3.0と参照サービスのMIT表記の相違は下記のまま。

## 2026-10-30 PESTO追加

pesto-pitch2.0.1のPyPI wheelのMETADATA/同梱LICENSE.mdはLGPL-3.0。本体GPLを上流へ上書きしない。
[本文](legal/optional-pesto-pitch-2.0.1-LICENSE.md)。利用者の明示的セットアップで取得し、公式ZIPはコード/重みを含まない。
wheelにmir-1k/mir-1k_g7 checkpointがあり、READMEはMIR-1K学習済みと記述。個別重みや学習データ由来の
包括的な再配布許諾を確認済みとは扱わず、自動採用/再配布しない。導入後にも利用者が出所/条件を確認して登録する。
loaderはpickleを読むため無確認でロードせず、標準登録は検証済み2.0.1モデルSHA256に固定。
ハッシュ一致を由来・権利の保証の代替にしない。取得物と実測は[AI-SCORING-STATUS.md](AI-SCORING-STATUS.md)。
根拠: [PyPI2.0.1](https://pypi.org/project/pesto-pitch/2.0.1/)、[上流](https://github.com/SonyCSLParis/pesto)、
[loader](https://github.com/SonyCSLParis/pesto/blob/master/pesto/loader.py)。Windows CPU合成音を実測、NVIDIA実機は未測定。

監査日: 2026-10-11。公式のソースZIP/Windows ZIPにはPython環境、FFmpeg、辞書、モデル重みを含めません。下記は別途導入する処理の記録です。コードのライセンスだけで、重みや学習データの利用条件を確認済みとしません。

| 対象 | バージョン/識別子 | コード/辞書 | 重み・利用条件 | 配布 |
|---|---|---|---|---|
| SudachiPy | 0.7.0 | Apache-2.0 | 辞書は別行 | ユーザー導入 |
| SudachiDict-core | 20260723.1 | 上流SudachiDictはApache-2.0 | wheel内の辞書・NOTICEの保持が必要 | ユーザー導入 |
| stable-ts | 2.19.1 | MIT | Whisper重みは別行 | ユーザー導入 |
| openai-whisper | 導入環境20250625 | MIT | 該当タグREADMEがコードと重みをMITと明記。著作権/許諾を保持して再配布・改変・商用利用可。実際のモデル名/取得ハッシュは別記録 | ユーザー導入 |
| WhisperX | 3.8.6 | BSD-2-Clause（導入時の正確な依存も確認） | 強制アライメントは下記日本語CTC。話者分離・pyannoteのゲート付きモデルは使用しない | ユーザー導入 |
| CTC alignment | jonatasgrosman/wav2vec2-large-xlsr-53-japanese | WhisperX adapter | モデルカードApache-2.0、基盤facebook/XLSR53、Common Voice/CSS10/JSUTで学習。取得revision・NOTICEは導入者が記録 | ユーザー導入 |
| Demucs | 4.0.1 / htdemucs | MIT | **重みの明示的な再配布範囲・学習データ由来の条件は要確認**。コードのMITをそのまま重みへ転記しない | ユーザー導入 |
| torchcrepe | 0.0.24 / full,tiny | MIT | wheelに重みを含む。**重みの別条件・学習データは要確認** | ユーザー導入 |
| PyTorch / torchaudio | setup指定2.8.0+cpu/cu128 | BSD系（組込み依存は個別） | CUDA版のNVIDIAコンポーネントは別条件、同梱せず | ユーザー導入 |
| imageio-ffmpeg | 0.6.0 | Python wrapper BSD-2-Clause | wheel内FFmpegは別ライセンス。実バイナリのconfigurationと対応ソースを要確認 | ユーザー導入 |
| CPython / pip | setup指定3.12.10 / 26.2.1 | Python-2.0 / MIT・vendored個別 | バイナリ/組込みLICENSEは各インストール環境に保持 | ユーザー導入 |

Apache-2.0はGPLv3との互換性が説明されていますが、著作権表記・LICENSE・NOTICE等の条件は残ります（[ASF](https://www.apache.org/licenses/GPL-compatibility)）。モデルカードに表記があることは学習データの権利について包括的な保証を意味しません。

上流根拠: [Whisper該当タグREADME](https://github.com/openai/whisper/blob/v20250625/README.md)、[Whisper LICENSE](https://github.com/openai/whisper/blob/v20250625/LICENSE)、[Demucs LICENSE](https://github.com/facebookresearch/demucs/blob/main/LICENSE)、[Demucs README](https://github.com/facebookresearch/demucs/blob/main/README.md)、[torchcrepe LICENSE](https://github.com/maxrmorrison/torchcrepe/blob/master/LICENSE)、[torchcrepe由来説明](https://github.com/maxrmorrison/torchcrepe)、[SudachiDict LICENSE](https://github.com/WorksApplications/SudachiDict/blob/develop/LICENSE-2.0.txt)、[CTCモデルカード](https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-japanese)、[FFmpeg条件](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md)、[imageio-ffmpeg LICENSE](https://github.com/imageio/imageio-ffmpeg/blob/main/LICENSE)。

セットアップは利用者の明示操作時にソフトウェアを取得します。解析の初回には選択したモデルの重みを上流から取得する場合があります。楽曲・動画・歌詞をネットから取得する機能はありません。以後の処理はローカルです。辞書が無いときは手動読み、AI環境が無いときは手動同期・既存MIDI/UST採点を利用できます。

保守時は `pip freeze`、各dist-infoのLICENSE/NOTICE、モデル名・revision・ハッシュ、FFmpeg `-version` のビルド設定を採取してからバンドル可否を判断してください。optional化や別プロセスであること自体をライセンス問題の解決と見なしません。
