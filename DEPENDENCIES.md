# Dependency audit

v3.7.0: npm依存は不変。既存pesto-pitch==2.0.1をメロディ解析にも再利用する。
requirements-ai-scoringへ既存採用済みimageio-ffmpeg==0.6.0を追加。wrapperはBSD-2-Clause、
含まれるFFmpeg実バイナリの条件は別。任意Python環境・重みは公式ZIPへ入れない。
Basic Pitch/UVR/BS-Roformer/PolarFormer/ONNXの比較と未採用理由はPRECISION-REPORT.md参照。

v3.6.0の任意追加: pesto-pitch==2.0.1（LGPL-3.0）、録音歌声の音高再推定用。
公式ZIPへライブラリ/モデルを同梱しない。[ライセンス](legal/optional-pesto-pitch-2.0.1-LICENSE.md)と
[モデル条件](MODEL-LICENSES.md)を保持し、登録済みモデルだけをローカルで使用する。

監査日2026-10-11。npmはlockfileの正確な版と実際のLICENSE全文を採取しました。以下の「互換」は条件と著作権表記を保持してGPLv3本体と配布できるライセンス種別を意味し、あらゆる出所・特許・利用の保証ではありません。Unknown/Customは人による確認対象です。

| Dependency | Version | License | GPL-3.0 compatible | Bundled | Notes |
|---|---|---|---|---|---|
| ansi-regex | 5.0.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| ansi-styles | 4.3.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| buffer-crc32 | 1.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| camelcase | 5.3.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| cliui | 6.0.0 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| color-convert | 2.0.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| color-name | 1.1.4 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| decamelize | 1.2.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| dijkstrajs | 1.0.3 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| emoji-regex | 8.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| find-up | 4.1.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| get-caller-file | 2.0.5 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| is-fullwidth-code-point | 3.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| locate-path | 5.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| p-limit | 2.3.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| p-locate | 4.1.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| p-try | 2.2.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| path-exists | 4.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| pend | 1.2.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| pngjs | 5.0.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| qrcode | 1.5.4 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| require-directory | 2.1.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| require-main-filename | 2.0.0 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| set-blocking | 2.0.0 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| string-width | 4.2.3 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| strip-ansi | 6.0.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| which-module | 2.0.1 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| wrap-ansi | 6.2.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| y18n | 4.0.3 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| yaml | 2.9.1 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| yargs | 15.4.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| yargs-parser | 18.1.3 | ISC | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| yauzl | 3.4.0 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| yazl | 3.3.1 | MIT | Yes / 表記保持 | Windowsのみ | THIRD_PARTY_NOTICES.md参照 |
| Node.js | 24.19.0 | MIT + 組込み個別 | 集約LICENSE保持。詳細の内訳はその本文参照 | Windowsのみ | 公式実行ファイルハッシュ一致 |

## インストール済みPython全依存（公式ZIP非同梱）

今回のローカル環境のMETADATA、License-File、Classifier、Project-URLを採取した一覧です。License列は上流のメタデータ表示で、Unknownを推測で解消していません。native DLL・FFmpeg・モデルはメタデータのライセンスだけで判定しません。セットアップが今後解決する間接依存は変わり得ます。

