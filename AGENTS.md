# SINGROOM 開発引き継ぎ

版番号は [package.json](package.json) を参照。v3.7.0 は比較の基準。2026-12-10 に再構築の検討を開始した。実装済みの範囲はコードと各版の変更記録で確認する。新しいチャットで「続けて」と言われたら、直近に依頼された工程と実際の差分を照合してから作業する。

## 依頼別の入口

| 今回の仕事 | 先に読むもの | 最初に行うこと |
| --- | --- | --- |
| 採点・ガイドMIDIの再構築 | [再構築計画](REBUILD-PLAN.md)、[既存の精度報告](PRECISION-REPORT.md) | 対象を「歌声を測る」「基準を作る」「評価する」「表示する」から選び、同一素材で旧版を測る |
| 画面・操作の再設計 | [設計の判断基準](DESIGN.md)、[編集試作と操作試験](REBUILD-PLAN.md#editor) | 課題と比較案を決める。旧版の配置やCSS数値は候補を縛らない |
| 起動・別画面・更新後の再表示 | [再構築計画の起動方式](REBUILD-PLAN.md#起動方式)、[現行ランチャー](LAUNCHER.md) | 初回起動と更新後の再起動を両方確認する |
| 現行版のバグ修正 | 下表の担当コード、その機能の既存テスト、必要な場合だけ[旧開発ガイド](ARCHIVE-v3.7.0-AGENTS.md) | 再現条件を絞り、現行データで維持すべき動作を確認する |
| 形式・共有・配布 | [共有仕様](OKM-SPEC.md)、[版管理](VERSIONING.md)、[監査](AUDIT.md) | 保存先と共有先を分け、配布済みZIPの上書きを避ける |

「計画」「試作候補」「未測定」は、実装済み・採用済み・実装許可の意味を持たない。現行コードは現状の証拠、再構築計画は将来の案として読む。ユーザーによる新しい決定は、該当文書の結論と確認日へ反映する。

## 現行版を調べる起点

次版の全画面UIを担当する場合は[ページ別レイアウト・配色・工程票](REBUILD-PLAN.md#layout)へ進む。旧版の修正には試作の色や寸法を一律適用しない。

| 責務 | 実装の入口 |
| --- | --- |
| 曲時計・キー・テンポ・歌い直し・マイクごとの観測履歴 | [player.js](public/player.js)、[microphone.js](public/microphone.js)、[取得窓](public/mic-capture-worklet.js) |
| 歌声の音程、技法、採点、描画用の丸め | [engine.js](public/engine.js)、[判定方針](public/scoring-policy.js)、[表示用ノーツ](public/timeline-model.js) |
| 終了後のAI追加採点 | [録音](public/ai-recording.js)、[ジョブ](ai-scoring-service.mjs)、[ワーカー](alignment/ai_scoring_worker.py)、[採点への接続](public/ai-scoring-model.js) |
| メロディ生成・手動修正の保護 | [音符化](alignment/melody.py)、[波形検証](alignment/f0_validation.py)、[再解析時の統合](public/melody-reference.js) |
| 曲編集・歌詞・MIDI | [フォーム](public/editor.js)、[タイムライン](public/timeline.js)、[分割表示](public/timeline-panes.js)、[本番字幕](public/rolling-lyrics.js) |
| 複数端末・保存 | [サーバー](server.mjs)、[画面の通信](public/shared.js)、[保存](data-store.mjs)、[曲データの分解・復元](public/karaoke-data.js) |

## 設計を変えても守る境界

- Windowsポータブル本体、利用者の `UserData/`、一時キャッシュを区別する。旧構成もあり得る。[現行データ処理](local-content.mjs)を通して読み、形式変更は隔離コピーで保存・再読込・復元を試す。テストの都合で本番の曲や環境を初期化しない。
- 一つの演奏には一つの曲時計。QRで開く操作端末は主画面へ指示を送り、別の採点・再生を開始しない。シーク、キー変更、停止再開、テンポ、遅延補正を扱うときは音声・字幕・採点の対応を確認する。
- 歌詞原文、編集済み字幕、原曲の連続音高、生成した音符、手修正した採点譜面は別の情報。再生成や共有で手修正・削除済み範囲を復活させない。既存のローカル限定データを共有ファイルへ混ぜない。
- 任意AIの失敗や中止でも通常採点と保存済み履歴を保持する。採点器を変える際は結果の版を識別できるようにし、過去結果を遡って書き換えない。録音は既存のローカル処理・終了時の削除境界を確認する。
- 現行の保存形式・操作目的・失敗時の復帰は引き継ぐ。PC編集の配置、ブラウザーの選択、採点式、クラス分割は設計候補として検証する。

## 完了の記録

1. 変更した機能の入口から試し、素材、旧版との違い、再現手順、実測値を残す。
2. JS試験は `tests/` に機能名で置き、`npm test` で実行する。共通補助は `tests/helpers/` に置き、他のテストファイルを読み込ませない。Python環境がある場合の試験は `runtime\python\python.exe -m unittest discover -s alignment -p "test*.py"`。現行の合成試験が通っても、実歌唱・GPU・物理マイクの試験済みとは扱わない。
3. 正式版は [版管理と配布](VERSIONING.md) の手順で GitHub Releases に公開する。変更要約は [CHANGELOG.md](CHANGELOG.md)、過去の原本は `docs/archive/releases/` を参照する。
4. 引き継ぎには「確認済み」「候補」「未検証」「次の一手」を短く残す。証拠のない点数や速度の改善、未決定のモデル・ランタイム名を製品仕様へ昇格させない。

## 過去版の参照

[開発ガイド原本](ARCHIVE-v3.7.0-AGENTS.md)と[編集設計原本](ARCHIVE-v3.7.0-EDITOR-DESIGN.md)は、差し替え直前のバイト列を保存した参照用の記録。各版の経緯や旧形式の理由を調べるときに開く。将来のアーカイブも版・日付を識別できる別名で追加する。原本のSHA-256は[再構築計画末尾](REBUILD-PLAN.md#アーカイブ照合)に記録した。
