# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework

if ([Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'ja') {
    $text = @{
        title = '表示ブラウザーの設定'
        help = 'SINGROOMを開くブラウザーを選びます。保存すると次回の起動から反映されます。'
        browser = 'ブラウザー'
        auto = '自動（Edge・Chrome・Windowsの既定の順）'
        default = 'Windowsの既定ブラウザー'
        custom = '別の実行ファイルを選ぶ'
        kind = 'ブラウザーの種類'
        choose = '参照…'
        file = 'ブラウザーの実行ファイル'
        save = '保存'
        cancel = 'キャンセル'
        missing = 'ブラウザーの種類と .exe ファイルを選択してください。'
        read = '保存済みの設定を読み込めませんでした。ブラウザーを選び直してください。'
        error = '設定を保存できませんでした。ファイルと保存先の権限を確認してください。'
    }
} else {
    $text = @{
        title = 'Display browser settings'
        help = 'Choose which browser opens SINGROOM. The saved choice takes effect on the next launch.'
        browser = 'Browser'
        auto = 'Automatic (Edge, Chrome, then Windows default)'
        default = 'Windows default browser'
        custom = 'Choose another executable'
        kind = 'Browser family'
        choose = 'Browse…'
        file = 'Browser executable'
        save = 'Save'
        cancel = 'Cancel'
        missing = 'Choose the browser family and its .exe file.'
        read = 'The saved preference could not be read. Select a browser again.'
        error = 'Could not save the preference. Check the selected file and write permissions.'
    }
}

function Get-BrowserFamily([string] $file, [string] $registration) {
    $name = [IO.Path]::GetFileName($file)
    if ($name -match '^(firefox|floorp|zen|waterfox|librewolf|mullvadbrowser|icecat)\.exe$' -or
        $registration -match '^(Firefox|Floorp|Zen|Waterfox|LibreWolf)' -or
        (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $file) 'mozglue.dll'))) {
        return 'firefox'
    }
    if ($name -match '^(chrome|chromium|msedge|brave|vivaldi|thorium|supermium|cromite|iron)\.exe$') {
        return 'chromium'
    }
    return $null
}

function Get-RegisteredBrowsers {
    $seen = @{}
    foreach ($root in @(
        'HKCU:\Software\Clients\StartMenuInternet',
        'HKLM:\Software\Clients\StartMenuInternet',
        'HKLM:\Software\WOW6432Node\Clients\StartMenuInternet'
    )) {
        foreach ($entry in Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue) {
            $key = Get-Item -LiteralPath (Join-Path $entry.PSPath 'shell\open\command') -ErrorAction SilentlyContinue
            if (!$key) { continue }
            # Read the executable only. Registry arguments never become launch arguments.
            $command = [Environment]::ExpandEnvironmentVariables([string]$key.GetValue('')).Trim()
            if ($command -notmatch '^(?:"([^"]+\.exe)"|([a-z]:[\\/][^"]+?\.exe))(?:\s|$)') { continue }
            $file = $Matches[1] + $Matches[2]
            if ($file -notmatch '^[a-z]:[\\/]' -or !(Test-Path -LiteralPath $file -PathType Leaf)) { continue }
            $file = [IO.Path]::GetFullPath($file)
            $mode = Get-BrowserFamily $file $entry.PSChildName
            if (!$mode -or $seen.ContainsKey($file)) { continue }
            $seen[$file] = $true
            $label = [string]$entry.GetValue('')
            if (!$label -or $label.StartsWith('@')) {
                $label = (Get-Item -LiteralPath $file).VersionInfo.ProductName
            }
            if (!$label) { $label = $entry.PSChildName }
            [pscustomobject]@{ Label = $label; Mode = $mode; Executable = $file }
        }
    }
}

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Width="540" MinWidth="420" SizeToContent="Height" MaxHeight="640"
        WindowStartupLocation="CenterScreen" FontSize="14">
    <ScrollViewer VerticalScrollBarVisibility="Auto">
        <StackPanel Margin="24">
            <TextBlock x:Name="Help" TextWrapping="Wrap" Margin="0,0,0,16" />
            <Label x:Name="BrowserLabel" Target="{Binding ElementName=Choice}" Padding="0,0,0,6" />
            <ComboBox x:Name="Choice" DisplayMemberPath="Label" MinHeight="36" MaxDropDownHeight="295" />
            <TextBlock x:Name="SelectedPath" TextWrapping="Wrap" Margin="0,8,0,0" Visibility="Collapsed" />
            <StackPanel x:Name="CustomFields" Margin="0,16,0,0" Visibility="Collapsed">
                <Label x:Name="FamilyLabel" Target="{Binding ElementName=Family}" Padding="0,0,0,6" />
                <ComboBox x:Name="Family" DisplayMemberPath="Label" MinHeight="36" />
                <Label x:Name="FileLabel" Target="{Binding ElementName=Executable}" Margin="0,12,0,0" Padding="0,0,0,6" />
                <DockPanel LastChildFill="True">
                    <Button x:Name="Browse" DockPanel.Dock="Right" Padding="12,4" Margin="8,0,0,0" />
                    <TextBox x:Name="Executable" IsReadOnly="True" HorizontalScrollBarVisibility="Auto" MinHeight="36" />
                </DockPanel>
            </StackPanel>
            <TextBlock x:Name="Notice" TextWrapping="Wrap" Margin="0,12,0,0" Visibility="Collapsed"
                       AutomationProperties.LiveSetting="Polite" />
            <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,20,0,0">
                <Button x:Name="CancelButton" IsCancel="True" MinWidth="84" MinHeight="36" Padding="12,4" Margin="0,0,8,0" />
                <Button x:Name="Save" IsDefault="True" MinWidth="84" MinHeight="36" Padding="12,4" />
            </StackPanel>
        </StackPanel>
    </ScrollViewer>
