# SINGROOM — 開発・設計・UI引き継ぎガイド

v3.7.0: 精度変更と測定条件はPRECISION-REPORT.md、変更はCHANGES-v3.7.0.mdを読む。
既存のPlayer/曲時計/evaluate/任意Pythonを再利用。新規環境は通常採点もOFF、既存設定は維持。
live YINは40〜4000Hz/約16kHz計算、マイクの帯域35〜4500Hz。範囲拡張をCREPEの能力と混同しない。
メロディ標準はtorchcrepe full（40〜2000Hz）、登録済みPESTOは比較用。別の高精度既定を名乗らない。
f0_validationは参照MIDIを受けず実波形だけを検証、元model_midi/model_confidenceを保持する。
異なる推定方式のconfidenceを平均しない。新ノートconfidence=supported-fraction-1、
confidenceBySourceへモデル平均/波形周期性を分離。採点の最低基準confidence既定.5、manualEditedは確認済み扱い。
scoring-policyがPerfect等/最低基準の正本、通常/AIで共有。version3結果へpolicyとdiagnosticsを保存。
リズムを音程正解から推定せず実発声onsetsを使用。診断のタイミング差を物理遅延測定と呼ばない。
pitchAnalysisはpitch.localのanalysisが所有し、曲由来F0 JSONはUserData/mediaへ保持。OKMへ流さない。
再解析履歴のcurves[]もローカル参照検証する。F0はキャッシュ削除で消してよい一時録音とは別。
melody-referenceで手動/取り込み/削除区間を既定保護。全体/区間再解析とも、OFFでの置換は確認する。
区間解析は外側を不変にする。分離モードでは全曲分離後にF0の区間を切る。元音源候補の自動採用禁止。
キャッシュはモデル版/hash/方式/区間/平滑化/波形検証/信頼度定義を含む。解析変更時に対応キーも更新。
AI中止はqueued/upload/実行中に対応し子プロセス終了後に削除。中止と完了の競合で履歴を上書きしない。
AIのelapsedSeconds/RTFはPython起動/import/検証込み、inferenceSecondsと区別する（v3.6記述より優先）。
AIセットアップは既存imageio-ffmpegも確認。npm依存やモデル重みは今回追加配布しない。
test-v370.mjs/alignment/test_precision.py、scripts/benchmark-{scoring.mjs,melody.py}が再現入口。
合成5音/CPUの改善を実歌唱・コーラス分離・GPU実機に一般化しない。未計測のモデルを劣ると断定しない。

v3.6.0: AI採点は接続済み（旧「未接続/有効化保留」の記載より優先）。
AI OFF時はPCM録音もPESTO importも行わない。通常結果を先にhistory.resultsへ保存し、自然終了時だけ
ai-recording→ai-scoring-service→ai_scoring_worker→pesto_backendで実音声を再解析する。
aiResultsは履歴の独立した追加項目であり通常結果・ランキングを置換しない。削除済み履歴を復活させない。
録音は既存workletの重なるPCMを16kHz/曲時計へ配置（連結禁止）、pause中は停止、seekで未来を破棄。
segmentsのtempo/keyを保持し、scoreAiFramesがテンポによるF0変化を戻しキーを基準へ反映する。
休符/コーラス/間奏は除外。実PCMのRMSを使いPESTO amplitudeをRMSと偽装しない。
最大10分/4マイク、1モデル実行ずつ、CPU2スレッド・8秒窓、GPUメモリー50%/OOM時CPU再試行。
公式ZIPへモデル/任意環境を入れない。setup-ai-scoringはpesto-pitch2.0.1、明示確認後のモデル登録が必要。
既定モデル登録は検証済みSHA-256だけ。torch.loadのpickle危険性を隠して任意ファイルを自動ロードしない。
UserData/cache/jobs/ai-UUIDの録音を終了/失敗後に削除、process.jsonとaiScoringBusyで更新/削除/重い解析と排他。
結果画面の更新はfinishTokenで別歌唱への混入を防ぐ。閉じた後も追加結果は保存しrefreshを中継する。
AI-SCORING-STATUS.md/test-v360.mjsを読む。合成音の実PESTO CPU検証を実歌唱品質/GPU実機保証へ一般化しない。

v3.5.0: localesの選択はlibrary.settings.language優先、初期値config.json。HTML/configを同じ言語で返す。
翻訳を前提に分類はテキストではなくDOM IDで解決。setup-removeはloopback/固定pipパッケージ名/ジョブ保護、
共通モデル等を無差別削除しない。settingsヘッダーはmenu-uiに明示依存。timeline-lanesは最大8、満杯はUndo単位全体を戻す。
profileSummary内の設定ボタンは再描画前に退避してから戻す。test-v350.mjs参照。

v3.4.0: rollingItemsはreset位置をまたぐcueを捨てない。splitCueKeepingTextは読み/パートを維持して両区間へ本文を残す。
timeline-panesのdividerは高さ比のみ、noteSVGはviewport以上へ延長して座標変換は維持。
setupReadinessは別プロセスでfind_spec/metadataを読みモデルをロードしない。失敗時は未確認として再導入操作を残す。
echoCancellationはsettings保存とマイクテストの双方へ渡す。test-v340.mjsを参照。

v3.3.0: ユーザー内の切替はdata-profile-viewを使う。data-viewは全体画面遷移に予約されている。
settings-sidebar.jsはsections.jsへ明示依存（JSON読込のtop-level awaitによりimport記載順だけでは不十分）。
採点はsectionのページでsetView('scoring')を経由。AIは未接続なので有効化保留。
setup-storageの容量はPython環境/モデルだけ、リンクは辿らず未測定を明記。曲素材を数えない。

表示文言の分離は[LOCALIZATION.md](LOCALIZATION.md)。日本語JSONを正本にし、UI内へ同じ文言を再埋め込みしない。曲/歌詞/ジャンル等の保存値を翻訳しない。静的HTMLはserverがi18nマーカーを解決してから提供。起動経路の理由は[LAUNCHER.md](LAUNCHER.md)。

v3.1.0: ソース整形は[CODE-STYLE.md](CODE-STYLE.md)、版番号と配布は[VERSIONING.md](VERSIONING.md)を読む。原則4スペース、Prettier/Blackを開発環境だけで使用。データ・第三者コード・LICENSE本文は整形しない。v3.0.17相当の未配布変更をv3.1.0へ収録したため、下のv3.0.17記録とv317モジュール名は履歴識別として残す。

分析基準：v3.0.0（v2.18までの記録を含む） / 2026-10-11。以下のパスは、このファイルがあるSINGROOM本体を基準とする。
これは将来の理想設計ではなく、実際のコードから読み取れる現状と、現状を壊さず変更するための判断基準である。数値・挙動を変更したら関連テストとこの文書を更新する。ユーザーの最新の明示的な要望を優先する。

v3.0.17: 編集UIの最新ルールはEDITOR-DESIGN.md。戻る/保存は上部、メニュー左詰め、曲編集は全体スクロール、プレビューは画面内固定。timeline-panesは同一モデルの二つのSVG表示と固定時間目盛り、イベントを正本座標へ変換、ドラッグ中のoriginを維持。二重モデル/時計禁止。空白dblclickは解除のみ、scrubで選択を捨てない。file input cancelはdialog cancelと区別。chorus/kind=interludeを音符でも保持しnoteAt/evaluate/drawで採点除外。editorWheel/Follow/Unified/MainPreviewはsettingsへ保存し更新後も保持。lineupVisible=false後のintro publishで予約案内を再表示しない。test-v317.mjs参照。

v3.0.16: 最新の明示要望によりプレビュー/曲情報編集はPC優先。詳細は[EDITOR-DESIGN.md](EDITOR-DESIGN.md)を読み、v316.cssの局所ルールを使用。検索/予約のタッチUIへ小型化を広げない。editor-workspace.jsはsections.js後に既存DOMを移動（ID/handler維持）。用途別detailsメニュー、選択項目とプレビューのgrid、曲編集カテゴリrail。新規のプレイヤー/時計は禁止、bindTimelineTransportで既存seek/toggleと25ms通知へ接続。timelineAudioは非表示で保持。タップ同期の同一DOM移動を維持。MIDIグリッドと拡大時の時間目盛りは表示のみ、ヒット判定と時刻を変更しない。タイムラインの高さ変更/スクロールバーは編集画面だけ。曲フォーム必須入力invalidで対象カテゴリを表示。test-v316.mjs参照。

v3.0.15: 取り込み予定はtimelineのpendingNotes/pendingBoundsとして保持し、notes/cues/reference/historyへ混ぜない。cleanMidiOverlaps済みの候補をopacity .32・pointer-events:noneのSVG groupで描画。音高範囲と表示時間は候補を含めるが、音源なし再生の終端contentDurationは候補を含めず追従による延長ループを防ぐ。melodyOffsetを仮表示と確定で共用。timelineImportFollowは指定位置モードのみ有効、既定ON、OFF時のみ秒数入力可。seekと既存25ms時計でtransformを更新し音符全体を毎フレーム再描画しない。確認中は位置を固定、取消時は追従再開。importTicket/serialで古い解析の完了を無効化、取消/close/確定で仮表示を消す。取り込み操作欄・ファイル選択はdata-transient。contextmenuはtimelineDialog.open中だけdocument captureでpreventDefaultし、伝播は止めず独自menu/右ドラッグを維持。左pointerdownで既定フォーカス移動を防ぎSVGへfocus、↑↓の長押しだけrepeatを許可。テキスト/数値入力欄のネイティブ操作は維持。既存handleTimelineKeyの半音変更/複数選択/Undoを共用し別実装しない。タップ同期はtimelineSharedPreviewとtimelineTransportSlotの同じDOM要素を移し、別プレイヤーや時計を作らない。親とnextSiblingを記録し、閉じる/主編集終了時に戻す。移動はinsertBeforeを使う（EdgeのmoveBeforeではmodalのinert境界を越えるとネイティブ再生バーが空になるため）。移動で停止する旧ブラウザーはserialとmain.openを確認して元の再生位置・再生状態だけ復帰。v315.css/test-v315.mjs参照。

v3.0.14: 子音対策は描画の補間ではなくscoring-observations.unpitchedGapsをevaluateのcoverage/longTone母数へ適用。最大200ms、前後confidence>=.75、相対音程差<=.9半音、同一/連続noteIndex、前後音量の12%以上（最低.0005）の有音で囲まれる欠測のみ。1音符の観測フレーム25%を上限とし、無音/長い欠測/不安定な境界は免除しない。音高を捏造せず、表示や技法の測定値は変えない。melody-importはMIDI/UST/USTXの共通読み込み。指定位置取り込みは先頭音符を指定秒へ合わせ、そのフレーズ全体の区間を置換し両側の交差ノート断片を保持。字幕は不変、Undoは1件、復元基準も取り込み結果へ更新する（復元基準は既存通りUndo対象外）。標準ジャンルの削除不可は維持し、editorもgenre-settingsの確認dialogを共用。recentTagsはlibraryルートに最大100件、タグ変更/新規曲保存時だけ更新し自動読み生成などで順序を変えない。候補は10件、検索は全knownTagsから絞る。mix.melody/settings.melodyVolumeはguideと独立、未設定時は従来MIDI代用(.18)、ガイド音源があれば既定0。予約guide OFFはメロディも初期0。音量操作は既存commandChain/pendingMix、melodyVolume保存はmelody操作時のみ。他操作で既定を固定しない。guideAvailabilityをstateへ載せ、データなし/非演奏中は各リモコンをdisabled。隠しrangeのstep=1で18を20へ丸めず、±ボタンは5刻み。v314.css/test-v314.mjs参照。

v3.0.13: pitchは初期周期の整数倍（比>1.8、整数差<.08）を独立候補から除外する。基準音への吸着で実測音高を捏造しない。trackerは基準変更で古い中央値/跳躍保留をリセット、持続中だけ入力gateを65%へ下げる。最大2フレームの有音不確実性は表示のみ補完。evaluateはuncertainも母数へ含め、同音符の両側が実測で130ms以内の単発不確実性のみcoverageから免除。音符両端最大80ms/長さ15%は音程重み.4。技法用rawMidi、手動/自動遅延、休符除外は維持。test-v313.mjsの合成検証は実歌唱品質保証ではない。

## v3.0.0 現行公開仕様（過去の記載より優先）

v3.0.12: 字幕の空き時間による自動リセットは廃止。kind=line-resetのcueを手動配置、startが有効位置、内部end=start+.001は既存正長schema用で表示区間ではない。幅96px固定、伸縮から除外、移動/コピー/Undoはcue経路。OKM lines[].lineReset booleanとlocal documentを再結合し、解析・タップ同期には渡さず結果適用時に保持。rollingItemsがマーカー前後を分離、先読みも越境せず各グループはslot0から。描画は主画面/編集/メインプレビューで共通。timeline-operationsにスナップ（8px相当）、音符の隙間連結、接続字幕の境界検出。連結は選択音符のみ、未選択音符をまたいで広げない。端ハンドルは幾何判定をband bodyより優先、オブジェクト端そのものの個別伸縮を復活させない。境界ドラッグは同laneで時刻が接続している字幕だけ、両側と単語時刻を1 Undoで変更。ふりがなは未生成時も漢字run単位に手動追加、words[].rubyと行rubyを保持。分割はかなアンカーを利用、漢字内部は読みを仮配分し元をreadingCandidatesへ残して修正可能にする。Ctrl+Aは入力欄のネイティブ動作を奪わない。ホイール切替/メインプレビューはdata-transient、MIDI待機/発音表示を再導入しない。previewは既存認証SSE relayの一時メッセージ、表示3行のみ・音声なし・待機中のみ、120ms間隔、閉じる/解除/切断2秒で消す。Player/queue/保存には触れない。v312.css/test-v312.mjs参照。

