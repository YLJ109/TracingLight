#Requires -Version 7.2
param([switch]$Demo)
$ErrorActionPreference='Stop'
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
foreach ($mode in '直接启动','带终端') {
    $name=if ($mode -eq '直接启动') { '溯光.lnk' } else { '溯光（带终端）.lnk' }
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
    $link.Arguments=$options
    $link.IconLocation="$icon,0"
    $link.Save()
}