| Dependency | Version | Observed license / classifier | GPL-3.0 compatible | Bundled | Notes |
|---|---|---|---|---|---|
| annotated-types | 0.8.0 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| antlr4-python3-runtime | 4.9.3 | BSD  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| certifi | 2026.7.22 | MPL-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| cffi | 2.1.1 | MIT-0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| charset-normalizer | 3.5.2 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| cloudpickle | 3.1.2 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| colorama | 0.4.6 | Unknown BSD License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| decorator | 5.3.1 | BSD-2-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| demucs | 4.0.1 | MIT License  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| dora_search | 0.1.13 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| einops | 0.8.2 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| filelock | 3.32.3 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| fsspec | 2026.7.0 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| idna | 3.20 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| imageio-ffmpeg | 0.6.0 | BSD-2-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| Jinja2 | 3.1.6 | Unknown BSD License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| joblib | 1.6.0 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| julius | 0.2.8 | MIT License  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| lameenc | 1.8.4 | LGPL-3.0-or-later  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| lazy-loader | 0.6 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| librosa | 1.0.0 | ISC  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| llvmlite | 0.50.0 | BSD-2-Clause AND Apache-2.0 WITH LLVM-exception  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| MarkupSafe | 3.0.3 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| more-itertools | 11.1.0 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| mpmath | 1.3.0 | BSD  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| msgpack | 1.2.3 | Apache-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| narwhals | 2.26.0 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| networkx | 3.6.1 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| numba | 0.68.0 | BSD  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| numpy | 2.5.3 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| omegaconf | 2.3.1 | Unknown BSD License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| openai-whisper | 20250625 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| openunmix | 1.3.0 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| packaging | 26.3 | Apache-2.0 OR BSD-2-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pip | 26.2.1 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| platformdirs | 4.12.4 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pooch | 1.9.0 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pycparser | 3.0 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pydantic | 2.13.5 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pydantic_core | 2.46.5 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| pyopenjtalk-plus | 0.4.1.post9 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| PyYAML | 6.0.3 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| regex | 2026.9.29 | Apache-2.0 AND CNRI-Python  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| requests | 2.34.2 | Apache-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| resampy | 0.4.3 | ISC  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| retrying | 1.4.2 | Apache-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| scikit-learn | 1.9.1 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| scipy | 1.18.1 | Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| setuptools | 78.1.0 | Unknown MIT License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| soundfile | 0.14.0 | BSD 3-Clause License  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| soxr | 1.1.0 | LGPL-2.1-or-later  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| stable-ts | 2.19.1 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| submitit | 1.5.4 | Unknown MIT License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| sudachidict-core | 20260723.1 | Apache-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| SudachiPy | 0.7.0 | Apache-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| sympy | 1.14.0 | BSD  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| threadpoolctl | 3.7.0 | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| tiktoken | 0.14.0 | MIT License  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| torch | 2.8.0+cpu | BSD-3-Clause  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| torchaudio | 2.8.0+cpu | Unknown BSD License | 要確認 / native含む | No | 詳細はdependency-audit.json |
| torchcrepe | 0.0.24 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| tqdm | 4.70.1 | MPL-2.0 AND MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| treetable | 0.2.6 | Unlicense license  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| typing_extensions | 4.16.0 | PSF-2.0  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| typing-inspection | 0.4.4 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| urllib3 | 2.8.0 | MIT  | 要確認 / native含む | No | 詳細はdependency-audit.json |
| yt-dlp | 2026.8.19 | Unlicense  | 要確認 / native含む | No | 詳細はdependency-audit.json |

## 採取したオプション環境の条件本文

各wheelのdist-infoから実際のLICENSE/NOTICEを採取しました。最初の本文で確認できたコードの条件と、追加native/重みの未確認を分けます。METADATAのUnknownを推測で解消しません。全文参照とCopyrightはdependency-audit.json、およびlegal/optional-*に記録。

