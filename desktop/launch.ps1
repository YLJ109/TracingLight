#Requires -Version 7.2
param([switch]$Terminal,[switch]$Demo,[switch]$Shortcut,[switch]$Standard)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
if ($Demo) {
    $env:TL_ENABLE_DEMO_LOGIN='true'
    $env:TL_LOCAL_DESKTOP_MODE='demo'
}
if ($Demo -and $Standard) { throw '请选择一个本地工作区。' }
if ($Standard) {
    $env:TL_ENABLE_DEMO_LOGIN='false'
    $env:TL_LOCAL_DESKTOP_MODE='standard'
}
if ($Demo -or $Standard) { $env:TL_DESKTOP_BUILD_DIR='data/cache/desktop-standard-build' }

function Initialize-DesktopProfile {
    $state=Join-Path $root "data/desktop-$env:TL_LOCAL_DESKTOP_MODE"
    New-Item -ItemType Directory -Force -Path $state | Out-Null
    $secretPath=Join-Path $state 'jwt.secret'
    if (!(Test-Path -LiteralPath $secretPath)) {
        $secret=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        [IO.File]::WriteAllText($secretPath,$secret)
    }
    $env:JWT_SECRET=[IO.File]::ReadAllText($secretPath).Trim()
    if ($env:JWT_SECRET.Length -lt 32) { throw '本地版本的密钥文件无效。' }
    $env:DATABASE_PATH=Join-Path $state 'tracinglight.db'
    $env:ASSIGNMENT_ATTACHMENT_DIR=Join-Path $state 'assignment-attachments'
    $env:TL_PUBLIC_UPLOAD_DIR=Join-Path $state 'uploads'
    $env:STORAGE_DRIVER='local'
    if (!(Test-Path -LiteralPath $env:DATABASE_PATH)) {
        $options=@()
        if ($Standard) { $options+= '--desktop-standard' }
        & node.exe --import tsx src/storage/database/seed.ts --if-missing --env-only @options | Out-Host
        if ($LASTEXITCODE) { throw '本地版本数据库初始化失败。' }
    }
}

function Test-TracingLight {
    try {
        $r=Invoke-WebRequest 'http://127.0.0.1:5000/' -NoProxy -TimeoutSec 2
        return $r.StatusCode -eq 200 -and $r.Content.Contains('TracingLight')
    } catch { return $false }
}

function Get-TracingLightClient {
    Get-Process -Name '溯光 TracingLight' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe -and $_.SessionId -eq $session } | Select-Object -First 1
}
function Open-TracingLight {
    # A second invocation restores the existing window and immediately exits.
    $existing=Get-TracingLightClient
    $opened=Start-Process -FilePath $exe -WindowStyle Normal -PassThru
    if ($existing -and !$existing.HasExited) { return $existing }
    return $opened
}

function Close-LocalClient {
    # The user may have closed and reopened the client while the terminal stayed open.
    $app=Get-TracingLightClient
    if (!$app -or $app.HasExited) { return }
    $profile=if($Standard){'DesktopLocalStandard'}else{'DesktopRelease'}
    $config=Join-Path $env:LOCALAPPDATA "TracingLight/$profile/service.txt"
    if ($installed -and (Test-Path -LiteralPath $config) -and
        [IO.File]::ReadAllText($config).Trim().TrimEnd('/') -ne 'http://127.0.0.1:5000') { return }
    if ($app.MainWindowHandle -eq [IntPtr]::Zero) {
        # CloseMainWindow cannot reach a tray window. Restore the same instance first.
        $restore=$null
        $key=if ($Standard) { 'LocalStandard' } elseif ($installed) { 'Release' } else { '5000' }
        if (![Threading.EventWaitHandle]::TryOpenExisting("Local\TracingLight.Desktop.$key.Restore",[ref]$restore)) { return }
        try { [void]$restore.Set() } finally { $restore.Dispose() }
        for ($i=0; $i -lt 30 -and !$app.HasExited -and $app.MainWindowHandle -eq [IntPtr]::Zero; $i++) {
            Start-Sleep -Milliseconds 100
            $app.Refresh()
        }
    }
    if (!$app.HasExited) { [void]$app.CloseMainWindow() }
}

function Start-TeachingService {
    if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object { $_.Port -eq 5000 -and $_.Address.ToString() -in '127.0.0.1','0.0.0.0','::' }) {
        throw '5000 端口已占用，且未识别到溯光服务。'
    }
    $buildDir=if($Standard -or $Demo){$env:TL_DESKTOP_BUILD_DIR}else{'.next'}
    if (!(Test-Path -LiteralPath "$buildDir/BUILD_ID")) { throw '请先完成当前版本的生产构建。' }
    if ($Standard -or $Demo) { Initialize-DesktopProfile }
    $lanArgs=@()
    $settings=Join-Path $env:LOCALAPPDATA 'TracingLight/Lan/network.json'
    if (!$Standard -and (Test-Path -LiteralPath $settings)) {
        . ./services/lan/identity.ps1
        $config=Get-Content -LiteralPath $settings -Raw | ConvertFrom-Json
        $identity=Get-TracingLightLanIdentity $config.bind -Mobile
        $env:TL_LAN_DISCOVERY=(Get-FileHash -Algorithm SHA256 -LiteralPath $identity.CA).Hash.Substring(0,24).ToLowerInvariant()
        $env:TL_LAN_SHELL=(Get-Process -Id $PID).Path
        $lanArgs=@('--bind',$config.bind,'--cert',('"' + $identity.Certificate + '"'),'--key',('"' + $identity.Key + '"'))
        foreach ($ip in $config.allow) { $lanArgs+=@('--allow',$ip) }
        if ($env:TL_ENABLE_DEMO_LOGIN -eq 'true') { $lanArgs+='--demo-catalog' }
    }
    # Both modes use one dedicated console. A later launch can reveal it without
    # restarting Node or starting a second database writer.
    $nodeArgs=@('--import','tsx','services/lan/desktop-service.mjs') + $lanArgs
    Start-Process -FilePath node.exe -ArgumentList $nodeArgs -WorkingDirectory $root -WindowStyle Hidden -PassThru
}

