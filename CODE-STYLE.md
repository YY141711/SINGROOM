# ソースの整形と整理

本体のJavaScript、Python、CSS、HTML、JSONはスペース4個でインデントする。タブは使わない。
YAMLはツール標準の2個を例外とする。第三者コード・ライセンス本文・生成済みデータは整形しない。

- JavaScript/CSS/HTML/JSON: Prettier 3.6.2、設定は `.prettierrc.json`。
- Python: Black 25.1.0、設定は `pyproject.toml`。Blackの標準4スペースを使う。
- 通常のソースはUTF-8/LF。Windows起動用cmd/vbsはCRLF、PowerShellはUTF-8 BOM/CRLFを保持する。
- 目安は1行100文字。文字列、URL、正規表現を長さだけで分割しない。
- HTMLやテンプレートの空白は表示に影響する。整形後はブラウザーで確認する。
- 意味のある命名や処理単位の分割は関連機能の変更時に行う。整形だけの変更にAPIや保存形式の変更を混ぜない。

## 開発用ツール

formatterは開発環境だけへ導入する。本体のnode_modules、runtime、AI環境へ追加しない。
外部の作業フォルダへ `npm install --prefix <作業フォルダ> --ignore-scripts prettier@3.6.2`、
別のPython環境へ `pip install black==25.1.0` で導入する。
`scripts/format-source.mjs` にPrettierのindex.mjsの絶対パスを渡す。

```text
node scripts/format-source.mjs <Prettierのindex.mjs> --check
node scripts/format-source.mjs <Prettierのindex.mjs> --write
python -m black --check alignment
python -m black alignment
```

対象は配布ソースの許可リストから選ぶ。フォルダ全体への一括整形はしない。
変更後は `npm test`、`npm run audit:release` と関連する画面の確認を行う。
ソースを切り出すテストは改行や空白で壊れないようにし、テスト目的の挙動検証を残す。

## 不要ファイルの判断

古い名前のCSSにも現在の画面が依存している。年齢や名前だけで削除しない。
過去の変更履歴、回帰テスト、ライセンス本文も必要なソースである。
利用者データ、導入済みruntime/models/cache、配布済みZIPには触れない。
一時ログは作業領域へ退避してからソースから除く。未知のファイルは用途を確認する。
ライセンスの複製名は末尾の `.txt` を一つにし、参照台帳・文書リンクも更新する。
上流の元ファイル名（licenseChecks.sourceFile）は改名しない。本文を改変しない。
