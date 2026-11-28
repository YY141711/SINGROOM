# v3.0.0 一般配布構成の監査・変更報告

監査日: 2026-10-11。対象はこのSINGROOMソースとローカルに存在した導入環境です。Gitリポジトリは接続されておらず、履歴・submodule・LFS・作者の権利関係は未確認です。「AI生成だから安全」とは判断していません。GPLの表示・コンテンツ分離・配布除外と検証を実装し、確認不能な対象は明示して非同梱にしています。

## 1. 変更したファイルと役割

| ファイル/範囲 | 変更 |
|---|---|
| server.mjs / local-content.mjs | ローカル参照検証、旧取得API廃止、USTXインポート、CSP、UserData保存 |
| data-store.mjs | 個人保存先の移行、4モデル分離、原子的保存、旧libraryバックアップ |
| public/karaoke-data.js | OKM許可フィールド・時刻検証、モデル分割/再結合 |
| local-formats.mjs / public/model.js | USTX、ASS、Enhanced LRC単語終了時刻 |
| readings.mjs / alignment/readings.py | kuromojiを任意Sudachiへ置換、未導入時の手動読み |
| alignment-service.mjs / alignment/worker.py | ネット音源取得廃止、ローカル入力、保存先変更、CTCモデル識別子明示 |
| alignment/setup.mjs / bootstrap-lock.json | コンテンツDownloader依存撤去、固定SHA-256検証付きPython/pip導入 |
| public/editor.js / index.html / player.js / shared.js / song-page.js / timeline.js | URL関連UI・埋め込み撤去、OKM入出力、ローカルプレビュー・再生維持 |
| krk.mjs / public/krk-ui.js | 旧KRKの書き出しを削除、移行取り込みのみ維持 |
| system-service.mjs / room-service.mjs / launch.ps1 / update-package.mjs | 個人キャッシュ/認証情報保管の分離、Unicode cookie比較、UserData保護 |
| package.json / package-lock.json / alignment/requirements.txt | GPL表記、不要依存削除、yaml更新 |
| LICENSE / LICENSE.md / README / CONTRIBUTING / SECURITY / その他監査資料 | GPL全文、独立データライセンス、公開・報告手順と未確認事項 |
| legal/ / THIRD_PARTY_NOTICES / dependency-audit.json | 正確なnpm版・完全な条件・Copyright、任意環境の一覧 |
| scripts/ / .github/ / .gitignore | 安全な配布範囲、ビルド、依存/秘密情報/成果物検査 |
| test-public.mjs / 既存テスト | 分離・OKM・ローカル制限・移行・新形式、旧仕様テストを現行へ調整 |

プロジェクト自身のコードにGPL-3.0-onlyのSPDXを追加しました。外部依存、Node LICENSE等には変更していません。GPL全文をLICENSE.mdにも置くのは旧Windowsアップデーターのファイル許可規則との互換性のためで、条件はLICENSEと同一です。

## 2. 削除した機能

YouTube/niconicoの音源取得・保存・キャッシュ作成、yt-dlp、YouTube埋め込み/字幕API・OAuth欄、LRCLIB/UtaTen等の歌詞取得、ネット素材を使うプレビューを撤去しました。旧取得APIは410または非対応として拒否します。providers.mjs、youtube-audio.js、取得用テストは公開ソースから削除。旧KRK書き出しとダウンロードも410です。

履歴・移行コードに旧ソース種別を読み取る処理と説明が残ることがあります。取得・再生へは使いません。旧URL曲は削除せず、ローカル音源の選択を求めます。利用者が既に持つ旧キャッシュは勝手に削除せず、配布から除外しました。

## 3. 追加した機能

歌詞を含まない厳格OKMの保存/適用、独立データライセンス欄、USTX・ASS対応、タイミングと文字/音符を分ける保存、UserDataコピー移行、公開用ビルド/監査スクリプト、GPL資料。既存のキー/テンポ、マイク・遅延、採点、音符整理、字幕、パート、間奏、検索、予約、ユーザー、LAN操作を維持します。

