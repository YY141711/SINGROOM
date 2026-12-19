# SPDX-License-Identifier: GPL-3.0-only
param([ValidateSet('Protect', 'Unprotect')][string] $Mode)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$directory = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'SINGROOM/ReleaseSigning'
$keyFile = Join-Path $directory 'ed25519.dpapi'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($Mode -eq 'Protect') {
    [void][IO.Directory]::CreateDirectory($directory)
    $data = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $ciphertext = [Security.Cryptography.ProtectedData]::Protect($data, $null, $scope)
    [Array]::Clear($data, 0, $data.Length)
    $out = [IO.File]::Open($keyFile, [IO.FileMode]::CreateNew)
    try { $out.Write($ciphertext, 0, $ciphertext.Length) } finally { $out.Dispose() }
} else {
    $data = [Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes($keyFile), $null, $scope
    )
    [Console]::Out.Write([Convert]::ToBase64String($data))
    [Array]::Clear($data, 0, $data.Length)
}
