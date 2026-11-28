# SINGROOM v2.18

- MIDIが重なる場合、後の音符の開始まで前の末尾を自動削除。同時開始は長い方を残します。
- 整理した音符番号・時刻・音高を表示。クリックで場所へ移動し、元に戻すにも対応します。
- 短い音符の編集・伸縮を許可。MIDI書き出し時は最低1tick（約1.04ms）です。
- 字幕・MIDIタイムラインにMIDI取り込み・トラック選択・書き出しを追加。既存MIDIの置換は確認付き、字幕を保持します。
- 曲へ保存する場合は「編集画面に反映」の後、曲を保存してください。MIDIは音高と時刻を保存し、パートや歌詞等の共有にはKRKを使います。

## 変更ファイル
midi-model.js：重なり整理・位置・共通SMF出力。timeline.js：入出力と整理UI。timeline-model.js：短い範囲の伸縮。index.html/v218.css：操作と一覧。krk.mjs：SMF共通化。test-v218.mjs/test-v27.mjs：検証。package.json/package-lock.json：版とテスト。introduction-model.js：更新案内。AGENTS.md：引き継ぎ規則。
