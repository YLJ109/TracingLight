# Build with PowerShell 7 and the .NET Framework tools included with Windows.
[CmdletBinding()]
param([switch]$Shortcut,[switch]$Smoke,[switch]$Release,[switch]$Cloud,[switch]$LocalStandard)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$bin = Join-Path $PSScriptRoot 'bin'
$cache = Join-Path $root 'data/cache/windows-sdk'
if ($Release -or $Cloud -or $LocalStandard) {
    if ($Smoke -or $Shortcut -or @($Release,$Cloud,$LocalStandard).Where({$_}).Count -ne 1) {
        throw '请单独使用 -Release、-Cloud 或 -LocalStandard。'
    }
    $bin = if ($Cloud) { Join-Path $cache 'cloud-client' }
        elseif ($LocalStandard) { Join-Path $cache 'local-standard-client' }
        else { Join-Path $PSScriptRoot 'release/bin' }
}
if ($Smoke) {
    if ($Shortcut) { throw '测试包不创建桌面快捷方式。' }
    $bin = Join-Path $cache 'probe'
}
$version = '1.0.3650.58'
$hash = '911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60'
$package = Join-Path $cache "webview2-$version.nupkg"
$compiler = Join-Path $env:windir 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$name = if ($Cloud) { '溯光云端版.exe' } else { '溯光 TracingLight.exe' }
$exe = Join-Path $bin $name
if (!(Test-Path -LiteralPath $compiler)) { throw '需要 Windows x64 与 .NET Framework 4.8。' }
if (Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($name)) -ErrorAction SilentlyContinue | Where-Object Path -EQ $exe) { throw '请先关闭溯光桌面窗口。' }
New-Item -ItemType Directory -Force -Path $bin,$cache | Out-Null
if (!(Test-Path -LiteralPath $package)) {
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $package
}
if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $hash) { throw 'WebView2 SDK 校验失败。' }
$zip = [IO.Compression.ZipFile]::OpenRead($package)
try {
    foreach ($entry in @('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll',
            'runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt')) {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($entry),(Join-Path $bin (Split-Path $entry -Leaf)), $true)
    }
} finally { $zip.Dispose() }

# Keep the existing mark and its aspect ratio in each Windows icon size.
Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile((Join-Path $root 'public/logo.png'))
$ico = Join-Path $bin 'TracingLight-rounded.ico'
$writer = [IO.BinaryWriter]::new([IO.File]::Create($ico))
try {
    $sizes = @(16,24,32,48,64,128,256)
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    $images = [Collections.Generic.List[byte[]]]::new()
    foreach ($size in $sizes) {
        $image = [Drawing.Bitmap]::new($size,$size)
        $side = $size * 4
        $tile = [Drawing.Bitmap]::new($side,$side)
        $graphics = [Drawing.Graphics]::FromImage($tile)
        $output = [Drawing.Graphics]::FromImage($image)
        $mask = [Drawing.Drawing2D.GraphicsPath]::new()
        $stream = [IO.MemoryStream]::new()
        try {
            $graphics.InterpolationMode = 'HighQualityBicubic'
            # Use the unmodified site logo inside an adaptive rounded Windows tile.
            $curve = [int]($side * 0.48)
            $far = $side - $curve
            $mask.AddArc(0,0,$curve,$curve,180,90)
            $mask.AddArc($far,0,$curve,$curve,270,90)
            $mask.AddArc($far,$far,$curve,$curve,0,90)
            $mask.AddArc(0,$far,$curve,$curve,90,90)
            $mask.CloseFigure()
            $graphics.SetClip($mask)
            $graphics.FillRectangle([Drawing.Brushes]::White,0,0,$side,$side)
            $ratio = $side / [Math]::Max($logo.Width,$logo.Height)
            $w = [int]($logo.Width * $ratio)
            $h = [int]($logo.Height * $ratio)
            $graphics.DrawImage($logo,[int](($side-$w)/2),[int](($side-$h)/2),$w,$h)
            $output.InterpolationMode = 'HighQualityBicubic'
            $output.PixelOffsetMode = 'HighQuality'
            $output.DrawImage($tile,0,0,$size,$size)
            $image.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
            $images.Add($stream.ToArray())
            $writer.Write([byte]($size % 256))
            $writer.Write([byte]($size % 256))
            $writer.Write([uint16]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]32)
            $writer.Write([int]$stream.Length)
            $writer.Write([int]$offset)
            $offset += $stream.Length
        } finally { $output.Dispose(); $mask.Dispose(); $graphics.Dispose(); $tile.Dispose(); $image.Dispose(); $stream.Dispose() }
    }
    foreach ($bytes in $images) { $writer.Write($bytes) }
} finally { $writer.Dispose(); $logo.Dispose() }
$sources = @('/reference:System.Web.Extensions.dll',"$PSScriptRoot\Window.cs","$PSScriptRoot\Program.cs","$PSScriptRoot\Tray.cs","$PSScriptRoot\Exam.cs")
if ($Release) { $sources += @('/define:RELEASE',"$PSScriptRoot\Connection.cs") }
if ($Cloud) { $sources += @('/define:RELEASE,CLOUD',"$PSScriptRoot\Connection.cs") }
if ($LocalStandard) { $sources += @('/define:RELEASE,LOCAL_STANDARD',"$PSScriptRoot\Connection.cs") }
if ($Smoke) { $sources += @('/main:TracingLight.Smoke',"$root\tests\windows-shell-smoke.cs","$root\tests\windows-exam-smoke.cs") }
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /utf8output /codepage:65001 "/out:$exe" "/win32icon:$ico" "/win32manifest:$PSScriptRoot\app.manifest" "/resource:$PSScriptRoot\window.js,window.js" /reference:System.Net.Http.dll "/reference:$bin\Microsoft.Web.WebView2.Core.dll" "/reference:$bin\Microsoft.Web.WebView2.WinForms.dll" @sources
if ($LASTEXITCODE) { throw '编译桌面端失败。' }
if ($Shortcut) {
    $path = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) '溯光 TracingLight（开发版）.lnk'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and $link.TargetPath -ne $exe) { throw '已有其他同名快捷方式，未覆盖。' }
    $link.TargetPath = $exe
    $link.IconLocation = "$ico,0"
    $link.WorkingDirectory = $root
    $link.Description = '溯光 TracingLight'
    $link.Save()
}
Write-Output $exe