v3.0.11: ホームは1段目が歌手名/曲名検索の2列、2段目がランキング/ジャンル/履歴の3列。v311.cssの6列グリッドで検索span3、他span2。小画面も同じ順番と段組みを維持する。

v3.0.10: playhead専用hitを撤去、空白左押下のscrubbingで追従。新規にgrabを戻さない。preserveUncertainAlignmentは未評価/未一致/partial行と単語を元の時刻で保持、timing_preserved/displayMatchedで既存表示を維持し診断matchedを偽装しない。欠落行を捨てない。rolling lyricSlotsは実際の空き区間後にslot0から再開。dialog-dirtyはopen snapshot/数値正規化/ファイル+モデルを比較、初回非同期prefillは入力前にbaseline更新、ユーザー操作とcommit(touchDialog)で固定。previewの一時操作はdata-transient。trusted Escapeはmenu-uiに任せ、timeline oncancelはsyntheticだけ閉じる。trackerは3フレーム中央値・一瞬の跳び抑制、1フレームの不確かな有音だけdisplay bridge、uncertainを得点から除く。rawMidiの信頼できる変調は技法に使い安定性は平滑値。songRangeはキー込みMIDIから新結果へ保持、combineでも維持。技法は全micノーツ後に描画し大きな色付きマーク/ラベル/発光、canvas高さを確保。v310.css/test-v310.mjs参照。実マイクで商用機同等と断言しない。

v3.0.9: pitchの周期候補はconfidence>=.75で基準に最も近い1つを選ぶ。休符は音量活動のみ確認しpitch/framesを追加しない。evaluate/recognizedNotesでも休符と時間重複を除く。歌声を基準位置と認識位置の2本で塗らず、各micの認識ノーツだけをレーンに描く。melodyCenterは現在/次の基準を時間依存で平滑追従。最新要望でplayheadの左押下追従を復活、物体端伸縮は復活させない。timelineSyncDialog/timelineTapDialogは別modal、同一時計/Undo/contextを維持。confidenceは上の行/単語一覧。復元はmode→ドラッグ区間→実行。rt確定にはaddEventListener focusoutを使用しonfocusoutプロパティだけにしない。readingManualを保持し、ruby補完で他行の手動読みを上書きしない。旧URL編集推奨はsong-status、背景対応は登録ファイル/ローカル一覧で確認。v309.css/test-v309.mjs参照。

v3.0.8: timeline-tools-modelの区間復元は境界を切り分け区間外を保持。旧曲はscoreSourceのローカルMIDI/UST/USTXを一意トラックのみ読み復元基準にする。referenceLoadingを待ってpreviewを開き、editorSerial/referenceRevisionで古い読込を拒否。melodyOriginalは読み込み/生成で更新しポインター編集で上書きしない。音符本体はpitch.local.originalNotes、復元用歌詞はlyrics.local.melodyLyrics、原文はrawTextへ保存しOKMへ入れない。原文textareaと編集済み字幕は別。倍率/offsetは旧曲を開く時一度だけcueへ適用し保存は1/0。同期・confidence・タップはtimelineDialog内、共通時計とUndoを使用。旧手動行/2点/倍率/displayAt編集UIを復活させない。canvasは空白クリックでseekのみ、playheadはpointer-events:noneでhit領域なし、オブジェクト端はresizeせず移動、伸縮は専用barのみ。右クリックとdblclickはcue/note領域を分ける。rubyHTMLをSVG foreignObjectに使い漢字読みだけを表示。タイムライン編集中もalignment revisionを更新、閉じるとeditorの解析contextへ戻す。test-v308.mjs/v308.css参照。

v3.0.7: editor-mediaのvisualForPlaybackは分離伴奏へ切替時に元のmp4/webmを独立したvisualとして保持。restoreSeparatedVideoは再生URL=instrumentalSourceかつvisual未指定/sameの場合だけ保存済み解析動画を復元。明示file/backgroundは維持、元ファイル削除なし。編集・再生で同じ関数を使用。test-v307.mjs参照。

v3.0.6: timeline-preview-modelにキー判定、音源解決、音高欄表示、ズーム基点、動画時計を集約。dialog captureで非テキスト操作部品のSpace/矢印などを編集ショートカットへ送る。入力欄・読み・メニューは独自操作を維持。MIDIチェックだけでplayしない。波形/再生のsourceは独立、editorのsource/playback/vocals/visualから解決し、曲設定を変えない。source Promiseを共有し失敗はキャッシュしない。waveTicket/playTicket/serialで古い結果を拒否、閉じた後のplayを禁止。MVは無音・同一時計・offset、paused時の同位置seekを繰り返さない。左ドラッグのplayheadと右クリックのmenuTimeを分ける。横倍率は再生バー位置を基点。歌詞なし音符の主欄はmidiで、数字をlyricに保存しない。音符歌詞の新規入力は追加サブメニュー。v306.css/test-v306.mjs参照。

v3.0.5: 更新チェックの意味は「検査成功後に自動適用」、ウィンドウ再表示ではない。updateAutoApplyは検査前に表示・初期OFF。ONは検査前に適用まで確認し成功後startUpdate(true)、OFFは検査で止め手動の適用確認。検査中のファイル/チェックを固定、適用開始前にwaitingを立てる。検査/適用失敗は操作を復帰。新UIはreopenWindow:falseを送信し画面再読込だけ。旧クライアントのウィンドウ指定は互換性維持。test-v305.mjs参照。

v3.0.4: timelineの複数候補はtimeline-submenuに集約、triggerはクリック/ホバー/右矢印で開き、兄弟パネルを閉じる。小画面はインライン展開、画面外へ出さない。CAPTION_PARTSの非赤を白文字に対して4.5:1以上の濃色へ変更しID/記号は維持。caption-reading-editorは下のrtを直接編集、Enter/blurで1 Undo、Escは取消。wordの辞書読みと時刻を維持、読み関連の古いmora/phonemesを破棄、rubySourceを外して手動読みが再保存時に上書きされないようにする。編集欄のコーラスは読みの修正用に表示し、歌唱表示は非表示を維持。v304.css/test-v304.mjs参照。

v3.0.3: reopenWindow/touchWindowはbooleanで受け、更新後のAPI応答確認後にupdate-windowsでブラウザーを開く。失敗はsuccessのwarningにし更新を巻き戻さない。文章分割はtimeline-split-uiで確認後に1 Undo。splitCueの任意textIndexはコードポイント数、UIはgrapheme境界から変換。spaceBefore/spaceAfterは字幕のboolean、初期OFF、本文に混ぜずOKM表示情報へ保存。captionWithRubyで読みを描画、語途中の分割は候補を保持し推測しない。file-choicesは既存参照と新規filesを分ける。guideForSaveは明示解除だけnull、音源/映像変更で解除しない。保存済みguideのpreviewを復元。v303.css/test-v303.mjs参照。

v3.0.2: KRKの取り込みも廃止。krk.mjs/krk-ui.jsを復活させない。既存曲はdata-storeで保持し未変換ライブラリーを起動時に分離保存する。OKM出力はokm-ui.js。音声出力はuser-errors.jsのselectOutputへ集約し、未接続なら標準へfallbackして対処を通知。userMessageは既知の操作エラーを日本語化し未知の詳細を捨てない。people-pickers.jsは各名前欄の直下で検索/選択し直接入力も維持。コーラスは読みを削除せず描画時だけ抑制。test-v302.mjs参照。

v3.0.1更新修正: prepareUserDataは未移行ファイルだけをコピーし、更新結果でdataが既存でも移行を省略しない。models/cacheの内部「ファイル」リンクだけはrealpath境界を確認して実体をコピーする（ディレクトリ・外部リンクは禁止）。使用中のbrowser-profileは原位置に残す。update-workerで移行を終えてから再起動し、旧/新双方の結果パスとrestart.logを残す。移行先・元データは上書き/削除しない。CHANGES-v3.0.1.md参照。

- 本体はGPL-3.0-only。第三者依存のLICENSE/NOTICEをGPLへ書き換えない。公開判断の範囲・未確認事項はAUDIT.md、モデルはMODEL-LICENSES.md、全依存はDEPENDENCIES.md。
- 標準はローカルの音源・映像・歌詞だけ。YouTube/niconico取得、yt-dlp、歌詞サイト/API、埋め込み、旧KRK書き出しは廃止。後方読み込みの旧ソース識別子や下記歴史説明を機能復活の根拠にしない。
- data-store.mjsがUserDataとlibraryの読み書きを所有する。readLibrary/writeLibraryを必ず使う。lyrics.local（文字/読み）、karaoke.okm（番号/時刻/区間/表示）、pitch.local（旋律）、media.local.json（参照）へ分離。UIは再結合結果を既存song.cues/notesとして使い、分離を表示の全面改造へ広げない。
- public/karaoke-data.jsのOKM許可項目を守る。本文・単語・読み・音素記号・音高を共有形式に入れない。未知項目を黙って捨てず拒否する。データのライセンスは任意で本体から独立。詳しくはOKM-SPEC.md。
- local-content.mjsで入力/参照を検査する。UserDataのmedia/backgrounds/standby-videos以外へ抜けるパス、URL、symlinkを許容しない。旧URL曲は保存を残しローカル再指定を促す。
- UserDataと旧data/media/models/cache等をテストで初期化・配布しない。初回移行はコピー、元フォルダは残す。runtime/pythonは既存セットアップ位置を維持し更新から保護。SINGROOM_USER_DATAが指定された検証環境へ実利用データを自動コピーしない。
- npmの既定依存はqrcode/yauzl/yazl/yaml。kuromoji/cheerioは撤去、読みは任意Sudachi/手動読み。AI環境、辞書、重み、FFmpegは公式配布非同梱。コードライセンスと重み/辞書/nativeを混同しない。
- scripts/audit.mjsとbuild-release.mjsが公開の収集範囲を決める。全フォルダを丸ごとZIPにしない。同じ版の完全なsource.zipをWindows ZIPと必ず同時提供する。ソースのroot LICENSEとWindows版LICENSE.mdは同じ完全GPL本文。旧updaterの許可パスに合わせWindows版legal本文はpublic/legalへ配置する。
- CIで依存/秘密情報/禁止成果物を検査する。Unknown/Customを互換と推測しない。Gitの履歴と実モデル条件が未確認ならそのまま明記し、非同梱にするだけで利用条件確認済みとはしない。
- 関連モジュールを確認し最小変更。暗色・ピンク、既存のタブレット/主画面役割、予約確認、タイムラインUndoと既存操作を保つ。test-public.mjs、ローカルAPI検証、既存JSテスト、alignment/test_*.pyを必要範囲で実行する。実マイク/GPU品質は合成テスト成功から推測しない。

以下はv2.18までの詳細な設計記録です。URL機能、kuromoji、KRK書き出し、旧data保存先の説明はHistorical / supersededです。他のUI・採点・予約等の設計は現行コードと照合して利用します。

## 最初に読む短い原則

### v2.18追記（2026-10-11）

- midi-model.jsはブラウザーとKRK共通のMIDI書き出し、単音化、位置表記。cleanMidiOverlapsは入力を変更せず開始順へ整列、次の開始まで前の末尾を切る。同時開始は長い方、同長は元の順で最初を残す。part/lyric/tempo等を保持し、削除区間・元の音符番号・音高をrepairsへ返す。単音採点の前提は維持する。
- タイムラインを開く時、MIDI取り込み時、反映・書き出し時に自動整理する。位置一覧のボタンでseekしスクロールする。Undoで復元できるが次の反映/書き出しで再整理する。元の曲は曲保存まで変更しない。
- 正の音符長を受け入れ、全体伸縮の100ms下限は撤去。ドラッグの最小正値は1μs（字幕は従来値）。SMF出力は従来PPQ480/tempo500000、約1.04ms単位、極短音符は最低1tick。JSON内の精密時刻とMIDIの量子化を混同しない。
- timelineImportは既存parseMIDIを使い、明示トラック選択＋既存音符置換確認。字幕・音源は保持。applyは既存setNotes＋generatedScoreの経路で保存し、取り込み元の外部パスは保存しない。書き出しは未保存の編集結果をBlobで保存。SMFは音高・時刻、歌詞/パート等を共有する場合はKRKを使う。
- UI追加はv218.css、既存の暗色・12px角丸・ボタンを維持。整理一覧は編集画面内でスクロール可。test-v218.mjsとtest-v27.mjsの画面ハーネスを更新。依存追加なし。

### v2.17追記（2026-10-10）