| Component | Code license text review | GPLv3 scope | Full texts |
|---|---|---|---|
| annotated-types | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-annotated-types-0.8.0-licenses_LICENSE.txt) |
| antlr4-python3-runtime | 要確認 / wheelに条件本文なし | 要確認（導入環境、コードと組込みバイナリは別） |  |
| certifi | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-certifi-2026.7.22-licenses_LICENSE.txt) |
| cffi | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-cffi-2.1.1-licenses_LICENSE.txt) |
| charset-normalizer | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-charset-normalizer-3.5.2-licenses_LICENSE.txt) |
| cloudpickle | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-cloudpickle-3.1.2-licenses_LICENSE.txt) |
| colorama | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-colorama-0.4.6-licenses_LICENSE.txt) |
| decorator | BSD-2-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-2-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-decorator-5.3.1-licenses_LICENSE.txt) |
| demucs | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-demucs-4.0.1-licenses_LICENSE.txt) |
| dora_search | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-dora-search-0.1.13-licenses_LICENSE.txt) |
| einops | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-einops-0.8.2-licenses_LICENSE.txt) |
| filelock | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-filelock-3.32.3-licenses_LICENSE.txt) |
| fsspec | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-fsspec-2026.7.0-licenses_LICENSE.txt) |
| idna | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-idna-3.20-licenses_LICENSE.md.txt) |
| imageio-ffmpeg | BSD-2-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-2-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-imageio-ffmpeg-0.6.0-LICENSE.txt) |
| Jinja2 | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-jinja2-3.1.6-licenses_LICENSE.txt) |
| joblib | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-joblib-1.6.0-licenses_LICENSE.txt) |
| julius | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-julius-0.2.8-licenses_LICENSE.txt) |
| lameenc | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-lameenc-1.8.4-licenses_LICENSE.txt) |
| lazy-loader | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-lazy-loader-0.6-licenses_LICENSE.md.txt) |
| librosa | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-librosa-1.0.0-licenses_LICENSE.md.txt) |
| llvmlite | BSD-2-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-2-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-llvmlite-0.50.0-licenses_LICENSE.txt) [本文](legal/optional-llvmlite-0.50.0-licenses_LICENSE.thirdparty.txt) |
| MarkupSafe | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-markupsafe-3.0.3-licenses_LICENSE.txt) |
| more-itertools | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-more-itertools-11.1.0-licenses_LICENSE.txt) |
| mpmath | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-mpmath-1.3.0-LICENSE.txt) |
| msgpack | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-msgpack-1.2.3-licenses_COPYING.txt) |
| narwhals | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-narwhals-2.26.0-licenses_LICENSE.md.txt) |
| networkx | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-networkx-3.6.1-licenses_LICENSE.txt) |
| numba | BSD-2-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-2-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-numba-0.68.0-licenses_LICENSE.txt) [本文](legal/optional-numba-0.68.0-licenses_LICENSES.third-party.txt) |
| numpy | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-numpy-2.5.3-licenses_LICENSE.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_ma_LICENSE.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_fft_pocketfft_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_linalg_lapack_lite_LICENSE.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_distributions_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_mt19937_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_pcg64_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_philox_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_sfc64_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy_random_src_splitmix64_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy__core_include_numpy_libdivide_LICENSE.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy__core_src_highway_LICENSE.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy__core_src_common_pythoncapi-compat_COPYING.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy__core_src_npysort_x86-simd-sort_LICENSE.md.txt) [本文](legal/optional-numpy-2.5.3-licenses_numpy__core_src_umath_svml_LICENSE.txt) |
| omegaconf | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-omegaconf-2.3.1-licenses_LICENSE.txt) |
| openai-whisper | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-openai-whisper-20250625-licenses_LICENSE.txt) |
| openunmix | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-openunmix-1.3.0-LICENSE.txt) |
| packaging | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-packaging-26.3-licenses_LICENSE.txt) [本文](legal/optional-packaging-26.3-licenses_LICENSE.APACHE.txt) [本文](legal/optional-packaging-26.3-licenses_LICENSE.BSD.txt) |
| pip | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pip-26.2.1-licenses_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_cachecontrol_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_certifi_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_distlib_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_distro_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_idna_LICENSE.md.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_msgpack_COPYING.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_packaging_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_packaging_LICENSE.APACHE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_packaging_LICENSE.BSD.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_pkg_resources_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_platformdirs_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_pygments_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_pyproject_hooks_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_requests_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_resolvelib_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_rich_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_tomli_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_tomli_w_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_truststore_LICENSE.txt) [本文](legal/optional-pip-26.2.1-licenses_src_pip__vendor_urllib3_LICENSE.txt) |
| platformdirs | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-platformdirs-4.12.4-licenses_LICENSE.txt) |
| pooch | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pooch-1.9.0-licenses_LICENSE.txt) |
| pycparser | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pycparser-3.0-licenses_LICENSE.txt) |
| pydantic | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pydantic-2.13.5-licenses_LICENSE.txt) |
| pydantic_core | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pydantic-core-2.46.5-licenses_LICENSE.txt) |
| pyopenjtalk-plus | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pyopenjtalk-plus-0.4.1.post9-licenses_LICENSE.md.txt) |
| PyYAML | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-pyyaml-6.0.3-licenses_LICENSE.txt) |
| regex | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-regex-2026.9.29-licenses_LICENSE.txt) |
| requests | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-requests-2.34.2-licenses_LICENSE.txt) [本文](legal/optional-requests-2.34.2-licenses_NOTICE.txt) |
| resampy | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-resampy-0.4.3-LICENSE.md.txt) |
| retrying | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-retrying-1.4.2-licenses_LICENSE.txt) [本文](legal/optional-retrying-1.4.2-licenses_NOTICE.txt) |
| scikit-learn | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-scikit-learn-1.9.1-licenses_COPYING.txt) |
| scipy | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-scipy-1.18.1-LICENSE.txt) |
| setuptools | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-setuptools-78.1.0-licenses_LICENSE.txt) |
| soundfile | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-soundfile-0.14.0-LICENSE.txt) |
| soxr | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-soxr-1.1.0-licenses_COPYING.LGPL.txt) [本文](legal/optional-soxr-1.1.0-licenses_LICENSE-libsoxr.txt) [本文](legal/optional-soxr-1.1.0-licenses_LICENSE-PFFFT.txt) [本文](legal/optional-soxr-1.1.0-licenses_LICENSE.txt) |
| stable-ts | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-stable-ts-2.19.1-licenses_LICENSE.txt) |
| submitit | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-submitit-1.5.4-licenses_LICENSE.txt) |
| sudachidict-core | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-sudachidict-core-20260723.1-licenses_LICENSE-2.0.txt) |
| SudachiPy | Apache-2.0 / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのApache-2.0はGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-sudachipy-0.7.0-licenses_LICENSE.txt) |
| sympy | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-sympy-1.14.0-licenses_LICENSE.txt) |
| threadpoolctl | BSD-3-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-3-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-threadpoolctl-3.7.0-licenses_LICENSE.txt) |
| tiktoken | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-tiktoken-0.14.0-licenses_LICENSE.txt) |
| torch | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-torch-2.8.0+cpu-LICENSE.txt) [本文](legal/optional-torch-2.8.0+cpu-NOTICE.txt) |
| torchaudio | BSD-2-Clause / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのBSD-2-ClauseはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-torchaudio-2.8.0+cpu-licenses_LICENSE.txt) |
| torchcrepe | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-torchcrepe-0.0.24-licenses_LICENSE.txt) |
| tqdm | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-tqdm-4.70.1-licenses_LICENCE.txt) |
| treetable | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-treetable-0.2.6-licenses_LICENSE.txt) |
| typing_extensions | ISC / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのISCはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-typing-extensions-4.16.0-licenses_LICENSE.txt) |
| typing-inspection | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-typing-inspection-0.4.4-licenses_LICENSE.txt) |
| urllib3 | MIT / 最初のLICENSE本文のコード条件を確認、追加条件は本文参照 | コードのMITはGPLv3互換。組込みnative/辞書/重みは別途確認 | [本文](legal/optional-urllib3-2.8.0-licenses_LICENSE.txt) |
| yt-dlp | 要確認 / 詳細本文参照 | 要確認 | [本文](legal/optional-yt-dlp-2026.8.19-licenses_LICENSE.txt) |