## 4. データ構造

LyricsDocument（本文・読み）、KaraokeMetadata（番号・時刻・役割/表示のみ）、PitchData（音高・旋律）、MediaReference（ローカル参照）を分離。library.jsonは曲情報・ユーザー・設定・履歴とrevisionを保持します。詳細はOKM-SPEC.md。旧データ移行では元ファイルを残し、再構成前のlibraryもバックアップ。履歴・元フォルダ・未参照revisionは自動消去しません。

## 5. GPLv3との互換性を確認した依存

標準npmはlockfileの全34パッケージについて、実際のLICENSE/NOTICEを採取。MIT/ISC/BSD-2-Clauseの条件を保持し、GPLv3本体と配布する構成です。qrcode1.5.4、yauzl3.4.0、yazl3.3.1、yaml2.9.1と間接依存の個別一覧はDEPENDENCIES.md、本文とCopyrightはTHIRD_PARTY_NOTICES.md/ legal/。

Windows同梱のNode24.19.0は公式SHASUMS256の実行ファイルハッシュと一致し、上流の完全な集約LICENSEと一致する本文を同梱。MITと各組込み条件を保持します。HTTPS取得ハッシュの照合であり、OpenPGP署名の独立検証は未実施です。GPLの対応ソースは同じ版のsource.zipで本体・lockfile・ビルド・テストを同時に提供する構成です。

## 6. 要確認の依存・モデル

67の導入済みPython distributionsをメタデータとLICENSEファイル参照付きで一覧化しました。これはwheel内DLL/重みまで確認済みとする表ではありません。モデルカードでApache-2.0が確認できる日本語CTCも、取得revisionや必要NOTICEは別管理です。Demucs/torchcrepe重みの再配布許諾、FFmpeg実ビルド/対応ソース、CUDA/NVIDIAバイナリ、その他Custom/Unknownの適用範囲は要確認。すべて公式ZIP非同梱。MODEL-LICENSES.mdにコードと重みを分けて記録しています。

## 7. 削除・置換した依存

kuromoji0.1.2（MITのコードと独自NAIST/ICOT-IPADIC条項を区別）を既定構成から撤去し、任意Sudachiへ置換しました。cheerio1.1.2と不要になった間接依存、yt-dlp指定を削除。yaml2.8.1の既知の深い入れ子DoSを避け2.9.1へ更新しました。AI未導入時も手動同期・手動読み・ローカルMIDI採点を使えます。

## 8. 第三者素材

監査前の全129ファイル（音声・動画・画像・音符・フォント・モデル・native対象拡張子）をasset-inventory.jsonへ列挙しました。media内6件、cache内10件、models内2件、runtime内108件、依存内2件、public内1件。名前からテスト生成と推測できても、実曲由来が不明なものを公開可能とは扱いません。元データはローカルで保持、公式ZIPから除外。

公開UIのavatar.svgは単純なプロジェクト内図形で外部取り込みの根拠はありません。OSフォントは参照するだけでファイルを同梱しません。技法マークは独自の線で、商用製品の画像は含めません。ブランド名称・意匠・特許・プロジェクト素材の完全な出所調査は別途管理者確認が必要です。

## 9. AI支援コードで重点レビューした箇所

ZIP展開/更新、外部プロセス、パス処理、JSON/HTML描画、URL入力、ピッチ推定、マイク時計、非同期状態を確認しました。外部依存には上流Copyrightが残っており本文を保存。本体の一般的なDOM操作、ピッチ自己相関、SMF/VLQ、タップ同期、CRC/ZIP検査等について、確認できた範囲でコピー元を断定する根拠はありません。世界のOSSとの網羅的類似度照合、AI生成時プロンプト/経緯、Git履歴は未確認。根拠なく独自処理を削除せず、所有者の最終公開レビュー対象としています。

## 10. セキュリティ修正・限界

