#Requires -Version 7.2
param([switch]$Demo,[switch]$Standard)
$ErrorActionPreference='Stop'
if ($Demo -and $Standard) { throw '请选择一个本地工作区。' }
$bin=Join-Path $PSScriptRoot 'bin'
$root=Split-Path $PSScriptRoot -Parent
$icon=Join-Path $env:LOCALAPPDATA 'Programs/TracingLight/TracingLight-rounded.ico'
if (!(Test-Path -LiteralPath $icon)) { $icon=Join-Path $bin 'TracingLight-rounded.ico' }
if (!(Test-Path -LiteralPath $icon)) { throw '请先安装溯光客户端或执行 desktop/build.ps1。' }
$compiler=Join-Path $env:windir 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$target=Join-Path $bin 'Launcher.exe'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
& $compiler /nologo /target:winexe /utf8output /codepage:65001 "/win32icon:$icon" "/win32manifest:$PSScriptRoot\app.manifest" "/out:$target" (Join-Path $PSScriptRoot 'Launcher.cs')
if ($LASTEXITCODE) { throw '编译启动器失败。' }
$shell=New-Object -ComObject WScript.Shell
$modes=if($Standard){@('正式版')}else{@('直接启动','带终端')}
foreach ($mode in $modes) {
    $name=switch ($mode) {
        '正式版' { '溯光（本地正式版）.lnk' }
        '带终端' { '溯光（带终端）.lnk' }
        default { if ($Demo) { '溯光（独立工作区）.lnk' } else { '溯光.lnk' } }
    }
    $path=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) $name
    $link=$shell.CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and $link.TargetPath -ne $target -and
        !($link.WorkingDirectory -eq $root -and $link.Arguments.Contains((Join-Path $PSScriptRoot 'launch.ps1')))) {
        throw "同名快捷方式不属于当前项目，未覆盖 $path"
    }
    $link.TargetPath=$target
    $link.WorkingDirectory=$root
    $options='"'+(Get-Process -Id $PID).Path+'"'
    if ($mode -eq '带终端') { $options+=' -Terminal' }
    if ($Demo) { $options+=' -Demo' }
    if ($Standard) { $options+=' -Standard' }
    $link.Arguments=$options
    $link.IconLocation="$icon,0"
    $link.Save()
}
