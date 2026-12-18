#Requires -Version 7.2
param([switch]$Terminal,[switch]$ServerOnly,[switch]$OpenWhenReady,[switch]$Demo)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
if ($Demo) { $env:TL_ENABLE_DEMO_LOGIN='true' }
function Test-TracingLight {
    try {
        $r=Invoke-WebRequest 'http://127.0.0.1:5000/' -NoProxy -TimeoutSec 2
        return $r.StatusCode -eq 200 -and $r.Content.Contains('TracingLight')
    } catch { return $false }
}
function Open-TracingLight {
    $exe=Join-Path $env:LOCALAPPDATA 'Programs/TracingLight/溯光 TracingLight.exe'
    if (!(Test-Path -LiteralPath $exe)) { $exe=Join-Path $PSScriptRoot 'bin/溯光 TracingLight.exe' }
    if (!(Test-Path -LiteralPath $exe)) { throw '未找到溯光桌面客户端。' }
    Start-Process -FilePath $exe -WindowStyle Normal
}
if ($OpenWhenReady) {
    for ($i=0; $i -lt 45; $i++) {
        if (Test-TracingLight) { Open-TracingLight; return }
        Start-Sleep -Milliseconds 350
    }
    exit 1
}
if (!$ServerOnly -and (Test-TracingLight)) { Open-TracingLight; return }
if (!$Terminal -and !$ServerOnly) {
    $hostExe=(Get-Process -Id $PID).Path
    $server=Start-Process -FilePath $hostExe -ArgumentList '-NoProfile','-File',('"' + $PSCommandPath + '"'),'-ServerOnly' -WorkingDirectory $root -WindowStyle Hidden -PassThru
    for ($i=0; $i -lt 45 -and !$server.HasExited; $i++) {
        if (Test-TracingLight) { Open-TracingLight; return }
        Start-Sleep -Milliseconds 350
    }
    throw '服务启动失败，请用带终端入口查看日志。'
}
try {
    if (Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort 5000 -ErrorAction SilentlyContinue) {
        throw '5000 端口已占用，且未识别到溯光服务。'
    }
    if (!(Test-Path -LiteralPath '.next/BUILD_ID')) { throw '请先完成项目生产构建。' }
    $lanArgs=@()
    $settings=Join-Path $env:LOCALAPPDATA 'TracingLight/Lan/network.json'
    if (Test-Path -LiteralPath $settings) {
        . ./services/lan/identity.ps1
        $config=Get-Content -LiteralPath $settings -Raw | ConvertFrom-Json
        $identity=Get-TracingLightLanIdentity $config.bind
        $lanArgs=@('--bind',$config.bind,'--cert',$identity.Certificate,'--key',$identity.Key)
        foreach ($ip in $config.allow) { $lanArgs+=@('--allow',$ip) }
        if ($env:TL_ENABLE_DEMO_LOGIN -eq 'true') { $lanArgs+='--demo-catalog' }
    }
    if (!$ServerOnly) {
        $openCommand="& '"+$PSCommandPath.Replace("'","''")+"' -OpenWhenReady"
        Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList '-NoProfile','-EncodedCommand',([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($openCommand))) -WindowStyle Hidden
    }
    & node.exe --import tsx services/lan/desktop-service.mjs @lanArgs
    if ($LASTEXITCODE) { throw "服务退出，退出码 $LASTEXITCODE" }
} catch {
    Write-Host $_.Exception.Message
    if ($Terminal) { [void](Read-Host '按 Enter 关闭终端') }
    exit 1
}
