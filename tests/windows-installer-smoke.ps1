[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$cache=Join-Path $root 'data/cache/windows-installer'
$sandbox=Join-Path $cache ('test-'+[guid]::NewGuid().ToString('N'))
$build=Join-Path $root 'desktop/installer/build.ps1'
$app=Join-Path $sandbox 'Programs/TracingLight'
$client=Join-Path $app '溯光 TracingLight.exe'
$link=Join-Path $sandbox 'Desktop/溯光 TracingLight.lnk'
$menu=Join-Path $sandbox 'Start/溯光 TracingLight.lnk'
$profile=Join-Path $sandbox 'TracingLight/Desktop'
$previous=Join-Path $sandbox 'TracingLight-1.0.0-Setup.exe'
$current=Join-Path $sandbox 'TracingLight-1.0.1-Setup.exe'
$uninstaller=Join-Path $app 'Uninstall.exe'
$foreign=Join-Path $sandbox 'unrelated.exe'
$shell=New-Object -ComObject WScript.Shell

function Invoke-IsolatedSetup([string]$File,[switch]$Reject) {
    if (!(Resolve-Path -LiteralPath $File).Path.StartsWith("$sandbox\",[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Only isolated test packages can run.'
    }
    # A self-copying uninstaller returns its launcher's status. Run the locked-file rejection in place.
    $options=if ($Reject -and $File -eq $uninstaller) { "/S _?=$app" } else { '/S' }
    $job=Start-Process -FilePath $File -ArgumentList $options -WorkingDirectory $sandbox -WindowStyle Hidden -Wait -PassThru
    if (($job.ExitCode -eq 0) -eq [bool]$Reject) { throw "Unexpected exit $($job.ExitCode) from $File" }
}

function Assert-Payload {
    foreach ($item in Get-ChildItem -LiteralPath (Join-Path $root 'desktop/release/bin') -File) {
        if ($item.Extension -notin '.exe','.dll','.ico','.txt') { continue }
        if ((Get-FileHash -LiteralPath $item.FullName).Hash -ne (Get-FileHash -LiteralPath (Join-Path $app $item.Name)).Hash) {
            throw "Payload mismatch $($item.Name)"
        }
    }
    if ($shell.CreateShortcut($menu).TargetPath -ne $client) { throw 'Start menu target mismatch.' }
}

New-Item -ItemType Directory -Path $sandbox | Out-Null
try {
    foreach ($name in @('Desktop','Start','TracingLight/Desktop')) {
        New-Item -ItemType Directory -Path (Join-Path $sandbox $name) | Out-Null
    }
    Set-Content -LiteralPath (Join-Path $profile 'session') -Value 'saved'
    Set-Content -LiteralPath $foreign -Value 'external'
    $original=$shell.CreateShortcut($link)
    $original.TargetPath=$foreign
    $original.Save()
    $before=(Get-FileHash -LiteralPath $link).Hash
    & $build -Version 1.0.0 -TestRoot $sandbox | Out-Null
    & $build -Version 1.0.1 -TestRoot $sandbox | Out-Null
    Invoke-IsolatedSetup $previous
    Assert-Payload
    if ((Get-FileHash -LiteralPath $link).Hash -ne $before) { throw 'Existing shortcut was overwritten.' }
    $extra=Join-Path $app 'other-user-document.txt'
    Set-Content -LiteralPath $extra -Value 'keep'
    foreach ($lockedFile in @($client,(Join-Path $app 'NOTICE.txt'))) {
        $lock=[IO.File]::Open($lockedFile,'Open','Read','None')
        try { Invoke-IsolatedSetup $current -Reject } finally { $lock.Dispose() }
        Assert-Payload
        if ((Get-Content -Raw -LiteralPath (Join-Path $app '.tracinglight.ini')) -notmatch 'version=1.0.0') { throw 'Rollback failed.' }
        if ((Test-Path -LiteralPath "$app/.prior") -or (Test-Path -LiteralPath "$app/.new")) { throw 'Incomplete rollback.' }
    }
    Remove-Item -LiteralPath $link
    Invoke-IsolatedSetup $current
    Assert-Payload
    $created=$shell.CreateShortcut($link)
    if ($created.TargetPath -ne $client -or $created.IconLocation -notmatch 'TracingLight-rounded.ico') { throw 'Desktop shortcut mismatch.' }
    if ((Get-Content -Raw -LiteralPath (Join-Path $app '.tracinglight.ini')) -notmatch 'version=1.0.1') { throw 'Upgrade failed.' }
    Invoke-IsolatedSetup $previous -Reject
    Invoke-IsolatedSetup $current
    Assert-Payload
    $lock=[IO.File]::Open($client,'Open','Read','None')
    try { Invoke-IsolatedSetup $uninstaller -Reject } finally { $lock.Dispose() }
    Assert-Payload
    $created.TargetPath=$foreign
    $created.Save()
    Invoke-IsolatedSetup $uninstaller
    if ((Test-Path -LiteralPath $menu) -or (Test-Path -LiteralPath $client) -or (Test-Path -LiteralPath $uninstaller)) {
        throw 'Owned files or links remained after uninstall.'
    }
    if ($shell.CreateShortcut($link).TargetPath -ne $foreign -or (Get-Content -LiteralPath $extra) -ne 'keep' -or
        (Get-Content -LiteralPath (Join-Path $profile 'session')) -ne 'saved') { throw 'Unrelated files changed.' }
    Invoke-IsolatedSetup $current -Reject
    Write-Output 'Isolated install, locked rollback, upgrade, downgrade refusal, repair, shortcut ownership and uninstall passed.'
} finally {
    if ((Resolve-Path -LiteralPath $sandbox).Path -eq $sandbox -and (Split-Path $sandbox -Parent) -eq $cache) {
        Remove-Item -LiteralPath $sandbox -Force -Recurse
    }
}
