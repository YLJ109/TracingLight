#Requires -Version 7.2
param(
    [Parameter(Mandatory)][string]$Server,
    [Parameter(Mandatory)][string]$Output,
    [string]$LanCA,
    [string]$Sdk=$env:ANDROID_HOME,
    [switch]$InitializeSigningKey
)
$ErrorActionPreference='Stop'
$folder=Join-Path $env:USERPROFILE '.android/TracingLightRelease'
$key=Join-Path $folder 'tracinglight.p12'
$pass=Join-Path $folder 'store.protected'
$cert=Join-Path $folder 'signer.der'
$alias='tracinglight-mobile'
$oldStore=$env:TRACINGLIGHT_ANDROID_STORE_PASS
$oldKey=$env:TRACINGLIGHT_ANDROID_KEY_PASS
try {
    $env:TRACINGLIGHT_ANDROID_KEY_PASS=$null
    if ($InitializeSigningKey) {
        if (Test-Path -LiteralPath $folder) { throw 'A signing directory already exists. Refusing to replace it.' }
        New-Item -ItemType Directory -Path $folder | Out-Null
        $acl=[IO.FileSystemAclExtensions]::GetAccessControl([IO.DirectoryInfo]$folder,[Security.AccessControl.AccessControlSections]::Access)
        $acl.SetAccessRuleProtection($true,$false)
        $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            [Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
        [IO.FileSystemAclExtensions]::SetAccessControl([IO.DirectoryInfo]$folder,$acl)
        $env:TRACINGLIGHT_ANDROID_STORE_PASS=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        ConvertTo-SecureString -String $env:TRACINGLIGHT_ANDROID_STORE_PASS -AsPlainText -Force |
            ConvertFrom-SecureString | Set-Content -LiteralPath $pass -Encoding ascii
        & keytool.exe -genkeypair -storetype PKCS12 -keystore $key -storepass:env TRACINGLIGHT_ANDROID_STORE_PASS -alias $alias -keyalg RSA -keysize 3072 -validity 15000 -dname 'CN=TracingLight Android Release'
        if ($LASTEXITCODE) { throw 'Failed to generate release key.' }
        & keytool.exe -exportcert -keystore $key -storepass:env TRACINGLIGHT_ANDROID_STORE_PASS -alias $alias -file $cert
        if ($LASTEXITCODE) { throw 'Failed to export public certificate.' }
    }
    if (!(Test-Path -LiteralPath $key -PathType Leaf)) { throw 'Release key missing. Explicit initialization or a backup is required.' }
    $env:TRACINGLIGHT_ANDROID_STORE_PASS=Get-Content -LiteralPath $pass | ConvertTo-SecureString | ConvertFrom-SecureString -AsPlainText
    $fingerprint=(Get-FileHash -LiteralPath $cert -Algorithm SHA256).Hash
    & "$PSScriptRoot/build.ps1" -Sdk $Sdk -Output $Output -Server $Server -SigningKey $key -SigningAlias $alias -ExpectedSignerSha256 $fingerprint -LanCA $LanCA
} finally {
    $env:TRACINGLIGHT_ANDROID_STORE_PASS=$oldStore
    $env:TRACINGLIGHT_ANDROID_KEY_PASS=$oldKey
}
