# Requires PowerShell 7. Only the pinned portable compiler archive is extracted.
[CmdletBinding()]
param(
    [ValidatePattern('^\d{1,4}\.\d{1,4}\.\d{1,4}$')][string]$Version='1.0.2',
    [string]$TestRoot
)
$ErrorActionPreference='Stop'
$desktop=Split-Path $PSScriptRoot -Parent
$root=Split-Path $desktop -Parent
$bin=Join-Path $desktop 'release/bin'
$cache=Join-Path $root 'data/cache/windows-installer'
$out=Join-Path $root 'data/cache/windows-distribution'
if ($TestRoot) {
    $TestRoot=(Resolve-Path -LiteralPath $TestRoot).Path
    if ((Split-Path $TestRoot -Parent) -ne $cache -or (Split-Path $TestRoot -Leaf) -notmatch '^test-[a-f0-9]{32}$') {
        throw '测试安装位置必须是独立缓存子目录。'
    }
    $out=$TestRoot
}
$exe=Join-Path $bin '溯光 TracingLight.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw '请先执行 desktop/build.ps1 -Release。' }
foreach ($pe in @($exe,(Join-Path $bin 'WebView2Loader.dll'))) {
    $bytes=[IO.File]::ReadAllBytes($pe)
    $header=[BitConverter]::ToInt32($bytes,60)
    if ([BitConverter]::ToUInt32($bytes,$header) -ne 0x4550 -or [BitConverter]::ToUInt16($bytes,$header+4) -ne 0x8664) {
        throw "需要 x64 文件 $pe"
    }
}
New-Item -ItemType Directory -Force -Path $cache,$out | Out-Null
$work=Join-Path $cache ('build-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$archive=Join-Path $cache 'verified.zip'
$hash='C7D27F780DDB6CFFB4730138CD1591E841F4B7EDB155856901CDF5F214394FA1'
$name="TracingLight-$Version-Setup.exe"
try {
    if (!(Test-Path -LiteralPath $archive -PathType Leaf)) {
        $package=Join-Path $work 'nsis.portable.nupkg'
        Invoke-WebRequest 'https://community.chocolatey.org/api/v2/package/nsis.portable/3.11.0' -OutFile $package -TimeoutSec 60
        $zip=[IO.Compression.ZipFile]::OpenRead($package)
        try {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('tools/nsis-3.11.zip'),$archive,$false)
        } finally { $zip.Dispose() }
    }
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $hash) { throw 'NSIS 编译器校验失败。' }
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$work)
    $compiler=Join-Path $work 'nsis-3.11/makensis.exe'
    $temporary=Join-Path $work $name
    $options=@('/V2','/WX','/NOCONFIG','/INPUTCHARSET','UTF8',"/DBIN=$bin","/DOUTPUT=$temporary","/DVERSION=$Version")
    if ($TestRoot) { $options+="/DTEST_ROOT=$TestRoot" }
    & $compiler @options (Join-Path $PSScriptRoot 'setup.nsi')
    if ($LASTEXITCODE -or !(Test-Path -LiteralPath $temporary -PathType Leaf)) { throw '安装程序编译失败。' }
    $output=Join-Path $out $name
    [IO.File]::Move($temporary,$output,$true)
    Get-FileHash -LiteralPath $output -Algorithm SHA256 | Select-Object Path,Hash
} finally {
    if ((Resolve-Path -LiteralPath $work).Path -eq $work -and (Split-Path $work -Parent) -eq $cache) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
