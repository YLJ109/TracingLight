#Requires -Version 7.2
# Run on an interactive Windows desktop after a production build.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if (Get-NetTCPConnection -State Listen -LocalPort 5000 -ErrorAction SilentlyContinue) {
    throw '请先关闭已有的 5000 服务。'
}
$probe=& (Join-Path $root 'desktop/build.ps1') -Smoke
$local=Join-Path $root 'data/cache/windows-sdk/launcher-probe'
$bin=Join-Path $local 'Programs/TracingLight'
$exe=Join-Path $bin '溯光 TracingLight.exe'
$id=[guid]::NewGuid().ToString()
$db=Join-Path $local "$id.db"
New-Item -ItemType Directory -Force -Path $bin | Out-Null
& node --import tsx (Join-Path $root 'src/storage/database/empty.ts') $db
if ($LASTEXITCODE -ne 0) { throw 'Could not create an isolated database' }
Get-ChildItem -LiteralPath (Split-Path $probe -Parent) -File |
    Where-Object Extension -in '.dll','.exe' | Copy-Item -Destination $bin -Force
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LaunchProbe {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls,string title);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd,int msg,int w,int l);
}
'@
function Start-ProbeLauncher([switch]$Terminal) {
    $info=[Diagnostics.ProcessStartInfo]::new((Get-Process -Id $PID).Path)
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.Arguments='-NoProfile -File "'+(Join-Path $root 'desktop/launch.ps1')+'"'
    if ($Terminal) { $info.Arguments+=' -Terminal' }
    $info.Environment['LOCALAPPDATA']=$local
    $info.Environment['TL_WINDOW_TEST']=$id
    $info.Environment['DATABASE_PATH']=$db
    $info.Environment['AI_PROVIDER']='legacy'
    $info.Environment['JWT_SECRET']=[guid]::NewGuid().ToString('N')
    [Diagnostics.Process]::Start($info)
}
function Wait-Probe($label,[scriptblock]$check) {
    $end=[DateTime]::UtcNow.AddSeconds(35)
    do {
        Start-Sleep -Milliseconds 200
        if (& $check) { return }
        if ([DateTime]::UtcNow -gt $end) { throw "Timeout: $label" }
    } while ($true)
}
function Get-ProbeClient {
    Get-Process -Name '溯光 TracingLight' -ErrorAction SilentlyContinue | Where-Object Path -eq $exe
}
foreach ($mode in 'direct','switch','terminal') {
    $hostProcess=Start-ProbeLauncher -Terminal:($mode -eq 'terminal')
    $console=[IntPtr]::Zero
    try {
        Wait-Probe 'client startup' {
            if ($hostProcess.HasExited) { throw "Launcher exited early ($($hostProcess.ExitCode))" }
            $candidate=Get-ProbeClient
            $candidate -and $candidate.MainWindowHandle -ne [IntPtr]::Zero
        }
        $app=Get-ProbeClient
        $node=Get-CimInstance Win32_Process -Filter "ParentProcessId=$($hostProcess.Id) AND Name='node.exe'"
        if ($node.Count -ne 1 -or !(Test-Path -LiteralPath $db)) { throw 'Missing isolated service or database' }
        $console=[LaunchProbe]::FindWindow('ConsoleWindowClass',"溯光 TracingLight · 教学服务 ($($node.ProcessId))")
        if ($console -eq [IntPtr]::Zero -or [LaunchProbe]::IsWindowVisible($console) -ne ($mode -eq 'terminal')) {
            throw 'Wrong initial console visibility'
        }
        if ($mode -eq 'direct') {
            if (!$app.CloseMainWindow()) { throw 'Could not request client exit' }
        } else {
            $second=Start-ProbeLauncher -Terminal:($mode -eq 'switch')
            if (!$second.WaitForExit(15000) -or $second.ExitCode -ne 0) { throw 'Second launch failed' }
            Wait-Probe 'visible console' { [LaunchProbe]::IsWindowVisible($console) }
            if ((Get-ProbeClient).Id -ne $app.Id -or
                (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 5000 -State Listen).OwningProcess -ne $node.ProcessId) {
                throw 'Second launch did not reuse the original app and service'
            }
            [void][LaunchProbe]::PostMessage($console,0x10,0,0)
        }
        Wait-Probe 'service exit' { $hostProcess.HasExited }
        if ($hostProcess.ExitCode -ne 0 -or (Get-NetTCPConnection -State Listen -LocalPort 5000 -ErrorAction SilentlyContinue)) {
            throw 'Service failed to stop cleanly'
        }
        Write-Output "$mode OK"
    } finally {
        if (!$hostProcess.HasExited -and $console -ne [IntPtr]::Zero) {
            [void][LaunchProbe]::PostMessage($console,0x10,0,0)
            [void]$hostProcess.WaitForExit(8000)
        }
        Get-ProbeClient | Stop-Process -Force
    }
}
Remove-Item -LiteralPath $db