ローカルファイル参照とrealpath境界を検査し、外部音源・ディレクトリ逸脱を拒否。静的配信のジャンクション逸脱を防止。CSPで外部script/frame/media接続を禁止。Cookieの比較をバイト長で判定しUnicode入力で比較例外が出る問題を修正。OKM未知項目を拒否。USTXはサイズ・alias・重複キー・音符数を制限。Python/pipブートストラップは固定取得先・固定SHA-256を検査し、任意最新版get-pip.py実行を廃止しました。

既存のHost/Origin、起動PC限定セットアップ/更新、ZIP traversal/重複/CRC/ハッシュ検査は維持。単純な原子的書き込みに加えlibraryでrevisionを確定し、失敗時に元の参照を壊しません。秘密情報検査は値をログに出しません。

制限: LANはHTTP、同一QRによる共有権限、更新署名未導入、pip間接依存の完全hash lock未整備、モデルrevision未固定。既存の通知/失敗処理に空catchがあり、キャンセル・停止・任意機能fallbackの目的を含みます。すべてを黙殺の一種として一律削除していません。生成スコア精度や実マイク/GPU負荷の品質保証は別です。詳細はSECURITY.md。

## 11. Releaseに含むもの

Windows版: 最上位start.cmd/README.md、本体app/のコード・UI・ライセンス/通知・監査資料、固定npm実装、公式Node実行ファイル/集約LICENSE、ハッシュmanifest。ソース版: 完全な本体ソース、テスト・合成fixtureコード、package-lock、AI requirements、ビルドスクリプト、CI、LICENSE、legal本文。第三者実曲の試聴サンプルはありません。

## 12. 除外するもの

UserData、Songs、旧data/media/backgrounds/standby-videos/models/cache、downloads、歌詞/LRC/SRT/ASS、MIDI/UST/USTXファイル、AI環境・重み・FFmpeg、node_modulesのテスト/画像サンプル、開発ログ、.env、鍵・証明書、以前のZIPやwork。依存には必要なライセンス本文を保持。ソース版はnode_modules/runtimeも除外。ビルドは正の対象範囲から収集し、成果物名も再検査します。

## 13. 未解決事項・公開前判断

1. プロジェクト作者が全コード・素材をGPLで提供する権利、長い特徴的実装の出所、商標/意匠/特許を最終確認する必要があります。この作業は権利保証ではありません。
2. 実際の公開Gitに過去の秘密情報・素材・submodule/LFSが無いか確認してください。今回Git履歴はありません。
3. モデル・辞書・ネイティブ環境を将来バンドルする場合は個別条件、対応ソース、revisionを確認する必要があります。現在は非同梱です。
4. 公開先のURL/所有者と非公開脆弱性報告を設定し、同版source.zipとWindows ZIPを同時提供してください。この作業ではGitHubへ公開していません。
5. 旧環境の個人キャッシュを削除するかは利用者が判断。モデルrevision固定、更新署名、依存全hash lock、GPU/実マイクの端末別検証は継続課題です。

## 検証記録

自動テスト、合成ローカルデータでの起動/インポート/保存/再読込、配布展開・ハッシュ・禁止内容・更新保持検査を行います。実測結果はVALIDATION.mdに記録。音声のforced alignmentと採点の推定品質、GPU処理、機器の実音は自動テスト成功と区別してください。

規約/ライセンス根拠: [GPLv3全文](https://www.gnu.org/licenses/gpl-3.0.html)、[FSFライセンス一覧](https://www.gnu.org/licenses/license-list.html.en)、[Apache互換性](https://www.apache.org/licenses/GPL-compatibility)、[YouTube規約](https://www.youtube.com/static?template=terms)、各上流LICENSEはTHIRD_PARTY_NOTICES.md / MODEL-LICENSES.md参照。ネット取得の合法性を免責文で解決しようとせず、機能自体を撤去しました。

保存先補足（v3.0）: Windows版はプログラムapp/の隣のUserData/、ソースから起動する場合はソースフォルダの隣の `<フォルダ名>-UserData/` に保存します。コードのディレクトリとGit checkoutから分離し、ポータブル全体の移動でも保持します。SINGROOM_USER_DATAで明示指定した場合は旧データを自動コピーしません。旧フォルダは削除しません。
