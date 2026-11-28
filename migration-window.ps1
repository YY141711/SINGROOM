# SPDX-License-Identifier: GPL-3.0-only
param([string]$ToolRoot = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$toolRoot = [IO.Path]::GetFullPath($ToolRoot)
$form = New-Object System.Windows.Forms.Form
$form.Text = 'SINGROOM データ移行'
$form.Size = New-Object System.Drawing.Size(750, 460)
$form.StartPosition = 'CenterScreen'
$form.Font = New-Object System.Drawing.Font('Yu Gothic UI', 11)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$intro = New-Object System.Windows.Forms.Label
$intro.Text = '旧SINGROOMフォルダをZIP化したファイルと、新しい配布ZIPを選びます。元のZIPは変更せず、新しいフォルダへ曲・設定・素材を移行します。'
$intro.SetBounds(20, 15, 700, 65)
$form.Controls.Add($intro)
$boxes = @{}
foreach ($row in @(@('old', '旧環境のZIP'), @('new', '新しいSINGROOM配布ZIP'), @('out', '新しい環境を作る場所'))) {
    $kind = $row[0]
    $top = 85 + $boxes.Count * 75
    $label = New-Object System.Windows.Forms.Label
    $label.Text = $row[1]
    $label.SetBounds(20, $top, 660, 25)
    $box = New-Object System.Windows.Forms.TextBox
    $box.ReadOnly = $true
    $box.SetBounds(20, ($top + 27), 580, 30)
    $boxes[$kind] = $box
    $pick = New-Object System.Windows.Forms.Button
    $pick.Text = '選択'
    $pick.SetBounds(610, ($top + 25), 90, 34)
    $pick.Tag = $kind
    $pick.Add_Click({
        $key = $this.Tag
        if ($key -eq 'out') {
            $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
            $dialog.Description = '新しいSINGROOMフォルダを作成する親フォルダを選択'
            if ($dialog.ShowDialog() -eq 'OK') { $boxes[$key].Text = $dialog.SelectedPath }
        } else {
            $dialog = New-Object System.Windows.Forms.OpenFileDialog
            $dialog.Filter = 'ZIPファイル (*.zip)|*.zip'
            if ($dialog.ShowDialog() -eq 'OK') { $boxes[$key].Text = $dialog.FileName }
        }
        $dialog.Dispose()
    })
    $form.Controls.AddRange(@($label, $box, $pick))
}
$status = New-Object System.Windows.Forms.Label
$status.SetBounds(20, 315, 700, 45)
$status.Text = '信頼できる配布ZIPを選択してください。旧環境は移行前に終了してください。'
$form.Controls.Add($status)
$run = New-Object System.Windows.Forms.Button
$run.Text = 'データを移行'
$run.SetBounds(500, 365, 200, 45)
$form.Controls.Add($run)
$script:migrationProcess = $null
$script:stateFile = $null
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 700
$timer.Add_Tick({
    if (-not $script:migrationProcess) { return }
    $state = $null
    try {
        $state = Get-Content -LiteralPath $script:stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($state.message) { $status.Text = $state.message }
    } catch {}
    if (-not $script:migrationProcess.HasExited) { return }
    $timer.Stop()
    $run.Enabled = $true
    if ($script:migrationProcess.ExitCode -eq 0 -and $state.state -eq 'success') {
        $status.Text = '移行完了。新しいフォルダの start.cmd から開始できます。'
        [System.Windows.Forms.MessageBox]::Show(('移行先: ' + $state.destination + "`r`n曲: " + $state.report.songs + ' / 履歴: ' + $state.report.history + "`r`n旧環境を閉じてから、新しい start.cmd を起動してください。"), 'SINGROOM データ移行') | Out-Null
    } else {
        $status.Text = '移行できませんでした。元のZIPは変更していません。'
        [System.Windows.Forms.MessageBox]::Show(($state.error + "`r`n作業フォルダ: " + $state.workFolder), 'SINGROOM データ移行') | Out-Null
    }
    $script:migrationProcess.Dispose()
    $script:migrationProcess = $null
})
$run.Add_Click({
    if (-not $boxes.old.Text -or -not $boxes.new.Text -or -not $boxes.out.Text) {
        [System.Windows.Forms.MessageBox]::Show('3つの項目を選択してください。', 'SINGROOM') | Out-Null
        return
    }
    if ([System.Windows.Forms.MessageBox]::Show('信頼できる新しいSINGROOM配布ZIPですか？ このZIPには実行するプログラムが含まれます。元の環境を終了してから移行してください。', '移行の確認', 'YesNo') -ne 'Yes') { return }
    try {
        $destination = Join-Path $boxes.out.Text ('SINGROOM-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        $statusRoot = Join-Path $toolRoot 'status'
        [System.IO.Directory]::CreateDirectory($statusRoot) | Out-Null
        $script:stateFile = Join-Path $statusRoot (([guid]::NewGuid().ToString()) + '.json')
        $arguments = @((Join-Path $toolRoot 'migrate-cli.mjs'), $boxes.old.Text, $boxes.new.Text, $destination, $script:stateFile)
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = Join-Path $toolRoot 'runtime\node.exe'
        $psi.Arguments = ($arguments | ForEach-Object { '"' + $_ + '"' }) -join ' '
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $script:migrationProcess = [System.Diagnostics.Process]::Start($psi)
        $run.Enabled = $false
        $status.Text = '移行を開始しています。大きなZIPの場合、展開に時間がかかります。'
        $timer.Start()
    } catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'SINGROOM') | Out-Null }
})
$form.Add_FormClosing({
    param($sender, $eventArgs)
    if ($script:migrationProcess -and -not $script:migrationProcess.HasExited) {
        $eventArgs.Cancel = $true
        [System.Windows.Forms.MessageBox]::Show('移行が終わるまでお待ちください。', 'SINGROOM') | Out-Null
    }
})
[System.Windows.Forms.Application]::Run($form)
$timer.Dispose()
$form.Dispose()
