# v3.0 現行補足

新規導入・更新はSINGROOM-v3.0.0.zipです。コードはapp、利用者データは隣のUserDataへ分離します。旧app/data等は初回起動でコピーして元を保持。結果はUserData/data/update-result.json。対応する同版source.zipを同じ配布先で提供してください。公開用ビルドはscripts/build-release.mjsを使います。

以下はv2.12移行方式の詳細な履歴です。旧移行ツール/旧版の名称を新規配布名と混同しないでください。

# SINGROOM v2.12 更新方法

## 新規導入

SINGROOM-v2.12.zipを丸ごと展開し、直下のstart.cmdを起動。直下はstart.cmd、README.md、appだけです。app内は開始ファイルを見つけるために操作する必要はありません。

## 旧構成（v2.10以前）からの初回移行

旧環境には新しい更新UIがないため、別ソフトSINGROOM-Migration-v2.12.zipを使用します。

1. 旧環境を閉じて終了を待つ。
2. SINGROOM-Portable/SINGROOMフォルダ全体をZIP化。data/library.json、media、素材、runtime/python、models等を含める。
3. 移行ツールを展開し、migrate.cmdを起動。
4. 旧ZIP、新しい共通配布ZIP、出力先の親フォルダを指定。
5. 新しく作られた環境で曲・ユーザー・履歴・素材を確認し、start.cmdを起動。

旧ZIPを上書き・削除しません。出力先が既にある場合も上書きしません。結果はapp/data/migration-report.json。外部絶対パスのファイルはZIPに含まれないため別途移す必要があります。Python・モデル・解析キャッシュは保持しますが、依存やGPUドライバーの互換性は設定から確認してください。

## 新構成での次回更新

起動PCの設定→アップデート→共通配布ZIPを選択→ZIPを検査→内容確認→更新して再接続。

- より新しいバージョンのみ受け付け、同じ版・旧版は拒否。
- 演奏、予約、解析、セットアップ、転送を終了。未保存編集は先に保存。
- 受信・展開・検査後、別プロセスが旧サーバー終了を待ち、本体を置換して再起動。
- 主画面と操作画面はバージョン変更を検出して読み込み直します。更新を始めた画面に進捗・エラーを表示。
- data、media、backgrounds、standby-videos、models、cache、runtime/python等は置換せず、同梱Nodeとプログラムのみ更新。
- 元コードは配布フォルダ内の .singroom-update/ジョブID/backup に保持。journal.jsonは復元対象一覧。結果はapp/data/update-result.json、エラー詳細はジョブ内error.txt。
- 失敗時は元コードへの復元と再起動を試みます。電源断・ディスク故障時まで自動復旧を保証しません。破損した環境を消す前にdata・素材等を保管し、移行ツールで別環境を作成できます。

受信ZIP・展開済みファイル・更新前バックアップは .singroom-update に残ります。正常起動・データ確認後、不要な古いジョブを手動でフォルダ単位で削除できます。実行中の更新フォルダは削除しないでください。通常キャッシュ削除の対象外です。

CRC／SHA-256検査は破損検出であり発行元認証ではありません。信頼できる配布元のZIPを使用してください。

開発用outputs/SINGROOMは正本ソース。配布時にappへ配置します。SINGROOM_DATA_FILEを使用する検証サーバーから自動更新は実行できません。
