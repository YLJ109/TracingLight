# Offline rehearsal only. No ADB, network connection or production signing key.
param([string]$Sdk = $env:ANDROID_HOME)
$ErrorActionPreference = 'Stop'
$Repository = Split-Path $PSScriptRoot -Parent
$Build = Join-Path $Repository 'android/build.ps1'
$Tools = Join-Path $Sdk 'build-tools/35.0.0'
$Work = Join-Path ([IO.Path]::GetTempPath()) ('tl-android-test-' + [guid]::NewGuid())
$Key = Join-Path $Work 'offline-test.p12'
$Apk = Join-Path $Work 'offline-test.apk'
$Cert = Join-Path $Work 'offline-test.der'
$Server = 'https://learning.invalid:8443'
$PreviousStore = $env:TRACINGLIGHT_ANDROID_STORE_PASS
$PreviousKey = $env:TRACINGLIGHT_ANDROID_KEY_PASS

function Assert-Rejected([hashtable]$Values, [string]$Reason) {
    try {
        & $Build @Values | Out-Null
    } catch {
        if ($_.Exception.Message -notmatch $Reason) { throw }
        return
    }
    throw "Build unexpectedly accepted invalid inputs for $Reason"
}

New-Item -ItemType Directory -Path $Work | Out-Null
try {
    $Sources = Join-Path $Repository 'android/src/cn/tracinglight/app'
    & javac.exe --release 11 -encoding UTF-8 -d $Work "$Sources/AttachmentDownload.java" "$Sources/LanLink.java" "$PSScriptRoot/AttachmentDownloadTest.java" "$PSScriptRoot/LanLinkTest.java"
    if ($LASTEXITCODE) { throw 'Could not compile Android policy tests.' }
    & java.exe -ea -classpath $Work cn.tracinglight.app.AttachmentDownloadTest
    if ($LASTEXITCODE) { throw 'Attachment policy failed.' }
    & java.exe -ea -classpath $Work cn.tracinglight.app.LanLinkTest
    if ($LASTEXITCODE) { throw 'LAN address reuse failed.' }
    $env:TRACINGLIGHT_ANDROID_STORE_PASS = [guid]::NewGuid().ToString('N')
    $env:TRACINGLIGHT_ANDROID_KEY_PASS = $null
    $Values = @{ Sdk = $Sdk; SigningKey = $Key; SigningAlias = 'offline'; Output = $Apk }
    foreach ($Bad in @('http://learning.invalid', 'https://localhost', 'https://127.0.0.1', 'https://0.0.0.0',
                      'https://learning.invalid:0', 'https://user@learning.invalid', 'https://learning.invalid/path')) {
        $Values.Server = $Bad
        Assert-Rejected $Values 'Use an HTTPS origin'
    }
    $Values.Server = 'http://127.0.0.1:5000'
    Assert-Rejected $Values 'Release signing requires'
    $Values.Server = $Server
    $Values.ExpectedSignerSha256 = 'bad'
    Assert-Rejected $Values '64-character hex'
    if (Test-Path -LiteralPath $Apk) { throw 'Unexpected output from rejected arguments.' }
    & keytool.exe -genkeypair -storetype PKCS12 -keystore $Key -storepass:env TRACINGLIGHT_ANDROID_STORE_PASS -alias offline -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=TEST ONLY'
    if ($LASTEXITCODE) { throw 'Temporary key generation failed.' }
    & keytool.exe -exportcert -keystore $Key -storepass:env TRACINGLIGHT_ANDROID_STORE_PASS -alias offline -file $Cert
    if ($LASTEXITCODE) { throw 'Temporary certificate export failed.' }
    $Values.ExpectedSignerSha256 = '0' * 64
    Assert-Rejected $Values 'APK signing certificate check failed'
    if (Test-Path -LiteralPath $Apk) { throw 'Untrusted signer produced an output file.' }
    $Values.ExpectedSignerSha256 = (Get-FileHash -LiteralPath $Cert -Algorithm SHA256).Hash
    & $Build @Values | Out-Null
    & "$Tools/apksigner.bat" verify $Apk
    if ($LASTEXITCODE) { throw 'Signed APK verification failed.' }
    $Network = (& "$Tools/aapt.exe" dump xmltree $Apk res/xml/network_security.xml) -join "`n"
    if ($LASTEXITCODE -or $Network -notmatch 'cleartextTrafficPermitted=\(type 0x12\)0x0(?:\s+\(Raw: "false"\))?\s*$' -or $Network -match 'domain-config') {
        throw "Invalid HTTPS network configuration. $Network"
    }
    $Archive = [IO.Compression.ZipFile]::OpenRead($Apk)
    try {
        $Stream = $Archive.GetEntry('classes.dex').Open()
        $Bytes = [IO.MemoryStream]::new()
        try {
            $Stream.CopyTo($Bytes)
            $Dex = [Text.Encoding]::ASCII.GetString($Bytes.ToArray())
            if (!$Dex.Contains($Server) -or $Dex.Contains('http://127.0.0.1:5000')) {
                throw 'Packaged origin does not match the HTTPS target.'
            }
        } finally { $Bytes.Dispose(); $Stream.Dispose() }
    } finally { $Archive.Dispose() }
    $Hash = (Get-FileHash -LiteralPath $Apk).Hash
    Assert-Rejected $Values 'unused APK output'
    if ((Get-FileHash -LiteralPath $Apk).Hash -ne $Hash) { throw 'Existing output modified.' }
    Write-Output 'Offline HTTPS APK and signer checks passed. Test-only certificate and APK will be removed.'
} finally {
    $env:TRACINGLIGHT_ANDROID_STORE_PASS = $PreviousStore
    $env:TRACINGLIGHT_ANDROID_KEY_PASS = $PreviousKey
    $Resolved = (Resolve-Path -LiteralPath $Work).ProviderPath
    if ($Resolved -eq $Work -and (Split-Path $Resolved -Leaf) -match '^tl-android-test-[0-9a-f-]+$') {
        Remove-Item -LiteralPath $Resolved -Recurse -Force
    }
}
