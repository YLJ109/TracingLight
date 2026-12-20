param(
    [Parameter(Mandatory)][string]$Sdk,
    [Parameter(Mandatory)][string]$Output,
    [string]$Server = 'http://127.0.0.1:5000',
    [string]$SigningKey,
    [string]$SigningAlias,
    [string]$ExpectedSignerSha256,
    [string]$LanCA
)

$ErrorActionPreference = 'Stop'
$AndroidHome = $PSScriptRoot
$ProjectRoot = Split-Path $AndroidHome -Parent
$ToolDir = Join-Path $Sdk 'build-tools/35.0.0'
$PlatformJar = Join-Path $Sdk 'platforms/android-35/android.jar'
$BuildTemp = Join-Path ([IO.Path]::GetTempPath()) ('tracinglight-apk-' + [guid]::NewGuid())
$OutputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if (Test-Path -LiteralPath $OutputPath) { throw 'Choose an unused APK output path.' }
$LocalServer = 'http://127.0.0.1:5000'
$ParsedServer = $null
if ($Server -cne $LocalServer -and (
    $Server -notmatch '^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?/?$' -or
    ![uri]::TryCreate($Server, [UriKind]::Absolute, [ref]$ParsedServer) -or
    $ParsedServer.Scheme -ne 'https' -or $ParsedServer.Port -lt 1 -or
    $ParsedServer.IsLoopback -or $ParsedServer.Host -match '(^|\.)localhost\.?$|^0\.0\.0\.0$' -or
    [string]::IsNullOrEmpty($ParsedServer.Host)
)) { throw 'Use an HTTPS origin without a path, or the local USB endpoint.' }
if ($ParsedServer) { $Server = $ParsedServer.GetLeftPart([UriPartial]::Authority) }
$automatic=$Server -eq 'https://auto.invalid'
$discoveryId=''
if ($automatic -and !$LanCA) { throw 'Automatic LAN requires the public LAN issuer.' }
if ($LanCA) {
    if (!$SigningKey -or !$ParsedServer -or (!$automatic -and ($ParsedServer.Host -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or
        $ParsedServer.HostNameType -ne [UriHostNameType]::IPv4))) { throw 'Local trust requires a signed private IPv4 or automatic LAN service.' }
    $LanCA=(Resolve-Path -LiteralPath $LanCA).Path
    $trustHost=$ParsedServer.Host
    if ($automatic) {
        $trustHost='127.0.0.1'
        $Server='https://127.0.0.1:5000'
        $discoveryId=(Get-FileHash -LiteralPath $LanCA -Algorithm SHA256).Hash.Substring(0,24).ToLowerInvariant()
    }
    $pem=[IO.File]::ReadAllText($LanCA).Trim()
    if ($pem -notmatch '\A-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\z') { throw 'Expected a public PEM certificate only.' }
    $trusted=[Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem($pem)
    try {
        if (!($trusted.Extensions | Where-Object { $_ -is [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension] -and $_.CertificateAuthority })) {
            throw 'Local issuer must be a CA certificate.'
        }
    } finally { $trusted.Dispose() }
}
if ($SigningKey -or $SigningAlias -or $ExpectedSignerSha256) {
    if (!$SigningKey -or !$SigningAlias -or !$env:TRACINGLIGHT_ANDROID_STORE_PASS) {
        throw 'Provide both signing arguments and TRACINGLIGHT_ANDROID_STORE_PASS.'
    }
    if ($Server -eq $LocalServer) { throw 'Release signing requires an HTTPS service origin.' }
    if ($ExpectedSignerSha256 -and $ExpectedSignerSha256 -notmatch '^[0-9a-f]{64}$') {
        throw 'ExpectedSignerSha256 requires a 64-character hex digest.'
    }
    $SigningKey = (Resolve-Path -LiteralPath $SigningKey).ProviderPath
} else {
    Write-Warning 'Local debug signature only. Do not distribute this build.'
}

function Invoke-AndroidTool([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable failed ($LASTEXITCODE)" }
}

New-Item -ItemType Directory -Path $BuildTemp | Out-Null
Push-Location $BuildTemp
try {
    New-Item -ItemType Directory -Force -Path 'res/drawable-nodpi','classes' | Out-Null
    Copy-Item -LiteralPath (Join-Path $AndroidHome 'res/xml') -Destination 'res/xml' -Recurse
    if ($Server -ne $LocalServer) {
        '<network-security-config><base-config cleartextTrafficPermitted="false" /></network-security-config>' |
            Set-Content -Encoding utf8NoBOM -LiteralPath 'res/xml/network_security.xml'
    }
    $manifest=Join-Path $AndroidHome 'AndroidManifest.xml'
    if ($SigningKey) {
        $content=[IO.File]::ReadAllText($manifest).Replace('package="cn.tracinglight.app"','package="cn.tracinglight.mobile"')
        $content=$content.Replace('android:name=".MainActivity"','android:name="cn.tracinglight.app.MainActivity"')
        $content=$content -replace 'android:versionCode="\d+"','android:versionCode="10004"' -replace 'android:versionName="[^"]+"','android:versionName="1.0.4"'
        $content=$content.Replace('<application ','<application android:debuggable="false" android:usesCleartextTraffic="false" ')
        $content=$content.Replace('</activity>','<meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts"/></activity>')
        $manifest=Join-Path $BuildTemp 'AndroidManifest.xml'
        [IO.File]::WriteAllText($manifest,$content)
        New-Item -ItemType Directory -Path 'res/values' | Out-Null
        '<resources><string name="service_label">服务地址</string></resources>' | Set-Content -Encoding utf8NoBOM 'res/values/strings.xml'
        '<shortcuts xmlns:android="http://schemas.android.com/apk/res/android"><shortcut android:shortcutId="service" android:shortcutShortLabel="@string/service_label" android:icon="@drawable/logo"><intent android:action="cn.tracinglight.mobile.SERVER" android:targetPackage="cn.tracinglight.mobile" android:targetClass="cn.tracinglight.app.MainActivity"/></shortcut></shortcuts>' |
            Set-Content -Encoding utf8NoBOM 'res/xml/shortcuts.xml'
    }
    if ($LanCA) {
        New-Item -ItemType Directory -Path 'res/raw' | Out-Null
        Copy-Item -LiteralPath $LanCA -Destination 'res/raw/lan_ca.crt'
        ('<network-security-config><base-config cleartextTrafficPermitted="false" /><domain-config cleartextTrafficPermitted="false"><domain>'+ $trustHost +'</domain><trust-anchors><certificates src="@raw/lan_ca"/></trust-anchors></domain-config></network-security-config>') |
            Set-Content -Encoding utf8NoBOM 'res/xml/network_security.xml'
    }
    "package cn.tracinglight.app; final class AppConfig { static final String SERVER = `"$Server`"; static final String DISCOVERY = `"$discoveryId`"; }" |
        Set-Content -Encoding utf8NoBOM -LiteralPath 'AppConfig.java'
    # The source currently contains JPEG bytes despite its .png name.
    $Logo = Join-Path $ProjectRoot 'public/logo.png'
    $LogoBytes = [IO.File]::ReadAllBytes($Logo)
    $LogoExtension = if ($LogoBytes[0] -eq 255 -and $LogoBytes[1] -eq 216) { 'jpg' } else { 'png' }
    Copy-Item -LiteralPath $Logo -Destination "res/drawable-nodpi/logo.$LogoExtension"
    Invoke-AndroidTool "$ToolDir/aapt.exe" @('package','-f','-M',$manifest,'-S','res','-I',$PlatformJar,'-F','unsigned.apk')
    $Sources = Get-ChildItem -LiteralPath "$AndroidHome/src/cn/tracinglight/app" -Filter '*.java' -File
    Invoke-AndroidTool 'javac.exe' (@('--release','11','-encoding','UTF-8','-classpath',$PlatformJar,'-d','classes','AppConfig.java') + $Sources.FullName)
    Invoke-AndroidTool 'jar.exe' @('--create','--file','classes.jar','-C','classes','.')
    Invoke-AndroidTool "$ToolDir/d8.bat" @('--min-api','26','--lib',$PlatformJar,'--output','.','classes.jar')
    Invoke-AndroidTool "$ToolDir/aapt.exe" @('add','unsigned.apk','classes.dex')
    Invoke-AndroidTool "$ToolDir/zipalign.exe" @('-f','4','unsigned.apk','aligned.apk')
    if ($SigningKey) {
        $SignArguments = @('--ks',$SigningKey,'--ks-key-alias',$SigningAlias,'--ks-pass','env:TRACINGLIGHT_ANDROID_STORE_PASS')
        if ($env:TRACINGLIGHT_ANDROID_KEY_PASS) { $SignArguments += @('--key-pass','env:TRACINGLIGHT_ANDROID_KEY_PASS') }
    } else {
        $KeyDir = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.android'
        $Key = Join-Path $KeyDir 'tracinglight-local-debug.p12'
        if (!(Test-Path -LiteralPath $Key)) {
            New-Item -ItemType Directory -Force -Path $KeyDir | Out-Null
            Invoke-AndroidTool 'keytool.exe' @('-genkeypair','-storetype','PKCS12','-keystore',$Key,'-storepass','android','-alias','tracinglight-local','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=TracingLight Local Debug')
        }
        $SignArguments = @('--ks',$Key,'--ks-key-alias','tracinglight-local','--ks-pass','pass:android')
    }
    Invoke-AndroidTool "$ToolDir/apksigner.bat" (@('sign') + $SignArguments + @('--out','signed.apk','aligned.apk'))
    $Check = Invoke-AndroidTool "$ToolDir/apksigner.bat" @('verify','--print-certs','signed.apk')
    $Signer = [regex]::Match(($Check -join "`n"), '(?im)^Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})$')
    if (!$Signer.Success -or ($ExpectedSignerSha256 -and $Signer.Groups[1].Value -ne $ExpectedSignerSha256)) {
        throw 'APK signing certificate check failed.'
    }
    Write-Host "Signer SHA-256 $($Signer.Groups[1].Value)"
    [IO.File]::Copy((Join-Path $BuildTemp 'signed.apk'), $OutputPath, $false)
    Write-Output $OutputPath
} finally {
    Pop-Location
    $ResolvedTemp = (Resolve-Path -LiteralPath $BuildTemp).ProviderPath
    if ($ResolvedTemp -eq $BuildTemp -and (Split-Path $ResolvedTemp -Leaf) -match '^tracinglight-apk-[0-9a-f-]+$') {
        Remove-Item -LiteralPath $ResolvedTemp -Recurse -Force
    }
}
