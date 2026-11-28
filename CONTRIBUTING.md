# Contributing

整形は[CODE-STYLE.md](CODE-STYLE.md)、バージョン更新は[VERSIONING.md](VERSIONING.md)に従ってください。

本体はGPL-3.0-onlyです。提案前にAGENTS.mdを読み、既存の画面・データ・操作を保つ最小限の変更をしてください。PRでは変更目的、影響する保存データ、検証方法を説明してください。

市販曲、第三者の歌詞・MV・MIDI・UST/USTX・採点用旋律、違法配布へのリンク、ライセンス不明の素材をPRに含めないでください。テストはコードで生成した短い合成波形、架空の文字列・音符のみを使います。実曲由来データを「テスト用」として追加しないでください。

依存を追加・更新する場合、コード・辞書・モデルのライセンスを別々に確認し、著作権表記と完全な条件をlegal/、THIRD_PARTY_NOTICES.md、dependency-audit.jsonに記録してください。Unknown/Customを自動承認しません。AI生成や短いコードであることだけで出所を確認済みとしません。第三者実装を利用する際は元の表記を保持し、その許諾を確認します。

通常の確認は `npm ci --ignore-scripts`、`npm test`、`npm run audit:release`、`npm audit --omit=dev`。配布ソースは `npm run build:release -- --source-only` で作ります。Windows版は監査済みのNode実行ファイルと完全なLICENSEをruntimeに用意し、同じソース版を同時配布してください。CI用Actionsも第三者の実行コードです。更新時はバージョンと上流を確認してください。

UserDataや旧data/mediaを初期化・コミットしません。履歴を含む公開前チェックをするため、実際のGitリポジトリでは過去のコミット、submodule、LFS、削除済みの秘密情報も別途確認してください。
