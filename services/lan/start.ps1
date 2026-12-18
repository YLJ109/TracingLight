#Requires -Version 7.2
[CmdletBinding()]
param([string]$Bind,[string[]]$Allow,[switch]$Save,[switch]$StartLocal,[switch]$ConfigureOnly,[switch]$Demo)
$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
. "$PSScriptRoot/identity.ps1"
$settings=Join-Path $env:LOCALAPPDATA 'TracingLight/Lan/network.json'
if (Test-Path -LiteralPath $settings -PathType Leaf) {
    $config=Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json
    if (!$Bind) { $Bind=$config.bind }
    if (!$Allow) { $Allow=@($config.allow) }
}
if (!$Bind -or !$Allow) { throw '首次运行请指定 -Bind 本机私网地址 -Allow 手机来源地址 -Save。' }
foreach ($address in @($Bind)+$Allow) {
    if ($address -notmatch '^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)' -or
        [ipaddress]::Parse($address).ToString() -ne $address) { throw '请提供单个私网 IPv4 地址。' }
}
if (!(Get-NetIPAddress -IPAddress $Bind -AddressState Preferred -ErrorAction SilentlyContinue)) {
    throw '电脑局域网地址已变更，请恢复原地址或重新配置服务和客户端。'
}
$identity=Get-TracingLightLanIdentity $Bind
if ($Save) {
    @{bind=$Bind;allow=$Allow} | ConvertTo-Json | Set-Content -LiteralPath $settings -Encoding utf8NoBOM
}
if ($ConfigureOnly) {return}
function Test-TracingLightReady {
    try {
        $response=Invoke-WebRequest 'http://127.0.0.1:5000/' -NoProxy -MaximumRedirection 0 -TimeoutSec 5
        return $response.StatusCode -eq 200 -and $response.Content.Contains('TracingLight')
    } catch {return $false}
}
if (!(Test-TracingLightReady)) {
    if (!$StartLocal) {throw '请先启动溯光，或使用 -StartLocal。'}
    if (Get-NetTCPConnection -LocalPort 5000 -State Listen -ErrorAction SilentlyContinue | Where-Object LocalAddress -in @('127.0.0.1','0.0.0.0','::')) {
        throw '本机 5000 已被占用或服务尚未就绪，不重复启动。'
    }
    if (!(Test-Path -LiteralPath "$root/.next/BUILD_ID") -or !(Test-Path -LiteralPath "$root/.env")) {
        throw '请先完成教学服务部署。'
    }
    $env:NODE_ENV='production'
    $env:TL_HOST='127.0.0.1'
    $env:PORT='5000'
    $env:COOKIE_SECURE='false'
    if ($Demo) { $env:TL_ENABLE_DEMO_LOGIN='true' }
    $proc=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList '--import','tsx','src/server.ts' -WorkingDirectory $root -WindowStyle Hidden -PassThru
    for ($i=0;$i -lt 20 -and !$proc.HasExited;$i++) {
        Start-Sleep -Milliseconds 550
        if (Test-TracingLightReady) {break}
    }
    if (!(Test-TracingLightReady)) {throw '教学服务未能启动，请查看 start.bat 的诊断信息。'}
}
if (Get-NetTCPConnection -LocalPort 5000 -LocalAddress $Bind -State Listen -ErrorAction SilentlyContinue) {
    throw '指定的局域网地址已在监听，未重复启动。'
}
$arguments=@("$PSScriptRoot/gateway.mjs",'--bind',$Bind,'--cert',$identity.Certificate,'--key',$identity.Key)
foreach ($ip in $Allow) { $arguments+=@('--allow',$ip) }
if ($Demo) {
    Write-Warning '演示模式会向允许访问的来源显示演示账号和密码。正式环境请关闭。'
    $arguments+='--demo-catalog'
}
Write-Host "溯光  https://${Bind}:5000  关闭窗口将停止手机访问。"
& node.exe @arguments
if ($LASTEXITCODE) {throw '局域网服务已停止。'}