</Window>
'@
$window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($xaml))
$window.Title = "SINGROOM — $($text.title)"
$choice = $window.FindName('Choice')
$family = $window.FindName('Family')
$executable = $window.FindName('Executable')
$browse = $window.FindName('Browse')
$save = $window.FindName('Save')
$customFields = $window.FindName('CustomFields')
$selectedPath = $window.FindName('SelectedPath')
$notice = $window.FindName('Notice')
$window.FindName('Help').Text = $text.help
$window.FindName('BrowserLabel').Content = $text.browser
$window.FindName('FamilyLabel').Content = $text.kind
$window.FindName('FileLabel').Content = $text.file
$window.FindName('CancelButton').Content = $text.cancel
$save.Content = $text.save
$browse.Content = $text.choose

$node = if ($env:SINGROOM_BROWSER_NODE) { $env:SINGROOM_BROWSER_NODE } else {
    Join-Path $PSScriptRoot 'runtime\node.exe'
}
$launcher = Join-Path $PSScriptRoot 'update-windows.mjs'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Invoke-BrowserLauncher([string[]] $arguments) {
    $ErrorActionPreference = 'Continue'
    $output = & $node $launcher @arguments 2>&1
    return @{ Code = $LASTEXITCODE; Output = ($output | Out-String).Trim() }
}

function Set-Notice([string] $message) {
    $notice.Text = $message
    $notice.Visibility = if ($message) { 'Visible' } else { 'Collapsed' }
}

$installed = @(Get-RegisteredBrowsers | Sort-Object Label)
$custom = [pscustomobject]@{ Label = $text.custom; Mode = 'custom' }
$choice.ItemsSource = @(
    [pscustomobject]@{ Label = $text.auto; Mode = 'auto' }
    [pscustomobject]@{ Label = $text.default; Mode = 'default' }
    $installed
    $custom
)
$family.ItemsSource = @(
    [pscustomobject]@{ Label = 'Chromium (Chrome, Edge, CentBrowser, ...)' ; Mode = 'chromium' }
    [pscustomobject]@{ Label = 'Firefox (Firefox, Floorp, ...)' ; Mode = 'firefox' }
)
$choice.Add_SelectionChanged({
    $item = $choice.SelectedItem
    $customFields.Visibility = if ($item.Mode -eq 'custom') { 'Visible' } else { 'Collapsed' }
    $selectedPath.Text = $item.Executable
    $selectedPath.Visibility = if ($item.Executable) { 'Visible' } else { 'Collapsed' }
})
$browse.Add_Click({
    $picker = [Microsoft.Win32.OpenFileDialog]::new()
    $picker.Title = $text.file
    $picker.Filter = 'Applications (*.exe)|*.exe'
    if ($picker.ShowDialog($window)) {
        $executable.Text = $picker.FileName
        $kind = Get-BrowserFamily $picker.FileName ''
        $family.SelectedItem = $family.Items | Where-Object Mode -eq $kind | Select-Object -First 1
        Set-Notice ''
    }
})
$save.Add_Click({
    $item = $choice.SelectedItem
    $mode = $item.Mode
    $file = $item.Executable
    if ($mode -eq 'custom') {
        $file = $executable.Text
        $mode = $family.SelectedItem.Mode
        if (!$file -or !$mode) {
            Set-Notice $text.missing
            if (!$file) { [void]$browse.Focus() } else { [void]$family.Focus() }
            return
        }
    }
    $arguments = @('--save-browser-preference', $mode)
    if ($file) { $arguments += $file }
    $result = Invoke-BrowserLauncher $arguments
    if ($result.Code -ne 0) {
        Set-Notice $text.error
        return
    }
    $window.DialogResult = $true
})

$choice.SelectedIndex = 0
$saved = Invoke-BrowserLauncher @('--read-browser-preference')
if ($saved.Code -eq 0 -and $saved.Output) {
    $preference = ConvertFrom-Json -InputObject $saved.Output
    if ($preference.Mode -eq 'default') {
        $choice.SelectedIndex = 1
    } elseif ($preference.Executable) {
        $file = [IO.Path]::GetFullPath($preference.Executable)
        $registered = $installed | Where-Object { $_.Executable -eq $file -and $_.Mode -eq $preference.Mode } |
            Select-Object -First 1
        if ($registered) {
            $choice.SelectedItem = $registered
        } else {
            $choice.SelectedItem = $custom
            $executable.Text = $preference.Executable
            $family.SelectedItem = $family.Items | Where-Object Mode -eq $preference.Mode | Select-Object -First 1
        }
    }
} elseif ($saved.Code -ne 0) {
    Set-Notice $text.read
}
$window.Add_Loaded({ [void]$choice.Focus() })
if ($window.ShowDialog()) { exit 0 }
exit 2

