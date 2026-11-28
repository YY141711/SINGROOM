# v3.0.0

- GPL-3.0-only、完全なソース・ライセンス・通知・公開監査資料を整備。
- URLによる音源/動画/歌詞取得と埋め込みを廃止、ローカル素材専用に変更。
- UserDataへ既存データをコピー移行。元データは削除せず、更新では保護。
- 歌詞/読み、時刻・区間、採点音符、素材参照を分離して保存。
- 歌詞・旋律を含まないOKMの入出力、任意データライセンス。旧KRKは取り込み専用。
- USTX/ASS、Enhanced LRCの単語終了時刻に対応。既存の採点・予約・タイムラインは維持。
- kuromoji/cheerio/Downloaderを撤去、任意Sudachi・手動読みへ。AI/native/modelは公式ZIP非同梱。
- 依存/秘密情報/配布内容チェックとsource/Windows統一配布ビルドを追加。

旧版の変更履歴とAGENTS.md中のYouTube/歌詞サイト/KRK書き出しに関する記載は過去仕様です。現行仕様はREADME.md、OKM-SPEC.mdとAGENTS.md先頭のv3.0規則を優先します。