- 自動同期画面は新規分離を行わない。ctx.vocals()は現在の生成済み音声または保存済みguideVocal。明示選択時だけそのmediaファイルをsourceへ渡し、元の字幕解析音源は維持。無い場合は処理を始めず案内。Sudachi候補生成ボタンは字幕・同期の項目。
- duty_percent既定50（10〜100）、memory_percent既定50（10〜90）。計算の合間の休止とPyTorch allocator上限でありGPU使用率の厳密な固定ではない。Stableのprogress_callbackで休止、CTCは呼出しの間で休止。アンカー無しの曲全体CTCはCPUへ退避、行内は選択デバイス。CPUスレッド1〜4。GPUメモリ不足はCPU再試行。端末別の効果は未測定で保証しない。
- alignment進捗はpercent（全体・サーバー側で後退を防ぐ）、step、step_percent。モデル読み込み／取得など割合不明時はindeterminate。存在しない進捗を均等なタイマーで捏造しない。Stableの内側進捗を実行項目へ表示する。
- remoteのmix操作はcommandChainで非同期の保存を直列化。pendingMixで最後の入力値を表示し、主画面から一致値が届くか4秒で解除。Playerはmix変更を保存前にもpublishする。画面ごとに別の音源／時計を作らない。
- BGM tracks[].volumeは0〜1、既定1。旧単一形式はstandbyTrackVolume/resultTrackVolumeで互換。全体bgmVolumeとの積を再生ゲインにする。待機素材はsettings.standbyVideos[url]={enabled,volume}、未指定はON/1。settings保存時に確定、ファイルは削除しない。待機音声優先は従来通り。
- favoriteはtoggleFavoriteでゲストをサーバー側も拒否する。ゲスト情報ページは声域・おすすめ・お気に入りを表示しない。採点結果・履歴自体は保持する。通常ユーザーの情報は影響させない。
- technique-marksの色は技法で固定、ノートの色はマイク。元の独自形状とラベルを維持。YouTube操作UIはsyncYouTubeとopeningYouTubeで常時表示する。
- 最新追加CSSはv217.css。既存の暗色・ピンク・12px角丸と入力形式を維持。依存追加なし。

### v2.16追記（2026-10-10）

- BGMの編集はbgm-ui.js。standbyBgmsは{url,name}配列（空配列は解除）、resultBgm/resultBgmNameは独立。旧standbyBgmも読める。選択済み参照と追加予定ファイルを分け、保存時だけmediaへコピー。解除で共用素材を物理削除しない。更新はdata/mediaを保護する。ファイル入力の空欄を未登録とみなさない。
- メイン画面にenableAudioボタンはない。ブラウザーの自動再生制限時はメイン画面のクリックで再試行する。待機動画に音声がある場合の優先は維持。複数待機BGMは終了イベントで登録順に再生し、結果BGMは毎回先頭から。
- mic.hadSoundは曲の一回の歌唱中ラッチ。無音になっても有効のまま、歌いなおしでのみ初期化。全無音時の最低1マイクは維持。v2.15の無音2秒待機仕様よりこの最新仕様を優先。
- performance-model.jsはBGM互換、採点オフセット、結果集約、音程色、紹介プレロールの純粋モデル。結果集約は有効マイクの平均、履歴は個別を保持。技法が無ければレーダー4軸。声域は従来の文字とピアノ双方。
- technique-marks.jsは独自線形状。商用製品の画像をコピー／トレースしない。フォールは基準音から終端の下降を検知するヒューリスティック。実マイク品質の保証はしない。根拠と限界はRIGHTS-NOTES.md。
- 早い歌詞は再生開始前に曲紹介4秒。歌詞の同期時刻そのものを移動しない。終了処理は映像を直ちに隠す。リモコン操作の表示はstageControlNoticeで主画面に出す。
- お気に入りはusers[].favoritesの曲ID配列、/api/change action=favoriteで保存。ユーザー更新時に既存favorites/settingsを保持。予約表示の副文は歌手名。予約のガイド既定は小(.18)、明示OFFは保持。
- MIDI notes[].partは字幕と同じパートID。複数選択への変更・Undo・KRKメタデータで保持。MIDI音符の重なり許可を勝手に広げない。タイムラインの背景／戻る／Escape／キャンセルは確認し、確認後のsynthetic cancelを再確認しない。
- 最新追加スタイルはv216.css。設定・編集はスクロール可、既存のsections.jsのカテゴリー見出しを使う。依存ライブラリ追加なし。

### v2.15追記（2026-10-10）

- mic-latency-model.jsは音量による入力の活動と合図への応答を扱う純粋モデル。無音2秒で待機、入力は閉じず復帰を検知。最低1入力を表示。結果は曲中に入力しきい値以上の音があったマイク（全無音時は1つ）。音程認識失敗と無音を混同しない。
- mic-test.jsの遅延測定は可視合図6回＋音の立ち上がり。前に静かな区間が必要、1500ms以内、3回以上の近い応答を平均して10ms単位。解析窓・受信待ちは除く。人の反応時間も含む推定値で物理機器遅延そのものではない。反映は未保存フォームへ、設定保存で確定。終了/画面を閉じる/機器変更で測定も停止。
- 歌唱中のmicLegendは手動設定値からの自動補正差分（±ms）のみ。手動値は設定で確認。採点用latencyは従来通り合計値。
- playBgm('result')はsink設定待ち後にserial/phaseを検査してcurrentTime=0。同じURLでも毎回先頭へ。待機動画の音声優先は維持。
- 検索結果カードはscrolling flexの縮みを禁止し、曲/歌手の共通縦配置を末尾CSSで指定。detail-managementはsong-page-header右側、IDと既存動的別版ボタンを維持。
- 伸縮バーは端で伸縮、内側で選択種別の範囲移動。moveTimelineItemsは字幕words/mora/displayAtも動かし最初が0より前にならない。1ドラッグ1Undo。選択なしでは同種別全体。音高・長さは変えない。
- introduction-uiの「読まずに閉じる」も自動案内の既読保存経路へ。新規walkthroughのスキップと区別。v2.14.1はv2.14を基に不具合修正のみ、v2.15と配布ZIPを分ける。既配布ZIPを差し替えない。

### v2.14追記（2026-10-10）

- 曲ページのdetailDurationは曲名の上。detail-metadata-rowは作曲/作詞/年とプレビューを横並び。detail-managementは編集/別バージョン登録の共通コンテナー。memoは内部と編集/KRKに保持し曲ページではhidden。rangeの左右を−/＋のボタン端に合わせ、原キーボタン幅は含めない。並ぶボタンの高さはグループ内でそろえる。
- menu-ui.requestCloseはaddDialogにも確認必須。背景タップ・戻る・キャンセル・trusted Escapeを同じ経路へ。確認用のsynthetic cancelを再度確認して無限ループにしない。保存成功時は編集を直接閉じてよい。
- vocalAnalysisSourceは字幕のanalysisSourceと独立した歌入り音源（file/youtube/niconico、nullで字幕解析用を利用）。生成したinstはinstrumentalSource（file）へ保存。useInstrumentalを明示選択した保存だけ再生音源を差し替え、元の歌入り音源を解析用に保持。未保存の生成結果で既存曲を黙って変更しない。
- worker.separateはvocals.wavとinstrumental.wavの両方がそろったキャッシュのみ再利用。Demucsのno_vocals.wavを伴奏へコピー。separate/melodyの結果にinstrumental_urlを追加。instの公開名はinst-<hash>.wav。旧単独ボーカルキャッシュは再生成。実曲の品質は未検証のまま保証しない。
- KRK v3はvocal-analysisとinstrumentalを追加（最大7role）、独立解析URL/素材を正規化・検証・インポート。v1/v2を引き続き読める。クレジット・再配布警告は曲ページ非表示でも省略しない。
- setupStorageSummaryは説明文より上。confirmMenuは任意summaryをtextContentで先頭に強調し、通常確認ではhidden。容量は概算であり共通ファイルの重複を合計しない。

### v2.13追記（2026-10-10）

- auto-latency.jsはマイクごとの8秒窓、信頼度.85以上、音程変化4回以上、異なる基準音高3種以上でのみ推定。手動値±150ms内を探索し4秒ごと最大10msずつ変更。平坦な歌唱・不明確な極小値では保持。機器遅延と歌唱の遅れを区別できないため既定OFF。現在曲のメモリ内でのみ反映し手動値/過去フレームを上書きしない。
- 新規library.jsonはsettings.firstRunPending=true。旧ライブラリーはフラグがないので変更点を出す。introduction-ui.jsはメイン画面だけ自動表示、閉じる/スキップでfirstRunPending=falseとseenReleaseVersionを保存。設定から再閲覧可能。ブラウザーのlocalStorageを既読の正本にしない。introduction-model.jsの今回変更点はリリースごと更新。
- BPM補正はtimelineTempoOpenボタンでtimelineTempoPanelを開閉し、タイムラインを再度開く際は閉じる。

- 最新スタイルはv213.cssの後のv214.css。現行の色・角丸・操作名を維持。viewport-ui.jsは予約/ユーザー選択をページ化、曲/歌手検索・おすすめ・ランキング・歌唱履歴は大きい縦並び＋内部スクロール。固定操作画面を縮尺調整する。画面外の項目を単に切り捨てない。一覧の同一内容の再描画でページを戻さない。キューのPlayer時計・音源は複製しない。
- v2.13.1：スクロールを避けるのはタブレットの固定操作画面。v2.14から曲・歌手の一覧、ランキング、履歴にはスクロールを許可。設定・曲編集にはスクロールを許可し、sections.jsの折りたたみ項目を使う。カテゴリー選択ドロップダウン／フォームのページ化は禁止。form-pages.jsは撤去。字幕手動編集cueEditorにもviewportのページ化を適用しない。条件付きhiddenと既存ID・保存処理を維持。
- 検索キーボードは14列×6行。かなはcol3〜11、6行目にぁぃぅぇぉっゃゅょ。col12に上からわ・を・ん・濁点・半濁点・ー。英数は左下2列、右側の一字消す・消去・検索も2列。600px以下では独自キーボードを出さない。旧room-model.KANA_ROWSは互換のため残るが新しい配列に使わない。
- タイムライン上のSpaceは再生/停止。左右矢印は選択範囲の時間移動（.05秒、Shiftで.5秒）、上下は音符なら半音、字幕ならlane。入力欄内の矢印/Spaceは通常入力を維持。SVGのfocusはpreventScroll。数値はinputで有効時刻を即反映し、blurでUndoを一件記録。更新/追加/削除の旧ボタンはhiddenの内部操作として維持し、右クリック操作は残す。再生操作はタイムライン下、字幕プレビューは右上。横倍率5〜600。タイムライン内部の時間・laneの移動は編集キャンバスとして保持する。
- shared.youtubePlayerはsyncYouTubeだけcontrols=1。演奏画面のYouTube UI非表示設定を、タップ同期の編集用操作に適用しない。
- parseCaptionsは開始=終了の行を捨てず、次の厳密に後の開始まで延ばす。同一開始の複数行でも0長にしない。最後は5秒の暫定末尾。逆転した時刻は有効行へ偽装しない。
- 曲ページは予約3ボタンの上端をキー操作、下端をガイド操作に合わせる。別バージョン登録は曲編集の右に置く。ユーザー詳細のおすすめ/履歴は切替式、曲一覧はスクロール。
- UST/MIDI・ローカル音源・動画は曲保存時に/api/uploadでmediaへコピー。字幕は曲情報に保存する。選択して読み込んだだけでは最終登録済みではない。保存完了後に元ファイルを移動/削除できる旨を表示する。KRKの再配布警告を省略しない。
- melody.pyは連続MIDI値を約120msの窓で平滑化し、.8半音のヒステリシス＋80ms持続の変化を採用する。エネルギーがある同じ音程で挟まれた60ms以内の認識抜けのみ補完。無音の休符・持続する半音変化は残す。melody_smoothing=hysteresis-2とpipeline1.3.1で旧結果を再利用しない。
- 明示的WhisperXでは行/単語の両方をCTCで同期し、Whisperモデルを前提にしない。Auto＋syntheticは導入済みCTCとも比較し、一致単語数を優先。異なるモデルのconfidence平均を直接比較しない。比較失敗は元の結果を保持＋metadata.alternative_error。setup-whisperx.cmdは既存requirements-whisperx.txtを使い、system-serviceの明示ホワイトリストへ追加。
- セットアップ確認に環境/初回モデルの概算容量を表示。確定値や必要空き容量として断定しない。調査と未検証の境界はALIGNMENT-MODELS.md。日本語歌唱用SOFAは候補であり未同梱。実曲・実GPUの精度向上を未検証のまま保証しない。


1. 関連コードと同種の既存画面を読んでから変更する。
2. Existing patterns over new patterns. Minimal changes over broad rewrites.
3. 選曲→曲ページ→確認付き予約→主画面で再生、という導線を守る。
4. 再生時刻・予約の正本は主画面の `Player`。タッチ画面で二重に再生しない。
5. 歌詞の正本は取得・入力済みのテキスト。自動同期を文字起こしで置き換えない。
6. 保存済みの曲、手動の読み・時刻、素材、ユーザー、履歴を黙って失わない。
7. 純粋関数を再利用し、同じ字幕・検索・採点ロジックを画面ごとに複製しない。
8. UIは暗色、ピンクの主操作、大きなタッチ対象。外部テンプレートへの全面変更は禁止。
9. 失敗・未一致・未測定を成功や0点として偽装しない。
10. 変更した機能を検証し、配布ZIPに個人データ・トークン・試験素材を混ぜない。

