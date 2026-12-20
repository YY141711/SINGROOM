# SPDX-License-Identifier: GPL-3.0-only
param([Parameter(Mandatory=$true)][string] $Output)
Add-Type -AssemblyName System.Drawing
$sizes = 16, 24, 32, 48, 64, 128, 256
$frames = foreach ($size in $sizes) {
    $bitmap = [Drawing.Bitmap]::new($size, $size)
    $g = [Drawing.Graphics]::FromImage($bitmap)
    $g.SmoothingMode = 'AntiAlias'
    $g.ScaleTransform($size / 64.0, $size / 64.0)
    $dark = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#17171e'))
    $pink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#ff3875'))
    $line = [Drawing.Pen]::new([Drawing.Color]::White, 4)
    $g.FillEllipse($dark, 2, 2, 60, 60)
    $g.FillEllipse($pink, 25, 12, 14, 25)
    $g.DrawArc($line, 20, 20, 24, 25, 0, 180)
    $g.DrawLine($line, 32, 45, 32, 52)
    $g.DrawLine($line, 23, 52, 41, 52)
    $memory = [IO.MemoryStream]::new()
    $bitmap.Save($memory, [Drawing.Imaging.ImageFormat]::Png)
    [pscustomobject]@{ Size = $size; Bytes = $memory.ToArray() }
    foreach ($d in @($memory,$line,$pink,$dark,$g,$bitmap)) { $d.Dispose() }
}
$writer = [IO.BinaryWriter]::new([IO.File]::Create($Output))
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $writer.Write([byte]($frame.Size % 256)); $writer.Write([byte]($frame.Size % 256))
        $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length); $writer.Write([uint32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
} finally { $writer.Dispose() }
