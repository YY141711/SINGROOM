# バージョン表記と配布

v3.1.0から次の規則を適用する。過去版の番号を付け直さない。

## 番号の意味

`MAJOR.MINOR.PATCH` の3整数（先頭ゼロなし）を使う。

- MAJOR: 保存データや公開API等に互換性を壊す変更。移行方法を併記する。
- MINOR: 互換性を維持した機能追加・操作方法の拡張。PATCHを0へ戻す。
- PATCH: 互換性を維持した不具合修正、整形、文書・配布修正。

変更量やファイル数では決めない。複数の変更をまとめる場合は最も大きい区分を使う。
今回のv3.1.0は未配布のv3.0.17相当の編集機能追加と整形をまとめたもの。
v3.0.17として配布したZIPはない。v317.cssは由来を示す識別名。テストは `tests/` で機能名を使う。

## 正本と表記

- 正本はpackage.jsonのversion。package-lock.jsonのルートとpackages[""]も一致させる。
- 内部値は `3.1.0`、利用者向け表記は `v3.1.0`。
- ZIPは `SINGROOM-v3.1.0.zip` と `SINGROOM-v3.1.0-source.zip`。
- 新規導入と更新に同じWindows ZIPを使う。同じ版の完全ソースも同時に渡す。
- `CHANGELOG.md` の最上段に `## vMAJOR.MINOR.PATCH` と利用者向けの変更点を書く。過去の単独ファイルは `docs/archive/releases/` に原本を保管する。
- 起動時のRELEASE_NOTESには同じ変更点の短い案内を日本語・英語で掲載する。GitHub更新画面の説明は `CHANGELOG.md` の該当節から署名付き更新情報に収録する。
- release.jsonと配布READMEはbuild-releaseがpackage.jsonから生成する。手編集しない。
- OKM/schema、解析キャッシュやモデルの版は製品版と別物。製品更新だけで変えない。

## リリース手順

1. 前回配布版と未配布変更を確認し、上の基準で次の版を決める。
2. package/lock/変更履歴/起動時案内をそろえ、テストと配布監査を行う。
3. Windows ZIPとsource ZIPを作り、展開・ハッシュ・個人データ除外を確認する。
4. 配布したファイルは同じ名前で差し替えない。配布後の修正は次のPATCHにする。
5. リリースごとに、対応するソースのタグ、Windows用ZIP、完全ソースZIP、SHA-256一覧、署名付き更新情報、変更点を [YY141711/SINGROOM](https://github.com/YY141711/SINGROOM/releases) に公開する。

## 公式版の署名

- Windowsで `SINGROOM_SIGN_RELEASE=1` を指定して `npm run build:release` を実行すると公式更新用の署名をZIPに含める。続けて `node scripts/sign-update.mjs --sign <出力先>` でGitHub用の `singroom-windows-update.json` を作る。SHA-256一覧と共に同じリリースに添付する。
- 署名鍵は発行したWindowsユーザーのLocalAppDataにDPAPIで暗号化して保管する。公開鍵は `update-signature.mjs` に含める。 `--initialize` は新しい署名環境で一度だけ使う。鍵を変えるときは、信頼済みの方法で新しい公開鍵を含む版を先に導入する案内を用意する。
- 署名情報には有効期限がある。配布を継続する場合は、次の正式版の公開か、既存ZIPのハッシュを確認した上で更新情報の再署名を行う。

現行更新機構は正式版の3整数を前提とする。alpha/beta等を正式更新として配らない。
開発中の確認はworkの隔離環境で行い、テスト用の成果物を正式版と混同しない。