## 1. プロジェクト概要

Windowsで動く、フォルダ移動可能な個人・家庭・小規模カラオケ向けソフト。ブラウザーを画面として使用し、ローカルのNodeサーバーと必要時のみPython解析を組み合わせる。JOYSOUND風の操作感を参考にした独自実装であり、同社の製品・採点エンジンではない。

主な利用者は、PCの主画面で映像・字幕・採点を見ながら歌う人と、同じPCの別ウィンドウやLAN上のタブレットで選曲する人。技術用語より「曲名検索」「予約して歌う」「字幕・MIDIタイムライン」のような作業名を使う。

主要機能：YouTube／ニコニコ／ローカル曲登録、歌手・読み・タグ・ジャンル検索、予約、キー変更、最大4マイクの独自採点、UST/MIDI基準音符、歌詞取得・同期・ふりがな、ボーカル分離→MIDI生成、編集プレビュー、ユーザー履歴・音域・おすすめ・ランキング、背景・待機動画・BGM、KRK共有。

開発方針は既存機能を保ちながら小さく追加すること。通常の再生・採点・辞書読みはPython未導入でも使用できる。AI解析は追加セットアップ・モデル取得が必要なオプション。ポータブル性と手動修正可能性を優先する。

## 2. アーキテクチャと状態の所有者

### 2.1 技術構成

- フロント：`public/index.html` とブラウザーES Modules、通常のDOM、CSS、Canvas、Web Audio、AudioWorklet。React/Vue、ビルド工程、TypeScript、UIライブラリはない。
- バック：`server.mjs` の `node:http`。Express等は使用していない。静的配信、API、ファイル保存、機能別ルートへの委譲を行う。
- DB：`data/library.json` というJSONファイル。SQL DBやクラウドDBではない。通常変更は読み込み→必要箇所変更→`.tmp`へ書き込み→rename。
- ローカル解析：`alignment-service.mjs` がポータブルPythonの `alignment/worker.py` を子プロセス起動する。重いモデルをNodeや画面の描画ループで実行しない。
- LAN：GETによるServer-Sent Events（SSE）＋POSTによるメッセージ中継。WebSocketではない。
- 起動：`start.cmd` → 非表示の `launch.vbs` → `launch.ps1` →同梱Node＋システムのEdge/Chrome。ブラウザープロファイルも `data/browser-profile` に置く。

### 2.2 主要ファイルの責務

| ファイル／フォルダ | 責務・変更時の入口 |
| --- | --- |
| `public/app.js` | 起動、view切替、検索とキーボード、ナビ選択色、予約確認、設定、主画面／タッチ画面の分岐、イベント連携 |
| `public/shared.js` | `$`、`api`、exportされるライブ参照 `db`、`reload/change`、通知、SSE channel、YouTube Playerの生成 |
| `public/player.js` | 再生状態機械、予約、メディア時計、マイク、字幕・音程描画、結果、BGM、次曲への遷移 |
| `public/editor.js` | 曲編集の作業コピー、UST/MIDI選択、歌詞取得、字幕編集、保存時の統合、解析・タイムラインとの接続 |
| `public/song-page.js` | 曲ページ、予約キー・ガイド設定、歌手への遷移、歌いだし／歌詞プレビュー |
| `public/model.js` | 検索正規化、HTML escape、YouTube ID、字幕パース・有効時刻・ruby・歌唱区間 |
| `public/catalog.js` | 固定ジャンル＋追加ジャンル、順序、タグ、歌手・作詞者・作曲者の集計 |
| `public/room-model.js` | 予約エントリー、キー範囲、並び替え、曲順、検索画面の表示条件、50音配列 |
| `public/search-utils.js` / `ranking-model.js` | ランダム推薦、未検索判定／累積歌唱回数ランキング |
| `public/discovery.js` / `genre-settings.js` | ジャンル・ランキングページ／追加ジャンル管理と確認ダイアログ |
| `public/engine.js` | UST/MIDIパース、音高推定、独自採点・コメント、音名。旧字幕パーサーも残る |
| `public/microphone.js` / `mic-capture-worklet.js` / `mic-test.js` | 入力・フィルター・追跡・時刻補正／サンプル取得／設定内テスト |
| `public/pitch-worklet.js` / `guide-audio.js` | 再生音のキー変更／三角波による小さなガイドメロディー |
| `public/results.js` | 五角形グラフ、点数・分析表示とアニメーション |
| `public/rolling-lyrics.js` / `ruby-parts.js` | 現行3行字幕／漢字と送り仮名のふりがな分割 |
| `public/alignment-model.js` / `alignment-ui.js` / `analysis-jobs.js` | 同期データの検証・変換／解析UI・単語修正／ジョブの開始・ポーリング |
| `public/timeline.js` / `timeline-model.js` / `timeline-edit-model.js` | SVG編集・音声プレビュー／BPM・音符計算／Undo履歴・字幕階層の移動・分割・貼付 |
| `cache-service.mjs` / `public/cache-ui.js` | 分類別容量集計・安全な削除／設定内の確認付き削除 |
| `public/users-model.js` / `users-ui.js` | ゲスト・履歴音域・推薦の純粋処理／ユーザー一覧・詳細・設定、予約時の歌唱者選択 |
| `public/sections.js` | 既存の編集・設定DOMをdetailsで分類。IDやイベントを維持してノードを移動 |
| `public/krk-ui.js` / `krk.mjs` | 共有内容の確認UI／ZIP形式の作成・検査・取り込み・MIDI生成 |
| `providers.mjs` / `readings.mjs` | 外部歌詞アダプター／同梱kuromoji辞書による読みとruby |
| `assets.mjs` / `public/assets-ui.js` | 背景・待機素材の一覧・追加API／設定UI |
| `room-service.mjs` | LAN認可、QR、SSE中継、直近主画面状態 |
| `alignment-service.mjs` | 解析入力検証、単一ジョブ実行、進捗、取消、ログ、Python境界 |
| `alignment/schema.py` | バージョン付き歌詞モデル、Sudachi、単調なテキスト対応付け、未一致判定 |
| `alignment/worker.py` / `melody.py` | 音声取得・分離・forced alignment・キャッシュ／torchcrepe音高列からMIDI |
| `alignment/setup.mjs` と `setup-*.cmd` | ポータブルPython、CPU/CUDA、モデル関連依存の導入 |
| `data` / `media` | ライブラリー、認可トークン、ブラウザープロファイル／アップロード・生成音源・MIDI・アイコン |
| `backgrounds/<カテゴリー>` / `standby-videos` | 曲中の背景素材／待機動画。歌のジャンルとは別分類 |
| `cache` / `models` / `runtime` | 再生成可能な解析データ等／モデル／NodeとPython実行環境 |

### 2.3 データの流れ

曲登録：フォームの作業コピー→必要なファイルを `/api/upload` →読み・字幕・音符を統合→`change('song')`→サーバーJSON保存→返された全ライブラリーで `db` 更新→`librarychange`＋他画面へのrefresh。

再生：曲カード→曲ページ→予約確認と歌唱者選択→`Player.command('queue')`→キューへ独立した予約IDを追加→idleなら自動で次曲→準備・紹介・再生→履歴→結果／待機→次予約。

解析：取得済み歌詞＋解析用音源＋方式→`/api/alignment`→Python→ジョブのresult→編集用cues・notesへ反映→利用者が曲を保存。解析完了と曲保存は別の確定段階。

### 2.4 状態管理

- 永続状態：サーバーのlibrary。`shared.js` の `db` はレスポンスで置き換わる。古い `db` のコピーを長期間保持して全体PUTしない。
- 再生・予約の正本：**主画面1つの `Player` インスタンス**。queueはメモリー状態でDB保存ではない。タッチ画面はPlayerを生成せず、commandを中継してstateを受信する。
- 画面状態：`app.js` の `view`、`keyboardOpen`、`selectedArtist` などと `body.dataset.view`／クラス。全画面の可視性を別モジュールから場当たり的に上書きしない。
- 編集：`structuredClone` した `original/cues/notes` 等。キャンセルで本番曲へ直接書き込まない。タイムラインの「反映」も、最終的には曲フォーム保存が必要。
- ユーザーを全画面で固定選択しない。ユーザーカードはプロフィールを開く操作。歌唱者は予約確認で選択し、独立したQueueEntryへ保存する。`currentUser()` は旧利用元への互換関数でguestを返す。古いlocalStorage `singroom-user` は使用しない。
- asyncの古い結果は `serial`、`editorSerial`、`previewSession`、tokenで無効化。曲を変えた後に前の曲の取得結果を反映しない。

影響が広がる変更：`shared.js`、`model.js`、`Player`の時計・phase、字幕スキーマ、DOMのID、CSSの読み込み順、KRKの許可フィールド。変更前に利用元を `rg` で調べる。

## 3. 実装方針

- 純粋関数のモデルと、DOM・音声・I/Oを扱う機能モジュールを分ける形が中心。Playerだけを独立した状態機械クラスとする。新機能のために全体をコンポーネントフレームワークへ移植しない。
- DOMのIDはHTMLと複数JSをつなぐ契約。`$()` はnull安全ではない。ID変更は全参照・テスト・CSSも確認する。import時にイベント登録するモジュールが多いので、部分HTMLだけで無条件importできると仮定しない。
- 類似の処理は既存の `effectiveCues`、`shiftTiming`、`rubyHTML`、`queueEntry`、`keyValue`、`allGenres`、`runJob`、`change` を使う。
- 新規分割は、独立してテストできる計算、別I/O境界、別画面のライフサイクルができたとき。単に行数だけを理由に全面分割しない。既存は1行に長い関数が多いが、可読性の低さを新規コードの目標にしない。無関係な全体整形も避ける。
- ユーザー文字列をinnerHTMLへ渡すときは `esc`／既存rubyヘルパー。HTMLそのものを歌詞・曲名として信用しない。
- async処理はtry/catch/finallyで操作ボタン・進捗を戻す。取得中の連打・キャンセル・別曲への切替を考える。音声コンテキストresumeはユーザー操作に結びつける。
- 中止・終了時はタイマー、マイクtrack、音声ノード、YouTube player、Object URLを該当モジュールの既存終了処理で解放する。
- エラーは既存のtoast、`addError`、解析statusへ日本語で表示。未一致はデータの状態として保持し、すべて例外にしない。画面を空にするだけのcatchは禁止。既存のBGM等の任意再生には例外的な無視がある。
- ログ：起動はconsole、解析は `cache/jobs/<id>/worker.log` にstderr末尾。Pythonのstdout進捗は `@@SINGROOM@@`＋JSON行というプロトコル。通常ログを同じ形式で偽装しない。OAuthトークン、QR認可トークンをログ・通知・コミットへ出さない。
- 設定は `library.settings` に追加し、UI初期値・保存・利用側・古いDBのfallbackを一緒に確認する。初期値は現状複数箇所にあるため一箇所の変更で済むと思わない。
- JSの変数・関数・DOM IDはcamelCase、クラスはPascalCase、ファイルはkebab-case。Pythonと解析JSONの主要キーはsnake_case。境界の既存名を気分で統一しない。
- スキーマ／キャッシュ関連では `lyrics_schema_version`、Python `SCHEMA_VERSION/PIPELINE_VERSION`、依存バージョン、KRK `version` を別々の意味として扱う。

## 4. UI / UXの判断基準（特に重要）

### 4.1 コンセプトと情報の優先順位

暗いカラオケルームで読みやすい操作パネルと、歌唱を邪魔しない映像表示が二つの主役。ピンクの主操作、濃紺・紫寄りの面、白の本文、灰青の補助情報を使う。一般的な管理ダッシュボードへ変えない。

操作画面は「次に歌う曲を探して予約」が最優先。曲追加・編集・書き出し・削除は控えめにする。歌唱画面は映像、字幕、採点時の音程ガイドが最優先。演奏中に左右上へ曲情報を常設しない。曲名等は開始と自然終了の短い紹介カードで表示する。

### 4.2 正本となるスタイルと上書き順

`index.html` は **style.css → v2.css → v22.css → alignment.css → v24.css → v28.css → v29.css → v210.css → v211.css** の順に読む。最新の有効値を確認してから編集する。`v24.css` は名前に反してv2.5〜v2.7の規則も含む。古いCSSファイルだけ読んで旧画面を復活させない。

現在は厳密なデザイントークン体系ではない。次の数値は既存コンポーネントを選ぶ手掛かりであって、全体へ一括適用する新しいテーマではない。