function Get-ServiceConsole($process) {
    if ($process.HasExited) { return [IntPtr]::Zero }
    [TeachingConsole]::FindWindow('ConsoleWindowClass',"溯光 TracingLight · 教学服务 ($($process.Id))")
}
function Show-ServiceConsole($handle) {
    [void][TeachingConsole]::ShowWindowAsync($handle,9)
    [void][TeachingConsole]::SetForegroundWindow($handle)
}
function Stop-TeachingService($process) {
    if ($process.HasExited) { return }
    $handle=Get-ServiceConsole $process
    if ($handle -eq [IntPtr]::Zero -or ![TeachingConsole]::PostMessage($handle,0x10,0,0) -or !$process.WaitForExit(8000)) {
        throw '未能确认教学服务已退出，请检查 5000 端口。'
    }
}

$session=(Get-Process -Id $PID).SessionId
$exe=Join-Path $env:LOCALAPPDATA 'Programs/TracingLight/溯光 TracingLight.exe'
$installed=Test-Path -LiteralPath $exe
if ($Standard) { $exe=Join-Path $root 'data/cache/windows-sdk/local-standard-client/溯光 TracingLight.exe' }
elseif (!$installed) { $exe=Join-Path $PSScriptRoot 'bin/溯光 TracingLight.exe' }
$gate=[Threading.Mutex]::new($false,'Local\TracingLight.Desktop.Launch.5000')
$showName='Local\TracingLight.Desktop.ShowTerminal.5000'
$locked=$false
$server=$null
$show=$null
try {
    if (!(Test-Path -LiteralPath $exe)) { throw '未找到溯光桌面客户端。' }
    try { $locked=$gate.WaitOne(45000) } catch [Threading.AbandonedMutexException] { $locked=$true }
    if (!$locked) { throw '上一次启动尚未完成，请稍后重试。' }
    if (Test-TracingLight) {
        $response=Invoke-WebRequest 'http://127.0.0.1:5000/' -NoProxy -TimeoutSec 3
        $mode=$response.Headers['X-TracingLight-Desktop-Mode'] -join ''
        if (($Standard -or $Demo) -and $mode -ne $env:TL_LOCAL_DESKTOP_MODE) {
            throw '5000 正在运行另一版本。请先退出当前溯光客户端或关闭启动终端。'
        }
        if ($Terminal -and [Threading.EventWaitHandle]::TryOpenExisting($showName,[ref]$show)) {
            [void]$show.Set()
        }
        [void](Open-TracingLight)
        return
    }

    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TeachingConsole {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls,string title);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd,int command);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd,int msg,int w,int l);
}
'@
    $show=[Threading.EventWaitHandle]::new($false,'AutoReset',$showName)
    $server=Start-TeachingService
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $handle=[IntPtr]::Zero
    do {
        if ($server.HasExited) { throw "教学服务已退出，退出码 $($server.ExitCode)。请检查项目配置和依赖。" }
        if ($clock.Elapsed.TotalSeconds -gt 35) { throw '教学服务未按时就绪，请检查项目配置。' }
        if ($handle -eq [IntPtr]::Zero) {
            $handle=Get-ServiceConsole $server
            if ($handle -ne [IntPtr]::Zero -and $Terminal) { Show-ServiceConsole $handle }
        }
        if ($handle -ne [IntPtr]::Zero -and (Test-TracingLight)) { break }
        Start-Sleep -Milliseconds 200
    } while ($true)

    $client=Open-TracingLight
    $gate.ReleaseMutex()
    $locked=$false
    while (!$server.HasExited) {
        if ($show.WaitOne(300)) {
            $Terminal=$true
            Show-ServiceConsole $handle
        }
        if (!$Terminal -and $client.HasExited) {
            Stop-TeachingService $server
            return
        }
    }
    # Ask the window to close normally. An exam can reject the request.
    Close-LocalClient
} catch {
    $reason=$_.Exception.Message
    if ($server -and !$server.HasExited) {
        try { Stop-TeachingService $server } catch { $reason+=" "+$_.Exception.Message }
    }
    Write-Warning $reason
    if ($Shortcut) { (New-Object -ComObject WScript.Shell).Popup($reason,0,'溯光启动提示',48) | Out-Null }
    exit 1
} finally {
    if ($locked) { $gate.ReleaseMutex() }
    if ($show) { $show.Dispose() }
    $gate.Dispose()
}
