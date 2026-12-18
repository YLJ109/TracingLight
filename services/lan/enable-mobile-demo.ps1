#Requires -Version 7.2
# One-time demo directory access for the connected, signed Android app.
$ErrorActionPreference='Stop'
$folder=Join-Path $env:LOCALAPPDATA 'TracingLight/Lan'
$origin=Join-Path $folder 'demo-once.json'
$phone=adb shell ip -4 -o addr show wlan0
if ($LASTEXITCODE -or $phone -notmatch 'inet ((?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)[0-9.]+)/') {
    throw '请只连接一台已授权调试的安卓手机，并让它与电脑连接同一 Wi-Fi。'
}
$address=$Matches[1]
if ((adb shell pm path cn.tracinglight.mobile) -notmatch '^package:') { throw '请先安装安卓正式版。' }
if (!(Test-Path -LiteralPath (Join-Path $folder 'issuer.crt'))) { throw '请先配置电脑端局域网服务。' }
$grant=@{address=$address;expires=[DateTimeOffset]::UtcNow.AddSeconds(90).ToUnixTimeMilliseconds()}
$grant | ConvertTo-Json -Compress | Set-Content -LiteralPath $origin -Encoding utf8NoBOM
Write-Output '请在 90 秒内用这台手机重新打开溯光登录页。此授权仅用于隔离演示环境。'