| 用途 | 現状の基準 | 新しく作る際の判断 |
| --- | --- | --- |
| 基本背景・文字 | `--bg:#101218`、`--panel:#191c25`、本文 `#f9f8fc`、`--muted:#9399ab`、`--line:#30333e` | 操作背景は暗色、補助情報はmuted。背景と操作面の区切りは主にborderで表す |
| 主操作 | `--pink:#fb447d`、`.primary`、太字700 | 保存・実行・予約等の主要操作に使う。すべてのボタンをピンクにしない |
| 状態色 | dangerは暗赤、エラーは `#ff879b`、低confidenceは `#ffc684` | 色だけでなくエラーメッセージや状態名を添える。ジャンルごとの新色体系は作らない |
| ボタン | 基本padding `11px 15px`、radius9px、border1px、hover `#393f50`、transition `.18s` | 通常は既存button／primary／danger／subtleを使う。タッチでは48px程度以上の既存対象サイズを維持 |
| 入力 | 暗色 `#10131b`、border `#363b49`、radius8px、padding12px、幅100% | label＋入力の既存形を使う。数値の単位と許容範囲を示し、flex/grid内ではmin-width:0を維持 |
| フォーム | label12px・margin14px、入力上margin7px、2列gridの横gap14px | 関連項目をform-gridへ。狭い幅での字幕・単語編集用の折返し規則を確認する |
| 余白 | 小操作のgap6〜9px、カード・フォーム12〜18px、主要面20〜30px | 同じ用途の既存クラスを再利用。独自の端数や巨大な空白を追加しない。厳密な8px単位設計だとは書かない |
| 曲・歌手カード | `.song.song-card`、radius12px、padding18px、border `#353d4f`、濃紫→濃紺gradient | 曲名が主、歌手が補助、全体を押せるカード。カード内に予約ボタン群を戻さない |
| ジャンルカード | 3列、gap20px、min-height150px、radius18px、名称と曲数を中央 | ホームの大きな選択枠に寄せる。長い追加名でも横へはみ出さないよう確認する |
| ダイアログ | 基本radius18px、padding30px、max-width95vw・max-height90vh、暗いbackdrop＋blur6px | HTML `dialog.showModal()` のトップレイヤーを使う。追加画面を独自absoluteパネルで置換しない |
| 設定分類 | `.settings-section` details、radius12px、padding14px、margin14px、summary19px/700 | 関連する項目を同じ分類へ。ID・form.elements・イベントを壊さない |
| 影 | 操作面は境界線中心。toast、待機orb、曲紹介は用途別の影がある | 一律box-shadowや歌唱画面全体の暗いシャドウを追加しない。タイトルのtext-shadowは視認性のため維持 |

### 4.3 文字・色・装飾

- UI基本は14px `'Noto Sans JP', sans-serif`。Webフォント取得処理はなく、インストール状況とfallbackに依存する。勝手に外部フォント配信を追加しない。
- 通常h2は23px、曲カード名20px（タッチ23px等）、曲ページ見出しはclamp(28px,3vw,44px)。分類・補助ラベルは10〜12px。単なる説明を見出しと同等の大きさにしない。
- 字幕は別系統の `--lyric-font`（標準游ゴシック）、`--lyric-size:3.5cqw`、weight900。フォントと進行色を利用者が変更できるため、固定色で上書きしない。
- 歌唱前：白い内側＋黒い外縁。歌唱済み：設定色（標準赤）＋白い外縁。二重レイヤーとclip-pathで左から右へ進める。字幕は一般的な影付き白文字に簡略化しない。
- マイク色は `player.js` の4色（ピンク／青／黄／紫）。基準ノーツは灰、合致した歌唱はマイク色、外れは暗赤。選曲画面の装飾色と混同しない。
- アイコンは既存の文字記号（♪、♫、↗等）やavatar.svgが中心。新規アイコンライブラリ・別の太さのアイコンセットを無断で追加しない。ユーザー画像はobject-fit:cover＋50%角丸。

### 4.4 レイアウト・ナビゲーション

- 主表示＋操作ウィンドウの構成。一画面モードはv2.8で廃止。`?touch=1` が操作専用画面。見た目を変えるだけでPlayerを両方に生成しない。
- 主画面はステージ、選曲・予約は操作画面。操作画面の検索キーボード中は選曲を広げる。曲ページ、ホーム、ランキング／ジャンルはviewごとの既存表示条件に従う。
- ホームは3列の大きな枠。ジャンル一覧も3列。ランキングはモーダルではなく、上に「ランキング」、下に曲カードを並べる独立ページ。
- 上部バーはホーム、曲名検索、歌手名検索、ユーザー、採点、予約、リモコン、停止等。ランキング／ジャンルはホームに残し、バーには戻さない。現在表示していない検索ボタンに選択色を残さない。歌手詳細も単なる検索モード選択と区別する。
- 検索中は50音キーボードの**右側**に推薦／検索結果を出す。未入力はランダム最大4曲、入力時は検索結果。検索確定後はキーボード・右側欄・検索入力を隠し、戻るボタンと曲一覧・並び順を表示。別の結果一覧をキーボードの下に重ねない。
- フィルターは検索横のボタンから開く。並び順は結果時。曲名・歌手名は上部ボタンで切替。キーボード非表示専用ボタンを再追加しない。
- 曲カードは曲ページへ。歌手カードは歌手ページへ。曲ページの歌手名からも同じ歌手集合へ移動。元のランキング／ジャンルへ戻れる経路を維持。
- 曲追加は控えめ、KRK取込は追加画面内、曲編集は曲ページの控えめな位置、書き出し・削除は編集の管理メニュー。今すぐ歌うボタンを復活させない。

### 4.5 操作・状態・アクセシビリティ

- 予約、停止、歌いなおし、次予約、予約順変更、取消は既存の確認導線を通す。取消と編集キャンセルを混同しない。削除系は対象と影響を表示する。
- hoverは既存button規則、選択状態はselected/aria-pressed、disabledはopacityと操作不可で表す。focus-visibleの体系は未統一で、多くはブラウザー標準。標準outlineを一括で消してはならない。
- 通知は `toast()`。上部中央の大きな通知、popover対応時はトップレイヤー、未対応時は開いているdialog等へ配置。高z-indexだけではdialogを超えられない。新規通知を画面下へ固定しない。
- ロード中は操作名・進捗／status・中止操作、取得ボタンのdisabled等を既存方式で示す。根拠のない百分率は出さない。
- 空状態は「予約はありません」「該当する曲がありません」「未設定」等、次の操作が分かる短文。曲がないことをエラー扱いしない。
- 結果は上に曲名・歌手、左に大きな点数、右に五角形、下にアドバイス・音域・分析。点数カウントアップとグラフ伸長は意図された演出。右下に結果表示の一時停止方法を表示する。
- 現行3行字幕は歌唱後約.35秒でフェードし、同じスロットへ3行先を入れる。旧1行字幕のフェードイン仕様とは異なる。勝手にスクロール式2行表示へ戻さない。
- toastは.25秒、レーダーは1.6秒のアニメーション。既存のprefers-reduced-motion対応を残す。ページ遷移・入力・予約へ派手な追加アニメーションを入れない。

### 4.6 サイズが変わる場合

750／850／900／1100px等の用途別ブレークポイント、clamp、dvh、cqwが混在する。統一ブレークポイントがあるとは仮定しない。ステージはcontainer-type:inline-size、字幕・音程ガイドは画面内比率で動く。

v2.8のタッチナビは可変列幅と折返し。スクロールバーを隠しても縦のスクロール操作は可能。600px以下では独自検索キーボードを隠してOSのキーボードを使う。長い日本語曲名、追加ジャンル、12〜13インチ横画面、狭いスマートフォンでも操作不能にならないか確認する。タイムラインは通常左右2列、850px以下でプレビューを上へ。ダイアログの内部スクロール・保存ボタン到達性も確認する。

新画面は「最も近い既存のページ／カード／dialog」を選び、同じクラスと操作順を使う。必要な規則が存在しない場合は局所的に追加し、その根拠と影響範囲を記録する。

## 5. UI変更時にやってはいけないこと

- 理由なく色、radius、独立したspacing体系を増やす。現状の値の揺れを根拠に好きなデザインを追加する。
- 既存カードと同じ用途の独自カード、別の通知、別の確認機構を重複実装する。
- UIライブラリ／CSSフレームワークを機能追加のついでに導入する。
- 一画面だけ白背景・別フォント・別の装飾言語へ変更する。
- 最新CSSを確認せず旧stage-top、stage-shade、旧字幕を復活させる。
- 主画面の「映像のみ表示」をブラウザーFullscreen API呼出しへ変える。これはUIを隠す操作であり、ブラウザー全画面はF11。タッチ側の⛶は既存Fullscreen APIを使う別操作。
- タッチで操作対象を極小化する、キーボードの下に重複結果を出す、検索以外のページで検索ボタンを選択状態にする。
- 汎用design-systemスキルのスターターを、この実装の現行ルールより優先する。この文書作成時、ローカルDESIGN.mdはない。外部スキルは補助であり、ユーザーは既存UIの保存を求めている。

## 6. カラオケ特有の仕様と変更境界

### 検索・歌手・ジャンル

検索はNFKC、小文字化、カタカナ→ひらがな、空白・中点除去。`titleReading/artistReading` を保持し、固有名詞の手動読みを優先する。歌手は独立DBではなく、曲のartist文字列を `personKey` で集約したページ。同じ読みでも別表記の歌手を勝手に同一人物へ統合しない。

標準ジャンル10種は `GENRES`。追加ジャンルと登録曲のジャンルをunionし、`genreOrder` で整列する。`otherGenreLast !== false` が初期ONの判定。追加ジャンル削除時は曲自体を消さず「その他」へ移す。標準ジャンル削除は拒否。曲ジャンルと背景フォルダ名の分類は別物。

### キューと再生

同じ曲を複数回・別キー・別ユーザーで予約可能。予約IDとsongIdを同一にしない。割り込みは待ちキューの先頭で、再生中を中断しない。idle時には自動開始。予約通知と次曲紹介は曲名＋歌唱ユーザーを示す。

phaseは `idle → preparing → intro → playing → ending → results → idle` が中心。結果なし等で一部を省略する。`playing` phaseでも一時停止中がある。停止は現行では現在曲を終えて次予約へ進む。全キュー破棄とは違う。

再生時計はYouTube通常音声ならYouTubeのcurrentTime、ローカルまたはYouTubeキー変更用音声ならmedia.currentTime。描画や採点にDate.nowから作った独立時計を使用しない。曲は最後の歌詞・MIDI音符ではなく音源のendedまで再生する。結果は標準30秒、設定可能、再生／一時停止で残り時間を保持して自動終了を停止できる。

開始前予約表示は3秒、開始時の曲紹介は約4秒、自然終了後紹介も4秒（Player参照）。変更時はタイマーとserialによる取消処理を維持する。

### YouTube・ソースの分離

伴奏音源 `song.type/url/videoId`、画面映像 `visual`、歌詞解析音源 `analysisSource` を分離する。歌入り解析音源を伴奏として流さない。visualは無音。YouTube動画確認は `confirmedIds` に保存し、同じIDで毎回再確認しない。

YouTube IFrameの音声を直接ピッチシフトする構成ではない。キー変更ではyt-dlp等で準備したローカル音声または利用者の代替音源を使い、YouTube側をmuteし、映像時計を追従させる。失敗時は元の原キー音声へ戻し理由を通知する。取得不可・埋め込み不可を黙って成功表示しない。

### 歌詞取得・同期・ruby

LRCLIB、指定UtaTenページ、編集権限付きYouTube captions API、ファイル、貼り付けが入口。YouTubeネイティブ字幕表示は独自3行字幕と別モード。公開URLなら必ず公式字幕を取得できるとは約束しない。

正しい歌詞を先に取得し、音声へforced alignmentする。Autoはstable-ts。行時刻があればその範囲を使う。なければstable-tsで行を特定して、各行の単語を合わせる。WhisperX選択時も行探索用stable-tsを使用する。文字起こしAPIへ置換しない。

通常の読み候補はkuromoji、解析用トークンはSudachiPy。役割が異なるので一方を不要と判断して削除しない。`｜漢字《よみ》` を手動読みとして扱い、dictionary_readingも保持。表示用surfaceと同期入力alignment_text／phonetic_textを分離する。漢字だけにrubyを表示し、かな・送り仮名へ機械的に重ねない。

時刻は**秒の浮動小数点**。msへ一括変更、表示桁数での丸め保存、NaNを0に変換する処理は禁止。start/endは有限かつend>start。未一致はmatched:false＋null等で残し、表示時 `effectiveCues/visibleCue` で除外。低confidenceを均等割りして本物の推定結果のように見せない。

行・単語・mora・phonemes階層の時刻補正は `shiftTiming` で一緒に行う。単語progressは0〜1へclamp。単語の終端がある場合、休符を次単語まで塗りつぶさない。単語時刻がない行は行内の均等進行であり、精密同期とは説明しない。

3行字幕は0/1/2の固定スロットへi+3を順番に補充。`displayAt` は間奏中の交換を遅らせる手動時刻。タイムライン変更→反映→曲保存の導線を維持。行テキストが変わったら古い単語分割やrubyをそのまま使わない。

### 採点・UST/MIDI・ガイド

採点はローカルな独自ヒューリスティック。音高はYIN系推定、低信頼度・単発の大ジャンプをPitchTrackerで抑制する。ターゲットの音高へ歌声を強制的に丸めて点数を良くしない。

マイク最大4つ、実際のdeviceIdの重複を除外。ノイズ抑制は任意、echoCancellationとautoGainControlはfalse。エコーは初期OFFの明示的なマイクモニター。低音量dry＋delay/feedback/wetを出力へ接続し、採点用captureへの入力には混ぜない。ハウリングと機器遅延の限界を説明する。

capture時刻は処理待ち、解析窓の半分、マイク別追加遅延、ローカル出力遅延を差し引く。単なる画面更新時刻で採点しない。seek・歌いなおし・キー変更で古いframes/trackerを適切にリセットする。

