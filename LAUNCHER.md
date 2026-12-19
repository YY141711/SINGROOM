# Windowsでの起動経路

## 表示に使うブラウザー

`start.cmd` は、ブラウザーの指定がなければEdge、Chromeの順で探し、見つからないときはWindowsの既定ブラウザーで開きます。

起動したPCで「スタジオ設定 → 表示ブラウザー → ブラウザーを選ぶ」を開きます。Windowsに登録済みのブラウザー、自動、Windowsの既定から選べます。一覧にないポータブル版は「別の実行ファイルを選ぶ」から指定します。保存後、次の起動から反映されます。

SINGROOMを開けない場合は、配布フォルダの `app/browser-settings.vbs` をダブルクリックすると同じ設定画面を開けます。

設定は `UserData/data/browser.json` に保存されます。ファイルから直接指定する場合はUTF-8を使用してください。次はCentBrowserの指定例です。

```json
{
    "mode": "chromium",
    "executable": "C:/Program Files/CentBrowser/Application/chrome.exe"
}
```

- FloorpやFirefoxは `"mode": "firefox"` を指定します。Floorpの実行ファイルの例は `C:/Program Files/Ablaze Floorp/floorp.exe` です。ブラウザーの新しい通常ウィンドウで開きます。[Firefoxの起動オプション](https://source.firefox.dev/docs/browser/CommandLineParameters.html)
- `{"mode":"default"}` を設定すると、登録済みのWindowsの既定ブラウザーを使います。指定先の実行ファイルが削除された場合も既定ブラウザーを使います。自動選択に戻すには `browser.json` を削除します。
- Firefox系ではブラウザーが対応する機能に応じて音声出力を選べます。Web Audioで個別の出力先を選べない場合は、Windowsの既定出力を使います。[Web Audioの出力先切り替え](https://developer.mozilla.org/ja/docs/Web/API/AudioContext/setSinkId)

## 更新中に終了した場合

更新が動いている間は完了を待ってください。PCの再起動などで更新が中断された場合は、同じフォルダの `start.cmd` を開きます。復旧対応版の起動処理は、置換中の記録が残っていれば更新前のプログラムに戻してから起動します。起動後に曲・履歴を確認し、必要なら設定画面から更新をやり直してください。

- `An update is still running` は記録された更新プロセスのIDが使用中の場合に出ます。更新が終わるまで待ってください。PCの再起動後に別のプロセスが同じIDを使っていても表示されることがあります。
- `Recovery failed` が出た場合は、更新や復元を重ねず、`UserData` と `.singroom-update` を含めたフォルダ全体を保全してください。ディスクの空き容量と書き込み権限を確認し、他のSINGROOMを閉じてから再試行してください。バックアップ自体が破損している場合は正常な別のバックアップが必要です。
- 復元対象は本体ファイルです。曲や設定の巻き戻し、故障したストレージからの復旧は行いません。従来の起動処理のまま中断した旧版には自動復旧が働きません。

## 開発者向け

- `npm start` と通常の自動試験は `127.0.0.1` を使う。試験で展開したコピーを `start.cmd` から開くときは、起動元の環境に `SINGROOM_LOCAL_ONLY=1` を指定する。
- スマートフォンとの接続を確認する場合は、固定の開発フォルダで `node scripts/benchmark-stage.mjs --lan` を使う。Windowsの受信規則は実行ファイルのパスに対応するため、LAN試験のたびに別フォルダのNode.jsを起動すると、確認が繰り返される場合がある。[Windows ファイアウォールのアプリ規則](https://learn.microsoft.com/ja-jp/windows/security/operating-system-security/network-security/windows-firewall/rules#applications-rules)

`start.cmd → launch.vbs → launch.ps1 → Nodeサーバー → 指定されたブラウザー`

- start.cmdは利用者向けの入口です。配布ZIPではapp/launch.vbsを呼びます。
- launch.vbsのWScript.Shell.Runの第2引数0が、PowerShellのコンソールを非表示にします。
- launch.ps1 は起動したサーバー自身の応答を確認してからSINGROOM画面を開きます。サーバー、接続確認、表示には同じポートを使います。既定は18765です。開発時は環境変数 `SINGROOM_PORT` を指定できます。
- ポートがすでに使われている場合は起動前に案内します。別のSINGROOMを閉じるか、別のポートを選んでください。ポータブル版ではブラウザーの設定も `UserData/data/browser-profile` に置きます。

PowerShellだけで処理はできますが、cmdから直接起動すると一瞬コンソールが出る場合があります。
利用者の「コマンド画面を残さずメインウィンドウを開く」という要望を満たすため現在の経路を維持しています。
cmd自体の一瞬の表示まで完全に防ぐ仕組みではありません。

VBSは将来のWindows環境で利用できない場合があります。その場合は署名済みの専用ランチャー等への置換を検討します。
PowerShellファイルのUTF-8 BOMと引用符を保持してください。
セットアップの進捗用コマンド画面は別の用途なので、通常起動の非表示設定を流用しません。
