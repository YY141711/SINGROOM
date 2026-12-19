# 2.3 変更ファイル一覧

| ファイル | 役割 |
|---|---|
| `server.mjs` | 解析・KRK API、UST/MIDIのアップロード、M4A配信 |
| `alignment-service.mjs` | Pythonジョブ起動、入力検証、進捗、中止とプロセス終了 |
| `alignment/schema.py` | SudachiPyによる単語・読み候補、手動読み保持、対応付け・未一致判定 |
| `alignment/worker.py` | 2段階forced alignment、音声取得、YouTube用音声変換、キャッシュ、任意のWhisperX/Demucsアダプター |
| `alignment/setup.mjs`、`setup-alignment.cmd` | フォルダ内にPython・依存関係を導入 |
| `alignment/requirements.txt`、`alignment/requirements-whisperx.txt`、`alignment/requirements-demucs.txt` | 基本・追加Python依存関係 |
| `krk.mjs` | ZIPベースのKRK作成・検査・取り込み、元UST/MIDIまたは生成MIDIの同梱 |
| `public/krk-ui.js` | 内容選択・プレビュー・再配布の注意文・保存・取り込み |
| `public/youtube-audio.js` | YouTubeキー変更用音声の非同期準備とキャッシュ利用 |
| `public/alignment-model.js` | 階層時刻変換、単語進行率、手動修正の検証 |
| `public/alignment-ui.js` | 自動同期・ふりがな生成、進捗、中止、confidence、行・単語・読みの修正、JSON書き出し |
| `public/alignment.css` | 単語編集、単語ごとの進行色、次行字幕のスタイル |
| `public/editor.js` | 編集・保存統合、元UST/MIDI保持、YouTubeキー変更の設定 |
| `public/model.js` | 従来字幕との互換性、階層オフセット、未一致除外、単語終了時刻 |
| `public/player.js` | 単語ハイライト・ふりがな・次行表示、YouTube映像とローカル音声の連動 |
| `public/index.html`、`public/app.js` | 解析・キー設定・共有の操作部品、曲カードへの書き出しボタン |
| `test-alignment.mjs`、`alignment/test_schema.py` | 既存字幕との互換性、時刻、未一致、特殊読みの回帰テスト |
| `test-krk.mjs` | 往復保存、既存曲保持、リンク限定、生成MIDI、不正ZIPの拒否テスト |
| `test-youtube-key.mjs` | 模擬YouTubeとの切り替え・復帰、キー変更の周波数とサンプル数テスト |
| `package.json`、`package-lock.json`、`node_modules` | バージョン・テストコマンド、ZIP用yazl/yauzl依存追加 |
| `README.md`、`UPDATE.md`、`ALIGNMENT.md`、`SHARING.md`、`CHANGES-v2.3.md` | 導入・操作・構成・検証範囲・変更一覧 |

既存の `data`、楽曲、素材、設定、履歴は更新ZIPに含めません。従来の `start.cmd`／`launch.ps1` は文字化けによる構文エラーを避けるASCII版を引き続き配布します。