基準notesは単音・時刻昇順。USTの休符・テンポ変化・歌詞を保持。UST読み込みではR、br／breath（数字付きも含む）、pau、sil、単独の「-」「・」を歌唱音符から除外するが、その長さは再生時刻に加算する。判定は文字列全体の一致のみ。連続音の「aが」「a が」や通常の歌詞「息」などを部分置換で削らない。BPM補正とドラッグ伸縮では相対間隔とテンポ比率を保つ。字幕を勝手に同時伸縮しない。元のscoreSourceと生成notesの関係を確認し、編集後KRKへ古い基準だけを書き出さない。

guideVocalがある曲のガイドは保存された歌入り音源、それ以外はWeb Audioの三角波。通常音量は小さい（GuideAudio既定.055）、編集試聴は専用音量（.18初期値）。チェック操作でresumeと再生を開始し、休符・停止・ダイアログ終了時は消音する。音源未設定時もMIDI単体の試聴を許す。

### LAN・ユーザー・キャッシュ・障害

QRにはローカル認可トークンをfragmentで渡す。`/api/pair` がHttpOnly/SameSite cookieを設定し、フロントはfragmentを取り除く。localhostは許可、LANはcookie認可。Host/Origin検査もある。QRやroom-token.txtを配布しない。

これはローカルの共有プロフィール機能で、パスワード付きアカウント・権限分離・クラウドログインではない。ゲストは必須で改名・削除不可。他ユーザー削除時は履歴をゲストへ移す。認可済みタブレットに管理権限分離があると仮定しない。

履歴は最大5000件。ランキングは `playCounts` の累計で、履歴削除とは独立。正常終了だけでなくplayingから停止した演奏も数える。全曲を歌い切った回数だけ、と誤説明しない。

解析キャッシュはYouTube IDやローカル音声hash、入力歌詞・設定・依存バージョンのfingerprintで区別。`cache/<key>/<fingerprint>/aligned.json` と最新結果のコピー等がある。単にVIDEO_IDだけ一致すれば何でも再利用してよい設計ではない。forceで再解析可能。

外部歌詞失敗はファイル・貼り付け・手動同期へ、YouTube音声準備失敗は原キー／代替音源へ、GPU利用不可は対応経路でCPUへ。Python未導入はセットアップ案内。GPUエラーすべてで必ず自動CPU再試行できるとは約束しない（後述）。

## 7. データモデル（実際はJavaScript/Pythonの動的オブジェクト）

TypeScript interfaceやORM schemaは存在しない。以下は読み取り用の構造説明。API検証・保存コード・KRKの許可フィールドが実際の契約である。

### Library

`{songs:Song[], settings:{...}, history:History[], users:User[], genres?:string[], genreOrder?:string[], playCounts?:{[songId]:number}}`。
settingsにはmics（最大4つ、空文字=標準、off=無効）、旧mic、micLatency(ms)、旧latency、gate、noiseSuppression、output、volume、scoring、layoutMode、lyricFont/Color/Size、resultSeconds、standbyBgm/resultBgm/bgmVolume、otherGenreLast等。未指定の古い値は各利用側のfallbackを通す。

### Song

| フィールド | 意味 |
| --- | --- |
| `id`, `title`, `artist` | 曲ID、表示曲名、歌手名（歌手は文字列） |
| `titleReading`, `artistReading` | 検索・50音順の読み。自動候補を手動修正可能 |
| `lyricist`, `composer`, `year` | 作詞、作曲、年。yearはフォーム保存では文字列。空欄を架空の年で埋めない |
| `genre`, `tags`, `createdAt` | 曲ジャンル、重複排除したタグ配列、新着順用日時。古い曲はcreatedAtなしもある |
| `type`, `url`, `videoId` | 再生ソース。type=file/youtube、ローカルは通常 `/media/...` |
| `visual:{type,url?,videoId?,offset}` | same/file/youtube/background。表示映像の独立ソース、offsetは秒 |
| `category` | 背景素材フォルダ分類。genreとは別 |
| `analysisSource` | null/same相当、または歌入りfile/youtube。解析・プレビューの入力 |
| `youtubeKeyMode`, `youtubeAudio` | ローカル音声でキー変更する設定、代替／準備音源のvideoIdとurl |
| `notes`, `scoreOffset`, `scoreSource` | 基準音符、秒オフセット、元UST/MIDIまたは生成MIDIのurl/name |
| `cues`, `lyricText`, `lyricMode` | 構造化字幕、旧／入力テキスト、off/custom/native |
| `lyricOffset`, `lyricScale` | 字幕再生時の時間補正。元cuesへ繰り返し加算しない |
| `furigana`, `subtitleLayout:{x,bottom}` | ruby表示、画面内位置の百分率（xは中心） |
| `vocalStart`, `vocalEnd` | 歌唱区間の明示上書き。nullなら字幕・notesから推定。音源終了とは別 |
| `confirmedIds` | 確認済みYouTube ID。KRKへは持ち出さない |
| `lyrics_schema_version`, `alignment` | 字幕スキーマ番号、解析metadata。キャッシュ整合・結果説明用 |

`defaultKey` は再生・曲ページ側に読み取りがあるが、現行編集UIで永続設定する主導線はない。予約のkeyが主な操作対象。使途を確認せず新しい保存動作を足さない。

### 字幕・単語・音符

- Cue：`{text,start,end,words?,ruby?,rubySource?,matched?,status?,confidence?,coverage?,timing_source?,displayAt?,kind?,chorus?}`。rubySourceは手動読み記法を保持する入力原文として使用する。
- Word：`{surface,text?,dictionary_reading?,reading?,reading_source?,alignment_text?,phonetic_text?,start,end,matched?,confidence?,mora?,phonemes?}`。surfaceは表示、dictionary_readingは初期候補、readingは採用読み。manual/audio_correctedは辞書再生成で失わない。
- Mora/phoneme：将来拡張用の配列があり時刻補正関数は対応。ただし現行パイプラインが精密なモーラ・音素alignmentを生成しているとは限らない。
- Note：`{start,end,midi,lyric?,tempo?,lengthTicks?,confidence?}`。start/endは秒、midiは音番号、tempoはその音符のBPM。全notesにUST固有フィールドがあると仮定しない。
- Frame：`{t,midi,displayMidi?,rms,confidence,target,noteIndex}`。推定音高は小数またはnull。描画用に丸めたバーと採点framesを同一化しない。

### Queue / User / History / Result

- QueueEntry：`{id,songId,key,userId,guide}`。keyは-6〜+6の整数、idは予約ごとに新規。priorityは追加操作の指定であり永続予約フィールドではない。
- User：`{id,name,icon,settings:{guide?}}`。guestが標準。iconはアプリ内画像URL。音域はプロフィールへ固定保存せず有効な結果のrangeから集計する。
- History：`{id,songId,userId,song,artist,date,results:[{mic,result}]}`。曲名・歌手名は履歴時点のコピー。旧 `result` やuserIdなしも読み取り経路がある。
- Result：`valid:false,message`、または `version:2,valid:true,score,accuracy,stability,dynamic,expression,rhythm,longTone,technique,vibratoLongTone,scoops,turns,vibratos,coverage,range,comment`。未測定のstability等はnull。vibratosはhz/depth/type/quality。rangeは有声音の外れ値を抑えた音高範囲。

## 8. API・通信ルール

一般JSONはContent-Type application/json。`api()` はJSONを読み、非2xxなら `{error:string}` をErrorにする。ファイルuploadはmultipartではなくraw body。新規エンドポイントも既存Host/Origin/認可を通る場所へ追加する。

| API | 契約 |
| --- | --- |
| `GET /api/library` | ライブラリー全体（usersをnormalize） |
| `PUT /api/library` | ライブラリー全置換、`{ok:true}`。通常UIの部分変更はこれではなくchange |
| `POST /api/change` | `{action,...}`、返り値は変更後library全体。song/deleteSong/settings/history/user/deleteUser/addGenre/deleteGenre/genreOrder/clearHistory/confirm |
| `POST /api/upload?name=...` | 許可拡張子のrawファイル→`{url}`。画像8MB、その他2GB上限 |
| `GET /api/readings?title=&artist=` / `POST /api/ruby` | 読み文字列／`{texts:[...]}`へのruby配列 |
| `GET /api/lyrics?title=&artist=` | LRCLIB応答。`syncedLyrics/plainLyrics`を利用 |
| `POST /api/provider` | `{provider,url?,track?,token?}`→`{plainLyrics/syncedLyrics,source}` |
| `GET /api/backgrounds` / `/api/standby-videos` | 背景配列／待機クリップ配列 |
| `GET /api/assets` / `POST /api/assets/upload?kind=&category=&name=` | 分類・本数／raw動画追加→`{url}` |
| `GET /api/room` / `POST /api/pair` | 起動PC限定QRリンク一覧／`{token}`によるLAN認可 |
| `GET /api/events?client=` / `POST /api/events` | SSE／`{client,data}`。data.typeはcommand/state/hello/refresh/notice。送信元以外へ中継 |
| `GET /api/alignment/status` | Python存在・busy。GPU詳細はoperation:statusのジョブ |
| `POST /api/alignment` | operation:tokenize/align/prepareAudio/separate/melody/status等を検証→202 `{id}` |
| `GET /api/alignment/<id>` / `POST /api/alignment/<id>/cancel` | state/percent/message/result/errorをポーリング／取消 |
| `POST /api/krk/export` | 保存済み曲idとincludeMedia/Lyrics/Score→セッションid＋内容・警告 |
| `GET /api/krk/download/<id>` | 作成済みKRKのバイナリー |
| `POST /api/krk/inspect` / `POST /api/krk/import` | rawアーカイブ検査→セッションid／`{id}`の取り込み→`{song}` |

実装済みstatus：成功200、ジョブ受付202、メディアRange206、認可401、Host/Originやパス禁止403、未存在404、特定ルートの未対応method405、Range不正416。serverの共通catchは400 `{error:e.message}`。このコードが一般的RESTの404/409/422/500体系を既に備えていると説明しない。変更する場合は利用側も揃える。

SSEの主画面stateはphase/queue/songId/title/time/duration/key/scoring/userId/resultPaused。サーバーは直近stateを再接続先へ送るが、Playerの実行主体ではない。受信commandの確認UIは送信側appで実施される。認可済みLAN端末を信頼する構成であり、一般公開サーバーへそのまま転用しない。

KRKはZIPコンテナー、manifest.format=`SINGROOM-KRK`、version=1。許可asset role（audio/visual/score/analysis）、サイズ、SHA-256、パス、スキーマを検査し、新しい曲IDで追加する。既存曲を黙って置換しない。YouTubeはリンク、音声キャッシュ・確認状態・ユーザー情報は除外。素材・歌詞・採点データを含む場合の再配布警告を消さない。

## 9. 依存関係とポータブル性

Node依存はpackage.json/package-lock.jsonが正本：cheerio（UtaTen HTML抽出）、kuromoji（通常の読み・ruby）、qrcode（LAN接続QR）、yauzl/yazl（KRK検査／作成）。同じ仕事のパーサー・ZIP・QRライブラリを追加しない。辞書を消すと通常起動時の読み生成に影響する。

Pythonはrequirementsを分割：基本はSudachiPy/SudachiDict-core、stable-ts、imageio-ffmpeg、yt-dlp、numpy。Demucs/soundfile、torchcrepe/librosa、WhisperXは別requirements。PyTorch/torchaudioはsetupでCPUまたはCUDA12.8ビルドを導入。バージョンは各requirementsとsetupを読み、文書の記憶だけで上げない。pyopenjtalkは現行必須依存ではない。

モデルは `models`、pip等は `cache`、Pythonは `runtime/python`。AppDataやユーザーホームを新たな保存先にしない。OSやブラウザー自身の全ログまで完全にアプリが制御するわけではない。システムブラウザー、NVIDIAドライバーは外部前提。

PowerShell起動スクリプトは過去にエンコーディング起因の構文エラーがあった。現在はASCII中心。日本語を追加する場合はWindows PowerShellで読めるエンコーディングも確認する。空白・日本語入りフォルダで動くようパスを引用し、cwd依存ではなくアプリ自身の位置から解決する。

## 10. コード変更の基本手順

1. 要求を既存のview、Player状態、データ、APIのどれに属するか整理する。
2. `rg` で関連ID・関数・フィールドを探す。主要ファイルだけでなく呼出側と保存／読込側も読む。
3. 類似の操作・画面・純粋関数を確認する。現行パターンで最小変更できるか判断する。
4. 変更前にバックアップ・作業差分を確認。実ユーザーのlibraryや素材をテストデータで上書きしない。
5. 必要範囲だけ実装。UIは上のデザイン規則と最終有効CSSを参照。無関係な整形・移行は混ぜない。
6. 古い曲データ、KRK、解析JSON、API、保存時の許可フィールドの整合性を確認する。
7. 非同期の別曲切替、取消、停止、一時停止、失敗、二重操作を確認する。
8. 影響に合う既存テストを実行。新たな計算・境界に回帰テストを追加する。単純な文言変更だけで無意味な実装鏡像テストを増やさない。
9. UIは主画面と `?touch=1`、広い幅と狭い幅で対象導線を確認。スクリーンショット、コンソール、保存後の再読込も必要に応じて確認する。
10. 実装・検証の限界を記録。動作未確認を確認済みと言わない。文書と配布物の版を合わせる。

