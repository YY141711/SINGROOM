# OKM v1 / ローカルデータモデル

ソフトのGPL-3.0-onlyと、読み込むデータのライセンスは独立しています。データ作者は自分が権利を持つ範囲で任意のライセンスを選べます。未指定も許容します。読み込みによってGPLをデータに強制しません。他者の歌詞・旋律等への権利や許諾は別に確認が必要です。

## 保存構造

`UserData/data/library.json` は曲名・歌手・ジャンル・設定・ユーザー・履歴と `localData.revision` を保存します。各曲の `UserData/Songs/<id>/<revision>/` には以下を保存します。revisionは内容から算出したSHA-256です。変更前のlibraryを `.before-gpl` に保管し、旧版フォルダからの移行はコピーのみです。

| ファイル / モデル | 内容 | 共有用OKMに含むか |
|---|---|---|
| lyrics.local / LyricsDocument | 行の本文、tokenのsurface/reading/dictionary_reading、ruby、USTの歌詞 | 含まない |
| karaoke.okm / KaraokeMetadata | 行・tokenの番号、開始/終了、confidence、section、パート、表示効果、採点フラグ | 含む |
| pitch.local / PitchData | 音高・音符時刻・パート等の採点基準。歌詞は除去 | 含まない |
| media.local.json / MediaReference | `/media/...` 等のローカル参照。ファイルのバイト列を格納しない | 含まない |

音源・動画・取り込んだUST/MIDIは別途UserData/mediaへコピーします。曲名と歌手名等のメタデータはOKMには入りません。UIと採点は読み込み時にローカルの4モデルを再結合します。公開用ビルドはUserDataを読みません。

## OKM JSON

拡張子 `.okm`、UTF-8 JSON。必須ルート項目は `format: "SINGROOM-OKM"`、`formatVersion: 1`、`duration`、`lines`、`tokens`、`sections`。任意に `license: {name, author, url}`。licenseは500文字までの文字列、URLは空かHTTP(S)です。URLを自動取得しません。

行は `index, start, end` に加え `matched, confidence, section, part, lane, lineBreak, displayAt, scoring, effect` が任意。tokenは `index, lineIndex, tokenIndex, start, end` と `matched, confidence, part, scoring, mora, phonemes` が任意。mora/phonemes内は **index/start/endのみ**。音素記号自体も含めません。sectionは `type/start/end`。

section: verse/pre_chorus/chorus/bridge/intro/outro/interlude。歌唱役割: main/backing/harmony/duet/spoken/adlib。行のパートは既存表示パート heart/spade/diamond/club/star も使用できます。laneは0〜7、effectはprogress/static/fade、confidenceは0〜1またはnull。

時刻は秒、有限数0〜86400、endはstartより後。unmatchedの時刻は両方nullにできます。番号は0以上の整数、重複を拒否します。各配列は30000件、細分はtokenあたり1000件までです。未知フィールド、text/lyrics/word/surface/reading、音程等は **取り込み時にも拒否** します。共有時の歌詞本文の混入を防ぐ形式であり、自由記述のlicenseに意図的に別の内容を入れる行為まで検知するものではありません。

取り込みには既にあるローカル歌詞の行・token番号が一致する必要があります。異なるトークン分割では合わせ直してください。文字本文がないためOKM単体から歌詞を表示・復元できません。ファイルの適用は編集フォームへ反映し、曲を保存して確定します。

## 入出力

LRC、Enhanced LRC、SRT、VTT、ASSの時間は秒へ変換し、本文と分離します。TXT・貼り付けは手動/自動同期で時刻を決めます。MIDI/UST/USTXはPitchDataへ変換し、USTの歌詞エイリアスはLyricsDocumentへ分離します。USTXのテンポ変更と連続音表記を維持し、br/R等の非歌唱記号を無視します。MIDI単音化・短いノート許容・タイムライン入出力は既存仕様です。

旧 `.krk` は利用者データの移行用に **取り込みのみ** 残します。URL参照は取得せず、曲の編集でローカル音源を再指定します。音源・歌詞・旋律をまとめる旧書き出しは廃止しました。ライブラリのバックアップは個人のデータ保全用で、公開用OKMや公式Releaseとは異なります。

保存先補足（v3.0）: Windows版はプログラムapp/の隣のUserData/、ソースから起動する場合はソースフォルダの隣の `<フォルダ名>-UserData/` に保存します。コードのディレクトリとGit checkoutから分離し、ポータブル全体の移動でも保持します。SINGROOM_USER_DATAで明示指定した場合は旧データを自動コピーしません。旧フォルダは削除しません。

## v3.0.3 の表示項目

lines[].spaceBefore / spaceAfter は任意boolean（省略はfalse）。本文の前後に表示上の空白を1つ追加します。文字列そのものはOKMへ含めません。

## v3.0.12 の手動行リセット

lines[].lineReset は任意boolean（省略false）。trueの行をローカルでは kind: "line-reset" の制御オブジェクトとして再結合します。startがリセットの瞬間です。既存の正長区間との互換性のため内部endはstart+0.001秒とし、表示継続時間や歌唱区間には使いません。文字・音高は含まず、次の字幕グループの先頭を上段へ戻します。旧読込側は未知フィールドを拒否するため、適用にはv3.0.12以降を使用してください。