## その他の対象

- NuGet/Cargo/Maven/Gradle: manifestを検出せず。Git submodule/historyはリポジトリ未接続で確認不能。
- SDK、クラウドAI API、CDN JavaScript、yt-dlp: 現行コードでは使用しない。OSのEdge/Chrome、WebAudio/MediaDevicesとNode標準APIを使用。
- WASMの追加実体、同梱フォント: 検出せず。NodeのV8内機能とは区別する。OSフォントは利用のみ。
- バイナリDLL/EXE/PYD/weights: asset-inventory.jsonに全129件の監査時一覧。公式ZIPは監査済みNodeのみ。
- kuromoji/NAIST-IPADIC: 独自条項の確認が必要なため既定依存から削除、任意Sudachiへ置換。cheerioとURL取得関連の不要な間接依存も削除。
- yaml: 2.8.1の深い入れ子によるサービス妨害の既知問題を避け、2.9.1に更新。
- CI: actions/checkout@v4, setup-node@v4, upload-artifact@v4（MIT、GitHub Actions上で使用、配布物非同梱）。将来変更時は上流LICENSEと取得revisionを確認。

根拠: [FSF license list](https://www.gnu.org/licenses/license-list.html.en)、[Apache/GPLv3](https://www.apache.org/licenses/GPL-compatibility)。コード・辞書・モデルの適用範囲を混同しないこと。