### 検証コマンドと環境

本体ディレクトリで `runtime/node.exe --test test.mjs test-alignment.mjs test-krk.mjs test-youtube-key.mjs test-room.mjs test-assets.mjs test-v26.mjs test-v27.mjs test-v28.mjs`。npmが使える場合は `npm test` も同じ対象。

Python導入済みなら `runtime/python/python.exe -m unittest discover -s alignment -p "test*.py"`。Python未導入なら依存なしのJS検証と区別し、AI実行済みと主張しない。

検証サーバーは別ポート `SINGROOM_PORT` と別JSON `SINGROOM_DATA_FILE` を設定して起動する。デフォルト18765の既存ユーザーサーバーを停止しない。sandboxの一時領域でrenameが拒否される場合は、テスト専用の書き込み可能フォルダへTEMP/TMPを設定する。製品保存方式をその回避だけのために変えない。

v2.8ではJS既存＋追加計70件、Python11件を確認。主画面・操作画面、390pxスマホ幅、1100pxタブレット幅も確認。GPU・実スピーカー・各マイク機種・実タブレットまで全条件の実機検証を保証するものではない。

### 配布（v2.12から統一）

- 正本ソースはoutputs/SINGROOM。共通ZIPではSINGROOM/start.cmd、README.md、app/に配置。利用者のrootはapp、その親が配布フォルダ。/media等のURLは変更しない。
- 新規導入・更新は同一のSINGROOM-vX.X.zip。rootの2ファイル以外はappへ。初期library.jsonは同梱せずserverが初回作成。node.exe・辞書は含むが導入済みPython・モデル・個人データは除外。
- 更新/新規ZIPを再分割しない。配布済みZIPは同名で黙って差し替えない。
- app/release.jsonはformat:SINGROOM-RELEASE、schema:1、version、files:[{path,size,sha256}]。pathは配布フォルダ基準。manifest自身以外の配布ファイルを列挙。ハッシュは発行元の署名ではない。
- workで検証後outputsへ。ZIP整合性、manifest hash、版、個人データ除外を確認。room-token、browser-profile、OAuth token、テスト素材は配布禁止。
- 移行ツールは別ZIP。旧SINGROOMフォルダZIPと共通ZIPから別フォルダを作る。元ZIP・未知DBフィールド・素材URLを変更しない。Python/モデルも移行するがNodeは新同梱版を使う。

## 11. 特に危険な変更

- 動くPlayer、音声時計、イベント経路を読み切らず全面書換えする。
- notes終了やvocalEndを音源終了条件にして、曲の最後を切る。
- キー変更で再生速度まで変える、YouTubeとローカルの音を二重に流す。
- 推定音高を基準へ吸着させて採点の正確さを装う。
- 手動読みを辞書読みで上書き、未一致行へ均等時刻を自動付与、字幕文字変更後も古い単語時刻を流用する。
- 予約をsongIdだけで管理し、同曲の別予約・キー・ユーザーを失う。
- タッチ画面を主Playerへ昇格、または全画面状態と論理viewを混同する。
- スキーマ追加時にeditorだけ更新して、KRK allowlist/検証・Python・描画を確認しない。
- 既存API・action名の変更、大量依存の追加、ユーザーフォルダへの保存移行を要求なしで行う。
- 登録曲の自動読み移行を実データで試す。初回表示でも保存が起き得る点を忘れない。
- キャッシュ削除やモデル再導入を、原因調査なしに恒久的な解決策とする。
- アクセストークンやQRをエラーログ・スクリーンショット・公開アーカイブへ混ぜる。
- 古い関数・DOM・CSSを参照調査と回帰検証なしに削除する。

## 12. Inconsistent implementation / Unknown / Needs confirmation

以下は「守るべき理想の規則」ではなく、現状の注意点。無関係な作業で勝手に修正しない。

### Inconsistent implementation

- **CSSの積層**：旧stage、旧2行／1行字幕、古いrecommendations／discoveryDialogの規則が残り、後続CSSで上書き・非表示になる。厳密なspacing・radius・色トークンの統一は未実施。
- **字幕処理の世代差**：現行PlayerはrenderRollingだがcaptionFrame、旧字幕DOM、engine.lyrics等が残る。現行3行は先読みを即表示して歌唱後フェード、旧関数にはフェードインもある。
- **確認UI**：予約・ジャンル削除等はHTML dialog、曲・全体履歴削除等はnative confirmが残る（ユーザー削除はmenuConfirmへ移行）。同一化済みと説明しない。特定の埋め込みブラウザーではnative confirmが自動検証を妨げる場合がある。
- **部分検証の揺れ**：editorのnotes重なり許容は.03秒、タイムライン反映は.001秒。時刻入力は主編集でstep=any、v2.9のタイムライン数値欄もstep=any（計算は浮動小数点）。
- **GPU fallback**：モデルロードや分離→MIDIの一部にCPU再試行がある一方、同期ジョブの全工程・WhisperX等の全例外で統一されたfallbackではない。
- **デフォルト値**：server初期値、app設定読込、Player、Pythonで別々にfallbackを持つ。mics/mic、micLatency/latency、history.results/result等の旧形式対応も残る。
- **リモート機能の範囲**：ユーザー／曲の編集も同じ認可下。プロフィールごとのアクセス制御はない。主画面stateの送信元はローカルに制限されるが、localhostの複数主画面を選出する仕組みはない。
- **APIの限界**：一般的なDBトランザクションや楽観ロックはなく、全曲オブジェクトを保存する。複数端末の同じ曲への同時編集は上書き競合を起こし得る。
- **ログ・上限文言**：一般uploadは画像8MB制限でも共通エラー文が2GBと表示される。全APIが厳密に同じmethod/status方針ではない。

### Unknown / Needs confirmation

- JOYSOUND等との点数互換・精度目標、音域や技法の定量的な実測基準。現状は独自推定であり互換保証はない。
- 実機ごとのマイク遅延、Bluetooth出力、4マイク同時、各タブレットブラウザー、GPU/ドライバー組合せの完全な対応範囲。
- HTTP LAN画面でのマイク／出力先変更等のsecure-context制約。主マイク処理はPC主画面であり、タブレット採点を保証しない。
- 実音声から特殊読みを自動補正する判定器は未実装。audio_correctedを保持できるモデルはある。pyopenjtalkによる精密なモーラ・音素同期も現行完成機能とはしない。
- 背景素材の自動選択・クロスフェードの将来仕様。現在の曲背景はカテゴリー内の先頭候補を使う処理が中心で、複数素材をランダム編集する完成機能ではない。
- 待機動画の音声有無判定はブラウザー固有プロパティを使うため、全環境でBGM優先判定が正確かは未確認。
- フォルダ移動後の全ブラウザー設定・デバイスID継続性、OSが作るログまで含めた完全無痕跡性。
- 複数主画面、同時編集、インターネット公開、権限付きユーザー、複数歌手の正規化DBなどの拡張仕様。

判断できない項目はこの見出しのまま残し、根拠のない新規ルールにしない。実装とユーザーの意図に差があれば、まず差を具体的に報告して対象の作業範囲を確認する。

## 13. 引き継ぐAIへ

「一般的に正しい設計」へ作り直す仕事ではない。現在のSINGROOMに馴染む最小の変更を行う。関連コードを読み、既存部品を再利用し、再生・予約・字幕・保存の境界を守る。新しいトークンや依存は必要性を示す。変更していない箇所の挙動を変えない。不明なら調査し、確認できた事実と推測を分ける。


## v2.8の追加境界（関連箇所の変更時に必読）

- `tap-sync-model.js/stampRow` は一つの行のstart/endだけを編集する。次行の開始で前行の終了を上書きしない。同期を開く時だけshiftTimingで倍率・オフセットを実時刻へ焼き込み、1/0へ戻す。開始パス・終了パス・先頭へ戻るを何度使っても再補正しない。Zはモードに応じて開始/終了、Xは戻る、Dは開始、Kは終了。入力欄・IME入力やrepeatには反応しない。
- `DisplayPitch` は描画だけの小さな揺れ抑制。raw midiはframesに残す。`scoringPitch` はsettings.octaveScoring!==falseのとき12の整数倍だけ補正し、半音の違いは許容しない。score/rhythm/techniqueに同じ補正を使い、結果rangeは実声域。描画はdisplayMidi、null入力はnullのまま。
- 字幕kind:'interlude'は原文textを保ち表示を「♪ 間奏」にする。戻せるよう原文を消さない。AI同期では間奏を歌詞探索に含めず、入力済み時刻を維持。chorus:trueは黄色・進行色/フェードなし。editor、Python検証、KRK、rolling rendererが同じフラグを保持する。
- 曲紹介中はrollingLyricsを非表示。Remoteはstate.songIdで曲を引き、effectiveCuesを使う。別の歌詞時計や重複Playerを作らない。
- `menu-ui.js`は共通の左上sticky戻る・backdrop・設定を閉じる確認。既存dialogのcancelイベントへ委譲し音源・timerの終了処理を保つ。sections.jsはmenu-backをdetailsに移動しない。保存で閉じるのとキャンセル確認は区別する。
- `system-service.mjs`は起動PCのloopbackのみ。setupの4種類は固定allowlist、自由なシェル文・パスをAPIから受け取らない。powershellの文字列とcmdの引数は別々に引用。通常ランチャーは非表示、ユーザーが確認して実行するsetupのcmdは可視。ジョブのclosedはセットアップ画面を閉じたこと。終了コードと画面のメッセージを確認し、成功と偽装しない。画面再読込は未保存編集・主Playerの予約が失われることを示して確認後に行う。
- `SINGROOM_AUTO_EXIT=1`は通常ランチャーが指定。mainだけが10秒毎に/api/heartbeatを送信し、不在90秒で終了。検証サーバーでは指定しない。スリープ等でサーバーtimer自体が30秒以上遅れた場合は猶予を戻す。実ユーザーの別プロセスを名前だけで停止しない。
- QRはprivateAddressでプライベートIPを優先し1枚＋選択欄にする。グローバルIP選択時は警告。トークンを表示ログや画像へ出さない。
- `alignment/lead.py`は任意のステレオmid/sideスペクトル抑制（numpy/soundfileは既存依存）。主旋律専用AIモデルではない。中央にあるコーラスは除けない。lead_focusと処理版を分離/MIDIキャッシュへ含め、元の分離音も試聴できる状態にする。勝手に常時ONにしない。

新規主要モジュール：`public/menu-ui.js`（共通メニュー）、`public/setup-ui.js`（セットアップ確認/ポーリング）、`public/tap-sync-model.js`（単行時刻）、`public/v28.css`（新規UI/スマホ）、`system-service.mjs`（PCセットアップ）、`alignment/lead.py`（任意コーラス抑制）、`launch.vbs`（非表示起動）。追加npm/pip依存はなし。

旧settings.layoutModeは古いDBに残っていてもUIで使用しない。mainは常にdual-mode、操作端末は?touch=1。


## v2.9 字幕・MIDI編集とキャッシュの追加規則

- `openTimeline` と `openLyricsTimeline` は同じ `openTimeline()` を呼ぶ。「採点と歌唱区間」「字幕・同期」のどちらからも同一作業コピーを編集する。別々のエディターを作らない。
- `timelineDialog` はウィンドウ全体を使う。`v29.css` が旧サイズ・viewport高さを上書きする。内容が多い/狭い画面では縦にスクロール、タイムライン内のみ横スクロールを許す。横へダイアログ全体をはみ出させない。
- 画面内の字幕位置の数値・ドラッグ変更は削除。プレビューは中央/下3%。既存曲の `subtitleLayout` は保存時に保持し、未設定曲は `{x:50,bottom:3}`。再生側の旧レイアウト互換処理まで削除しない。
- 青=字幕、ピンク=MIDI、黄=コーラス、灰=間奏。字幕原文を保持してkind/chorusを切り替える。コーラスの静的黄色表示は共通rolling rendererを使用。
- 左ドラッグは移動/右端長さ変更、音符上下は音高変更。右ドラッグは字幕・音符の交差矩形を複数選択。Shiftクリックでも選択を追加/解除。複数選択の中央ドラッグは時間をまとめて移動。
- 下のMIDI/字幕伸縮バーは選択範囲があればその範囲、なければ全体。片端を動かし反対端を固定。操作中は元の範囲を上にずらして表示。字幕words/mora/phonemes/displayAtも追従。MIDIテンポは比率を保つ。
- 一回のドラッグ全体をUndo一件とする。`TimelineHistory`はnotes/cuesの深いコピーのみを最大100件保存し、新規編集でredoを消す。選択・倍率・再生時刻・設定・Player予約を履歴へ混ぜない。Ctrl/Cmd+Z、Ctrl/Cmd+Y/Shift+Z。入力欄の文字Undoはブラウザーに任せる。
- 空白ダブルクリックは字幕追加、字幕内は削除。SVG pointer captureでイベントtargetがSVGになるので、座標で字幕を判定する。再生カーソル・選択装飾はpointer-events:noneにし、編集のヒット判定を妨げない。
- 右クリックは削除/分割/コピー/貼付/歌詞・コーラス・間奏の追加/切替。「編集メニュー」ボタンでも開ける。コピーはアプリ内バッファ、貼付は指定時刻へ階層ごと移動。DeleteとCtrl/Cmd+C/Vも入力欄以外で動く。
- 分割はカーソル時刻で時間を分け、文字数比で前後のテキストを分割する。音声推定による単語境界の保証ではない。元のwords/ruby/displayAtは分割後に無効になるため削除し手動修正できる。特殊読みの記法を含む原文の分割結果は確認が必要。
- 「再生位置にタイムラインを追従」は再生中の横スクロールだけを制御。停止中はポインター位置に再生カーソル/試聴時刻を合わせる。再生中のポインター移動で音声をシークしない。
- `context.apply(notes,cues)` は曲編集フォームへ反映するだけ。曲の「保存」でDBへ確定。キャンセルは音声/ガイド/タイマーを止め、作業コピーを捨てる。音符重なりの検査を省略しない。

### キャッシュAPIと削除境界

- `GET /api/system/cache` は `{items:[{kind,label,bytes,files,warning}],busy}`。`POST` は `{kind}`、成功200 `{ok:true}`。loopbackのみ。LAN403、解析/セットアップ/転送中409、それ以外の入力不正は既存server catchの400 `{error}`。
- `temporary`: cache/jobs、tmp、krk。`analysis`: YouTube video ID（11文字）、niconico-動画ID、またはlocal-24桁hexのフォルダ。`downloads`: pip、setup、yt-dlp。任意のパス/カテゴリーを削除要求として受け取らない。未分類フォルダは保持。
- データ、登録素材media、背景、モデル、runtime、ブラウザープロファイルは削除対象外。再利用キャッシュの削除後は再取得/再解析が必要だと確認画面で伝える。必要な解析結果を自動削除しない。
- 削除前に全対象のlstat/realpathを検査し、cache外参照やリンク/junctionを拒否。検査失敗時は削除を開始しない。cache自体がリンクなら削除不可。
- `alignmentBusy`、`krkBusy`、セットアップjobに加え、cache/jobs/id/process.json とruntime/setup.lockのPID生存を確認する。別サーバー/手動setupも考慮。ロックが不明/権限で確認不能なら安全側で保持する。
- 通常ランチャーの `SINGROOM_AUTO_EXIT=1` で正常終了時、一時作業だけを削除する。強制終了/電源断や稼働中ロックで削除できないことがある。解析結果・導入キャッシュは設定から確認付きで削除。検証サーバーの終了で本体cacheを削除しない。
- KRK一時削除でsessionsを無効化。取り込み/書き出し/ダウンロード中は削除不可。完了した解析job結果はメモリーにも保持されるが、ログファイルは正常終了後に残る保証はない。

### 追加検証

`test-v29.mjs` と拡張 `test-v27.mjs` はUndo、ドラッグ単位、階層貼付、分割、複数選択、停止時カーソル、キャッシュ境界/リンク/プロセス保護/HTTP認可を確認する。実マウスのダブルクリックと右クリックはブラウザー確認も行う。依存ライブラリの追加はない。


## v2.10 曲情報・リモコン・字幕の追加規則

- `public/song-info-model.js`はニコニコURLの正規化、長さ表示、別バージョン対応、日付、ミキサー範囲の純粋関数。`public/v210.css`は既存CSSの後に読み込む局所追加。新しい依存はない。
- `kind:interlude`の有効区間ではrolling rendererは「♪ 間奏」だけを出し、他の2行も表示しない。原文は消さない。プレビューも同じrenderer。
- 分割後の後半は`lineBreak:false`が初期値。`displayLines`は前の字幕と1つの論理行にまとめ、各segmentの時刻・進行を保持。`lineBreak:true`または未設定は独立行。間奏の前後は結合しない。右クリックの同じ行/改行操作はUndoに含む。3行slotの数は維持する。
- `notesMemo`はクレジット・出典・再配布条件等の自由テキスト（編集上限20000字）。曲ページ、KRK内容確認に表示し、manifest.songへ添付。自動ライセンス判定ではない。HTMLとして実行しない。
- `duration`は音源全体の秒数、未取得は0/未設定で「長さ未取得」。歌唱区間・最後の字幕から偽の長さを作らない。手動入力/動画情報取得/実再生で取得。`change('duration',{id,url,duration})`は同じ音源URLの曲だけ更新し、他の編集フィールドを上書きしない。
- 別版は`originalSongId`（同じライブラリー内の原曲ID）、`versionLabel`（ライブ/歌ってみた等）、`originalSong:{title,artist}`のsnapshot。曲編集または原曲ページで既存曲を紐付ける。親子の循環・自分を親・子を親にした多段階を拒否。KRKはローカルIDを除きsnapshotと版名だけ保存、取り込み後は同名/同歌手の原曲に候補表示できるがIDを勝手に変更しない。
- ニコニコsourceは`type:'niconico',videoId,url`。nicovideo.jp/watch/{sm/nm/so+数字または10桁ID}、nico.msのURLだけ許可しcanonical HTTPSへ。main/visual/analysisSourceで使用可能。yt-dlp＋ffmpegの既存Python環境が必要。prepareMediaはニコニコ用の動画ローカル準備、prepareAudioは音声準備、mediaInfoは長さ取得。ログイン/有料/非公開動画取得は保証しない。失敗は通知、ファイル指定で代替可能。KRKはURLとして保存し、ダウンロード済みキャッシュをリンク曲の音源として勝手に同梱しない。
- ニコニコの再生時計はローカルmedia。映像源はvisualへ無音で同期。解析のcache_keyは`niconico-<ID>`、fingerprint規則は従来通り。
- `guideVocal:{type:'file',url}`は任意のガイド音声。分離結果またはアップロードを保存する。予約のguideがONならこの音声を優先し、なければMIDI三角波。伴奏・映像・解析ソースを置き換えない。音量・キー・テンポ・seek・pauseへ追従。KRK guide素材を含む場合のみversion 2、旧version 1も読み込み。role guideを安全な素材参照/サイズ/hash検査へ含める。旧ソフトはversion 2を受け付けない。
- リモコンは左にキー/テンポ/音量、右に操作ボタン。狭い端末では縦に折り返す。テンポ50〜150%、音源/guide/micは0〜100%、echoは0〜50%。主Playerが所有し、touchは`mix`/`guide`メッセージで操作。settingsへvolume/guideVolume/micVolume/echoLevel/echoEnabledを保存、tempoとguide ONは演奏ごとの状態。テンポは新しい曲で100%に戻す。
- ローカルのplaybackRateはpitch維持、キーはAudioWorklet。YouTubeはgetAvailablePlaybackRatesの最寄りの対応値とし違う場合通知。映像のtempoを勝手に仮想時計へ置き換えない。マイク遅延はsong timeに変換するためtempoを掛ける。
- マイク音量とechoは既存captureとは別のdry/wet出力gainを動的に変更。初期0/OFF。scoringがOFFでもモニターをONにすると入力を開く。採点入力の増幅やフィードバック混入で点数を変えない。
- `youtubeNoHover !== false`で公式controls=0＋メイン映像iframeのpointer-events:none。再生操作はリモコン。公式のタイトル/ロゴ等の完全削除は保証しない。controls変更は次にプレイヤーを作る時適用、pointer制御は即時。
- 主画面切替はstageBlackoutで約1秒暗転。既存transition/serialを使い取消時にoverlayを残さない。結果待ちのpause timerと別の独自再生時計を足さない。通常の字幕交換まで暗転しない。touch headerの設定左はローカル日付YY/MM/DD。

検証：`test-v210.mjs`はURL拒否、同一行分割、間奏単独、tempo遅延、KRKメモ/guide/ID除外、テンポ適用を確認。全JS89件、Python11件（この版作成時）。ニコニコ実サイトの取得可否・実機マイクのハウリング/遅延は環境依存。未検証を成功と書かない。


## v2.11相当の字幕・検索・編集変更（v2.12に収録）

- caption-parts.jsは字幕パート5種、0〜7のlane、間奏の先読み境界を定義。rolling-lyrics.jsの3slotは維持。間奏後の行を間奏前に出さず、終了最大1秒前（短い間奏では長さの25%）から次ブロックを出す。
- パート進行色は利用者の明示指定。未指定は設定色、chorusの静的黄色を優先。part/lane/lineBreakは同期・編集・KRKで保持。同時描画3slot、編集lane上限8。
- search-keyboard-model.jsは12列×5行。右端に一字消す・消去・濁点・半濁点・検索、左下に英数/かな。英字は大文字、空白キーなし。600px以下では独自キーボード非表示。
- durationManual:trueのみ手動長さを維持。ガイドは予約ごとのguideLevel（OFF=0、小=.18、大=.5）、設定更新で勝手に上書きしない。
- タイムライン平クリックは単体選択、Shiftは複数。文字入力即時反映、blurでUndo一件。上下ドラッグ/メニューでlaneを変更。字幕伸縮はオブジェクト直下。変更した字幕の古いwords/rubyは無効化。

## v2.12 更新・移行の境界

- update-package.mjs: 安全なZIP展開（CRC、重複/リンク/パス/上限）、manifest検査、コード置換・ロールバック、旧DB移行。yauzlを再利用。
- update-service.mjs: /api/update/status GET、/inspect POST raw ZIP、/apply POST {id}。loopback限定、既存Host/Origin認可の後。statusはversion/layout/busy/last、inspectはid/currentVersion/version/preserves等、apply202。
- currentRoomStateで演奏/予約、systemBusy/cacheProcessBusyで導入処理を確認。更新受信/確定中の他POSTは409。主Playerの複製禁止。
- update-worker.mjs: 検査済みstaging内のNodeで起動。旧server PID終了待ち→バックアップ→許可コード置換→同ポート再起動。自分のプロセス以外を名前で停止しない。DB/素材/Python/モデルはjournalに含めない。
- update-uiは信頼元確認、適用前の再起動/未保存/データ保持確認、進捗、失敗表示。認可済みGET /api/versionとSSE再接続で版変更を検出し全画面を再読込。
- .singroom-updateは配布フォルダ内。コードバックアップ・受信ZIP・stagingを保持。通常cache削除に混ぜない。電源断/ディスク故障の完全自動復旧は保証しない。
- migrate-cli.mjsは旧ZIP＋新ZIP＋新出力先。別作業フォルダで完成後だけrename。元ZIPに書き込まない。外部絶対パスは移せないと報告。旧DBの未知フィールドを保持、互換defaultsは既存serverに委ねる。
- migration-window.ps1（UTF-8 BOM）とmigration-launch.vbsが移行ツールのWindows UI正本。別ZIPではtool/へ配置し、直下のmigrate.cmdから起動。Windows PowerShellで日本語の文字化け・構文エラーを起こさないようBOMを保つ。
- 更新検証は必ず別コピー・別ポート。ユーザーのdata/media等を初期化しない。追加依存なし。test-update.mjsとpackage.json全テストを実行。
- Unknown / Needs confirmation: 全OS/GPU環境、巨大モデル一式の空き容量、電源断時の自動復旧、旧独自拡張の外部パス・Python依存互換は完全保証しない。


### v2.12配布検証

移行修正版v2.12.2：scriptblock::Createで動的に実行した画面ではPSScriptRootが空になる。画面スクリプトはToolRoot引数を受け取り、bootstrapから実フォルダを明示的に渡す。画面生成のみでなく、確認了承後の実際の移行ボタンハンドラからNodeを起動し、試験ZIPの移行成功まで検証済み。今後この引数を省略しない。

移行ツール起動修正版v2.12.1：migration-start.cmdを配布のmigrate.cmdとし、Windows Script Host経由を避けてWindows PowerShellを直接起動。migration-bootstrap.ps1はUTF-8で画面スクリプトを読み込み、構文/初期化失敗を画面とtool/migration-startup-error.txtへ表示。診断用コマンド画面を残す。-SmokeTestでは実フォームを表示してShownで閉じ、構文検査だけで済ませない。旧v2.12 ZIPは差し替えず別名配布。本体バージョンは2.12.0のまま。以前の起動失敗原因はユーザー環境で未確認（Unknown / Needs confirmation）。

JS 108件、Python 11件。新規共通ZIPのtop-level/manifest/個人データ除外を確認。配布した移行ツール自身のNode/CLIで旧環境の試験ZIPから新環境を作成し、曲/ユーザー/履歴/素材/Python/モデル/キャッシュを確認。設定UIから共通ZIP受信→検査→更新→server再起動→主画面・操作画面の自動再読込を別コピー・別ポートで確認。保護6ファイルのハッシュ一致、コード置換失敗のロールバック、重複実行拒否を確認。390px幅の更新UIと独自キーボード非表示、1280px幅の50音配列を確認。Windows移行フォームはPowerShell構文検査、移行処理は実CLI検証。実ユーザーの旧ZIPはまだ提供されておらず、移行済みとは主張しない。

保存先補足（v3.0）: Windows版はプログラムapp/の隣のUserData/、ソースから起動する場合はソースフォルダの隣の `<フォルダ名>-UserData/` に保存します。コードのディレクトリとGit checkoutから分離し、ポータブル全体の移動でも保持します。SINGROOM_USER_DATAで明示指定した場合は旧データを自動コピーしません。旧フォルダは削除しません。
